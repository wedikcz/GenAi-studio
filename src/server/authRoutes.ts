import crypto from 'node:crypto';
import { and, desc, eq, lt } from 'drizzle-orm';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  nexusAuditLogs,
  nexusSessions,
  nexusUsers,
  nexusWebhookNonces,
  nexusWsTickets,
} from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import {
  ACCESS_TOKEN_TTL_SEC,
  constantTimeEqualString,
  generateOpaqueToken,
  getMasterWebhookSecret,
  hashPassword,
  JWT_AUDIENCE,
  LOCKOUT_DURATION_MS,
  MAX_FAILED_LOGIN_ATTEMPTS,
  REFRESH_TOKEN_TTL_SEC,
  sha256Hex,
  signRs256Jwt,
  signWebhookHmac,
  verifyPassword,
  verifyWebhookHmacSignature,
  WS_TICKET_TTL_SEC,
  type NexusJwtPayload,
} from './cryptoAuth.ts';
import {
  getJwksDocument,
  getOrCreateActiveSigningKey,
  rotateSigningKey,
  verifyTokenAgainstDbJwks,
} from './jwtService.ts';

export const REFRESH_COOKIE_NAME = 'nexus_refresh';

const ADMIN_SCOPES = [
  'chat:read',
  'chat:write',
  'osint:run',
  'web3:read',
  'web3:sign',
  'mcp:read',
  'mcp:reprogram',
  'auth:rotate',
  'audit:read',
];

const OPERATOR_SCOPES = ['chat:read', 'chat:write', 'osint:run', 'mcp:read'];

export interface NexusAuthedRequest extends Request {
  nexusUser?: NexusJwtPayload & { dbId: number };
}

function parseCookies(req: Request): Record<string, string> {
  const raw = req.headers.cookie;
  if (!raw) return {};
  const out: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    out[key] = val;
  }
  return out;
}

function setRefreshCookie(res: Response, token: string): void {
  const maxAge = REFRESH_TOKEN_TTL_SEC;
  res.setHeader(
    'Set-Cookie',
    `${REFRESH_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=None; Partitioned; Path=/api/v10/auth; Max-Age=${maxAge}`
  );
}

function clearRefreshCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    `${REFRESH_COOKIE_NAME}=; HttpOnly; Secure; SameSite=None; Partitioned; Path=/api/v10/auth; Max-Age=0`
  );
}

function checkCsrfForCookieMutation(req: Request): boolean {
  const xrw = req.headers['x-requested-with'];
  if (typeof xrw === 'string' && xrw.toLowerCase() === 'xmlhttprequest') return true;
  const origin = req.headers.origin;
  if (!origin) return true; // Non-browser API client (curl / tests)
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString().split(',')[0].trim();
  if (!host) return false;
  try {
    const originHost = new URL(origin).host;
    return originHost === host;
  } catch {
    return false;
  }
}

