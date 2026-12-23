import { desc, eq } from 'drizzle-orm';
import { db, isDatabaseConfigured } from '../db/index.ts';
import { nexusSigningKeys } from '../db/schema.ts';
import {
  generateRs256KeyPair,
  JWT_AUDIENCE,
  JWT_ISSUER,
  verifyRs256JwtWithJwks,
  type PublicJwk,
  type VerifiedJwtResult,
} from './cryptoAuth.ts';

export interface ActiveSigningKey {
  kid: string;
  privateKeyPem: string;
  publicJwk: PublicJwk;
}

// Ephemeral in-memory keyring used only when Cloud SQL is not configured
const memorySigningKeys: ActiveSigningKey[] = [];

export async function getOrCreateActiveSigningKey(): Promise<ActiveSigningKey> {
  if (!isDatabaseConfigured) {
    if (memorySigningKeys.length === 0) {
      const generated = generateRs256KeyPair('nexus-rs256');
      memorySigningKeys.unshift({
        kid: generated.kid,
        privateKeyPem: generated.privateKeyPem,
        publicJwk: generated.publicJwk,
      });
    }
    return memorySigningKeys[0];
  }

  const existing = await db
    .select()
    .from(nexusSigningKeys)
    .where(eq(nexusSigningKeys.isActive, true))
    .orderBy(desc(nexusSigningKeys.createdAt))
    .limit(1);

  if (existing.length > 0) {
    const row = existing[0];
    return {
      kid: row.kid,
      privateKeyPem: row.privateKeyPem,
      publicJwk: row.publicJwk,
    };
  }

  const generated = generateRs256KeyPair('nexus-rs256');
  await db.insert(nexusSigningKeys).values({
    kid: generated.kid,
    alg: 'RS256',
    publicJwk: generated.publicJwk,
    privateKeyPem: generated.privateKeyPem,
    isActive: true,
  });

  return {
    kid: generated.kid,
    privateKeyPem: generated.privateKeyPem,
    publicJwk: generated.publicJwk,
  };
}

export async function rotateSigningKey(): Promise<{
  previousKids: string[];
  activeKey: PublicJwk;
  jwks: { keys: PublicJwk[] };
}> {
  if (!isDatabaseConfigured) {
    const previousKids = memorySigningKeys.slice(0, 1).map((k) => k.kid);
    const generated = generateRs256KeyPair('nexus-rs256');
    memorySigningKeys.unshift({
      kid: generated.kid,
      privateKeyPem: generated.privateKeyPem,
      publicJwk: generated.publicJwk,
    });
    if (memorySigningKeys.length > 5) memorySigningKeys.length = 5;
    return {
      previousKids,
      activeKey: generated.publicJwk,
      jwks: { keys: memorySigningKeys.map((k) => k.publicJwk) },
    };
  }

  const previousActive = await db
    .select({ kid: nexusSigningKeys.kid })
    .from(nexusSigningKeys)
    .where(eq(nexusSigningKeys.isActive, true));

  const generated = generateRs256KeyPair('nexus-rs256');

  await db.transaction(async (tx) => {
    await tx
      .update(nexusSigningKeys)
      .set({ isActive: false, retiredAt: new Date() })
      .where(eq(nexusSigningKeys.isActive, true));

    await tx.insert(nexusSigningKeys).values({
      kid: generated.kid,
      alg: 'RS256',
      publicJwk: generated.publicJwk,
      privateKeyPem: generated.privateKeyPem,
      isActive: true,
    });
  });

  const jwks = await getJwksDocument();
  return {
    previousKids: previousActive.map((k) => k.kid),
    activeKey: generated.publicJwk,
    jwks,
  };
}

export async function getJwksDocument(): Promise<{ keys: PublicJwk[] }> {
  // Ensure at least one active signing key exists when JWKS is fetched
  await getOrCreateActiveSigningKey();
  if (!isDatabaseConfigured) {
    return { keys: memorySigningKeys.map((k) => k.publicJwk) };
  }

  const rows = await db
    .select({
      publicJwk: nexusSigningKeys.publicJwk,
    })
    .from(nexusSigningKeys)
    .orderBy(desc(nexusSigningKeys.createdAt))
    .limit(5);

  return { keys: rows.map((r) => r.publicJwk) };
}

export async function verifyTokenAgainstDbJwks(
  token: string,
  expectedAudience = JWT_AUDIENCE
): Promise<VerifiedJwtResult> {
  const { keys } = await getJwksDocument();
  return verifyRs256JwtWithJwks(token, keys, JWT_ISSUER, expectedAudience);
}
