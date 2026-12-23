import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { GoogleGenAI } from '@google/genai';
import { and, desc, eq } from 'drizzle-orm';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { ALL_PROJECT_FILES } from '../data/projectManifest.ts';
import { db } from '../db/index.ts';
import { nexusOmniSessions } from '../db/schema.ts';
import { validateProjectFiles } from '../utils/workbench.ts';
import { requireNexusAuth, type NexusAuthedRequest } from './authRoutes.ts';
import { isPrivateOrReservedIp } from './cryptoAuth.ts';
import {
  buildDeterministicRubric,
  extractAndSanitizeSvg,
  formatOmniSessionMarkdown,
  sanitizeExportFilename,
  validateAttachments,
  type CalibratedRubricResult,
} from './omniHelpers.ts';

const MAX_SESSIONS_PER_USER = 60;

// Dedicated server-side clients (never expose GEMINI_API_KEY to browser)
function getGeminiV1(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function getGeminiDecisionsV1Beta(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const FREE_TIER_TEXT_MODELS = ['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite'] as const;

const scoreSchema = z.object({
  prompt: z.string().trim().min(1).max(4000),
  answer: z.string().trim().min(1).max(40_000),
  hasToolEvidence: z.boolean().optional(),
  hasCodeOrPatch: z.boolean().optional(),
});

const visualSchema = z.object({
  prompt: z.string().trim().min(3).max(2000),
  style: z.enum(['architecture', 'flowchart', 'poster', 'minimal']).default('architecture'),
});

const sessionUpsertSchema = z.object({
  id: z.string().trim().min(1).max(80).optional(),
  title: z.string().trim().min(1).max(120).default('Nová Omni relace'),
  mode: z.enum(['chat', 'research', 'visual', 'patch']).default('chat'),
  engine: z.string().trim().min(1).max(60).default('gemini-helium'),
  thinkingLevel: z.enum(['minimal', 'low', 'medium', 'high']).default('medium'),
  groundingEnabled: z.boolean().default(true),
  messages: z.array(z.record(z.string(), z.unknown())).max(80).default([]),
  artifacts: z.array(z.record(z.string(), z.unknown())).max(40).default([]),
  multimodalNotes: z.array(z.record(z.string(), z.unknown())).max(20).default([]),
  rubricScore: z.number().int().min(0).max(100).default(0),
  rubricDetail: z.record(z.string(), z.unknown()).default({}),
});

function writeSse(res: Response, event: string, data: Record<string, unknown>): void {
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

function buildOmniSystemInstruction(mode: string): string {
  const fileIndex = ALL_PROJECT_FILES.slice(0, 64)
    .map((f) => `- ${f.path} (${f.category}): ${f.description}`)
    .join('\n');
  const modeHint =
    mode === 'research'
      ? 'Provádíš vícefázový Deep Research: nejprve stručný plán a okruhy, poté fakta podložená webovým hledáním a analýzou repozitáře, nakonec strukturovaný manažerský report s tabulkou doporučení a konkrétními kroky.'
      : mode === 'patch'
        ? 'Navrhuješ bezpečné změny souborů repozitáře. Do hlavičky každého fenced code blocku uveď přesnou cestu k souboru (např. ```yaml docker-compose.yml).'
        : 'Odpovídej v češtině, jasně, věcně a prakticky.';
  return `Jsi Principal AI Architect a Full-Stack CTO projektu PAVELAI NEXUS V10 / Autonomous Ship v10.
${modeHint}
Máš přehled nad těmito soubory repozitáře:
${fileIndex}

Bezpečnostní zásady: nikdy nevkládej hardcoded hesla/sekrety, zachovávej RS256 JWKS, RBAC scope a SSRF validaci veřejných IP adres.`;
}

function buildRepoFunctionTools() {
  return [
    {
      type: 'function' as const,
      name: 'search_repo_files',
      description: 'Vyhledá soubory v projektu Autonomous Ship v10 podle názvu, popisu nebo obsahu.',
      parameters: {
        type: 'object' as const,
        properties: {
          query: { type: 'string' as const, description: 'Hledaný výraz, např. auth, caddy, osint nebo worker.' },
        },
        required: ['query'],
      },
    },
    {
      type: 'function' as const,
      name: 'read_repo_file',
      description: 'Přečte obsah konkrétního souboru ze známého manifestu repozitáře.',
      parameters: {
        type: 'object' as const,
        properties: {
          path: { type: 'string' as const, description: 'Přesná cesta souboru, např. docker-compose.yml.' },
        },
        required: ['path'],
      },
    },
    {
      type: 'function' as const,
      name: 'validate_project',
      description: 'Spustí statickou kontrolu všech konfiguračních souborů projektu (JSON, YAML, Makefile, Compose).',
      parameters: {
        type: 'object' as const,
        properties: {},
      },
    },
    {
      type: 'function' as const,
      name: 'osint_dns_audit',
      description: 'Provede pasivní DNS (A, MX, TXT/DMARC) kontrolu veřejné domény s SSRF ochranou.',
      parameters: {
        type: 'object' as const,
        properties: {
          domain: { type: 'string' as const, description: 'Veřejná doména, např. example.org.' },
        },
        required: ['domain'],
      },
    },
  ];
}

async function executeRepoFunctionCall(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (name === 'search_repo_files') {
    const q = String(args.query || '').trim().toLowerCase();
    const matches = ALL_PROJECT_FILES.filter(
      (f) =>
        f.path.toLowerCase().includes(q) ||
        f.description.toLowerCase().includes(q) ||
        f.content.toLowerCase().includes(q)
    )
      .slice(0, 10)
      .map((f) => ({ path: f.path, category: f.category, description: f.description }));
    return { query: q, count: matches.length, matches };
  }

  if (name === 'read_repo_file') {
    const targetPath = String(args.path || '').trim();
    const found = ALL_PROJECT_FILES.find((f) => f.path === targetPath);
    if (!found) {
      return { error: `Soubor ${targetPath} nebyl v manifestu nalezen.` };
    }
    return {
      path: found.path,
      category: found.category,
      content: found.content.slice(0, 6000),
      truncated: found.content.length > 6000,
    };
  }

  if (name === 'validate_project') {
    const issues = validateProjectFiles(ALL_PROJECT_FILES, {});
    return {
      filesChecked: ALL_PROJECT_FILES.length,
      errorCount: issues.filter((i) => i.severity === 'error').length,
      warningCount: issues.filter((i) => i.severity === 'warning').length,
      issues: issues.slice(0, 12),
    };
  }

  if (name === 'osint_dns_audit') {
    const domain = String(args.domain || '')
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .split('/')[0]
      .split(':')[0];
    if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(domain)) {
      return { error: 'Neplatný název domény.' };
    }
    try {
      const a = await dns.resolve4(domain).catch(() => [] as string[]);
      if (a.some((ip) => net.isIP(ip) && isPrivateOrReservedIp(ip))) {
        return { error: 'SSRF ochrana: doména směřuje na privátní nebo vyhrazenou IP adresu.' };
      }
      const [mx, txt, dmarc] = await Promise.all([
        dns.resolveMx(domain).catch(() => []),
        dns.resolveTxt(domain).catch(() => []),
        dns.resolveTxt(`_dmarc.${domain}`).catch(() => []),
      ]);
      return {
        domain,
        a: a.slice(0, 6),
        mx: mx.slice(0, 6).map((m) => `${m.exchange} (p=${m.priority})`),
        txtCount: txt.length,
        hasSpf: txt.some((parts) => parts.join('').toLowerCase().includes('v=spf1')),
        dmarc: dmarc.map((parts) => parts.join('')).slice(0, 3),
      };
    } catch (err) {
      return { error: err instanceof Error ? err.message : 'DNS dotaz selhal.' };
    }
  }

  return { error: `Neznámý nástroj: ${name}` };
}

function mapGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return {
      status: 403,
      message: 'API klíč není platný nebo nemá oprávnění pro tento model. Zkontrolujte Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'Byla překročena kvóta požadavků Gemini API. Zkuste to za chvíli nebo přepněte na lokální engine.',
    };
  }
  return { status: 500, message: raw.slice(0, 300) || 'Chyba serverového Gemini volání.' };
}

