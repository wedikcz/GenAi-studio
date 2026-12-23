import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { desc, eq } from 'drizzle-orm';
import { Router, type Response } from 'express';
import { z } from 'zod';
import { db } from '../db/index.ts';
import { nexusAgentRuns, nexusAuditLogs, nexusProviderConfigs } from '../db/schema.ts';
import { BUILTIN_MCP_TOOLS } from '../utils/workbench.ts';
import { requireNexusAuth, type NexusAuthedRequest } from './authRoutes.ts';
import { isPrivateOrReservedIp, validateSafePublicUrl } from './cryptoAuth.ts';
import { broadcastToUser } from './wsServer.ts';

const TOOL_SCOPE_MAP: Record<string, string> = {
  osint_dns_and_email_auth: 'osint:run',
  osint_rdap_lookup: 'osint:run',
  osint_crtsh_subdomains: 'osint:run',
  osint_shodan_internetdb: 'osint:run',
  osint_wayback_snapshots: 'osint:run',
  osint_http_and_tls_audit: 'osint:run',
  osint_cve_lookup: 'osint:run',
  osint_asn_bgp_lookup: 'osint:run',
  osint_security_headers_grade: 'osint:run',
  osint_robots_and_security_txt: 'osint:run',
  osint_ip_reverse_ptr: 'osint:run',
  osint_urlhaus_passive_check: 'osint:run',
  osint_domain_risk_correlate: 'osint:run',
  memory_store: 'chat:write',
  memory_search: 'chat:read',
  artifact_put: 'chat:write',
  artifact_get: 'chat:read',
  artifact_list: 'chat:read',
  web3_get_balance_and_gas: 'web3:read',
  web3_simulate_eth_call: 'web3:read',
  web3_sign_and_send_policy_checked: 'web3:sign',
};

const mcpCallSchema = z.object({
  tool: z.string().trim().min(1).max(80),
  args: z.record(z.string(), z.unknown()).optional(),
});

const brainConfigSchema = z.object({
  brainMode: z.enum(['local_only', 'hybrid_cascade', 'task_router', 'free_tier_first']),
  ollamaUrl: z.string().trim().max(240),
  customEndpointUrl: z.string().trim().max(240),
  defaultModel: z.string().trim().min(1).max(120),
});

const probeSchema = z.object({
  baseUrl: z.string().trim().url().max(240),
});

const agentRunSchema = z.object({
  prompt: z.string().trim().min(1).max(4000),
  provider: z.enum(['ollama', 'vllm', 'llamacpp', 'localai', 'free_tier']).default('free_tier'),
  model: z.string().trim().min(1).max(120).default('qwen3.5:latest'),
  endpointUrl: z.string().trim().max(240).optional(),
});

function writeSse(res: Response, event: string, data: Record<string, unknown>): void {
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

function normalizeDomainArg(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return s.replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
}

function isValidDomainName(domain: string): boolean {
  return /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(domain);
}

async function readBoundedText(resp: globalThis.Response, maxBytes: number): Promise<string> {
  if (!resp.body) return '';
  const reader = resp.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { value, done } = await reader.read();
      if (done || !value) break;
      const remaining = maxBytes - total;
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));
        total += remaining;
        await reader.cancel();
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder().decode(merged);
}

