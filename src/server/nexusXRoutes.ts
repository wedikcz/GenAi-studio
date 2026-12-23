import crypto from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { db } from '../db/index.ts';
import { nexusHybridMemory, nexusRunTraces, nexusVideoProjects } from '../db/schema.ts';
import {
  buildLocalHashEmbedding,
  generateMoviePy2Script,
  generateSrtSubtitles,
  hybridMemorySearch,
  scanAndRedactGuardrails,
  type MemoryItem,
  type VideoScene,
} from '../utils/nexusXEngine.ts';
import { requireNexusAuth, type NexusAuthedRequest } from './authRoutes.ts';

const sceneSchema = z.object({
  id: z.string().trim().min(1).max(60),
  label: z.string().trim().min(1).max(80),
  headline: z.string().trim().min(1).max(160),
  body: z.string().trim().max(400).default(''),
  narration: z.string().trim().max(500).default(''),
  durationSec: z.number().int().min(1).max(60).default(4),
  accent: z.string().trim().max(32).default('#38bdf8'),
  motion: z.enum(['zoom', 'slide', 'pulse', 'fade']).default('zoom'),
});

const videoUpsertSchema = z.object({
  id: z.string().trim().min(1).max(80).optional(),
  title: z.string().trim().min(2).max(120),
  aspectRatio: z.enum(['9:16', '16:9', '1:1']).default('9:16'),
  theme: z.enum(['obsidian', 'cobalt', 'emerald', 'editorial']).default('obsidian'),
  fps: z.number().int().min(15).max(60).default(30),
  scenes: z.array(sceneSchema).min(1).max(20),
});

const memoryCreateSchema = z.object({
  id: z.string().trim().min(1).max(80).optional(),
  title: z.string().trim().min(2).max(160),
  content: z.string().trim().min(2).max(8000),
  tags: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
  source: z.string().trim().max(40).default('manual'),
});

const traceCreateSchema = z.object({
  id: z.string().trim().min(1).max(80).optional(),
  runId: z.string().trim().min(1).max(80),
  workflowName: z.string().trim().min(1).max(120),
  prompt: z.string().trim().min(1).max(4000),
  totalMs: z.number().int().min(0).max(3_600_000).default(0),
  guardrailFlags: z.array(z.string().trim().max(80)).max(24).default([]),
  spans: z.array(z.record(z.string(), z.unknown())).max(60).default([]),
  followUps: z.array(z.string().trim().max(240)).max(12).default([]),
});

const guardrailsSchema = z.object({
  text: z.string().min(1).max(20_000),
});

