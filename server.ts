import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { ALL_PROJECT_FILES, PROJECT_ROOT_NAME } from './src/data/projectManifest.ts';
import { assertSafeArchivePath, buildZipBuffer } from './src/utils/archive.ts';
import { createAdminRouter } from './src/server/adminRoutes.ts';
import { createAuthRouter } from './src/server/authRoutes.ts';
import { createNexusRouter } from './src/server/nexusRoutes.ts';
import { createNexusXRouter } from './src/server/nexusXRoutes.ts';
import { createOmniRouter } from './src/server/omniRoutes.ts';
import { createRateLimiter } from './src/server/rateLimiter.ts';
import { createStudioRouter } from './src/server/studioRoutes.ts';
import { createWorkspaceRouter } from './src/server/workspaceRoutes.ts';
import { attachNexusWebSocketServer } from './src/server/wsServer.ts';
import { isDatabaseConfigured } from './src/db/index.ts';
import { getJwksDocument } from './src/server/jwtService.ts';
import { validateSafePublicUrl } from './src/server/cryptoAuth.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function buildRepoContextSummary(): string {
  const fileList = ALL_PROJECT_FILES.map((f) => `- ${f.path} (${f.category}): ${f.description}`).join('\n');
  return `Jsi Principal AI Architect a Security Architect projektu PAVELAI NEXUS V10 / Autonomous Ship v10 (Zero-Commercial-Keys Edition).
Odpovídej v češtině, přesně, prakticky a bez zbytečné vaty. Vycházej z těchto reálných ${ALL_PROJECT_FILES.length} souborů projektu:
${fileList}

Architektonické zásady projektu:
- Caddy (:80/:443) je jediný veřejný vstup, podává WebLLM Edge UI a proxyuje /api/v10/*.
- Agent Core v10 používá Argon2id/scrypt + RS256 JWT + JWKS + rotaci refresh tokenů s detekcí zneužití + Session Auth + Scoped Tokeny + HMAC-SHA256 Webhooky.
- BiFrost v2.9.1 a AgentGateway v1.8.0 (bezstavový MCP 2026-07-28 + CEL per-tool autorizace) jsou odděleny na interních sítích.
- mcp-osint má 13 pasivních bezklíčových nástrojů s SSRF ochranou; mcp-memory využívá pgvectorscale StreamingDiskANN + bge-m3 + SeaweedFS S3; web3-broker odděluje podpis přes Docker secret a vlastní denní ledger volume; mcp-runner běží jako read_only UID 10001 s RLIMIT_AS 1 GiB.
- Self-Reprogramming v E2B Embed microVM je fail-closed bez E2B_API_URL / E2B_API_KEY.`;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    next();
  });
  // Larger JSON body limit strictly on multimodal Omni stream route
  const omniRateLimit = createRateLimiter({ name: 'omni', limit: 30, windowMs: 60_000 });
  app.use('/api/v10/omni/stream', express.json({ limit: '10mb' }), omniRateLimit);
  app.use('/api/v10/omni/visual', omniRateLimit);
  app.use('/api/v10/omni/score', omniRateLimit);
  app.use(express.json({ limit: '4mb' }));

  const authRateLimit = createRateLimiter({ name: 'auth', limit: 40, windowMs: 60_000 });
  const archiveRateLimit = createRateLimiter({ name: 'archive', limit: 30, windowMs: 60_000 });
  const thinkRateLimit = createRateLimiter({ name: 'think', limit: 20, windowMs: 60_000 });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', files: ALL_PROJECT_FILES.length, backend: isDatabaseConfigured ? 'v10-postgres' : 'mock-in-memory' });
  });

  // Real-time defensive SSE diagnostic stream (read-only metadata, never leaks secrets)
  const diagRateLimit = createRateLimiter({ name: 'diag', limit: 20, windowMs: 60_000 });
  app.get('/api/v10/diagnostics/sse', diagRateLimit, async (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    let closed = false;
    req.on('close', () => {
      closed = true;
    });

    const emit = (event: string, payload: Record<string, unknown>) => {
      if (closed) return;
      res.write(`event: ${event}\n`);
      res.write(`data: ${JSON.stringify({ ...payload, ts: new Date().toISOString() })}\n\n`);
    };

    try {
      emit('system', {
        status: 'ok',
        filesCount: ALL_PROJECT_FILES.length,
        databaseMode: isDatabaseConfigured ? 'postgresql' : 'mock-in-memory',
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
      });

      emit('security', {
        xPoweredByHidden: true,
        nosniff: true,
        referrerPolicy: 'no-referrer',
        rateLimitersActive: ['auth', 'archive', 'think', 'omni', 'diag'],
        passiveOsintOnly: true,
      });

      const jwks = await getJwksDocument();
      emit('jwks', {
        algorithm: 'RS256',
        activeKeyCount: jwks.keys.length,
        privateKeysExposed: false,
      });

      emit('done', { ok: true, message: 'Diagnostický SSE stream dokončen.' });
    } catch {
      emit('done', { ok: false, message: 'Diagnostická sonda dokončena s částečným výsledkem.' });
    } finally {
      if (!closed) res.end();
    }
  });

  // Passive SSRF-safe HTTP header & TLS posture probe (no body download, blocks private/loopback/metadata IPs)
  app.post('/api/v10/diagnostics/passive-probe', diagRateLimit, async (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl || rawUrl.length > 512) {
      res.status(400).json({ error: 'Zadejte platnou veřejnou HTTP/HTTPS URL (max. 512 znaků).' });
      return;
    }

    const check = await validateSafePublicUrl(rawUrl);
    if (!check.ok || !check.url) {
      res.status(400).json({ error: check.reason || 'URL byla zablokována SSRF ochranou.' });
      return;
    }

    const targetUrl = check.url;
    const isHttps = targetUrl.protocol === 'https:';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const startedAt = Date.now();

    try {
      let upstream: globalThis.Response;
      try {
        upstream = await fetch(targetUrl.toString(), {
          method: 'HEAD',
          redirect: 'manual',
          signal: controller.signal,
          headers: { 'User-Agent': 'AutonomousShip-PassiveAudit/1.0' },
        });
      } catch {
        upstream = await fetch(targetUrl.toString(), {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: { 'User-Agent': 'AutonomousShip-PassiveAudit/1.0' },
        });
      }

      const latencyMs = Date.now() - startedAt;
      // Immediately cancel any response body so we only inspect headers passively
      if (upstream.body) {
        try {
          await upstream.body.cancel();
        } catch {
          // ignore
        }
      }

      const safeHeaderNames = [
        'content-security-policy',
        'strict-transport-security',
        'x-content-type-options',
        'x-frame-options',
        'referrer-policy',
        'permissions-policy',
        'cross-origin-opener-policy',
        'cross-origin-resource-policy',
        'server',
        'location',
      ];
      const headers: Record<string, string> = {};
      for (const name of safeHeaderNames) {
        const val = upstream.headers.get(name);
        if (val) headers[name] = val.slice(0, 500);
      }

      const rawHeadersText = Object.entries(headers)
        .filter(([k]) => k !== 'server' && k !== 'location')
        .map(([k, v]) => `${k}: ${v}`)
        .join('\n');

      res.json({
        ok: true,
        url: targetUrl.toString(),
        hostname: targetUrl.hostname,
        tls: isHttps,
        status: upstream.status,
        redirected: upstream.status >= 300 && upstream.status < 400,
        latencyMs,
        headers,
        rawHeadersText,
        checkedAt: new Date().toISOString(),
      });
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'AbortError'
          ? 'Požadavek vypršel (limit 5 s).'
          : 'Pasivní kontrola selhala: cílový server neodpověděl.';
      res.status(502).json({ error: msg });
    } finally {
      clearTimeout(timer);
    }
  });

  // Mount live PAVELAI NEXUS V10 API backed by Cloud SQL PostgreSQL
  app.use('/api/v10/auth', authRateLimit);
  app.use('/api/v10', createAuthRouter());
  app.use('/api/v10', createAdminRouter());
  app.use('/api/v10', createWorkspaceRouter());
  app.use('/api/v10', createStudioRouter());
  app.use('/api/v10', createOmniRouter());
  app.use('/api/v10', createNexusXRouter());
  app.use('/api/v10', createNexusRouter());

  app.get('/api/archive.zip', archiveRateLimit, async (_req: Request, res: Response) => {
    try {
      const zipBytes = await buildZipBuffer(ALL_PROJECT_FILES);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${PROJECT_ROOT_NAME}.zip"`);
      res.setHeader('Cache-Control', 'no-store');
      res.send(Buffer.from(zipBytes));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Neznámá chyba při tvorbě ZIP archivu.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/archive.zip', archiveRateLimit, async (req: Request, res: Response) => {
    try {
      const rawOverrides = req.body?.overrides;
      const overrides: Record<string, string> = {};
      if (rawOverrides && typeof rawOverrides === 'object' && !Array.isArray(rawOverrides)) {
        for (const [key, val] of Object.entries(rawOverrides)) {
          if (typeof val === 'string') {
            overrides[assertSafeArchivePath(key)] = val;
          }
        }
      }
      const rawExtras = req.body?.extraFiles;
      const extraFiles: Array<{ path: string; content: string; executable?: boolean }> = [];
      if (Array.isArray(rawExtras)) {
        if (rawExtras.length > 50) {
          res.status(400).json({ error: 'Příliš mnoho dodatečných souborů (maximum 50).' });
          return;
        }
        for (const item of rawExtras) {
          if (item && typeof item.path === 'string' && typeof item.content === 'string') {
            extraFiles.push({
              path: assertSafeArchivePath(item.path),
              content: item.content,
              executable: Boolean(item.executable),
            });
          }
        }
      }
      const zipBytes = await buildZipBuffer(ALL_PROJECT_FILES, overrides, extraFiles);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${PROJECT_ROOT_NAME}.zip"`);
      res.setHeader('Cache-Control', 'no-store');
      res.send(Buffer.from(zipBytes));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Neznámá chyba při tvorbě ZIP archivu.';
      const isBadPath = /cestě|cesta|ZIP archivu|Zip Slip|lomítko|Prázdná/i.test(message);
      res.status(isBadPath ? 400 : 500).json({ error: message });
    }
  });

  // Server-side deep thinking route using free-tier-accessible gemini-helium with thinking_level: "high"
  // Supports multi-turn history and multi-file context comparison (no max_output_tokens set).
  app.post('/api/think', thinkRateLimit, async (req: Request, res: Response) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const focusedPath = typeof req.body?.focusedPath === 'string' ? req.body.focusedPath.trim() : '';

    if (!prompt) {
      res.status(400).json({ error: 'Zadej dotaz nebo architektonický problém k analýze.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Asistent vyžaduje nakonfigurovaný klíč v panelu Settings > Secrets. Stahování ZIP archivu, editor souborů, diff, validátor, simulátor CEL i generátor konfigurace .env fungují plně lokálně bez klíče.',
      });
      return;
    }

    // Build multi-file context block (supports legacy single focusedPath or contexts array)
    const contextSnippets: string[] = [];
    const rawContexts = Array.isArray(req.body?.contexts) ? req.body.contexts : [];
    for (const ctx of rawContexts.slice(0, 6)) {
      if (ctx && typeof ctx.path === 'string' && typeof ctx.content === 'string') {
        contextSnippets.push(
          `Soubor: ${ctx.path}\n\`\`\`\n${ctx.content.slice(0, 10000)}\n\`\`\``
        );
      }
    }

    if (contextSnippets.length === 0 && focusedPath) {
      const match = ALL_PROJECT_FILES.find((f) => f.path === focusedPath);
      if (match) {
        const overrideText = typeof req.body?.focusedContent === 'string' ? req.body.focusedContent : match.content;
        contextSnippets.push(
          `Aktuálně otevřený soubor: ${match.path}\n\`\`\`\n${overrideText.slice(0, 12000)}\n\`\`\``
        );
      }
    }

    // Build multi-turn conversation transcript from prior turns
    const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
    const historyLines: string[] = [];
    for (const turn of rawHistory.slice(-8)) {
      if (!turn || typeof turn.role !== 'string' || typeof turn.text !== 'string') continue;
      const roleLabel = turn.role === 'user' ? 'Uživatel' : 'Architekt';
      historyLines.push(`[${roleLabel}]: ${turn.text.slice(0, 4000)}`);
    }

    const parts: string[] = [];
    if (historyLines.length > 0) {
      parts.push(`Předchozí konverzace:\n${historyLines.join('\n\n')}`);
    }
    if (contextSnippets.length > 0) {
      parts.push(`Přiložené soubory projektu (pro analýzu a porovnání):\n${contextSnippets.join('\n\n')}`);
    }
    parts.push(`Aktuální dotaz uživatele:\n${prompt}\n\nPokud navrhuješ konkrétní změnu souboru, vlož do hlavičky fenced code blocku přesnou cestu k souboru (např. \`\`\`yaml docker-compose.yml).`);

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: parts.join('\n\n---\n\n'),
        system_instruction: buildRepoContextSummary(),
        generation_config: {
          thinking_level: 'high',
        },
        store: false,
      });

      const thoughts: string[] = [];
      for (const step of interaction.steps ?? []) {
        if (step.type === 'thought' && Array.isArray(step.summary)) {
          const text = step.summary
            .map((block) => (block.type === 'text' ? block.text : ''))
            .join('');
          if (text.trim()) thoughts.push(text.trim());
        }
      }

      res.json({
        answer: interaction.output_text ?? '',
        thoughts,
        model: 'gemini-helium',
        thinkingLevel: 'high',
      });
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      let userMessage = errMsg;
      let statusCode = 500;
      if (errMsg.includes('API_KEY_INVALID') || errMsg.includes('PERMISSION_DENIED') || errMsg.includes('403')) {
        statusCode = 403;
        userMessage = 'API klíč není platný nebo nemá potřebná oprávnění. Zkontroluj nastavení v panelu Settings > Secrets.';
      } else if (errMsg.includes('RESOURCE_EXHAUSTED') || errMsg.includes('429')) {
        statusCode = 429;
        userMessage = 'Byla překročena kvóta požadavků. Zkus to prosím za chvíli znovu.';
      }
      res.status(statusCode).json({ error: userMessage });
    }
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get(/.*/, (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found. Run npm run build.');
      }
    });
  }

  const httpServer = http.createServer(app);
  attachNexusWebSocketServer(httpServer);

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`PAVELAI NEXUS V10 workbench running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
