import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  consumeOneTimeWsTicket,
  createRefreshFamily,
  generateRs256KeyPair,
  issueOneTimeWsTicket,
  rotateRefreshToken,
  signRs256Jwt,
  signWebhookHmac,
  verifyRs256Jwt,
  verifyWebhookHmac,
} from './authLab';

describe('Auth Lab real Web Crypto security tests', () => {
  it('signs and verifies RS256 JWT, rejects tampering, expiration and wrong audience', async () => {
    const bundle = await generateRs256KeyPair('test-kid-1');
    assert.equal(bundle.jwks.keys[0].alg, 'RS256');
    assert.equal(bundle.jwks.keys[0].kid, 'test-kid-1');

    const now = Math.floor(Date.now() / 1000);
    const token = await signRs256Jwt(
      bundle.privateKey,
      {
        sub: 'captain',
        roles: ['admin'],
        scopes: ['chat:write', 'osint:run'],
        iss: 'ship-agent-core',
        aud: 'ship-v10',
        iat: now,
        exp: now + 900,
      },
      bundle.kid
    );

    const ok = await verifyRs256Jwt(bundle.publicKey, token, 'ship-agent-core', 'ship-v10', now);
    assert.equal(ok.valid, true);

    const wrongAud = await verifyRs256Jwt(bundle.publicKey, token, 'ship-agent-core', 'other-aud', now);
    assert.equal(wrongAud.valid, false);

    const expired = await verifyRs256Jwt(bundle.publicKey, token, 'ship-agent-core', 'ship-v10', now + 1000);
    assert.equal(expired.valid, false);

    const parts = token.split('.');
    const tampered = `${parts[0]}.${parts[1].slice(0, -1)}${parts[1].endsWith('a') ? 'b' : 'a'}.${parts[2]}`;
    const badSig = await verifyRs256Jwt(bundle.publicKey, tampered, 'ship-agent-core', 'ship-v10', now);
    assert.equal(badSig.valid, false);
  });

  it('rotates refresh tokens atomically and revokes entire family on reuse attack', () => {
    let fam = createRefreshFamily();
    const r1 = fam.tokens[0].token;

    const rot1 = rotateRefreshToken(fam, r1);
    assert.equal(rot1.ok, true);
    assert.ok(rot1.newToken);
    fam = rot1.state;

    // Replay invalidated r1 -> revokes entire family!
    const reuse = rotateRefreshToken(fam, r1);
    assert.equal(reuse.ok, false);
    assert.equal(reuse.state.revoked, true);

    // Even the newest r2 is now dead after family revocation
    const afterRevoke = rotateRefreshToken(reuse.state, rot1.newToken!);
    assert.equal(afterRevoke.ok, false);
  });

  it('allows single-use WebSocket ticket consumption and rejects replay', () => {
    const now = 1700000000;
    const issued = issueOneTimeWsTicket({ tickets: {} }, 'captain', ['chat:read', 'chat:write'], 30, now);
    const first = consumeOneTimeWsTicket(issued.store, issued.ticket, now + 5);
    assert.equal(first.ok, true);

    const replay = consumeOneTimeWsTicket(first.store, issued.ticket, now + 6);
    assert.equal(replay.ok, false);
  });

  it('verifies HMAC-SHA256 webhook signatures and rejects replay (409) and stale timestamps', async () => {
    const now = 1700000000;
    const body = '{"alert":"domain_check","domain":"example.org"}';
    const sig = await signWebhookHmac('test-secret-hex', now, body);
    const nonces = new Set<string>();

    const first = await verifyWebhookHmac('test-secret-hex', now, body, sig, nonces, now + 2);
    assert.equal(first.ok, true);
    assert.equal(first.status, 202);

    const replay = await verifyWebhookHmac('test-secret-hex', now, body, sig, nonces, now + 3);
    assert.equal(replay.ok, false);
    assert.equal(replay.status, 409);

    const stale = await verifyWebhookHmac('test-secret-hex', now - 400, body, sig, nonces, now);
    assert.equal(stale.ok, false);
    assert.equal(stale.status, 401);
  });
});
