import crypto from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { Router, type Response } from 'express';
import { z } from 'zod';
import { db } from '../db/index.ts';
import { nexusStudioAgents, nexusStudioEvolutions, nexusStudioRuns, nexusStudioWorkflows } from '../db/schema.ts';
import { requireNexusAuth, type NexusAuthedRequest } from './authRoutes.ts';

const ALLOWED_SKILLS = [
  'osint_live',
  'file_patch',
  'plugin_forge',
  'runner_card',
  'all_visions',
  'self_reprogram',
  'module_assembler',
  'auto_regenerate',
] as const;

const agentSchema = z.object({
  id: z.string().trim().min(1).max(80).optional(),
  name: z.string().trim().min(2).max(80),
  role: z.string().trim().min(2).max(60),
  description: z.string().trim().max(300).default(''),
  systemPrompt: z.string().trim().min(4).max(4000),
  skills: z.array(z.enum(ALLOWED_SKILLS)).max(8).default([]),
  rlIterations: z.number().int().min(1).max(3).default(2),
  modelPreference: z.string().trim().max(80).default('auto'),
});

const workflowNodeSchema = z.object({
  id: z.string().trim().min(1).max(80),
  agentId: z.string().trim().min(1).max(80),
  label: z.string().trim().min(1).max(80),
  role: z.string().trim().max(60).default('specialist'),
  skills: z.array(z.enum(ALLOWED_SKILLS)).max(8).default([]),
  x: z.number().min(0).max(2000).default(0),
  y: z.number().min(0).max(2000).default(0),
});

const workflowEdgeSchema = z.object({
  id: z.string().trim().min(1).max(80),
  from: z.string().trim().min(1).max(80),
  to: z.string().trim().min(1).max(80),
  condition: z.string().trim().max(120).optional(),
});

const workflowSchema = z.object({
  id: z.string().trim().min(1).max(80).optional(),
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(400).default(''),
  nodes: z.array(workflowNodeSchema).min(1).max(12),
  edges: z.array(workflowEdgeSchema).max(24).default([]),
  rlEnabled: z.boolean().default(true),
  rlMaxIterations: z.number().int().min(1).max(3).default(2),
});

const runSchema = z.object({
  id: z.string().trim().min(1).max(80).optional(),
  workflowId: z.string().trim().max(80).nullable().optional(),
  workflowName: z.string().trim().min(1).max(120),
  prompt: z.string().trim().min(1).max(4000),
  engineLabel: z.string().trim().max(120).default('zero-key'),
  status: z.enum(['completed', 'partial', 'error']).default('completed'),
  rlScoreInitial: z.number().int().min(0).max(100).default(0),
  rlScoreFinal: z.number().int().min(0).max(100).default(0),
  steps: z.array(z.record(z.string(), z.unknown())).max(60).default([]),
  artifacts: z.array(z.record(z.string(), z.unknown())).max(40).default([]),
  finalAnswer: z.string().max(40_000).default(''),
});

const MAX_AGENTS_PER_USER = 40;
const MAX_WORKFLOWS_PER_USER = 40;

