import { assertSafeArchivePath } from '../utils/archive.ts';

export const ALLOWED_ROLES = ['admin', 'operator', 'viewer'] as const;
export type AllowedRole = (typeof ALLOWED_ROLES)[number];

export const ALLOWED_SCOPES = [
  'chat:read',
  'chat:write',
  'osint:run',
  'web3:read',
  'web3:sign',
  'mcp:read',
  'mcp:reprogram',
  'auth:rotate',
  'audit:read',
] as const;
export type AllowedScope = (typeof ALLOWED_SCOPES)[number];

export const MAX_FILE_CONTENT_BYTES = 262_144; // 256 KiB
export const MAX_PLUGIN_CONTENT_BYTES = 131_072; // 128 KiB
export const MAX_PLUGINS_PER_USER = 50;
export const MAX_OVERRIDES_PER_USER = 100;

export interface AdminUserUpdateInput {
  targetUserId: number;
  callerUserId: number;
  currentRoles: string[];
  currentIsActive: boolean;
  activeAdminCount: number;
  nextRoles?: string[];
  nextScopes?: string[];
  nextIsActive?: boolean;
}

export type AdminUserUpdateDecision =
  | {
      ok: true;
      roles?: string[];
      scopes?: string[];
      isActive?: boolean;
    }
  | {
      ok: false;
      status: number;
      error: string;
    };

export function evaluateAdminUserUpdate(input: AdminUserUpdateInput): AdminUserUpdateDecision {
  const roleSet = new Set<string>(ALLOWED_ROLES);
  const scopeSet = new Set<string>(ALLOWED_SCOPES);

  let normalizedRoles: string[] | undefined;
  if (input.nextRoles !== undefined) {
    const unique = Array.from(new Set(input.nextRoles.map((r) => r.trim()).filter(Boolean)));
    if (unique.length === 0) {
      return { ok: false, status: 400, error: 'Uživatel musí mít přiřazenou alespoň jednu roli.' };
    }
    const invalid = unique.filter((r) => !roleSet.has(r));
    if (invalid.length > 0) {
      return { ok: false, status: 400, error: `Nepovolená role: ${invalid.join(', ')}.` };
    }
    normalizedRoles = unique;
  }

  let normalizedScopes: string[] | undefined;
  if (input.nextScopes !== undefined) {
    const unique = Array.from(new Set(input.nextScopes.map((s) => s.trim()).filter(Boolean)));
    const invalid = unique.filter((s) => !scopeSet.has(s));
    if (invalid.length > 0) {
      return { ok: false, status: 400, error: `Nepovolené oprávnění (scope): ${invalid.join(', ')}.` };
    }
    normalizedScopes = unique;
  }

  const effectiveRoles = normalizedRoles ?? input.currentRoles;
  const effectiveActive = input.nextIsActive ?? input.currentIsActive;

  if (input.targetUserId === input.callerUserId && !effectiveActive) {
    return { ok: false, status: 409, error: 'Nelze deaktivovat vlastní přihlášený účet.' };
  }

  const wasActiveAdmin = input.currentIsActive && input.currentRoles.includes('admin');
  const staysActiveAdmin = effectiveActive && effectiveRoles.includes('admin');
  if (wasActiveAdmin && !staysActiveAdmin && input.activeAdminCount <= 1) {
    return {
      ok: false,
      status: 409,
      error: 'Nelze odebrat roli admin ani deaktivovat posledního aktivního správce.',
    };
  }

  return {
    ok: true,
    roles: normalizedRoles,
    scopes: normalizedScopes,
    isActive: input.nextIsActive,
  };
}

export function validateWorkspacePath(rawPath: string): string {
  const safe = assertSafeArchivePath(rawPath);
  if (safe.length > 180) {
    throw new Error('Cesta k souboru je příliš dlouhá (maximum 180 znaků).');
  }
  return safe;
}

export function isWithinByteLimit(text: string, maxBytes: number): boolean {
  return new TextEncoder().encode(text).byteLength <= maxBytes;
}
