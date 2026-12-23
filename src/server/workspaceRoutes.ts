import { and, eq } from 'drizzle-orm';
import { Router, type Response } from 'express';
import { z } from 'zod';
import { db } from '../db/index.ts';
import { nexusCustomPlugins, nexusWorkspaceOverrides } from '../db/schema.ts';
import {
  isWithinByteLimit,
  MAX_FILE_CONTENT_BYTES,
  MAX_OVERRIDES_PER_USER,
  MAX_PLUGIN_CONTENT_BYTES,
  MAX_PLUGINS_PER_USER,
  validateWorkspacePath,
} from './adminPolicy.ts';
import { requireNexusAuth, type NexusAuthedRequest } from './authRoutes.ts';

const overrideSchema = z.object({
  path: z.string().min(1).max(200),
  content: z.string(),
});

const pluginSchema = z.object({
  path: z.string().min(1).max(200),
  description: z.string().max(400).default('Vlastní MCP plugin'),
  content: z.string(),
  executable: z.boolean().optional(),
});

const syncSchema = z.object({
  overrides: z.record(z.string(), z.string()).optional(),
  customFiles: z.array(pluginSchema).max(MAX_PLUGINS_PER_USER).optional(),
});

function inferLanguage(filePath: string): 'python' | 'yaml' | 'json' | 'bash' | 'markdown' | 'text' {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.py')) return 'python';
  if (lower.endsWith('.yml') || lower.endsWith('.yaml')) return 'yaml';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.sh')) return 'bash';
  if (lower.endsWith('.md')) return 'markdown';
  return 'text';
}