export function createNexusXRouter(): Router {
  const router = Router();

  // Zero-key live PII redaction & prompt-injection scanner
  router.post('/nexusx/guardrails', (req: Request, res: Response) => {
    const parsed = guardrailsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Zadejte text ke kontrole (max. 20 000 znaků).' });
      return;
    }
    res.json(scanAndRedactGuardrails(parsed.data.text));
  });

  // --- Video Factory Projects (PostgreSQL, caller-owned) ---
  router.get('/nexusx/videos', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    try {
      const rows = await db
        .select()
        .from(nexusVideoProjects)
        .where(eq(nexusVideoProjects.userId, req.nexusUser!.dbId))
        .orderBy(desc(nexusVideoProjects.updatedAt))
        .limit(50);
      res.json({ videos: rows });
    } catch (err) {
      console.error('List video projects failed:', err);
      res.status(500).json({ error: 'Nepodařilo se načíst video projekty.' });
    }
  });

  router.post('/nexusx/videos', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const parsed = videoUpsertSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Neplatný video storyboard.' });
      return;
    }
    try {
      const userId = req.nexusUser!.dbId;
      const vidId = parsed.data.id || `vid_${crypto.randomBytes(6).toString('hex')}`;
      const scenes = parsed.data.scenes as VideoScene[];
      const durationSec = scenes.reduce((sum, s) => sum + s.durationSec, 0);
      const subtitlesSrt = generateSrtSubtitles(scenes);
      const moviepyScript = generateMoviePy2Script({
        title: parsed.data.title,
        aspectRatio: parsed.data.aspectRatio,
        theme: parsed.data.theme,
        fps: parsed.data.fps,
        scenes,
      });

      const existing = await db
        .select({ id: nexusVideoProjects.id })
        .from(nexusVideoProjects)
        .where(and(eq(nexusVideoProjects.id, vidId), eq(nexusVideoProjects.userId, userId)));

      const scenesJson = scenes as unknown as Array<Record<string, unknown>>;

      if (existing.length > 0) {
        const [updated] = await db
          .update(nexusVideoProjects)
          .set({
            title: parsed.data.title,
            aspectRatio: parsed.data.aspectRatio,
            theme: parsed.data.theme,
            fps: parsed.data.fps,
            durationSec,
            scenes: scenesJson,
            subtitlesSrt,
            moviepyScript,
            updatedAt: new Date(),
          })
          .where(and(eq(nexusVideoProjects.id, vidId), eq(nexusVideoProjects.userId, userId)))
          .returning();
        res.json({ ok: true, video: updated });
        return;
      }

      const [inserted] = await db
        .insert(nexusVideoProjects)
        .values({
          id: vidId,
          userId,
          title: parsed.data.title,
          aspectRatio: parsed.data.aspectRatio,
          theme: parsed.data.theme,
          fps: parsed.data.fps,
          durationSec,
          scenes: scenesJson,
          subtitlesSrt,
          moviepyScript,
        })
        .returning();
      res.status(201).json({ ok: true, video: inserted });
    } catch (err) {
      console.error('Save video project failed:', err);
      res.status(500).json({ error: 'Nepodařilo se uložit video projekt do PostgreSQL.' });
    }
  });

  router.delete('/nexusx/videos/:id', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const id = String(req.params.id || '').trim();
    try {
      const deleted = await db
        .delete(nexusVideoProjects)
        .where(and(eq(nexusVideoProjects.id, id), eq(nexusVideoProjects.userId, req.nexusUser!.dbId)))
        .returning({ id: nexusVideoProjects.id });
      if (deleted.length === 0) {
        res.status(404).json({ error: 'Video projekt nenalezen.' });
        return;
      }
      res.json({ ok: true, id });
    } catch (err) {
      console.error('Delete video project failed:', err);
      res.status(500).json({ error: 'Nepodařilo se smazat video projekt.' });
    }
  });

  // --- Hybrid BM25 + Cosine + Decay Memory ---
  router.get('/nexusx/memory', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    try {
      const rows = await db
        .select()
        .from(nexusHybridMemory)
        .where(eq(nexusHybridMemory.userId, req.nexusUser!.dbId))
        .orderBy(desc(nexusHybridMemory.createdAt))
        .limit(120);
      res.json({ items: rows });
    } catch (err) {
      console.error('List memory failed:', err);
      res.status(500).json({ error: 'Nepodařilo se načíst paměť.' });
    }
  });

  router.get('/nexusx/memory/search', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    try {
      const rows = await db
        .select()
        .from(nexusHybridMemory)
        .where(eq(nexusHybridMemory.userId, req.nexusUser!.dbId))
        .orderBy(desc(nexusHybridMemory.createdAt))
        .limit(200);
      const mapped: MemoryItem[] = rows.map((r) => ({
        id: r.id,
        title: r.title,
        content: r.content,
        tags: r.tags,
        embedding: r.embedding,
        source: r.source,
        createdAt: r.createdAt.toISOString(),
      }));
      const hits = q ? hybridMemorySearch(q, mapped) : mapped.slice(0, 20).map((item) => ({
        item,
        bm25Score: 0,
        cosineScore: 0,
        decayFactor: 1,
        finalScore: 1,
      }));
      res.json({ query: q, count: hits.length, hits: hits.slice(0, 20) });
    } catch (err) {
      console.error('Search memory failed:', err);
      res.status(500).json({ error: 'Vyhledávání v paměti selhalo.' });
    }
  });

  router.post('/nexusx/memory', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const parsed = memoryCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Neplatný záznam do paměti.' });
      return;
    }
    try {
      // Automatically redact PII/API keys before storing in PostgreSQL
      const titleGuard = scanAndRedactGuardrails(parsed.data.title);
      const contentGuard = scanAndRedactGuardrails(parsed.data.content);
      const id = parsed.data.id || `mem_${crypto.randomBytes(6).toString('hex')}`;
      const embedding = buildLocalHashEmbedding(`${titleGuard.cleanText} ${contentGuard.cleanText} ${parsed.data.tags.join(' ')}`);

      const [inserted] = await db
        .insert(nexusHybridMemory)
        .values({
          id,
          userId: req.nexusUser!.dbId,
          title: titleGuard.cleanText,
          content: contentGuard.cleanText,
          tags: parsed.data.tags,
          embedding,
          source: parsed.data.source,
        })
        .returning();

      res.status(201).json({
        ok: true,
        item: inserted,
        redactedCount: titleGuard.redactedCount + contentGuard.redactedCount,
        guardrailFlags: Array.from(new Set([...titleGuard.flags, ...contentGuard.flags])),
      });
    } catch (err) {
      console.error('Insert memory failed:', err);
      res.status(500).json({ error: 'Nepodařilo se uložit záznam do paměti.' });
    }
  });

  router.delete('/nexusx/memory/:id', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const id = String(req.params.id || '').trim();
    try {
      const deleted = await db
        .delete(nexusHybridMemory)
        .where(and(eq(nexusHybridMemory.id, id), eq(nexusHybridMemory.userId, req.nexusUser!.dbId)))
        .returning({ id: nexusHybridMemory.id });
      if (deleted.length === 0) {
        res.status(404).json({ error: 'Záznam paměti nenalezen.' });
        return;
      }
      res.json({ ok: true, id });
    } catch (err) {
      console.error('Delete memory failed:', err);
      res.status(500).json({ error: 'Nepodařilo se smazat záznam paměti.' });
    }
  });

  // --- Run Tracer (spans, latency ms, guardrail flags, 6 follow-ups) ---
  router.get('/nexusx/traces', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    try {
      const rows = await db
        .select()
        .from(nexusRunTraces)
        .where(eq(nexusRunTraces.userId, req.nexusUser!.dbId))
        .orderBy(desc(nexusRunTraces.createdAt))
        .limit(50);
      res.json({ traces: rows });
    } catch (err) {
      console.error('List traces failed:', err);
      res.status(500).json({ error: 'Nepodařilo se načíst trace běhů.' });
    }
  });

  router.post('/nexusx/traces', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const parsed = traceCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Neplatný trace běhu.' });
      return;
    }
    try {
      const id = parsed.data.id || `tr_${crypto.randomBytes(6).toString('hex')}`;
      const promptGuard = scanAndRedactGuardrails(parsed.data.prompt);
      const flags = Array.from(new Set([...parsed.data.guardrailFlags, ...promptGuard.flags]));
      const [inserted] = await db
        .insert(nexusRunTraces)
        .values({
          id,
          userId: req.nexusUser!.dbId,
          runId: parsed.data.runId,
          workflowName: parsed.data.workflowName,
          prompt: promptGuard.cleanText,
          totalMs: parsed.data.totalMs,
          guardrailFlags: flags,
          spans: parsed.data.spans,
          followUps: parsed.data.followUps,
        })
        .returning();
      res.status(201).json({ ok: true, trace: inserted });
    } catch (err) {
      console.error('Insert trace failed:', err);
      res.status(500).json({ error: 'Nepodařilo se uložit trace běhu.' });
    }
  });

  router.delete('/nexusx/traces/:id', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const id = String(req.params.id || '').trim();
    try {
      const deleted = await db
        .delete(nexusRunTraces)
        .where(and(eq(nexusRunTraces.id, id), eq(nexusRunTraces.userId, req.nexusUser!.dbId)))
        .returning({ id: nexusRunTraces.id });
      if (deleted.length === 0) {
        res.status(404).json({ error: 'Trace nenalezen.' });
        return;
      }
      res.json({ ok: true, id });
    } catch (err) {
      console.error('Delete trace failed:', err);
      res.status(500).json({ error: 'Nepodařilo se smazat trace.' });
    }
  });

  return router;
}
