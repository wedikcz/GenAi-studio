import { desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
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

export async function getOrCreateActiveSigningKey(): Promise<ActiveSigningKey> {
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
