import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';

export interface PublicJwk {
  kty: string;
  use: string;
  alg: string;
  kid: string;
  n: string;
  e: string;
}

export interface GeneratedRs256Key {
  kid: string;
  alg: 'RS256';
  publicJwk: PublicJwk;
  privateKeyPem: string;
}

export interface NexusJwtPayload {
  sub: string;
  uid: string;
  username: string;
  email: string;
  roles: string[];
  scopes: string[];
  iss: string;
  aud: string;
  iat: number;
  exp: number;
  jti: string;
  sid?: string;
}

export interface VerifiedJwtResult {
  valid: boolean;
  reason: string;
  kid?: string;
  header?: Record<string, unknown>;
  payload?: NexusJwtPayload;
}

export const JWT_ISSUER = 'pavelai-nexus-v10';
export const JWT_AUDIENCE = 'ship-v10';
export const ACCESS_TOKEN_TTL_SEC = 900; // 15 min
export const REFRESH_TOKEN_TTL_SEC = 60 * 60 * 24 * 7; // 7 days
export const WS_TICKET_TTL_SEC = 30;
export const MAX_FAILED_LOGIN_ATTEMPTS = 5;
export const LOCKOUT_DURATION_MS = 15 * 60 * 1000;

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function generateOpaqueToken(prefix = 'tok', bytes = 32): string {
  return `${prefix}_${crypto.randomBytes(bytes).toString('base64url')}`;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

export function verifyPassword(password: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !password) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
    const expected = Buffer.from(hexHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function constantTimeEqualString(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function base64UrlDecodeToString(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

export function generateRs256KeyPair(kidPrefix = 'nexus-rs256'): GeneratedRs256Key {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicExponent: 65537,
  });
  const suffix = crypto.randomBytes(4).toString('hex');
  const kid = `${kidPrefix}-${suffix}`;
  const jwk = publicKey.export({ format: 'jwk' });
  if (typeof jwk.n !== 'string' || typeof jwk.e !== 'string') {
    throw new Error('Failed to export RSA public JWK components.');
  }
  const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  return {
    kid,
    alg: 'RS256',
    publicJwk: {
      kty: 'RSA',
      use: 'sig',
      alg: 'RS256',
      kid,
      n: jwk.n,
      e: jwk.e,
    },
    privateKeyPem,
  };
}

export function signRs256Jwt(
  privateKeyPem: string,
  kid: string,
  claims: Omit<NexusJwtPayload, 'iss' | 'aud' | 'iat' | 'exp' | 'jti'>,
  ttlSec = ACCESS_TOKEN_TTL_SEC,
  audience = JWT_AUDIENCE
): { token: string; payload: NexusJwtPayload } {
  const now = Math.floor(Date.now() / 1000);
  const payload: NexusJwtPayload = {
    ...claims,
    iss: JWT_ISSUER,
    aud: audience,
    iat: now,
    exp: now + ttlSec,
    jti: crypto.randomUUID(),
  };
  const headerB64 = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }));
  const payloadB64 = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${headerB64}.${payloadB64}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = signer.sign(privateKeyPem).toString('base64url');
  return { token: `${signingInput}.${signature}`, payload };
}

export function verifyRs256JwtWithJwks(
  token: string,
  jwks: PublicJwk[],
  expectedIssuer = JWT_ISSUER,
  expectedAudience = JWT_AUDIENCE,
  nowSec = Math.floor(Date.now() / 1000)
): VerifiedJwtResult {
  const parts = token.trim().split('.');
  if (parts.length !== 3) {
    return { valid: false, reason: 'Neplatný formát JWT (očekávají se 3 části).' };
  }

  let header: Record<string, unknown>;
  let payload: NexusJwtPayload;
  try {
    header = JSON.parse(base64UrlDecodeToString(parts[0])) as Record<string, unknown>;
    payload = JSON.parse(base64UrlDecodeToString(parts[1])) as NexusJwtPayload;
  } catch {
    return { valid: false, reason: 'Header nebo payload není platný Base64URL JSON.' };
  }

  if (header.alg !== 'RS256') {
    return {
      valid: false,
      reason: `Nepovolený algoritmus "${String(header.alg)}" (povoleno pouze RS256).`,
      header,
    };
  }

  const kid = typeof header.kid === 'string' ? header.kid : '';
  const candidateKeys = kid ? jwks.filter((k) => k.kid === kid) : jwks;
  if (candidateKeys.length === 0) {
    return {
      valid: false,
      reason: `Neznámý klíč kid="${kid}" — není v aktivním JWKS.`,
      kid,
      header,
    };
  }

  const signingInput = `${parts[0]}.${parts[1]}`;
  const sigBytes = Buffer.from(parts[2], 'base64url');

  let signatureValid = false;
  let matchedKid = kid;
  for (const jwk of candidateKeys) {
    try {
      const pubKey = crypto.createPublicKey({
        key: { kty: 'RSA', n: jwk.n, e: jwk.e },
        format: 'jwk',
      });
      const verifier = crypto.createVerify('RSA-SHA256');
      verifier.update(signingInput);
      verifier.end();
      if (verifier.verify(pubKey, sigBytes)) {
        signatureValid = true;
        matchedKid = jwk.kid;
        break;
      }
    } catch {
      // Try next candidate
    }
  }

  if (!signatureValid) {
    return {
      valid: false,
      reason: 'INVALID SIGNATURE — kryptografický RS256 podpis nesedí.',
      kid: matchedKid,
      header,
      payload,
    };
  }

  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    return {
      valid: false,
      reason: 'TOKEN EXPIRED — platnost tokenu (exp) vypršela.',
      kid: matchedKid,
      header,
      payload,
    };
  }

  if (expectedIssuer && payload.iss !== expectedIssuer) {
    return {
      valid: false,
      reason: `Neplatný issuer "${String(payload.iss)}".`,
      kid: matchedKid,
      header,
      payload,
    };
  }

  if (expectedAudience && payload.aud !== expectedAudience) {
    return {
      valid: false,
      reason: `Neplatná audience "${String(payload.aud)}".`,
      kid: matchedKid,
      header,
      payload,
    };
  }

  return {
    valid: true,
    reason: 'PLATNÝ RS256 JWT — podpis, expirace, iss, aud i kid ověřeny na serveru.',
    kid: matchedKid,
    header,
    payload,
  };
}

