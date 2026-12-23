import { and, desc, eq, gt, sql } from 'drizzle-orm';
import { Router, type Response } from 'express';
import { z } from 'zod';
import { db } from '../db/index.ts';
import { nexusAuditLogs, nexusSessions, nexusUsers } from '../db/schema.ts';
import { evaluateAdminUserUpdate } from './adminPolicy.ts';
import { requireNexusAuth, requireRole, type NexusAuthedRequest } from './authRoutes.ts';

const patchUserSchema = z.object({
  roles: z.array(z.string().min(1).max(32)).max(10).optional(),
  scopes: z.array(z.string().min(1).max(40)).max(20).optional(),
  isActive: z.boolean().optional(),
  unlock: z.boolean().optional(),
});

function getClientIp(req: NexusAuthedRequest): string {
  return (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().slice(0, 64);
}

export function createAdminRouter(): Router {
  const router = Router();

  // Admin: list all users (safe projection without passwordHash) + active session count
  router.get(
    '/admin/users',
    requireNexusAuth,
    requireRole('admin'),
    async (_req: NexusAuthedRequest, res: Response) => {
      try {
        const users = await db
          .select({
            id: nexusUsers.id,
            uid: nexusUsers.uid,
            username: nexusUsers.username,
            email: nexusUsers.email,
            roles: nexusUsers.roles,
            scopes: nexusUsers.scopes,
            isActive: nexusUsers.isActive,
            failedAttempts: nexusUsers.failedAttempts,
            lockedUntil: nexusUsers.lockedUntil,
            createdAt: nexusUsers.createdAt,
            updatedAt: nexusUsers.updatedAt,
          })
          .from(nexusUsers)
          .orderBy(nexusUsers.id);

        const now = new Date();
        const sessionCounts = await db
          .select({
            userId: nexusSessions.userId,
            activeCount: sql<number>`count(*)::int`,
          })
          .from(nexusSessions)
          .where(
            and(
              eq(nexusSessions.revoked, false),
              eq(nexusSessions.used, false),
              gt(nexusSessions.expiresAt, now)
            )
          )
          .groupBy(nexusSessions.userId);

        const countMap = new Map<number, number>();
        for (const row of sessionCounts) {
          countMap.set(row.userId, Number(row.activeCount) || 0);
        }

        res.json({
          users: users.map((u) => ({
            ...u,
            activeSessions: countMap.get(u.id) ?? 0,
          })),
        });
      } catch (err) {
        console.error('Admin list users failed:', err);
        res.status(500).json({ error: 'Nepodařilo se načíst seznam uživatelů.' });
      }
    }
  );

  // Admin: update user roles, scopes, active state, or clear lockout
  router.patch(
    '/admin/users/:id',
    requireNexusAuth,
    requireRole('admin'),
    async (req: NexusAuthedRequest, res: Response) => {
      const targetId = Number.parseInt(String(req.params.id || ''), 10);
      if (!Number.isFinite(targetId) || targetId <= 0) {
        res.status(400).json({ error: 'Neplatné ID uživatele.' });
        return;
      }

      const parsed = patchUserSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Neplatná data pro aktualizaci uživatele.' });
        return;
      }

      try {
        const result = await db.transaction(async (tx) => {
          const targets = await tx
            .select({
              id: nexusUsers.id,
              roles: nexusUsers.roles,
              scopes: nexusUsers.scopes,
              isActive: nexusUsers.isActive,
              username: nexusUsers.username,
            })
            .from(nexusUsers)
            .where(eq(nexusUsers.id, targetId))
            .limit(1);

          if (targets.length === 0) {
            return { ok: false as const, status: 404, error: 'Uživatel nenalezen.' };
          }

          const allActiveUsers = await tx
            .select({
              id: nexusUsers.id,
              roles: nexusUsers.roles,
              isActive: nexusUsers.isActive,
            })
            .from(nexusUsers)
            .where(eq(nexusUsers.isActive, true));

          const activeAdminCount = allActiveUsers.filter((u) => u.roles.includes('admin')).length;
          const target = targets[0];

          const decision = evaluateAdminUserUpdate({
            targetUserId: target.id,
            callerUserId: req.nexusUser!.dbId,
            currentRoles: target.roles,
            currentIsActive: target.isActive,
            activeAdminCount,
            nextRoles: parsed.data.roles,
            nextScopes: parsed.data.scopes,
            nextIsActive: parsed.data.isActive,
          });

          if (!decision.ok) {
            return decision;
          }

          const updates: {
            roles?: string[];
            scopes?: string[];
            isActive?: boolean;
            failedAttempts?: number;
            lockedUntil?: Date | null;
            updatedAt: Date;
          } = {
            updatedAt: new Date(),
          };
          if (decision.roles !== undefined) updates.roles = decision.roles;
          if (decision.scopes !== undefined) updates.scopes = decision.scopes;
          if (decision.isActive !== undefined) updates.isActive = decision.isActive;
          if (parsed.data.unlock) {
            updates.failedAttempts = 0;
            updates.lockedUntil = null;
          }

          const [updated] = await tx
            .update(nexusUsers)
            .set(updates)
            .where(eq(nexusUsers.id, target.id))
            .returning({
              id: nexusUsers.id,
              uid: nexusUsers.uid,
              username: nexusUsers.username,
              email: nexusUsers.email,
              roles: nexusUsers.roles,
              scopes: nexusUsers.scopes,
              isActive: nexusUsers.isActive,
              failedAttempts: nexusUsers.failedAttempts,
              lockedUntil: nexusUsers.lockedUntil,
              updatedAt: nexusUsers.updatedAt,
            });

          // Deactivating a user immediately revokes all their active sessions
          if (decision.isActive === false) {
            await tx
              .update(nexusSessions)
              .set({ revoked: true })
              .where(eq(nexusSessions.userId, target.id));
          }

          await tx.insert(nexusAuditLogs).values({
            userId: req.nexusUser!.dbId,
            action: 'admin_user_updated',
            resource: `user:${updated.username}`,
            outcome: 'allow',
            detail: {
              targetUserId: updated.id,
              roles: updated.roles,
              scopes: updated.scopes,
              isActive: updated.isActive,
              unlocked: Boolean(parsed.data.unlock),
            },
            ipAddress: getClientIp(req),
          });

          return { ok: true as const, user: updated };
        });

        if (!result.ok) {
          res.status(result.status).json({ error: result.error });
          return;
        }
        res.json({ ok: true, user: result.user });
      } catch (err) {
        console.error('Admin patch user failed:', err);
        res.status(500).json({ error: 'Nepodařilo se aktualizovat uživatele.' });
      }
    }
  );

  // Admin: list recent sessions across all users
  router.get(
    '/admin/sessions',
    requireNexusAuth,
    requireRole('admin'),
    async (_req: NexusAuthedRequest, res: Response) => {
      try {
        const rows = await db
          .select({
            id: nexusSessions.id,
            userId: nexusSessions.userId,
            username: nexusUsers.username,
            email: nexusUsers.email,
            familyId: nexusSessions.familyId,
            userAgent: nexusSessions.userAgent,
            ipAddress: nexusSessions.ipAddress,
            used: nexusSessions.used,
            revoked: nexusSessions.revoked,
            expiresAt: nexusSessions.expiresAt,
            createdAt: nexusSessions.createdAt,
            lastUsedAt: nexusSessions.lastUsedAt,
          })
          .from(nexusSessions)
          .innerJoin(nexusUsers, eq(nexusSessions.userId, nexusUsers.id))
          .orderBy(desc(nexusSessions.createdAt))
          .limit(100);

        res.json({ sessions: rows });
      } catch (err) {
        console.error('Admin list sessions failed:', err);
        res.status(500).json({ error: 'Nepodařilo se načíst seznam všech relací.' });
      }
    }
  );

  // Admin: revoke any single session
  router.delete(
    '/admin/sessions/:id',
    requireNexusAuth,
    requireRole('admin'),
    async (req: NexusAuthedRequest, res: Response) => {
      const sessionId = String(req.params.id || '').trim();
      if (!sessionId || sessionId.length > 80) {
        res.status(400).json({ error: 'Neplatné ID relace.' });
        return;
      }

      try {
        const updated = await db
          .update(nexusSessions)
          .set({ revoked: true })
          .where(eq(nexusSessions.id, sessionId))
          .returning({ id: nexusSessions.id, userId: nexusSessions.userId });

        if (updated.length === 0) {
          res.status(404).json({ error: 'Relace nenalezena.' });
          return;
        }

        await db.insert(nexusAuditLogs).values({
          userId: req.nexusUser!.dbId,
          action: 'admin_session_revoked',
          resource: `session:${sessionId}`,
          outcome: 'allow',
          detail: { targetUserId: updated[0].userId },
          ipAddress: getClientIp(req),
        });

        res.json({ ok: true, revokedSessionId: sessionId });
      } catch (err) {
        console.error('Admin revoke session failed:', err);
        res.status(500).json({ error: 'Nepodařilo se revokovat relaci.' });
      }
    }
  );

  // Admin: revoke all active sessions for a target user
  router.post(
    '/admin/users/:id/revoke-all',
    requireNexusAuth,
    requireRole('admin'),
    async (req: NexusAuthedRequest, res: Response) => {
      const targetId = Number.parseInt(String(req.params.id || ''), 10);
      if (!Number.isFinite(targetId) || targetId <= 0) {
        res.status(400).json({ error: 'Neplatné ID uživatele.' });
        return;
      }

      try {
        const updated = await db
          .update(nexusSessions)
          .set({ revoked: true })
          .where(and(eq(nexusSessions.userId, targetId), eq(nexusSessions.revoked, false)))
          .returning({ id: nexusSessions.id });

        await db.insert(nexusAuditLogs).values({
          userId: req.nexusUser!.dbId,
          action: 'admin_user_sessions_revoked',
          resource: `user:${targetId}`,
          outcome: 'allow',
          detail: { revokedCount: updated.length },
          ipAddress: getClientIp(req),
        });

        res.json({ ok: true, revokedCount: updated.length });
      } catch (err) {
        console.error('Admin revoke-all user sessions failed:', err);
        res.status(500).json({ error: 'Nepodařilo se revokovat relace uživatele.' });
      }
    }
  );

  // Admin: filterable audit log endpoint
  router.get(
    '/admin/audit',
    requireNexusAuth,
    requireRole('admin'),
    async (req: NexusAuthedRequest, res: Response) => {
      const rawOutcome = typeof req.query.outcome === 'string' ? req.query.outcome.trim() : '';
      const validOutcomes = new Set(['allow', 'deny', 'error']);
      const limitNum = Math.min(Math.max(Number.parseInt(String(req.query.limit || '60'), 10) || 60, 1), 200);

      try {
        const base = db
          .select({
            id: nexusAuditLogs.id,
            userId: nexusAuditLogs.userId,
            action: nexusAuditLogs.action,
            resource: nexusAuditLogs.resource,
            outcome: nexusAuditLogs.outcome,
            detail: nexusAuditLogs.detail,
            ipAddress: nexusAuditLogs.ipAddress,
            createdAt: nexusAuditLogs.createdAt,
          })
          .from(nexusAuditLogs);

        const logs = validOutcomes.has(rawOutcome)
          ? await base.where(eq(nexusAuditLogs.outcome, rawOutcome)).orderBy(desc(nexusAuditLogs.createdAt)).limit(limitNum)
          : await base.orderBy(desc(nexusAuditLogs.createdAt)).limit(limitNum);

        res.json({ logs });
      } catch (err) {
        console.error('Admin audit query failed:', err);
        res.status(500).json({ error: 'Nepodařilo se načíst audit logy.' });
      }
    }
  );

  return router;
}
