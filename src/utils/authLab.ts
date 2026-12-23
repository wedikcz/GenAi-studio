export interface JwksDocument {
  keys: Array<{
    kty: string;
    use: string;
    alg: string;
    kid: string;
    n: string;
    e: string;
  }>;
}

export interface Rs256Bundle {
  publicKey: CryptoKey;
  privateKey: CryptoKey;
  kid: string;
  jwks: JwksDocument;
}

export interface JwtVerifyResult {
  valid: boolean;
  reason: string;
  header?: Record<string, unknown>;
  payload?: Record<string, unknown>;
}

export interface RefreshTokenRecord {
  token: string;
  familyId: string;
  used: boolean;
}

export interface RefreshFamilyState {
  familyId: string;
  revoked: boolean;
  tokens: RefreshTokenRecord[];
}

export interface WsTicketStore {
  tickets: Record<string, { sub: string; scopes: string[]; expiresAt: number; used: boolean }>;
}

function getSubtle(): SubtleCrypto {
  const c = globalThis.crypto;
  if (!c?.subtle) throw new Error('Web Crypto API není v tomto prostředí dostupné.');
  return c.subtle;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(input.length / 4) * 4, '=');
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function jsonToB64Url(obj: unknown): string {
  return bytesToBase64Url(new TextEncoder().encode(JSON.stringify(obj)));
}

function randomId(prefix: string): string {
  const buf = new Uint8Array(12);
  globalThis.crypto.getRandomValues(buf);
  const hex = Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

export async function generateRs256KeyPair(kid = 'nexus-rs256-1'): Promise<Rs256Bundle> {
  const subtle = getSubtle();
  const keyPair = await subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify']
  );

  const pubJwk = await subtle.exportKey('jwk', keyPair.publicKey);
  return {
    publicKey: keyPair.publicKey,
    privateKey: keyPair.privateKey,
    kid,
    jwks: {
      keys: [
        {
          kty: pubJwk.kty || 'RSA',
          use: 'sig',
          alg: 'RS256',
          kid,
          n: pubJwk.n || '',
          e: pubJwk.e || 'AQAB',
        },
      ],
    },
  };
}

export async function signRs256Jwt(
  privateKey: CryptoKey,
  payload: Record<string, unknown>,
  kid = 'nexus-rs256-1'
): Promise<string> {
  const subtle = getSubtle();
  const headerB64 = jsonToB64Url({ alg: 'RS256', typ: 'JWT', kid });
  const payloadB64 = jsonToB64Url(payload);
  const signingInput = `${headerB64}.${payloadB64}`;
  const sigBuf = await subtle.sign(
    'RSASSA-PKCS1-v1_5',
    privateKey,
    new TextEncoder().encode(signingInput)
  );
  return `${signingInput}.${bytesToBase64Url(new Uint8Array(sigBuf))}`;
}

export async function verifyRs256Jwt(
  publicKey: CryptoKey,
  token: string,
  expectedIssuer = 'ship-agent-core',
  expectedAudience = 'ship-v10',
  nowSec = Math.floor(Date.now() / 1000)
): Promise<JwtVerifyResult> {
  const parts = token.trim().split('.');
  if (parts.length !== 3) {
    return { valid: false, reason: 'Neplatný formát JWT (očekávají se 3 části oddělené tečkou).' };
  }

  let header: Record<string, unknown>;
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(new TextDecoder().decode(base64UrlToBytes(parts[0])));
    payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(parts[1])));
  } catch {
    return { valid: false, reason: 'Header nebo payload není platný Base64URL JSON.' };
  }

  if (header.alg !== 'RS256') {
    return { valid: false, reason: `Nepovolený algoritmus "${String(header.alg)}" (povoleno jen RS256).`, header, payload };
  }

  try {
    const subtle = getSubtle();
    const ok = await subtle.verify(
      'RSASSA-PKCS1-v1_5',
      publicKey,
      base64UrlToBytes(parts[2]) as BufferSource,
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
    );
    if (!ok) {
      return { valid: false, reason: 'INVALID SIGNATURE — kryptografický podpis RS256 nesedí (token byl změněn).', header, payload };
    }
  } catch {
    return { valid: false, reason: 'Chyba při ověřování RS256 podpisu.', header, payload };
  }

  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    return { valid: false, reason: 'TOKEN EXPIRED — platnost tokenu (exp) vypršela.', header, payload };
  }
  if (expectedIssuer && payload.iss !== expectedIssuer) {
    return { valid: false, reason: `Neplatný issuer "${String(payload.iss)}" (očekáváno "${expectedIssuer}").`, header, payload };
  }
  if (expectedAudience && payload.aud !== expectedAudience) {
    return { valid: false, reason: `Neplatná audience "${String(payload.aud)}" (očekáváno "${expectedAudience}").`, header, payload };
  }

  return { valid: true, reason: 'PLATNÝ RS256 JWT — podpis, expirace, iss i aud ověřeny.', header, payload };
}