export function signWebhookHmac(secret: string, timestampSec: number, rawBody: string): string {
  const mac = crypto
    .createHmac('sha256', secret)
    .update(`${timestampSec}.${rawBody}`, 'utf8')
    .digest('hex');
  return `sha256=${mac}`;
}

export function verifyWebhookHmacSignature(
  secret: string,
  timestampSec: number,
  rawBody: string,
  signatureHeader: string,
  nowSec = Math.floor(Date.now() / 1000),
  maxSkewSec = 300
): { ok: boolean; status: number; message: string; nonce: string } {
  const nonce = sha256Hex(`${timestampSec}.${signatureHeader}`);
  if (!Number.isFinite(timestampSec) || Math.abs(nowSec - timestampSec) > maxSkewSec) {
    return {
      ok: false,
      status: 401,
      message: '401 — Časová značka webhooku je mimo povolené okno ±300 s.',
      nonce,
    };
  }
  const expected = signWebhookHmac(secret, timestampSec, rawBody);
  if (!constantTimeEqualString(expected, signatureHeader.trim())) {
    return {
      ok: false,
      status: 401,
      message: '401 — HMAC-SHA256 podpis webhooku nesedí.',
      nonce,
    };
  }
  return {
    ok: true,
    status: 200,
    message: '200 OK — HMAC-SHA256 podpis ověřen.',
    nonce,
  };
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.toLowerCase().replace(/^::ffff:/, '');
  if (!net.isIP(normalized)) return true;

  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map(Number);
    if (parts.length !== 4) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  // IPv6 loopback, unspecified, link-local, unique-local, multicast
  if (
    normalized === '::' ||
    normalized === '::1' ||
    normalized.startsWith('fc') ||
    normalized.startsWith('fd') ||
    normalized.startsWith('fe8') ||
    normalized.startsWith('fe9') ||
    normalized.startsWith('fea') ||
    normalized.startsWith('feb') ||
    normalized.startsWith('ff')
  ) {
    return true;
  }
  return false;
}

export async function validateSafePublicUrl(rawUrl: string): Promise<{ ok: boolean; url?: URL; reason?: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: 'Neplatná URL.' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, reason: 'Povoleny jsou pouze protokoly http:// a https://.' };
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal'
  ) {
    return { ok: false, reason: 'SSRF ochrana: lokální a interní hosty jsou na serveru blokovány.' };
  }

  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      return { ok: false, reason: 'SSRF ochrana: privátní/loopback/link-local IP adresa je blokována.' };
    }
    return { ok: true, url: parsed };
  }

  try {
    const records = await dns.lookup(hostname, { all: true });
    if (records.length === 0) {
      return { ok: false, reason: 'Doména nelze přeložit přes DNS.' };
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        return { ok: false, reason: 'SSRF ochrana: doména směřuje na privátní nebo rezervovanou IP adresu.' };
      }
    }
    return { ok: true, url: parsed };
  } catch {
    return { ok: false, reason: 'Nepodařilo se ověřit DNS záznam cílové domény.' };
  }
}

export function getMasterWebhookSecret(): string {
  const envSecret = process.env['WEBHOOK_HMAC_SECRET'];
  if (envSecret && envSecret.trim().length >= 16) return envSecret.trim();
  if (!global._nexusEphemeralWebhookSecret) {
    global._nexusEphemeralWebhookSecret = crypto.randomBytes(32).toString('hex');
  }
  return global._nexusEphemeralWebhookSecret;
}

declare global {
  // eslint-disable-next-line no-var
  var _nexusEphemeralWebhookSecret: string | undefined;
}