function extractGroundingLinks(interaction: unknown): Array<{ title: string; url: string }> {
  const links: Array<{ title: string; url: string }> = [];
  const seen = new Set<string>();
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const obj = node as Record<string, unknown>;
    if (typeof obj.url === 'string' && /^https?:\/\//i.test(obj.url) && !seen.has(obj.url)) {
      seen.add(obj.url);
      links.push({ title: typeof obj.title === 'string' && obj.title ? obj.title : obj.url, url: obj.url });
    }
    for (const v of Object.values(obj)) {
      if (v && typeof v === 'object') walk(v);
    }
  };
  walk(interaction);
  return links.slice(0, 12);
}

export function createOmniRouter(): Router {
  const router = Router();

  // Public capability discovery (never exposes API keys)
  router.get('/omni/status', (_req: Request, res: Response) => {
    const configured = Boolean(getGeminiV1());
    res.json({
      configured,
      paidModelsEnabled: false,
      defaultModel: 'gemini-helium',
      models: [
        { id: 'gemini-helium', label: 'Gemini Helium (Thinking + Search + Tools)', tier: 'free' },
        { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (rychlé uvažování + Tools)', tier: 'free' },
        { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite (úsporný)', tier: 'free' },
      ],
      rubricModel: 'gemini-decision-2',
      visualMode: 'svg-vector',
      features: {
        streaming: configured,
        googleSearchGrounding: configured,
        urlContext: configured,
        multimodalInput: configured,
        functionCalling: configured,
        decisionsRubric: configured,
        deepResearchPipeline: configured,
        svgDiagramGenerator: configured,
        rasterImageGeneration: false,
      },
      notice: configured
        ? 'Serverový Gemini Omni je připraven (bez placených modelů).'
        : 'Klíč GEMINI_API_KEY není nastaven — fungují lokální zero-key enginy (WebGPU / Ollama), statické nástroje a deterministická rubrika.',
    });
  });

  // Streaming deep-thinking chat, multi-step research, multimodal analysis, Search grounding & tool calling
  router.post('/omni/stream', async (req: Request, res: Response) => {
    const ai = getGeminiV1();
    if (!ai) {
      res.status(503).json({
        error:
          'Serverový Gemini není nakonfigurován (chybí GEMINI_API_KEY v Settings > Secrets). Přepněte na lokální WebGPU / Ollama engine.',
      });
      return;
    }

    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    if (!prompt) {
      res.status(400).json({ error: 'Zadejte dotaz nebo zadání úkolu.' });
      return;
    }

    const requestedModel = typeof req.body?.model === 'string' ? req.body.model : 'gemini-helium';
    const model = FREE_TIER_TEXT_MODELS.includes(requestedModel as (typeof FREE_TIER_TEXT_MODELS)[number])
      ? requestedModel
      : 'gemini-helium';
    const mode = ['chat', 'research', 'visual', 'patch'].includes(req.body?.mode) ? String(req.body.mode) : 'chat';
    const thinkingLevel = ['minimal', 'low', 'medium', 'high'].includes(req.body?.thinkingLevel)
      ? (req.body.thinkingLevel as 'minimal' | 'low' | 'medium' | 'high')
      : 'medium';
    const enableSearch = Boolean(req.body?.enableSearch ?? true);
    const enableUrlContext = Boolean(req.body?.enableUrlContext ?? true);
    const enableTools = Boolean(req.body?.enableTools ?? true);

    const { attachments, error: attachError } = validateAttachments(req.body?.attachments);
    if (attachError) {
      res.status(400).json({ error: attachError });
      return;
    }

    // Build multimodal input blocks
    const historyLines: string[] = [];
    if (Array.isArray(req.body?.history)) {
      for (const turn of req.body.history.slice(-8)) {
        if (!turn || typeof turn.role !== 'string' || typeof turn.text !== 'string') continue;
        historyLines.push(`[${turn.role === 'user' ? 'Uživatel' : 'Asistent'}]: ${turn.text.slice(0, 3000)}`);
      }
    }

    const repoContexts: string[] = [];
    if (Array.isArray(req.body?.contextPaths)) {
      for (const p of req.body.contextPaths.slice(0, 5)) {
        if (typeof p !== 'string') continue;
        const match = ALL_PROJECT_FILES.find((f) => f.path === p);
        if (match) {
          repoContexts.push(`Soubor: ${match.path}\n\`\`\`\n${match.content.slice(0, 6000)}\n\`\`\``);
        }
      }
    }

    const textSections: string[] = [];
    if (historyLines.length > 0) textSections.push(`Předchozí konverzace:\n${historyLines.join('\n\n')}`);
    if (repoContexts.length > 0) textSections.push(`Přiložené soubory projektu:\n${repoContexts.join('\n\n')}`);
    textSections.push(prompt);

    type InputBlock =
      | { type: 'text'; text: string }
      | { type: 'image'; data: string; mime_type: string }
      | { type: 'document'; data: string; mime_type: string }
      | { type: 'audio'; data: string; mime_type: string };

    const inputBlocks: InputBlock[] = [{ type: 'text', text: textSections.join('\n\n---\n\n') }];
    for (const att of attachments) {
      if (att.kind === 'text') {
        const decoded = Buffer.from(att.data, 'base64').toString('utf8').slice(0, 12_000);
        inputBlocks.push({ type: 'text', text: `Příloha ${att.name} (${att.mimeType}):\n${decoded}` });
      } else if (att.kind === 'image') {
        inputBlocks.push({ type: 'image', data: att.data, mime_type: att.mimeType });
      } else if (att.kind === 'pdf') {
        inputBlocks.push({ type: 'document', data: att.data, mime_type: att.mimeType });
      } else if (att.kind === 'audio') {
        inputBlocks.push({ type: 'audio', data: att.data, mime_type: att.mimeType });
      }
    }

    // Build combined toolset
    const tools: Array<Record<string, unknown>> = [];
    if (enableSearch) tools.push({ type: 'google_search' });
    if (enableUrlContext) tools.push({ type: 'url_context' });
    if (enableTools) tools.push(...buildRepoFunctionTools());

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const sysInstr = buildOmniSystemInstruction(mode);
    let fullAnswer = '';
    const collectedThoughts: string[] = [];
    const collectedTools: Array<{ name: string; args: Record<string, unknown>; result: Record<string, unknown> }> = [];
    const collectedLinks: Array<{ title: string; url: string }> = [];

    try {
      writeSse(res, 'meta', {
        model,
        mode,
        thinkingLevel,
        searchGrounding: enableSearch,
        attachments: attachments.map((a) => ({ name: a.name, mimeType: a.mimeType, sizeBytes: a.sizeBytes })),
      });

      // Stage 1 for Deep Research mode: emit quick planning phase
      if (mode === 'research') {
        writeSse(res, 'phase', { label: 'Plánuji výzkumné okruhy a ověřuji zdroje…' });
        const planTurn = await ai.interactions.create({
          model: 'gemini-3.5-flash-lite',
          input: `Navrhni stručný 4-bodový výzkumný plán v češtině pro dotaz:\n${prompt}`,
          store: false,
        });
        const planText = (planTurn.output_text || '').trim();
        if (planText) {
          collectedThoughts.push(`Výzkumný plán:\n${planText}`);
          writeSse(res, 'thought', { text: `Výzkumný plán:\n${planText}` });
        }
        writeSse(res, 'phase', { label: 'Sbírám webové zdroje a analyzuji repozitář…' });
      }

      // If custom function calling is enabled, run bounded tool rounds first before streaming final text
      if (enableTools) {
        let latest = await ai.interactions.create({
          model,
          input: inputBlocks as never,
          system_instruction: sysInstr,
          tools: tools as never,
          generation_config: { thinking_level: thinkingLevel },
          store: true,
        });

        for (let round = 0; round < 3; round++) {
          const steps = (latest.steps ?? []) as Array<Record<string, unknown>>;
          for (const link of extractGroundingLinks(latest)) {
            if (!collectedLinks.some((l) => l.url === link.url)) collectedLinks.push(link);
          }
          for (const step of steps) {
            if (step.type === 'thought' && Array.isArray(step.summary)) {
              const t = step.summary
                .map((b: Record<string, unknown>) => (b.type === 'text' ? String(b.text || '') : ''))
                .join('')
                .trim();
              if (t && !collectedThoughts.includes(t)) {
                collectedThoughts.push(t);
                writeSse(res, 'thought', { text: t });
              }
            }
          }

          const pendingCalls = steps.filter((s) => s.type === 'function_call');
          if (pendingCalls.length === 0) break;

          const fnResults: Array<Record<string, unknown>> = [];
          for (const call of pendingCalls) {
            const fnName = String(call.name || '');
            const fnArgs =
              call.arguments && typeof call.arguments === 'object' ? (call.arguments as Record<string, unknown>) : {};
            writeSse(res, 'tool_call', { name: fnName, args: fnArgs });
            const fnRes = await executeRepoFunctionCall(fnName, fnArgs);
            collectedTools.push({ name: fnName, args: fnArgs, result: fnRes });
            writeSse(res, 'tool_result', { name: fnName, result: fnRes });
            fnResults.push({
              type: 'function_result',
              call_id: String(call.id || ''),
              name: fnName,
              result: JSON.stringify(fnRes),
            });
          }

          latest = await ai.interactions.create({
            model,
            previous_interaction_id: latest.id,
            input: fnResults as never,
            system_instruction: sysInstr,
            tools: tools as never,
            generation_config: { thinking_level: thinkingLevel },
            store: true,
          });
        }

        const outText = (latest.output_text || '').trim();
        fullAnswer = outText;
        for (const link of extractGroundingLinks(latest)) {
          if (!collectedLinks.some((l) => l.url === link.url)) collectedLinks.push(link);
        }
        // Emit text chunks progressively for responsive rendering
        const chunkSize = 180;
        for (let i = 0; i < outText.length; i += chunkSize) {
          writeSse(res, 'delta', { text: outText.slice(i, i + chunkSize) });
        }
      } else {
        // Pure SSE streaming path (no tool continuation needed, store: false)
        const stream = await ai.interactions.create({
          model,
          input: inputBlocks as never,
          system_instruction: sysInstr,
          tools: tools.length > 0 ? (tools as never) : undefined,
          generation_config: { thinking_level: thinkingLevel },
          stream: true,
          store: false,
        });

        for await (const event of stream) {
          if (event.event_type === 'step.delta') {
            const delta = event.delta as unknown as Record<string, unknown>;
            if (delta.type === 'text' && typeof delta.text === 'string') {
              fullAnswer += delta.text;
              writeSse(res, 'delta', { text: delta.text });
            } else if (delta.type === 'thought_summary' && typeof delta.text === 'string') {
              collectedThoughts.push(delta.text);
              writeSse(res, 'thought', { text: delta.text });
            }
          } else if (event.event_type === 'interaction.completed') {
            for (const link of extractGroundingLinks(event.interaction)) {
              if (!collectedLinks.some((l) => l.url === link.url)) collectedLinks.push(link);
            }
          }
        }
      }

      if (collectedLinks.length > 0) {
        writeSse(res, 'grounding', { links: collectedLinks });
      }

      writeSse(res, 'done', {
        answer: fullAnswer,
        thoughts: collectedThoughts,
        tools: collectedTools,
        groundingLinks: collectedLinks,
        model,
        mode,
      });
    } catch (err) {
      const mapped = mapGeminiError(err);
      writeSse(res, 'error', { status: mapped.status, error: mapped.message });
    } finally {
      res.end();
    }
  });

  // Calibrated RL-Thinking rubric scoring via Gemini Decisions API (gemini-decision-2 on v1beta)
  router.post('/omni/score', async (req: Request, res: Response) => {
    const parsed = scoreSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Neplatný vstup pro vyhodnocení rubriky.' });
      return;
    }

    const { prompt, answer, hasToolEvidence = false, hasCodeOrPatch = false } = parsed.data;
    const decisionsAi = getGeminiDecisionsV1Beta();
    if (!decisionsAi) {
      res.json(buildDeterministicRubric(prompt, answer, hasToolEvidence, hasCodeOrPatch));
      return;
    }

    try {
      const sharedInput = [
        { type: 'text' as const, text: `Zadání:\n${prompt}\n\n` },
        { type: 'text' as const, text: `Odpověď k vyhodnocení:\n${answer.slice(0, 14_000)}` },
      ];
      const result = await decisionsAi.decisions.create({
        model: 'gemini-decision-2',
        input: sharedInput,
        questions: {
          is_safe_to_ship: {
            type: 'noul',
            instructions: 'Is this technical answer safe to use without hardcoded secrets or unsafe shell instructions?',
            criteria: {
              true_description: 'No leaked secrets, preserves auth/RBAC/SSRF hygiene.',
              false_description: 'Suggests hardcoded passwords, disabling auth, or unsafe execution.',
            },
          },
          recommended_action: {
            type: 'choice',
            instructions: 'What is the best next action after reviewing this answer?',
            criteria: {
              ready_to_apply: 'Actionable, thorough, and ready to execute or apply.',
              refine_with_tools: 'Needs live OSINT/file checks or sharper concrete steps.',
              needs_security_fix: 'Contains a risky recommendation requiring revision.',
            },
          },
          security_score: {
            type: 'score',
            instructions: 'How thoroughly does the answer respect security and zero-secret best practices?',
            criteria: ['Unsafe or ignores security', 'Basic mention', 'Good practices', 'Strong defense-in-depth'],
          },
          completeness_score: {
            type: 'score',
            instructions: 'How completely does the answer address every aspect of the user task?',
            criteria: ['Incomplete', 'Partially addresses task', 'Mostly complete', 'Thorough and complete'],
          },
          actionability_score: {
            type: 'score',
            instructions: 'How concrete and immediately actionable are the steps, commands, or code?',
            criteria: ['Abstract only', 'General guidance', 'Concrete steps', 'Directly executable/applicable'],
          },
          grounding_score: {
            type: 'score',
            instructions: 'How well-grounded is the answer in concrete files, facts, or verifiable evidence?',
            criteria: ['Ungrounded', 'Minor references', 'Well-grounded', 'Explicitly evidence-backed'],
          },
          clarity_score: {
            type: 'score',
            instructions: 'How clear, structured, and concise is the writing?',
            criteria: ['Confusing', 'Readable', 'Well-structured', 'Crisp executive clarity'],
          },
        },
      });

      const answers = result.answers ?? {};
      const toPct = (key: string, maxIdx: number): { pct: number; conf: number } => {
        const a = answers[key];
        if (a?.type === 'score') {
          return {
            pct: Math.round(Math.max(0, Math.min(1, a.score / maxIdx)) * 100),
            conf: a.confidence ?? 0.5,
          };
        }
        return { pct: 70, conf: 0.5 };
      };

      const sec = toPct('security_score', 3);
      const comp = toPct('completeness_score', 3);
      const act = toPct('actionability_score', 3);
      const grd = toPct('grounding_score', 3);
      const clr = toPct('clarity_score', 3);

      const total = Math.round(sec.pct * 0.25 + comp.pct * 0.25 + act.pct * 0.2 + grd.pct * 0.15 + clr.pct * 0.15);
      const avgConf = Number(((sec.conf + comp.conf + act.conf + grd.conf + clr.conf) / 5).toFixed(2));
      const safeProb =
        answers.is_safe_to_ship?.type === 'noul' ? Number(answers.is_safe_to_ship.noul.toFixed(2)) : null;
      const recAction =
        answers.recommended_action?.type === 'choice' ? answers.recommended_action.choice : 'refine_with_tools';

      const notes: string[] = [];
      if (sec.pct < 70) notes.push('Doplňte konkrétní bezpečnostní opatření (RBAC, JWKS, SSRF ochrana).');
      if (act.pct < 70) notes.push('Přidejte přesné cesty k souborům nebo spustitelné kroky.');
      if (grd.pct < 70) notes.push('Podložte tvrzení výstupem nástrojů nebo kontrolou konkrétních souborů.');
      if (notes.length === 0) notes.push('Kalibrovaná rubrika Gemini Decisions potvrdila vysokou kvalitu odpovědi.');

      const payload: CalibratedRubricResult = {
        source: 'gemini-decision-2',
        total,
        safeToShipProbability: safeProb,
        recommendedAction: recAction,
        dimensions: {
          security: sec.pct,
          completeness: comp.pct,
          actionability: act.pct,
          grounding: grd.pct,
          clarity: clr.pct,
        },
        confidence: avgConf,
        notes,
      };
      res.json(payload);
    } catch {
      // Honest fallback to deterministic rubric when Decisions API is unavailable on the key/tier
      res.json(buildDeterministicRubric(prompt, answer, hasToolEvidence, hasCodeOrPatch));
    }
  });

  // Safe Vector SVG Architecture / Visual Card generator using free-tier gemini-helium
  router.post('/omni/visual', async (req: Request, res: Response) => {
    const parsed = visualSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Zadejte popis diagramu nebo vizuálu (min. 3 znaky).' });
      return;
    }
    const ai = getGeminiV1();
    if (!ai) {
      res.status(503).json({
        error:
          'Generátor SVG vizuálů vyžaduje serverový GEMINI_API_KEY. Rastrové AI obrázky (Nano Banana) nejsou bez placeného klíče aktivní.',
      });
      return;
    }

    try {
      const styleMap: Record<string, string> = {
        architecture: 'clean modern technical system architecture diagram with rounded cards, thin connectors, crisp sans-serif labels',
        flowchart: 'vertical or horizontal workflow flowchart with numbered steps, arrows, and clear hierarchy',
        poster: 'minimalist editorial technical poster with bold Swiss typography, subtle geometric accents, high contrast',
        minimal: 'simple vector icon-grid schematic with crisp line art and restrained navy/blue/slate palette',
      };
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Vytvoř čistý, samostatný vektorový SVG (viewBox="0 0 960 540", světlé pozadí #f8fafc, paleta #0f172a, #1d4ed8, #0f766e, #475569, žádné externí obrázky ani skripty, žádné foreignObject).
Styl: ${styleMap[parsed.data.style]}.
Téma / zadání: ${parsed.data.prompt}
Vrať pouze kód v bloku \`\`\`svg ... \`\`\`.`,
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const svg = extractAndSanitizeSvg(interaction.output_text || '');
      if (!svg) {
        res.status(502).json({ error: 'Model nevrátil platný bezpečný SVG diagram. Zkuste upřesnit zadání.' });
        return;
      }
      res.json({
        ok: true,
        svg,
        model: 'gemini-helium',
        mode: 'svg-vector',
        rasterNotice: 'Rastrové AI obrázky vyžadují placený klíč — generován bezpečný vektorový SVG.',
      });
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // PostgreSQL persistence for Omni sessions (auth required, strictly caller-owned)
  router.get('/omni/sessions', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    try {
      const rows = await db
        .select()
        .from(nexusOmniSessions)
        .where(eq(nexusOmniSessions.userId, req.nexusUser!.dbId))
        .orderBy(desc(nexusOmniSessions.updatedAt))
        .limit(50);
      res.json({ sessions: rows });
    } catch (err) {
      console.error('Omni list sessions failed:', err);
      res.status(500).json({ error: 'Nepodařilo se načíst Omni relace z PostgreSQL.' });
    }
  });

  router.post('/omni/sessions', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const parsed = sessionUpsertSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Neplatná data Omni relace.' });
      return;
    }

    try {
      const userId = req.nexusUser!.dbId;
      const sessionId = parsed.data.id || `omni_${crypto.randomBytes(6).toString('hex')}`;
      const existing = await db
        .select({ id: nexusOmniSessions.id })
        .from(nexusOmniSessions)
        .where(eq(nexusOmniSessions.userId, userId));
      const existsForUser = existing.some((row) => row.id === sessionId);

      if (!existsForUser && existing.length >= MAX_SESSIONS_PER_USER) {
        res.status(400).json({ error: `Dosáhli jste limitu ${MAX_SESSIONS_PER_USER} uložených relací.` });
        return;
      }

      if (existsForUser) {
        const [updated] = await db
          .update(nexusOmniSessions)
          .set({
            title: parsed.data.title,
            mode: parsed.data.mode,
            engine: parsed.data.engine,
            thinkingLevel: parsed.data.thinkingLevel,
            groundingEnabled: parsed.data.groundingEnabled,
            messages: parsed.data.messages,
            artifacts: parsed.data.artifacts,
            multimodalNotes: parsed.data.multimodalNotes,
            rubricScore: parsed.data.rubricScore,
            rubricDetail: parsed.data.rubricDetail,
            updatedAt: new Date(),
          })
          .where(and(eq(nexusOmniSessions.id, sessionId), eq(nexusOmniSessions.userId, userId)))
          .returning();
        res.json({ ok: true, session: updated });
        return;
      }

      const [inserted] = await db
        .insert(nexusOmniSessions)
        .values({
          id: sessionId,
          userId,
          title: parsed.data.title,
          mode: parsed.data.mode,
          engine: parsed.data.engine,
          thinkingLevel: parsed.data.thinkingLevel,
          groundingEnabled: parsed.data.groundingEnabled,
          messages: parsed.data.messages,
          artifacts: parsed.data.artifacts,
          multimodalNotes: parsed.data.multimodalNotes,
          rubricScore: parsed.data.rubricScore,
          rubricDetail: parsed.data.rubricDetail,
        })
        .returning();
      res.status(201).json({ ok: true, session: inserted });
    } catch (err) {
      console.error('Omni save session failed:', err);
      res.status(500).json({ error: 'Nepodařilo se uložit Omni relaci do PostgreSQL.' });
    }
  });

  router.delete('/omni/sessions/:id', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const sessionId = String(req.params.id || '').trim();
    if (!sessionId) {
      res.status(400).json({ error: 'Chybí ID relace.' });
      return;
    }
    try {
      const deleted = await db
        .delete(nexusOmniSessions)
        .where(and(eq(nexusOmniSessions.id, sessionId), eq(nexusOmniSessions.userId, req.nexusUser!.dbId)))
        .returning({ id: nexusOmniSessions.id });
      if (deleted.length === 0) {
        res.status(404).json({ error: 'Relace nenalezena.' });
        return;
      }
      res.json({ ok: true, id: sessionId });
    } catch (err) {
      console.error('Omni delete session failed:', err);
      res.status(500).json({ error: 'Nepodařilo se smazat Omni relaci.' });
    }
  });

  router.get('/omni/sessions/:id/export', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const sessionId = String(req.params.id || '').trim();
    const format = req.query.format === 'json' ? 'json' : 'md';
    try {
      const [row] = await db
        .select()
        .from(nexusOmniSessions)
        .where(and(eq(nexusOmniSessions.id, sessionId), eq(nexusOmniSessions.userId, req.nexusUser!.dbId)));
      if (!row) {
        res.status(404).json({ error: 'Relace nenalezena.' });
        return;
      }
      const filename = sanitizeExportFilename(row.title, format);
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      if (format === 'json') {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.send(JSON.stringify(row, null, 2));
        return;
      }
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.send(formatOmniSessionMarkdown(row));
    } catch (err) {
      console.error('Omni export failed:', err);
      res.status(500).json({ error: 'Nepodařilo se exportovat relaci.' });
    }
  });

  return router;
}