export async function signWebhookHmac(secret: string, timestamp: number, rawBody: string): Promise<string> {
  const subtle = getSubtle();
  const key = await subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const msg = `${timestamp}.${rawBody}`;
  const sig = new Uint8Array(await subtle.sign('HMAC', key, new TextEncoder().encode(msg)));
  const hex = Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('');
  return `sha256=${hex}`;
}

export async function verifyWebhookHmac(
  secret: string,
  timestamp: number,
  rawBody: string,
  signatureHeader: string,
  seenNonces: Set<string>,
  nowSec = Math.floor(Date.now() / 1000)
): Promise<{ ok: boolean; status: number; message: string }> {
  if (!secret || !signatureHeader) {
    return { ok: false, status: 401, message: 'Chybí HMAC secret nebo podpis.' };
  }
  if (Math.abs(nowSec - timestamp) > 300) {
    return { ok: false, status: 401, message: 'Timestamp mimo povolené okno ±300 s.' };
  }
  const expected = await signWebhookHmac(secret, timestamp, rawBody);
  if (expected.length !== signatureHeader.length) {
    return { ok: false, status: 401, message: 'Neplatný HMAC-SHA256 podpis.' };
  }
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signatureHeader.charCodeAt(i);
  if (diff !== 0) {
    return { ok: false, status: 401, message: 'Neplatný HMAC-SHA256 podpis.' };
  }
  if (seenNonces.has(signatureHeader)) {
    return { ok: false, status: 409, message: '409 Conflict — detekován replay útok (duplicitní webhook nonce).' };
  }
  seenNonces.add(signatureHeader);
  return { ok: true, status: 202, message: '202 Accepted — HMAC podpis i anti-replay kontrola prošly.' };
}

export function createRefreshFamily(): RefreshFamilyState {
  const familyId = randomId('fam');
  return {
    familyId,
    revoked: false,
    tokens: [{ token: randomId('rt'), familyId, used: false }],
  };
}

export function rotateRefreshToken(
  state: RefreshFamilyState,
  incomingToken: string
): { state: RefreshFamilyState; ok: boolean; status: number; message: string; newToken?: string } {
  if (state.revoked) {
    return {
      state,
      ok: false,
      status: 401,
      message: '401 — Celá rodina refresh tokenů je již revokována.',
    };
  }
  const rec = state.tokens.find((t) => t.token === incomingToken);
  if (!rec) {
    return {
      state,
      ok: false,
      status: 401,
      message: '401 — Neznámý refresh token.',
    };
  }
  if (rec.used) {
    return {
      state: { ...state, revoked: true },
      ok: false,
      status: 401,
      message: '401 — DETEKOVÁNO ZNOVUPOUŽITÍ! Celá rodina relace byla okamžitě revokována.',
    };
  }
  const nextToken = randomId('rt');
  const updatedTokens = state.tokens.map((t) =>
    t.token === incomingToken ? { ...t, used: true } : t
  );
  updatedTokens.push({ token: nextToken, familyId: state.familyId, used: false });
  return {
    state: { ...state, tokens: updatedTokens },
    ok: true,
    status: 200,
    message: `200 OK — Atomická rotace proběhla. Nový token: ${nextToken.slice(0, 14)}…`,
    newToken: nextToken,
  };
}

export function issueOneTimeWsTicket(
  store: WsTicketStore,
  sub: string,
  scopes: string[],
  ttlSec = 30,
  nowSec = Math.floor(Date.now() / 1000)
): { ticket: string; store: WsTicketStore } {
  const ticket = randomId('wst');
  return {
    ticket,
    store: {
      tickets: {
        ...store.tickets,
        [ticket]: { sub, scopes, expiresAt: nowSec + ttlSec, used: false },
      },
    },
  };
}

export function consumeOneTimeWsTicket(
  store: WsTicketStore,
  ticket: string,
  nowSec = Math.floor(Date.now() / 1000)
): { ok: boolean; message: string; store: WsTicketStore } {
  const rec = store.tickets[ticket];
  if (!rec) return { ok: false, message: '401 — Neexistující WS ticket.', store };
  if (rec.used) {
    return { ok: false, message: '401 — Ticket již byl použit (atomické GETDEL blokuje replay).', store };
  }
  if (rec.expiresAt <= nowSec) {
    return { ok: false, message: '401 — Jednorázový WS ticket vypršel.', store };
  }
  return {
    ok: true,
    message: `WS autentizováno pro ${rec.sub} (${rec.scopes.join(', ')}) — ticket okamžitě spotřebován.`,
    store: {
      tickets: {
        ...store.tickets,
        [ticket]: { ...rec, used: true },
      },
    },
  };
}