export function createNexusRouter(): Router {
  const router = Router();

  // Protected: list real MCP tools + caller RBAC allow/deny preview
  router.get('/mcp/tools', requireNexusAuth, (req: NexusAuthedRequest, res: Response) => {
    const scopes = new Set(req.nexusUser!.scopes);
    const tools = BUILTIN_MCP_TOOLS.map((t) => {
      const requiredScope = TOOL_SCOPE_MAP[t.name] || 'mcp:read';
      return {
        name: t.name,
        service: t.service,
        category: t.category,
        requiredScope,
        allowed: scopes.has(requiredScope),
        liveExecutable: [
          'osint_dns_and_email_auth',
          'osint_ip_reverse_ptr',
          'osint_http_and_tls_audit',
          'osint_security_headers_grade',
          'osint_robots_and_security_txt',
        ].includes(t.name),
      };
    });
    res.json({ tools, callerScopes: req.nexusUser!.scopes });
  });

  // Protected: execute passive MCP tool with strict per-tool RBAC + SSRF guard
  router.post('/mcp/call', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const parsed = mcpCallSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Neplatný požadavek MCP nástroje.' });
      return;
    }

    const { tool, args = {} } = parsed.data;
    const requiredScope = TOOL_SCOPE_MAP[tool];
    if (!requiredScope) {
      res.status(404).json({ error: `Neznámý MCP nástroj "${tool}".` });
      return;
    }
    if (!req.nexusUser!.scopes.includes(requiredScope)) {
      await db.insert(nexusAuditLogs).values({
        userId: req.nexusUser!.dbId,
        action: 'mcp_call_denied',
        resource: tool,
        outcome: 'deny',
        detail: { requiredScope },
        ipAddress: (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().slice(0, 64),
      });
      res.status(403).json({
        error: `RBAC 403: nástroj "${tool}" vyžaduje scope "${requiredScope}".`,
        requiredScope,
      });
      return;
    }

    try {
      let result: Record<string, unknown>;

      if (tool === 'osint_dns_and_email_auth') {
        const domain = normalizeDomainArg(args.domain);
        if (!isValidDomainName(domain)) {
          res.status(400).json({ error: 'Zadejte platnou veřejnou doménu (např. example.org).' });
          return;
        }
        const [aRecords, mxRecords, txtRecords] = await Promise.all([
          dns.resolve4(domain).catch(() => []),
          dns.resolveMx(domain).catch(() => []),
          dns.resolveTxt(domain).catch(() => []),
        ]);
        result = {
          domain,
          a: aRecords.filter((ip) => !isPrivateOrReservedIp(ip)),
          mx: mxRecords.map((m) => ({ exchange: m.exchange, priority: m.priority })),
          txtCount: txtRecords.length,
          txtSample: txtRecords.slice(0, 3).map((arr) => arr.join('')),
        };
      } else if (tool === 'osint_ip_reverse_ptr') {
        const ip = typeof args.ip === 'string' ? args.ip.trim() : '';
        if (!net.isIP(ip) || isPrivateOrReservedIp(ip)) {
          res.status(400).json({ error: 'SSRF ochrana: povolena je pouze veřejná IPv4/IPv6 adresa.' });
          return;
        }
        const hostnames = await dns.reverse(ip).catch(() => []);
        result = { ip, ptr: hostnames };
      } else if (tool === 'osint_http_and_tls_audit' || tool === 'osint_security_headers_grade') {
        const domain = normalizeDomainArg(args.domain || args.url);
        if (!isValidDomainName(domain)) {
          res.status(400).json({ error: 'Zadejte platnou veřejnou doménu (např. example.org).' });
          return;
        }
        const check = await validateSafePublicUrl(`https://${domain}/`);
        if (!check.ok || !check.url) {
          res.status(403).json({ error: check.reason || 'URL blokována SSRF ochranou.' });
          return;
        }
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        try {
          const resp = await fetch(check.url.toString(), {
            method: 'HEAD',
            redirect: 'manual',
            signal: controller.signal,
          });
          const keyHeaders = [
            'strict-transport-security',
            'content-security-policy',
            'x-frame-options',
            'x-content-type-options',
            'referrer-policy',
            'permissions-policy',
          ];
          const found: Record<string, string | null> = {};
          let score = 0;
          for (const h of keyHeaders) {
            const val = resp.headers.get(h);
            found[h] = val;
            if (val) score++;
          }
          const grade = score >= 5 ? 'A' : score >= 4 ? 'B' : score >= 2 ? 'C' : 'D';
          result = { domain, status: resp.status, grade, presentCount: score, totalChecked: keyHeaders.length, headers: found };
        } finally {
          clearTimeout(timer);
        }
      } else if (tool === 'osint_robots_and_security_txt') {
        const domain = normalizeDomainArg(args.domain);
        if (!isValidDomainName(domain)) {
          res.status(400).json({ error: 'Zadejte platnou veřejnou doménu.' });
          return;
        }
        const check = await validateSafePublicUrl(`https://${domain}/robots.txt`);
        if (!check.ok || !check.url) {
          res.status(403).json({ error: check.reason || 'URL blokována SSRF ochranou.' });
          return;
        }
        const safeOrigin = check.url.origin;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        try {
          const [robotsResp, secResp] = await Promise.all([
            fetch(`${safeOrigin}/robots.txt`, { redirect: 'manual', signal: controller.signal }).catch(() => null),
            fetch(`${safeOrigin}/.well-known/security.txt`, { redirect: 'manual', signal: controller.signal }).catch(() => null),
          ]);
          result = {
            domain,
            robotsStatus: robotsResp?.status ?? null,
            robotsPreview: robotsResp?.ok ? (await readBoundedText(robotsResp, 16_384)).slice(0, 400) : '',
            securityTxtStatus: secResp?.status ?? null,
          };
        } finally {
          clearTimeout(timer);
        }
      } else {
        result = {
          tool,
          status: 'requires_docker_mcp_service',
          message: `RBAC scope "${requiredScope}" ověřen na serveru. Nástroj "${tool}" vyžaduje běžící interní službu ze stažitelného Docker stacku (mcp-osint / mcp-memory / web3-broker / mcp-runner).`,
        };
      }

      await db.insert(nexusAuditLogs).values({
        userId: req.nexusUser!.dbId,
        action: 'mcp_call_ok',
        resource: tool,
        outcome: 'allow',
        detail: { args },
        ipAddress: (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().slice(0, 64),
      });

      res.json({ ok: true, tool, result });
    } catch (err) {
      console.error('MCP call failed:', err);
      res.status(502).json({ error: 'Vykonání MCP nástroje se nezdařilo (síťová chyba nebo timeout).' });
    }
  });

  // Protected: per-user Brain/provider configuration persisted in PostgreSQL
  router.get('/brain/config', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    try {
      const rows = await db
        .select()
        .from(nexusProviderConfigs)
        .where(eq(nexusProviderConfigs.userId, req.nexusUser!.dbId))
        .limit(1);
      if (rows.length === 0) {
        res.json({
          config: {
            brainMode: 'hybrid_cascade',
            ollamaUrl: 'http://localhost:11434/v1',
            customEndpointUrl: '',
            defaultModel: 'qwen3.5:latest',
          },
        });
        return;
      }
      res.json({ config: rows[0] });
    } catch (err) {
      console.error('Brain config read failed:', err);
      res.status(500).json({ error: 'Nepodařilo se načíst konfiguraci providera.' });
    }
  });

  router.put('/brain/config', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const parsed = brainConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Neplatná konfigurace providera.' });
      return;
    }
    try {
      const [saved] = await db
        .insert(nexusProviderConfigs)
        .values({
          userId: req.nexusUser!.dbId,
          ...parsed.data,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: nexusProviderConfigs.userId,
          set: { ...parsed.data, updatedAt: new Date() },
        })
        .returning();
      res.json({ ok: true, config: saved });
    } catch (err) {
      console.error('Brain config save failed:', err);
      res.status(500).json({ error: 'Nepodařilo se uložit konfiguraci providera.' });
    }
  });

  // Protected: SSRF-safe server-side probe of a public OpenAI-compatible zero-key endpoint
  router.post('/providers/probe', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const parsed = probeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Zadejte platnou URL adresu endpointu.' });
      return;
    }
    const clean = parsed.data.baseUrl.replace(/\/+$/, '');
    const check = await validateSafePublicUrl(`${clean}/models`);
    if (!check.ok || !check.url) {
      res.status(403).json({
        error: `${check.reason} (Pro lokální Ollamu na vašem PC použijte přímé připojení z prohlížeče v záložce Architekt AI.)`,
      });
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const resp = await fetch(check.url.toString(), { signal: controller.signal });
      if (!resp.ok) {
        res.status(502).json({ error: `Endpoint vrátil HTTP ${resp.status}.` });
        return;
      }
      const data = (await resp.json()) as { data?: Array<{ id?: string }> };
      const models = Array.isArray(data?.data) ? data.data.map((m) => String(m.id || '')).filter(Boolean) : [];
      res.json({ ok: true, models });
    } catch {
      res.status(502).json({ error: 'Nepodařilo se spojit se vzdáleným endpointem.' });
    } finally {
      clearTimeout(timer);
    }
  });

  // Protected: list caller's persisted agent execution runs from PostgreSQL
  router.get('/agents/runs', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    try {
      const runs = await db
        .select()
        .from(nexusAgentRuns)
        .where(eq(nexusAgentRuns.userId, req.nexusUser!.dbId))
        .orderBy(desc(nexusAgentRuns.createdAt))
        .limit(20);
      res.json({ runs });
    } catch (err) {
      console.error('Agent runs fetch failed:', err);
      res.status(500).json({ error: 'Nepodařilo se načíst historii spuštění agenta.' });
    }
  });

  // Protected: real SSE streaming agent execution endpoint persisted in PostgreSQL
  router.post('/agents/run/stream', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const parsed = agentRunSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Zadejte platný dotaz (prompt).' });
      return;
    }

    const { prompt, provider, model, endpointUrl } = parsed.data;
    const runId = `run_${crypto.randomUUID()}`;

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    try {
      await db.insert(nexusAgentRuns).values({
        id: runId,
        userId: req.nexusUser!.dbId,
        provider,
        model,
        prompt,
        status: 'running',
      });

      writeSse(res, 'run:started', { runId, provider, model });
      broadcastToUser(req.nexusUser!.dbId, 'agent:run_started', { runId, provider, model });

      // Attempt real upstream streaming only if a safe public zero-key endpoint URL is provided
      const targetUrl = endpointUrl?.trim().replace(/\/+$/, '') || '';
      if (targetUrl) {
        const check = await validateSafePublicUrl(`${targetUrl}/chat/completions`);
        if (!check.ok || !check.url) {
          const msg = `Zero-key fallback: ${check.reason} Pro lokální Ollamu (http://localhost:11434/v1) nebo WebGPU model použijte záložku Architekt AI přímo v prohlížeči.`;
          writeSse(res, 'fallback_notice', { runId, message: msg });
          await db
            .update(nexusAgentRuns)
            .set({ status: 'fallback', output: msg, completedAt: new Date() })
            .where(eq(nexusAgentRuns.id, runId));
          writeSse(res, 'run:completed', { runId, status: 'fallback' });
          broadcastToUser(req.nexusUser!.dbId, 'agent:run_completed', { runId, status: 'fallback' });
          res.end();
          return;
        }

        const upstreamController = new AbortController();
        const upstreamTimer = setTimeout(() => upstreamController.abort(), 30_000);
        let upstream: globalThis.Response;
        try {
          upstream = await fetch(check.url.toString(), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer no-key-local' },
            body: JSON.stringify({
              model,
              messages: [
                { role: 'system', content: 'Jsi PAVELAI NEXUS V10 agent. Odpovídej stručně a přesně v češtině.' },
                { role: 'user', content: prompt },
              ],
              stream: true,
            }),
            signal: upstreamController.signal,
          });
        } finally {
          clearTimeout(upstreamTimer);
        }

        if (!upstream.ok || !upstream.body) {
          const msg = `Zero-key fallback: vzdálený endpoint vrátil HTTP ${upstream.status}. Zkontrolujte běžící Cloudflare tunel nebo spusťte model lokálně přes WebGPU.`;
          writeSse(res, 'fallback_notice', { runId, message: msg });
          await db
            .update(nexusAgentRuns)
            .set({ status: 'fallback', output: msg, completedAt: new Date() })
            .where(eq(nexusAgentRuns.id, runId));
          writeSse(res, 'run:completed', { runId, status: 'fallback' });
          res.end();
          return;
        }

        const reader = upstream.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let outputAcc = '';
        let reasoningAcc = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('data:')) continue;
            const raw = trimmed.slice(5).trim();
            if (raw === '[DONE]') continue;
            try {
              const json = JSON.parse(raw) as {
                choices?: Array<{ delta?: { content?: string; reasoning_content?: string } }>;
              };
              const delta = json.choices?.[0]?.delta;
              if (delta?.reasoning_content) {
                reasoningAcc += delta.reasoning_content;
                writeSse(res, 'thought', { runId, text: delta.reasoning_content });
              }
              if (delta?.content) {
                outputAcc += delta.content;
                writeSse(res, 'token', { runId, text: delta.content });
              }
            } catch {
              // Skip partial SSE chunk
            }
          }
        }

        await db
          .update(nexusAgentRuns)
          .set({
            status: 'completed',
            output: outputAcc,
            reasoning: reasoningAcc,
            completedAt: new Date(),
          })
          .where(eq(nexusAgentRuns.id, runId));
        writeSse(res, 'run:completed', { runId, status: 'completed', outputLength: outputAcc.length });
        broadcastToUser(req.nexusUser!.dbId, 'agent:run_completed', { runId, status: 'completed' });
        res.end();
        return;
      }

      // Honest zero-key fallback notice (no fake LLM generation!)
      const notice =
        'Zero-key fallback: k backendu nebyl připojen žádný veřejný Ollama/vLLM/Kaggle tunel. Spuštění bylo reálně uloženo do PostgreSQL (nexus_agent_runs) a doručeno přes SSE + WebSocket. Pro skutečnou inferenci zadejte veřejnou URL bezklíčového tunelu (https://xxxx.trycloudflare.com/v1) nebo použijte WebGPU WebLLM přímo v prohlížeči.';
      writeSse(res, 'thought', { runId, text: 'Kontroluji dostupnost bezklíčového endpointu a zapisuji run do PostgreSQL…' });
      writeSse(res, 'fallback_notice', { runId, message: notice });
      await db
        .update(nexusAgentRuns)
        .set({
          status: 'fallback',
          output: notice,
          reasoning: 'Backend nemá připojený externí GPU endpoint; žádné falešné LLM tokeny nebyly vygenerovány.',
          completedAt: new Date(),
        })
        .where(eq(nexusAgentRuns.id, runId));
      writeSse(res, 'run:completed', { runId, status: 'fallback' });
      broadcastToUser(req.nexusUser!.dbId, 'agent:run_completed', { runId, status: 'fallback' });
      res.end();
    } catch (err) {
      console.error('SSE agent run failed:', err);
      writeSse(res, 'error', { runId, message: 'Chyba při provádění agenta.' });
      res.end();
    }
  });

  return router;
}