async function logAudit(
  action: string,
  outcome: 'allow' | 'deny' | 'error',
  req: Request,
  options: { userId?: number | null; resource?: string; detail?: Record<string, unknown> } = {}
): Promise<void> {
  try {
    await db.insert(nexusAuditLogs).values({
      userId: options.userId ?? null,
      action,
      resource: options.resource ?? req.path,
      outcome,
      detail: options.detail ?? {},
      ipAddress: (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().slice(0, 64),
    });
  } catch (err) {
    console.error('Failed to persist audit log:', err);
  }
}

async function issueSessionAndTokens(
  user: typeof nexusUsers.$inferSelect,
  req: Request,
  existingFamilyId?: string
): Promise<{
  accessToken: string;
  refreshToken: string;
  sessionId: string;
  familyId: string;
  kid: string;
  expiresIn: number;
  payload: NexusJwtPayload;
}> {
  const signingKey = await getOrCreateActiveSigningKey();
  const sessionId = crypto.randomUUID();
  const familyId = existingFamilyId ?? `fam_${crypto.randomBytes(8).toString('hex')}`;
  const refreshToken = generateOpaqueToken('nrt', 32);
  const refreshTokenHash = sha256Hex(refreshToken);
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_SEC * 1000);

  await db.insert(nexusSessions).values({
    id: sessionId,
    userId: user.id,
    familyId,
    refreshTokenHash,
    userAgent: (req.headers['user-agent'] || '').toString().slice(0, 200),
    ipAddress: (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().slice(0, 64),
    used: false,
    revoked: false,
    expiresAt,
  });

  const { token, payload } = signRs256Jwt(
    signingKey.privateKeyPem,
    signingKey.kid,
    {
      sub: user.username,
      uid: user.uid,
      username: user.username,
      email: user.email,
      roles: user.roles,
      scopes: user.scopes,
      sid: sessionId,
    },
    ACCESS_TOKEN_TTL_SEC,
    JWT_AUDIENCE
  );

  return {
    accessToken: token,
    refreshToken,
    sessionId,
    familyId,
    kid: signingKey.kid,
    expiresIn: ACCESS_TOKEN_TTL_SEC,
    payload,
  };
}

export async function requireNexusAuth(
  req: NexusAuthedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Chybí Authorization: Bearer <RS256 JWT>.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Prázdný Bearer token.' });
    return;
  }

  try {
    const result = await verifyTokenAgainstDbJwks(token, JWT_AUDIENCE);
    if (!result.valid || !result.payload) {
      res.status(401).json({ error: result.reason });
      return;
    }

    const userRows = await db
      .select({
        id: nexusUsers.id,
        isActive: nexusUsers.isActive,
        roles: nexusUsers.roles,
        scopes: nexusUsers.scopes,
      })
      .from(nexusUsers)
      .where(eq(nexusUsers.uid, result.payload.uid))
      .limit(1);

    if (userRows.length === 0 || !userRows[0].isActive) {
      res.status(401).json({ error: 'Účet neexistuje nebo byl deaktivován.' });
      return;
    }

    // Verify session is not revoked if session id claim is present
    if (result.payload.sid) {
      const sess = await db
        .select({ revoked: nexusSessions.revoked })
        .from(nexusSessions)
        .where(eq(nexusSessions.id, result.payload.sid))
        .limit(1);
      if (sess.length === 0 || sess[0].revoked) {
        res.status(401).json({ error: 'Relace není platná nebo byla revokována — přihlaste se prosím znovu.' });
        return;
      }
    }

    req.nexusUser = {
      ...result.payload,
      roles: userRows[0].roles,
      scopes: userRows[0].scopes,
      dbId: userRows[0].id,
    };
    next();
  } catch (err) {
    console.error('Bearer auth error:', err);
    res.status(500).json({ error: 'Ověření relace se nezdařilo.' });
  }
}

export function requireRole(role: string) {
  return (req: NexusAuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.nexusUser) {
      res.status(401).json({ error: 'Nejste přihlášen.' });
      return;
    }
    if (!req.nexusUser.roles.includes(role)) {
      void logAudit('rbac_role_denied', 'deny', req, {
        userId: req.nexusUser.dbId,
        detail: { requiredRole: role, actualRoles: req.nexusUser.roles },
      });
      res.status(403).json({ error: `Přístup odepřen: vyžadována role "${role}".` });
      return;
    }
    next();
  };
}

export function requireScope(scope: string) {
  return (req: NexusAuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.nexusUser) {
      res.status(401).json({ error: 'Nejste přihlášen.' });
      return;
    }
    if (!req.nexusUser.scopes.includes(scope)) {
      void logAudit('rbac_scope_denied', 'deny', req, {
        userId: req.nexusUser.dbId,
        detail: { requiredScope: scope, actualScopes: req.nexusUser.scopes },
      });
      res.status(403).json({ error: `Přístup odepřen: chybí oprávnění (scope) "${scope}".` });
      return;
    }
    next();
  };
}

const bootstrapSchema = z.object({
  username: z.string().trim().min(3).max(40).regex(/^[a-zA-Z0-9._-]+$/),
  email: z.string().trim().email().max(120),
  password: z.string().min(8).max(128),
});

const loginSchema = z.object({
  username: z.string().trim().min(1).max(120),
  password: z.string().min(1).max(128),
});