export function createStudioRouter(): Router {
  const router = Router();

  // Hydrate all caller-owned studio data (agents, workflows, recent runs)
  router.get('/studio/bootstrap', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    try {
      const userId = req.nexusUser!.dbId;
      const [agents, workflows, runs, evolutions] = await Promise.all([
        db
          .select()
          .from(nexusStudioAgents)
          .where(eq(nexusStudioAgents.userId, userId))
          .orderBy(desc(nexusStudioAgents.updatedAt)),
        db
          .select()
          .from(nexusStudioWorkflows)
          .where(eq(nexusStudioWorkflows.userId, userId))
          .orderBy(desc(nexusStudioWorkflows.updatedAt)),
        db
          .select()
          .from(nexusStudioRuns)
          .where(eq(nexusStudioRuns.userId, userId))
          .orderBy(desc(nexusStudioRuns.createdAt))
          .limit(40),
        db
          .select()
          .from(nexusStudioEvolutions)
          .where(eq(nexusStudioEvolutions.userId, userId))
          .orderBy(desc(nexusStudioEvolutions.createdAt))
          .limit(60),
      ]);
      res.json({ agents, workflows, runs, evolutions });
    } catch (err) {
      console.error('Studio bootstrap failed:', err);
      res.status(500).json({ error: 'Nepodařilo se načíst SuperAgent studio z PostgreSQL.' });
    }
  });

  // Upsert custom SuperAgent
  router.post('/studio/agents', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const parsed = agentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Neplatná definice SuperAgenta.' });
      return;
    }

    try {
      const userId = req.nexusUser!.dbId;
      const agentId = parsed.data.id || `agt_${crypto.randomBytes(6).toString('hex')}`;
      const existing = await db
        .select({ id: nexusStudioAgents.id, userId: nexusStudioAgents.userId })
        .from(nexusStudioAgents)
        .where(eq(nexusStudioAgents.userId, userId));

      const existsForUser = existing.some((row) => row.id === agentId);
      if (!existsForUser && existing.length >= MAX_AGENTS_PER_USER) {
        res.status(400).json({ error: `Dosáhli jste limitu ${MAX_AGENTS_PER_USER} vlastních agentů.` });
        return;
      }

      if (existsForUser) {
        const [updated] = await db
          .update(nexusStudioAgents)
          .set({
            name: parsed.data.name,
            role: parsed.data.role,
            description: parsed.data.description,
            systemPrompt: parsed.data.systemPrompt,
            skills: parsed.data.skills,
            rlIterations: parsed.data.rlIterations,
            modelPreference: parsed.data.modelPreference,
            updatedAt: new Date(),
          })
          .where(and(eq(nexusStudioAgents.id, agentId), eq(nexusStudioAgents.userId, userId)))
          .returning();
        res.json({ ok: true, agent: updated });
        return;
      }

      const [inserted] = await db
        .insert(nexusStudioAgents)
        .values({
          id: agentId,
          userId,
          name: parsed.data.name,
          role: parsed.data.role,
          description: parsed.data.description,
          systemPrompt: parsed.data.systemPrompt,
          skills: parsed.data.skills,
          rlIterations: parsed.data.rlIterations,
          modelPreference: parsed.data.modelPreference,
        })
        .returning();
      res.status(201).json({ ok: true, agent: inserted });
    } catch (err) {
      console.error('Studio save agent failed:', err);
      res.status(500).json({ error: 'Nepodařilo se uložit SuperAgenta do PostgreSQL.' });
    }
  });

  router.delete('/studio/agents/:id', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const agentId = String(req.params.id || '').trim();
    if (!agentId) {
      res.status(400).json({ error: 'Chybí ID agenta.' });
      return;
    }
    try {
      const deleted = await db
        .delete(nexusStudioAgents)
        .where(and(eq(nexusStudioAgents.id, agentId), eq(nexusStudioAgents.userId, req.nexusUser!.dbId)))
        .returning({ id: nexusStudioAgents.id });
      if (deleted.length === 0) {
        res.status(404).json({ error: 'Agent nenalezen.' });
        return;
      }
      res.json({ ok: true, id: agentId });
    } catch (err) {
      console.error('Studio delete agent failed:', err);
      res.status(500).json({ error: 'Nepodařilo se smazat agenta.' });
    }
  });

  // Upsert custom multi-agent workflow graph
  router.post('/studio/workflows', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const parsed = workflowSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Neplatná definice workflow grafu.' });
      return;
    }

    try {
      const userId = req.nexusUser!.dbId;
      const wfId = parsed.data.id || `wf_${crypto.randomBytes(6).toString('hex')}`;
      const existing = await db
        .select({ id: nexusStudioWorkflows.id })
        .from(nexusStudioWorkflows)
        .where(eq(nexusStudioWorkflows.userId, userId));

      const existsForUser = existing.some((row) => row.id === wfId);
      if (!existsForUser && existing.length >= MAX_WORKFLOWS_PER_USER) {
        res.status(400).json({ error: `Dosáhli jste limitu ${MAX_WORKFLOWS_PER_USER} vlastních workflow.` });
        return;
      }

      if (existsForUser) {
        const [updated] = await db
          .update(nexusStudioWorkflows)
          .set({
            name: parsed.data.name,
            description: parsed.data.description,
            nodes: parsed.data.nodes,
            edges: parsed.data.edges,
            rlEnabled: parsed.data.rlEnabled,
            rlMaxIterations: parsed.data.rlMaxIterations,
            updatedAt: new Date(),
          })
          .where(and(eq(nexusStudioWorkflows.id, wfId), eq(nexusStudioWorkflows.userId, userId)))
          .returning();
        res.json({ ok: true, workflow: updated });
        return;
      }

      const [inserted] = await db
        .insert(nexusStudioWorkflows)
        .values({
          id: wfId,
          userId,
          name: parsed.data.name,
          description: parsed.data.description,
          nodes: parsed.data.nodes,
          edges: parsed.data.edges,
          rlEnabled: parsed.data.rlEnabled,
          rlMaxIterations: parsed.data.rlMaxIterations,
        })
        .returning();
      res.status(201).json({ ok: true, workflow: inserted });
    } catch (err) {
      console.error('Studio save workflow failed:', err);
      res.status(500).json({ error: 'Nepodařilo se uložit workflow do PostgreSQL.' });
    }
  });

  router.delete('/studio/workflows/:id', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const wfId = String(req.params.id || '').trim();
    if (!wfId) {
      res.status(400).json({ error: 'Chybí ID workflow.' });
      return;
    }
    try {
      const deleted = await db
        .delete(nexusStudioWorkflows)
        .where(and(eq(nexusStudioWorkflows.id, wfId), eq(nexusStudioWorkflows.userId, req.nexusUser!.dbId)))
        .returning({ id: nexusStudioWorkflows.id });
      if (deleted.length === 0) {
        res.status(404).json({ error: 'Workflow nenalezeno.' });
        return;
      }
      res.json({ ok: true, id: wfId });
    } catch (err) {
      console.error('Studio delete workflow failed:', err);
      res.status(500).json({ error: 'Nepodařilo se smazat workflow.' });
    }
  });

  // Persist a completed multi-agent run & RL-Thinking trace
  router.post('/studio/runs', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const parsed = runSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Neplatný záznam běhu SuperAgenta.' });
      return;
    }

    try {
      const runId = parsed.data.id || `srun_${crypto.randomBytes(8).toString('hex')}`;
      const [inserted] = await db
        .insert(nexusStudioRuns)
        .values({
          id: runId,
          userId: req.nexusUser!.dbId,
          workflowId: parsed.data.workflowId ?? null,
          workflowName: parsed.data.workflowName,
          prompt: parsed.data.prompt,
          engineLabel: parsed.data.engineLabel,
          status: parsed.data.status,
          rlScoreInitial: parsed.data.rlScoreInitial,
          rlScoreFinal: parsed.data.rlScoreFinal,
          steps: parsed.data.steps,
          artifacts: parsed.data.artifacts,
          finalAnswer: parsed.data.finalAnswer,
          completedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: nexusStudioRuns.id,
          set: {
            status: parsed.data.status,
            rlScoreInitial: parsed.data.rlScoreInitial,
            rlScoreFinal: parsed.data.rlScoreFinal,
            steps: parsed.data.steps,
            artifacts: parsed.data.artifacts,
            finalAnswer: parsed.data.finalAnswer,
            completedAt: new Date(),
          },
        })
        .returning();
      res.status(201).json({ ok: true, run: inserted });
    } catch (err) {
      console.error('Studio save run failed:', err);
      res.status(500).json({ error: 'Nepodařilo se uložit historii běhu do PostgreSQL.' });
    }
  });

  router.delete('/studio/runs/:id', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const runId = String(req.params.id || '').trim();
    if (!runId) {
      res.status(400).json({ error: 'Chybí ID běhu.' });
      return;
    }
    try {
      const deleted = await db
        .delete(nexusStudioRuns)
        .where(and(eq(nexusStudioRuns.id, runId), eq(nexusStudioRuns.userId, req.nexusUser!.dbId)))
        .returning({ id: nexusStudioRuns.id });
      if (deleted.length === 0) {
        res.status(404).json({ error: 'Záznam běhu nenalezen.' });
        return;
      }
      res.json({ ok: true, id: runId });
    } catch (err) {
      console.error('Studio delete run failed:', err);
      res.status(500).json({ error: 'Nepodařilo se smazat záznam běhu.' });
    }
  });

  // Save an agent reprogramming, module assembly, or self-heal evolution checkpoint
  router.post('/studio/evolutions', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const evoSchema = z.object({
      id: z.string().trim().min(1).max(80).optional(),
      kind: z.enum([
        'agent_reprogram',
        'workflow_assemble',
        'module_assemble',
        'auto_regenerate',
        'vision_to_code',
        'multi_evolution',
      ]),
      targetId: z.string().trim().min(1).max(160),
      title: z.string().trim().min(2).max(160),
      summary: z.string().trim().max(1200).default(''),
      rlScoreBefore: z.number().int().min(0).max(100).default(0),
      rlScoreAfter: z.number().int().min(0).max(100).default(0),
      validationPassed: z.boolean().default(true),
      reverted: z.boolean().default(false),
      beforeState: z.record(z.string(), z.unknown()).default({}),
      afterState: z.record(z.string(), z.unknown()).default({}),
    });

    const parsed = evoSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Neplatný záznam evoluce / checkpointu.' });
      return;
    }

    try {
      const evoId = parsed.data.id || `evo_${crypto.randomBytes(6).toString('hex')}`;
      const [inserted] = await db
        .insert(nexusStudioEvolutions)
        .values({
          id: evoId,
          userId: req.nexusUser!.dbId,
          kind: parsed.data.kind,
          targetId: parsed.data.targetId,
          title: parsed.data.title,
          summary: parsed.data.summary,
          rlScoreBefore: parsed.data.rlScoreBefore,
          rlScoreAfter: parsed.data.rlScoreAfter,
          validationPassed: parsed.data.validationPassed,
          reverted: parsed.data.reverted,
          beforeState: parsed.data.beforeState,
          afterState: parsed.data.afterState,
        })
        .onConflictDoUpdate({
          target: nexusStudioEvolutions.id,
          set: {
            reverted: parsed.data.reverted,
            rlScoreAfter: parsed.data.rlScoreAfter,
            validationPassed: parsed.data.validationPassed,
            summary: parsed.data.summary,
          },
        })
        .returning();
      res.status(201).json({ ok: true, evolution: inserted });
    } catch (err) {
      console.error('Studio save evolution failed:', err);
      res.status(500).json({ error: 'Nepodařilo se uložit evoluci do PostgreSQL.' });
    }
  });

  // Toggle reverted state on a versioned checkpoint (rollback / reapply)
  router.patch('/studio/evolutions/:id/revert', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const evoId = String(req.params.id || '').trim();
    const reverted = Boolean(req.body?.reverted ?? true);
    if (!evoId) {
      res.status(400).json({ error: 'Chybí ID evoluce.' });
      return;
    }
    try {
      const [updated] = await db
        .update(nexusStudioEvolutions)
        .set({ reverted })
        .where(and(eq(nexusStudioEvolutions.id, evoId), eq(nexusStudioEvolutions.userId, req.nexusUser!.dbId)))
        .returning();
      if (!updated) {
        res.status(404).json({ error: 'Záznam evoluce nenalezen.' });
        return;
      }
      res.json({ ok: true, evolution: updated });
    } catch (err) {
      console.error('Studio revert evolution failed:', err);
      res.status(500).json({ error: 'Nepodařilo se aktualizovat rollback stav evoluce.' });
    }
  });

  // List custom SuperPowers persisted in PostgreSQL (stored as kind='superpower_def')
  router.get('/studio/superpowers', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    try {
      const rows = await db
        .select()
        .from(nexusStudioEvolutions)
        .where(
          and(
            eq(nexusStudioEvolutions.userId, req.nexusUser!.dbId),
            eq(nexusStudioEvolutions.kind, 'superpower_def')
          )
        )
        .orderBy(desc(nexusStudioEvolutions.createdAt))
        .limit(60);
      const superPowers = rows
        .filter((r) => !r.reverted && r.afterState && typeof r.afterState === 'object')
        .map((r) => r.afterState);
      res.json({ superPowers });
    } catch (err) {
      console.error('Studio list superpowers failed:', err);
      res.status(500).json({ error: 'Nepodařilo se načíst SuperPowers z PostgreSQL.' });
    }
  });

  // Save/upsert a custom SuperPower definition
  const superPowerSchema = z.object({
    id: z.string().trim().min(2).max(80).regex(/^[a-zA-Z0-9_-]+$/),
    title: z.string().trim().min(2).max(120),
    category: z.enum(['neural-gpu', 'mcp-gateway', 'quantum-agent', 'vision-cgi', 'bifrost-sec', 'media-codec']),
    description: z.string().trim().max(500).default(''),
    codeTemplate: z.string().min(1).max(20_000),
    parameters: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(60),
          type: z.string().trim().min(1).max(40),
          default: z.string().max(200),
          description: z.string().max(200),
        })
      )
      .max(12)
      .default([]),
    enabled: z.boolean().default(true),
    author: z.string().trim().max(80).default('User'),
    createdAt: z.string().max(60).default(() => new Date().toISOString()),
    sha256: z.string().max(128).optional(),
  });

  router.post('/studio/superpowers', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const parsed = superPowerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Neplatná definice SuperPower.' });
      return;
    }
    try {
      const sp = parsed.data;
      const rowId = `sp_row_${req.nexusUser!.dbId}_${sp.id}`;
      const [inserted] = await db
        .insert(nexusStudioEvolutions)
        .values({
          id: rowId,
          userId: req.nexusUser!.dbId,
          kind: 'superpower_def',
          targetId: sp.id,
          title: sp.title,
          summary: sp.description,
          rlScoreBefore: 0,
          rlScoreAfter: 100,
          validationPassed: true,
          reverted: false,
          beforeState: {},
          afterState: sp as unknown as Record<string, unknown>,
        })
        .onConflictDoUpdate({
          target: nexusStudioEvolutions.id,
          set: {
            title: sp.title,
            summary: sp.description,
            reverted: false,
            afterState: sp as unknown as Record<string, unknown>,
          },
        })
        .returning();
      res.status(201).json({ ok: true, superPower: inserted?.afterState ?? sp });
    } catch (err) {
      console.error('Studio save superpower failed:', err);
      res.status(500).json({ error: 'Nepodařilo se uložit SuperPower do PostgreSQL.' });
    }
  });

  // Delete a custom SuperPower
  router.delete('/studio/superpowers/:id', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const spId = String(req.params.id || '').trim();
    if (!/^[a-zA-Z0-9_-]+$/.test(spId)) {
      res.status(400).json({ error: 'Neplatné ID SuperPower.' });
      return;
    }
    try {
      const rowId = `sp_row_${req.nexusUser!.dbId}_${spId}`;
      await db
        .delete(nexusStudioEvolutions)
        .where(
          and(
            eq(nexusStudioEvolutions.id, rowId),
            eq(nexusStudioEvolutions.userId, req.nexusUser!.dbId),
            eq(nexusStudioEvolutions.kind, 'superpower_def')
          )
        );
      res.json({ ok: true });
    } catch (err) {
      console.error('Studio delete superpower failed:', err);
      res.status(500).json({ error: 'Nepodařilo se smazat SuperPower.' });
    }
  });

  return router;
}
