import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  generateRs256KeyPair,
  hashPassword,
  isPrivateOrReservedIp,
  JWT_AUDIENCE,
  JWT_ISSUER,
  signRs256Jwt,
  signWebhookHmac,
  verifyPassword,
  verifyRs256JwtWithJwks,
  verifyWebhookHmacSignature,
} from './cryptoAuth.ts';

describe('Server cryptoAuth real security tests', () => {
  it('hashes and verifies passwords via scrypt with constant-time compare', () => {
    const hash = hashPassword('StrongNexus!2026');
    assert.ok(hash.startsWith('scrypt$'));
    assert.equal(verifyPassword('StrongNexus!2026', hash), true);
    assert.equal(verifyPassword('WrongPassword!2026', hash), false);
    assert.equal(verifyPassword('', hash), false);
  });

  it('signs, verifies, rotates, and rejects tampered/expired/wrong-aud RS256 JWTs', () => {
    const key1 = generateRs256KeyPair('nexus-k1');
    const key2 = generateRs256KeyPair('nexus-k2');

    const { token } = signRs256Jwt(
      key1.privateKeyPem,
      key1.kid,
      {
        sub: 'captain',
        uid: 'local:captain',
        username: 'captain',
        email: 'captain@local.nexus',
        roles: ['admin'],
        scopes: ['chat:read', 'auth:rotate'],
      },
      60
    );

    // Valid under key1
    const ok = verifyRs256JwtWithJwks(token, [key1.publicJwk]);
    assert.equal(ok.valid, true);
    assert.equal(ok.kid, key1.kid);

    // Grace window: valid under [key2, key1]
    const okRotated = verifyRs256JwtWithJwks(token, [key2.publicJwk, key1.publicJwk]);
    assert.equal(okRotated.valid, true);

    // Rejected when key1 removed from JWKS
    const unknownKid = verifyRs256JwtWithJwks(token, [key2.publicJwk]);
    assert.equal(unknownKid.valid, false);

    // Tampered valid JSON payload fails signature check
    const parts = token.split('.');
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as Record<string, unknown>;
    const forgedPayload = Buffer.from(JSON.stringify({ ...payload, roles: ['superadmin'] })).toString('base64url');
    const tampered = `${parts[0]}.${forgedPayload}.${parts[2]}`;
    const tamperedRes = verifyRs256JwtWithJwks(tampered, [key1.publicJwk]);
    assert.equal(tamperedRes.valid, false);
    assert.match(tamperedRes.reason, /INVALID SIGNATURE/);

    // Expired token rejected
    const expiredRes = verifyRs256JwtWithJwks(
      token,
      [key1.publicJwk],
      JWT_ISSUER,
      JWT_AUDIENCE,
      Math.floor(Date.now() / 1000) + 120
    );
    assert.equal(expiredRes.valid, false);
    assert.match(expiredRes.reason, /EXPIRED/);

    // Wrong audience rejected
    const audRes = verifyRs256JwtWithJwks(token, [key1.publicJwk], JWT_ISSUER, 'wrong-aud');
    assert.equal(audRes.valid, false);
    assert.match(audRes.reason, /audience/i);
  });

  it('verifies HMAC-SHA256 webhooks and rejects bad signatures and stale timestamps', () => {
    const secret = 'test-webhook-secret-value-123456';
    const body = '{"alert":"osint","domain":"example.org"}';
    const now = Math.floor(Date.now() / 1000);
    const sig = signWebhookHmac(secret, now, body);

    const ok = verifyWebhookHmacSignature(secret, now, body, sig, now);
    assert.equal(ok.ok, true);
    assert.equal(ok.status, 200);

    const tampered = verifyWebhookHmacSignature(secret, now, '{"alert":"forged"}', sig, now);
    assert.equal(tampered.ok, false);
    assert.equal(tampered.status, 401);

    const stale = verifyWebhookHmacSignature(secret, now - 600, body, sig, now);
    assert.equal(stale.ok, false);
    assert.equal(stale.status, 401);
  });

  it('blocks private, loopback, link-local, metadata, and IPv6 internal addresses', () => {
    assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
    assert.equal(isPrivateOrReservedIp('10.0.0.1'), true);
    assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
    assert.equal(isPrivateOrReservedIp('192.168.1.10'), true);
    assert.equal(isPrivateOrReservedIp('172.16.5.5'), true);
    assert.equal(isPrivateOrReservedIp('::1'), true);
    assert.equal(isPrivateOrReservedIp('::ffff:127.0.0.1'), true);
    assert.equal(isPrivateOrReservedIp('1.1.1.1'), false);
    assert.equal(isPrivateOrReservedIp('93.184.216.34'), false);
  });
});