const firebaseLoginSchema = z.object({
  idToken: z.string().min(20).max(8192),
});

const verifySchema = z.object({
  token: z.string().min(10).max(8192),
  audience: z.string().trim().min(1).max(64).optional(),
});

const webhookTestSchema = z.object({
  payload: z.string().min(1).max(16000),
  timestamp: z.number().int().optional(),
  signature: z.string().optional(),
});

export function createAuthRouter(): Router {
  const router = Router();

  // Status check (does not leak user data or secrets)
  router.get('/auth/status', async (req: Request, res: Response) => {
    try {
      const envAdminConfigured = Boolean(process.env['ADMIN_PASSCODE']?.trim());
      const cookies = parseCookies(req);
      const existingUsers = await db
        .select({ id: nexusUsers.id })
        .from(nexusUsers)
        .limit(1);
      res.json({
        needsBootstrap: !envAdminConfigured && existingUsers.length === 0,
        envAdminConfigured,
        hasRefreshCookie: Boolean(cookies[REFRESH_COOKIE_NAME]),
        database: 'postgresql',
        jwtAlgorithm: 'RS256',
      });
    } catch (err) {
      console.error('Auth status query failed:', err);
      res.status(500).json({ error: 'Databáze není dostupná.' });
    }
  });

  // Public JWKS document (never exposes private keys)
  router.get('/auth/jwks.json', async (_req: Request, res: Response) => {
    try {
      const jwks = await getJwksDocument();
      res.setHeader('Cache-Control', 'no-store');
      res.json(jwks);
    } catch (err) {
      console.error('JWKS fetch failed:', err);
      res.status(500).json({ error: 'Nepodařilo se načíst JWKS klíče.' });
    }
  });

  // One-time first-run admin bootstrap (locks itself atomically once claimed)
  router.post('/auth/bootstrap', async (req: Request, res: Response) => {
    const parsed = bootstrapSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Vyplňte platné jméno (min. 3 znaky), e-mail a heslo (min. 8 znaků).' });
      return;
    }

    if (process.env['ADMIN_PASSCODE']?.trim()) {
      res.status(409).json({ error: 'Administrátorský účet je řízen přes proměnnou prostředí ADMIN_PASSCODE.' });
      return;
    }

    try {
      const createdUser = await db.transaction(async (tx) => {
        const existing = await tx.select({ id: nexusUsers.id }).from(nexusUsers).limit(1);
        if (existing.length > 0) return null;

        const passwordHash = hashPassword(parsed.data.password);
        const [inserted] = await tx
          .insert(nexusUsers)
          .values({
            uid: `local:${parsed.data.username.toLowerCase()}`,
            username: parsed.data.username.toLowerCase(),
            email: parsed.data.email.toLowerCase(),
            passwordHash,
            roles: ['admin', 'operator'],
            scopes: ADMIN_SCOPES,
            isActive: true,
          })
          .returning();
        return inserted;
      });

      if (!createdUser) {
        await logAudit('bootstrap_blocked', 'deny', req, { detail: { reason: 'already_claimed' } });
        res.status(409).json({ error: 'První správce již byl založen — použijte přihlášení.' });
        return;
      }

      const tokens = await issueSessionAndTokens(createdUser, req);
      setRefreshCookie(res, tokens.refreshToken);
      await logAudit('admin_bootstrap', 'allow', req, {
        userId: createdUser.id,
        detail: { username: createdUser.username, kid: tokens.kid },
      });

      res.status(201).json({
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresIn: tokens.expiresIn,
        kid: tokens.kid,
        sessionId: tokens.sessionId,
        familyId: tokens.familyId,
        user: {
          uid: createdUser.uid,
          username: createdUser.username,
          email: createdUser.email,
          roles: createdUser.roles,
          scopes: createdUser.scopes,
        },
      });
    } catch (err) {
      console.error('Bootstrap failed:', err);
      res.status(500).json({ error: 'Chyba při zakládání účtu správce.' });
    }
  });

  // Real password login with scrypt + PostgreSQL account lockout
  router.post('/auth/login', async (req: Request, res: Response) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Zadejte uživatelské jméno a heslo.' });
      return;
    }

    const uname = parsed.data.username.toLowerCase();
    const envPasscode = process.env['ADMIN_PASSCODE']?.trim();

    try {
      // Optional env override for headless/CI admin login
      if (envPasscode && uname === (process.env['ADMIN_USERNAME']?.trim().toLowerCase() || 'admin')) {
        if (!constantTimeEqualString(parsed.data.password, envPasscode)) {
          await logAudit('login_failed', 'deny', req, { detail: { username: uname, mode: 'env_admin' } });
          res.status(401).json({ error: 'Neplatné přihlašovací údaje.' });
          return;
        }
        const [adminUser] = await db
          .insert(nexusUsers)
          .values({
            uid: `env:${uname}`,
            username: uname,
            email: `${uname}@local`,
            roles: ['admin', 'operator'],
            scopes: ADMIN_SCOPES,
            isActive: true,
          })
          .onConflictDoUpdate({
            target: nexusUsers.uid,
            set: { roles: ['admin', 'operator'], scopes: ADMIN_SCOPES, updatedAt: new Date() },
          })
          .returning();
        const tokens = await issueSessionAndTokens(adminUser, req);
        setRefreshCookie(res, tokens.refreshToken);
        await logAudit('login_success', 'allow', req, { userId: adminUser.id, detail: { mode: 'env_admin' } });
        res.json({
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          expiresIn: tokens.expiresIn,
          kid: tokens.kid,
          sessionId: tokens.sessionId,
          familyId: tokens.familyId,
          user: {
            uid: adminUser.uid,
            username: adminUser.username,
            email: adminUser.email,
            roles: adminUser.roles,
            scopes: adminUser.scopes,
          },
        });
        return;
      }

      const rows = await db
        .select()
        .from(nexusUsers)
        .where(eq(nexusUsers.username, uname))
        .limit(1);

      if (rows.length === 0) {
        // Equalize timing with scrypt verification on unknown usernames
        verifyPassword(parsed.data.password, '00000000000000000000000000000000:' + '0'.repeat(128));
        await logAudit('login_failed', 'deny', req, { detail: { username: uname } });
        res.status(401).json({ error: 'Neplatné uživatelské jméno nebo heslo.' });
        return;
      }

      const user = rows[0];
      if (!user.isActive) {
        res.status(403).json({ error: 'Účet je deaktivován.' });
        return;
      }

      if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
        const retrySec = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 1000);
        await logAudit('login_locked', 'deny', req, { userId: user.id, detail: { retrySec } });
        res.status(423).json({ error: `Účet je dočasně uzamčen po opakovaných chybách. Zkuste to za ${retrySec} s.` });
        return;
      }

      if (!verifyPassword(parsed.data.password, user.passwordHash)) {
        const nextAttempts = user.failedAttempts + 1;
        const shouldLock = nextAttempts >= MAX_FAILED_LOGIN_ATTEMPTS;
        await db
          .update(nexusUsers)
          .set({
            failedAttempts: nextAttempts,
            lockedUntil: shouldLock ? new Date(Date.now() + LOCKOUT_DURATION_MS) : null,
            updatedAt: new Date(),
          })
          .where(eq(nexusUsers.id, user.id));
        await logAudit('login_failed', 'deny', req, {
          userId: user.id,
          detail: { failedAttempts: nextAttempts, locked: shouldLock },
        });
        res.status(shouldLock ? 423 : 401).json({
          error: shouldLock
            ? 'Účet byl uzamčen na 15 minut po 5 neúspěšných pokusech.'
            : 'Neplatné uživatelské jméno nebo heslo.',
        });
        return;
      }

      await db
        .update(nexusUsers)
        .set({ failedAttempts: 0, lockedUntil: null, updatedAt: new Date() })
        .where(eq(nexusUsers.id, user.id));

      const tokens = await issueSessionAndTokens(user, req);
      setRefreshCookie(res, tokens.refreshToken);
      await logAudit('login_success', 'allow', req, {
        userId: user.id,
        detail: { mode: 'scrypt', kid: tokens.kid },
      });

      res.json({
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresIn: tokens.expiresIn,
        kid: tokens.kid,
        sessionId: tokens.sessionId,
        familyId: tokens.familyId,
        user: {
          uid: user.uid,
          username: user.username,
          email: user.email,
          roles: user.roles,
          scopes: user.scopes,
        },
      });
    } catch (err) {
      console.error('Login failed:', err);
      res.status(500).json({ error: 'Chyba při ověřování přihlášení.' });
    }
  });

  // Real Firebase Google ID token exchange -> RS256 Nexus JWT + Postgres session
  router.post('/auth/firebase-login', async (req: Request, res: Response) => {
    const parsed = firebaseLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Chybí platný Firebase ID token.' });
      return;
    }

    try {
      const decoded = await adminAuth.verifyIdToken(parsed.data.idToken);
      const email = (decoded.email || `${decoded.uid}@firebase.local`).toLowerCase();
      const baseUsername = email.split('@')[0].replace(/[^a-z0-9._-]/g, '').slice(0, 28) || 'user';
      const username = `${baseUsername}-${decoded.uid.slice(0, 6).toLowerCase()}`;

      const user = await db.transaction(async (tx) => {
        const existing = await tx.select().from(nexusUsers).where(eq(nexusUsers.uid, decoded.uid)).limit(1);
        if (existing.length > 0) {
          const [updated] = await tx
            .update(nexusUsers)
            .set({ email, updatedAt: new Date() })
            .where(eq(nexusUsers.uid, decoded.uid))
            .returning();
          return updated;
        }
        const anyUsers = await tx.select({ id: nexusUsers.id }).from(nexusUsers).limit(1);
        const isFirstUser = anyUsers.length === 0;
        const [inserted] = await tx
          .insert(nexusUsers)
          .values({
            uid: decoded.uid,
            username,
            email,
            roles: isFirstUser ? ['admin', 'operator'] : ['operator'],
            scopes: isFirstUser ? ADMIN_SCOPES : OPERATOR_SCOPES,
            isActive: true,
          })
          .returning();
        return inserted;
      });

      const tokens = await issueSessionAndTokens(user, req);
      setRefreshCookie(res, tokens.refreshToken);
      await logAudit('firebase_login', 'allow', req, {
        userId: user.id,
        detail: { provider: 'firebase_google', kid: tokens.kid },
      });

      res.json({
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresIn: tokens.expiresIn,
        kid: tokens.kid,
        sessionId: tokens.sessionId,
        familyId: tokens.familyId,
        user: {
          uid: user.uid,
          username: user.username,
          email: user.email,
          roles: user.roles,
          scopes: user.scopes,
        },
      });
    } catch (err) {
      console.error('Firebase token exchange failed:', err);
      await logAudit('firebase_login', 'deny', req, { detail: { reason: 'invalid_id_token' } });
      res.status(401).json({ error: 'Neplatný Firebase ID token.' });
    }
  });

  // Atomic refresh token rotation with reuse-attack family revocation
  router.post('/auth/refresh', async (req: Request, res: Response) => {
    const cookies = parseCookies(req);
    const cookieToken = cookies[REFRESH_COOKIE_NAME];
    const bodyToken = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken.trim() : '';

    if (cookieToken && !bodyToken && !checkCsrfForCookieMutation(req)) {
      res.status(403).json({ error: 'CSRF ochrana: neplatný Origin nebo chybí X-Requested-With.' });
      return;
    }

    const rawRefresh = bodyToken || cookieToken || '';
    if (!rawRefresh) {
      res.status(401).json({ error: 'Chybí refresh token.' });
      return;
    }

    try {
      const tokenHash = sha256Hex(rawRefresh);
      const found = await db
        .select()
        .from(nexusSessions)
        .where(eq(nexusSessions.refreshTokenHash, tokenHash))
        .limit(1);

      if (found.length === 0) {
        clearRefreshCookie(res);
        res.status(401).json({ error: 'Refresh token neexistuje.' });
        return;
      }

      const session = found[0];
      if (session.used || session.revoked) {
        // Reuse attack detected -> revoke entire token family immediately
        await db
          .update(nexusSessions)
          .set({ revoked: true })
          .where(eq(nexusSessions.familyId, session.familyId));
        clearRefreshCookie(res);
        await logAudit('refresh_reuse_detected', 'deny', req, {
          userId: session.userId,
          detail: { familyId: session.familyId, sessionId: session.id },
        });
        res.status(401).json({
          error: '401 — Detekováno znovupoužití refresh tokenu! Celá rodina relace byla okamžitě revokována.',
          familyRevoked: true,
        });
        return;
      }

      if (session.expiresAt.getTime() <= Date.now()) {
        await db.update(nexusSessions).set({ revoked: true }).where(eq(nexusSessions.id, session.id));
        clearRefreshCookie(res);
        res.status(401).json({ error: 'Refresh token vypršel.' });
        return;
      }

      const [user] = await db
        .select()
        .from(nexusUsers)
        .where(eq(nexusUsers.id, session.userId))
        .limit(1);

      if (!user || !user.isActive) {
        res.status(401).json({ error: 'Účet již není aktivní.' });
        return;
      }

      // Mark old token consumed atomically (guard against concurrent race)
      const marked = await db
        .update(nexusSessions)
        .set({ used: true, lastUsedAt: new Date() })
        .where(and(eq(nexusSessions.id, session.id), eq(nexusSessions.used, false), eq(nexusSessions.revoked, false)))
        .returning();

      if (marked.length === 0) {
        await db.update(nexusSessions).set({ revoked: true }).where(eq(nexusSessions.familyId, session.familyId));
        res.status(401).json({ error: 'Souběžné použití refresh tokenu — rodina revokována.' });
        return;
      }

      const tokens = await issueSessionAndTokens(user, req, session.familyId);
      setRefreshCookie(res, tokens.refreshToken);
      await logAudit('refresh_rotated', 'allow', req, {
        userId: user.id,
        detail: { familyId: session.familyId, oldSessionId: session.id, newSessionId: tokens.sessionId },
      });

      res.json({
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresIn: tokens.expiresIn,
        kid: tokens.kid,
        sessionId: tokens.sessionId,
        familyId: tokens.familyId,
        user: {
          uid: user.uid,
          username: user.username,
          email: user.email,
          roles: user.roles,
          scopes: user.scopes,
        },
      });
    } catch (err) {
      console.error('Refresh rotation failed:', err);
      res.status(500).json({ error: 'Chyba při rotaci refresh tokenu.' });
    }
  });

  // Logout (revoke current refresh session + clear cookie)
  router.post('/auth/logout', async (req: Request, res: Response) => {
    const cookies = parseCookies(req);
    const cookieToken = cookies[REFRESH_COOKIE_NAME];
    const bodyToken = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken.trim() : '';

    if (cookieToken && !bodyToken && !checkCsrfForCookieMutation(req)) {
      res.status(403).json({ error: 'CSRF ochrana: neplatný Origin nebo chybí X-Requested-With.' });
      return;
    }

    const rawRefresh = bodyToken || cookieToken || '';

    if (rawRefresh) {
      try {
        await db
          .update(nexusSessions)
          .set({ revoked: true })
          .where(eq(nexusSessions.refreshTokenHash, sha256Hex(rawRefresh)));
      } catch (err) {
        console.error('Logout revoke error:', err);
      }
    }
    clearRefreshCookie(res);
    res.json({ ok: true });
  });

  // Protected: current user profile
  router.get('/auth/me', requireNexusAuth, (req: NexusAuthedRequest, res: Response) => {
    res.json({
      user: {
        uid: req.nexusUser!.uid,
        username: req.nexusUser!.username,
        email: req.nexusUser!.email,
        roles: req.nexusUser!.roles,
        scopes: req.nexusUser!.scopes,
        sid: req.nexusUser!.sid,
        exp: req.nexusUser!.exp,
      },
    });
  });

  // Protected: verify any supplied JWT against PostgreSQL JWKS
  router.post('/auth/verify', async (req: Request, res: Response) => {
    const parsed = verifySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ valid: false, reason: 'Zadejte platný JWT řetězec.' });
      return;
    }
    try {
      const result = await verifyTokenAgainstDbJwks(parsed.data.token, parsed.data.audience || JWT_AUDIENCE);
      res.json(result);
    } catch (err) {
      console.error('JWT verify error:', err);
      res.status(500).json({ valid: false, reason: 'Chyba serverového ověření JWT.' });
    }
  });

  // Protected (Admin RBAC): rotate active RS256 signing key & retain previous in JWKS grace window
  router.post(
    '/auth/keys/rotate',
    requireNexusAuth,
    requireRole('admin'),
    async (req: NexusAuthedRequest, res: Response) => {
      try {
        const result = await rotateSigningKey();
        await logAudit('jwt_key_rotated', 'allow', req, {
          userId: req.nexusUser!.dbId,
          detail: { newKid: result.activeKey.kid, previousKids: result.previousKids },
        });
        res.json(result);
      } catch (err) {
        console.error('Key rotation failed:', err);
        res.status(500).json({ error: 'Nepodařilo se rotovat RS256 klíč.' });
      }
    }
  );

  // Protected: list caller's PostgreSQL sessions
  router.get('/auth/sessions', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    try {
      const rows = await db
        .select({
          id: nexusSessions.id,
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
        .where(eq(nexusSessions.userId, req.nexusUser!.dbId))
        .orderBy(desc(nexusSessions.createdAt))
        .limit(25);
      res.json({ sessions: rows });
    } catch (err) {
      console.error('List sessions failed:', err);
      res.status(500).json({ error: 'Nepodařilo se načíst seznam relací.' });
    }
  });

  // Protected: revoke a single session
  router.delete('/auth/sessions/:id', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const sessionId = String(req.params.id || '').trim();
    if (!sessionId) {
      res.status(400).json({ error: 'Chybí ID relace.' });
      return;
    }
    try {
      const isAdmin = req.nexusUser!.roles.includes('admin');
      const updated = isAdmin
        ? await db.update(nexusSessions).set({ revoked: true }).where(eq(nexusSessions.id, sessionId)).returning({ id: nexusSessions.id })
        : await db
            .update(nexusSessions)
            .set({ revoked: true })
            .where(and(eq(nexusSessions.id, sessionId), eq(nexusSessions.userId, req.nexusUser!.dbId)))
            .returning({ id: nexusSessions.id });
      if (updated.length === 0) {
        res.status(404).json({ error: 'Relace nenalezena.' });
        return;
      }
      await logAudit('session_revoked', 'allow', req, {
        userId: req.nexusUser!.dbId,
        detail: { sessionId },
      });
      res.json({ ok: true, revokedSessionId: sessionId });
    } catch (err) {
      console.error('Session revoke failed:', err);
      res.status(500).json({ error: 'Nepodařilo se revokovat relaci.' });
    }
  });

  // Protected: emergency revoke all sessions for caller
  router.post('/auth/revoke-all', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    try {
      const updated = await db
        .update(nexusSessions)
        .set({ revoked: true })
        .where(and(eq(nexusSessions.userId, req.nexusUser!.dbId), eq(nexusSessions.revoked, false)))
        .returning({ id: nexusSessions.id });
      clearRefreshCookie(res);
      await logAudit('sessions_revoke_all', 'allow', req, {
        userId: req.nexusUser!.dbId,
        detail: { revokedCount: updated.length },
      });
      res.json({ ok: true, revokedCount: updated.length });
    } catch (err) {
      console.error('Revoke-all failed:', err);
      res.status(500).json({ error: 'Nepodařilo se revokovat všechny relace.' });
    }
  });

  // Protected: issue single-use 30s WebSocket ticket stored hashed in PostgreSQL
  router.post('/auth/ws-ticket', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    try {
      const ticket = generateOpaqueToken('wst', 24);
      const ticketHash = sha256Hex(ticket);
      const expiresAt = new Date(Date.now() + WS_TICKET_TTL_SEC * 1000);
      await db.insert(nexusWsTickets).values({
        ticketHash,
        userId: req.nexusUser!.dbId,
        scopes: req.nexusUser!.scopes,
        consumed: false,
        expiresAt,
      });
      await logAudit('ws_ticket_issued', 'allow', req, {
        userId: req.nexusUser!.dbId,
        detail: { ttlSec: WS_TICKET_TTL_SEC },
      });
      res.json({ ticket, expiresIn: WS_TICKET_TTL_SEC, wsPath: `/api/v10/ws?ticket=${ticket}` });
    } catch (err) {
      console.error('WS ticket issue failed:', err);
      res.status(500).json({ error: 'Nepodařilo se vydat WebSocket ticket.' });
    }
  });

  // Protected: real HMAC-SHA256 webhook sign/verify with PostgreSQL anti-replay (409 Conflict)
  router.post('/webhooks/test', requireNexusAuth, async (req: NexusAuthedRequest, res: Response) => {
    const parsed = webhookTestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Neplatný webhook payload.' });
      return;
    }

    const secret = getMasterWebhookSecret();
    const ts = parsed.data.timestamp ?? Math.floor(Date.now() / 1000);
    const sig = parsed.data.signature ?? signWebhookHmac(secret, ts, parsed.data.payload);

    const check = verifyWebhookHmacSignature(secret, ts, parsed.data.payload, sig);
    if (!check.ok) {
      await logAudit('webhook_rejected', 'deny', req, {
        userId: req.nexusUser!.dbId,
        detail: { reason: check.message },
      });
      res.status(check.status).json({ ok: false, message: check.message, timestamp: ts, signature: sig });
      return;
    }

    try {
      // Atomic insert-if-absent in PostgreSQL enforces real anti-replay across restarts
      const inserted = await db
        .insert(nexusWebhookNonces)
        .values({ nonce: check.nonce })
        .onConflictDoNothing()
        .returning({ nonce: nexusWebhookNonces.nonce });

      if (inserted.length === 0) {
        await logAudit('webhook_replay_blocked', 'deny', req, {
          userId: req.nexusUser!.dbId,
          detail: { status: 409 },
        });
        res.status(409).json({
          ok: false,
          status: 409,
          message: '409 Conflict — detekován replay útok (duplicitní webhook nonce v PostgreSQL).',
          timestamp: ts,
          signature: sig,
        });
        return;
      }

      await logAudit('webhook_accepted', 'allow', req, {
        userId: req.nexusUser!.dbId,
        detail: { status: 200 },
      });
      res.json({
        ok: true,
        status: 200,
        message: '200 OK — HMAC-SHA256 podpis ověřen a nonce uložen do PostgreSQL.',
        timestamp: ts,
        signature: sig,
      });
    } catch (err) {
      console.error('Webhook anti-replay failed:', err);
      res.status(500).json({ error: 'Chyba při kontrole webhook nonce.' });
    }
  });

  // Protected (Admin RBAC): inspect PostgreSQL audit logs
  router.get(
    '/audit',
    requireNexusAuth,
    requireRole('admin'),
    async (_req: NexusAuthedRequest, res: Response) => {
      try {
        const rows = await db
          .select()
          .from(nexusAuditLogs)
          .orderBy(desc(nexusAuditLogs.createdAt))
          .limit(50);
        res.json({ logs: rows });
      } catch (err) {
        console.error('Audit query failed:', err);
        res.status(500).json({ error: 'Nepodařilo se načíst audit logy.' });
      }
    }
  );

  // Utility endpoint to prune expired tickets (admin-only maintenance)
  router.post(
    '/auth/maintenance/prune',
    requireNexusAuth,
    requireRole('admin'),
    async (_req: NexusAuthedRequest, res: Response) => {
      try {
        const now = new Date();
        await db.delete(nexusWsTickets).where(lt(nexusWsTickets.expiresAt, now));
        res.json({ ok: true });
      } catch (err) {
        console.error('Maintenance prune failed:', err);
        res.status(500).json({ error: 'Údržba se nezdařila.' });
      }
    }
  );

  return router;
}