export function createWorkspaceRouter(): Router {
  const router = Router();

  // Read caller's persisted IDE overrides & custom plugins from PostgreSQL
  router.get('/workspace', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    try {
      const userId = req.nexusUser!.dbId;
      const [overrideRows, pluginRows] = await Promise.all([
        db
          .select({
            filePath: nexusWorkspaceOverrides.filePath,
            content: nexusWorkspaceOverrides.content,
            updatedAt: nexusWorkspaceOverrides.updatedAt,
          })
          .from(nexusWorkspaceOverrides)
          .where(eq(nexusWorkspaceOverrides.userId, userId)),
        db
          .select({
            filePath: nexusCustomPlugins.filePath,
            description: nexusCustomPlugins.description,
            content: nexusCustomPlugins.content,
            executable: nexusCustomPlugins.executable,
            updatedAt: nexusCustomPlugins.updatedAt,
          })
          .from(nexusCustomPlugins)
          .where(eq(nexusCustomPlugins.userId, userId)),
      ]);

      const overrides: Record<string, string> = {};
      for (const row of overrideRows) {
        overrides[row.filePath] = row.content;
      }

      const customFiles = pluginRows.map((p) => ({
        path: p.filePath,
        category: 'mcp-runner' as const,
        language: inferLanguage(p.filePath),
        description: p.description,
        content: p.content,
        executable: p.executable,
      }));

      res.json({ overrides, customFiles });
    } catch (err) {
      console.error('Workspace load failed:', err);
      res.status(500).json({ error: 'Nepodařilo se načíst uložený workspace z PostgreSQL.' });
    }
  });

  // Upsert a single file override scoped to caller
  router.put('/workspace/override', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const parsed = overrideSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Neplatný požadavek na uložení souboru.' });
      return;
    }

    let safePath: string;
    try {
      safePath = validateWorkspacePath(parsed.data.path);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Neplatná cesta souboru.' });
      return;
    }

    if (!isWithinByteLimit(parsed.data.content, MAX_FILE_CONTENT_BYTES)) {
      res.status(413).json({ error: 'Soubor překračuje povolený limit 256 KiB.' });
      return;
    }

    try {
      const userId = req.nexusUser!.dbId;
      const existing = await db
        .select({ filePath: nexusWorkspaceOverrides.filePath })
        .from(nexusWorkspaceOverrides)
        .where(eq(nexusWorkspaceOverrides.userId, userId));

      const alreadyExists = existing.some((r) => r.filePath === safePath);
      if (!alreadyExists && existing.length >= MAX_OVERRIDES_PER_USER) {
        res.status(400).json({ error: `Dosáhli jste limitu ${MAX_OVERRIDES_PER_USER} upravených souborů.` });
        return;
      }

      await db
        .insert(nexusWorkspaceOverrides)
        .values({
          userId,
          filePath: safePath,
          content: parsed.data.content,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [nexusWorkspaceOverrides.userId, nexusWorkspaceOverrides.filePath],
          set: { content: parsed.data.content, updatedAt: new Date() },
        });

      res.json({ ok: true, path: safePath });
    } catch (err) {
      console.error('Workspace override save failed:', err);
      res.status(500).json({ error: 'Nepodařilo se uložit změnu souboru do PostgreSQL.' });
    }
  });

  // Delete a single file override scoped to caller
  router.delete('/workspace/override', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const rawPath = typeof req.query.path === 'string' ? req.query.path : '';
    let safePath: string;
    try {
      safePath = validateWorkspacePath(rawPath);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Neplatná cesta souboru.' });
      return;
    }

    try {
      await db
        .delete(nexusWorkspaceOverrides)
        .where(
          and(
            eq(nexusWorkspaceOverrides.userId, req.nexusUser!.dbId),
            eq(nexusWorkspaceOverrides.filePath, safePath)
          )
        );
      res.json({ ok: true, path: safePath });
    } catch (err) {
      console.error('Workspace override delete failed:', err);
      res.status(500).json({ error: 'Nepodařilo se obnovit soubor v PostgreSQL.' });
    }
  });

  // Upsert a custom MCP plugin scoped to caller
  router.post('/workspace/plugin', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const parsed = pluginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Neplatná data pluginu.' });
      return;
    }

    let safePath: string;
    try {
      safePath = validateWorkspacePath(parsed.data.path);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Neplatná cesta pluginu.' });
      return;
    }

    if (!isWithinByteLimit(parsed.data.content, MAX_PLUGIN_CONTENT_BYTES)) {
      res.status(413).json({ error: 'Obsah pluginu překračuje limit 128 KiB.' });
      return;
    }

    try {
      const userId = req.nexusUser!.dbId;
      const existing = await db
        .select({ filePath: nexusCustomPlugins.filePath })
        .from(nexusCustomPlugins)
        .where(eq(nexusCustomPlugins.userId, userId));

      const alreadyExists = existing.some((r) => r.filePath === safePath);
      if (!alreadyExists && existing.length >= MAX_PLUGINS_PER_USER) {
        res.status(400).json({ error: `Dosáhli jste limitu ${MAX_PLUGINS_PER_USER} vlastních pluginů.` });
        return;
      }

      await db
        .insert(nexusCustomPlugins)
        .values({
          userId,
          filePath: safePath,
          description: parsed.data.description,
          content: parsed.data.content,
          executable: Boolean(parsed.data.executable),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [nexusCustomPlugins.userId, nexusCustomPlugins.filePath],
          set: {
            description: parsed.data.description,
            content: parsed.data.content,
            executable: Boolean(parsed.data.executable),
            updatedAt: new Date(),
          },
        });

      res.status(201).json({ ok: true, path: safePath });
    } catch (err) {
      console.error('Workspace plugin save failed:', err);
      res.status(500).json({ error: 'Nepodařilo se uložit plugin do PostgreSQL.' });
    }
  });

  // Delete a custom MCP plugin scoped to caller
  router.delete('/workspace/plugin', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const rawPath = typeof req.query.path === 'string' ? req.query.path : '';
    let safePath: string;
    try {
      safePath = validateWorkspacePath(rawPath);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Neplatná cesta pluginu.' });
      return;
    }

    try {
      await db
        .delete(nexusCustomPlugins)
        .where(
          and(
            eq(nexusCustomPlugins.userId, req.nexusUser!.dbId),
            eq(nexusCustomPlugins.filePath, safePath)
          )
        );
      res.json({ ok: true, path: safePath });
    } catch (err) {
      console.error('Workspace plugin delete failed:', err);
      res.status(500).json({ error: 'Nepodařilo se smazat plugin z PostgreSQL.' });
    }
  });

  // Bulk sync local overrides + plugins into PostgreSQL
  router.post('/workspace/sync', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const parsed = syncSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Neplatná data pro synchronizaci workspace.' });
      return;
    }

    const overridesEntries = Object.entries(parsed.data.overrides ?? {});
    const plugins = parsed.data.customFiles ?? [];

    if (overridesEntries.length > MAX_OVERRIDES_PER_USER) {
      res.status(400).json({ error: `Příliš mnoho úprav souborů (maximum ${MAX_OVERRIDES_PER_USER}).` });
      return;
    }

    try {
      const validatedOverrides = overridesEntries.map(([rawPath, content]) => {
        const safePath = validateWorkspacePath(rawPath);
        if (!isWithinByteLimit(content, MAX_FILE_CONTENT_BYTES)) {
          throw new Error(`Soubor "${safePath}" překračuje limit 256 KiB.`);
        }
        return { safePath, content };
      });

      const validatedPlugins = plugins.map((p) => {
        const safePath = validateWorkspacePath(p.path);
        if (!isWithinByteLimit(p.content, MAX_PLUGIN_CONTENT_BYTES)) {
          throw new Error(`Plugin "${safePath}" překračuje limit 128 KiB.`);
        }
        return {
          safePath,
          description: p.description,
          content: p.content,
          executable: Boolean(p.executable),
        };
      });

      const userId = req.nexusUser!.dbId;
      await db.transaction(async (tx) => {
        for (const item of validatedOverrides) {
          await tx
            .insert(nexusWorkspaceOverrides)
            .values({
              userId,
              filePath: item.safePath,
              content: item.content,
              updatedAt: new Date(),
            })
            .onConflictDoUpdate({
              target: [nexusWorkspaceOverrides.userId, nexusWorkspaceOverrides.filePath],
              set: { content: item.content, updatedAt: new Date() },
            });
        }
        for (const plugin of validatedPlugins) {
          await tx
            .insert(nexusCustomPlugins)
            .values({
              userId,
              filePath: plugin.safePath,
              description: plugin.description,
              content: plugin.content,
              executable: plugin.executable,
              updatedAt: new Date(),
            })
            .onConflictDoUpdate({
              target: [nexusCustomPlugins.userId, nexusCustomPlugins.filePath],
              set: {
                description: plugin.description,
                content: plugin.content,
                executable: plugin.executable,
                updatedAt: new Date(),
              },
            });
        }
      });

      res.json({
        ok: true,
        syncedOverrides: validatedOverrides.length,
        syncedPlugins: validatedPlugins.length,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Synchronizace se nezdařila.';
      const isValidation = /cestě|cesta|ZIP archivu|Zip Slip|lomítko|Prázdná|limit/i.test(msg);
      res.status(isValidation ? 400 : 500).json({ error: msg });
    }
  });

  // Reset all caller overrides & plugins in PostgreSQL
  router.post('/workspace/reset', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    try {
      const userId = req.nexusUser!.dbId;
      await db.transaction(async (tx) => {
        await tx.delete(nexusWorkspaceOverrides).where(eq(nexusWorkspaceOverrides.userId, userId));
        await tx.delete(nexusCustomPlugins).where(eq(nexusCustomPlugins.userId, userId));
      });
      res.json({ ok: true });
    } catch (err) {
      console.error('Workspace reset failed:', err);
      res.status(500).json({ error: 'Nepodařilo se resetovat workspace v PostgreSQL.' });
    }
  });

  return router;
}
