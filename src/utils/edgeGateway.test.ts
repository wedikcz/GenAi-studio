import test from 'node:test';
import assert from 'node:assert/strict';
import {
  consumeSlidingWindow,
  createSlidingWindowState,
  signWebhookHmacHex,
  simulateEdgeRequest,
  verifyWebhookHmacEdge,
} from './edgeGateway';

test('fail-closed blocks unknown routes with 404 and strips spoofed headers', () => {
  const res = simulateEdgeRequest({
    method: 'GET',
    rawPath: '/internal/admin',
    authMode: 'bearer_jwt',
    roles: ['admin'],
    scopes: ['chat:read'],
    clientInjectedHeaders: ['X-User-Id', 'X-User-Roles', 'Content-Type'],
    upstreamHeaders: ['Server', 'X-Powered-By', 'Content-Type'],
  });
  assert.equal(res.status, 404);
  assert.equal(res.allowed, false);
  assert.deepEqual(res.strippedRequestHeaders, ['X-User-Id', 'X-User-Roles']);
  assert.deepEqual(res.strippedResponseHeaders, ['Server', 'X-Powered-By']);
  assert.equal(res.appliedResponseHeaders['X-Frame-Options'], 'DENY');
});

test('enforces RBAC on /api/v10/audit (operator -> 403, admin -> 200)', () => {
  const op = simulateEdgeRequest({
    method: 'GET',
    rawPath: '/api/v10/audit',
    authMode: 'bearer_jwt',
    roles: ['operator'],
    scopes: ['chat:read', 'chat:write'],
  });
  assert.equal(op.status, 403);

  const adm = simulateEdgeRequest({
    method: 'GET',
    rawPath: '/api/v10/audit',
    authMode: 'bearer_jwt',
    roles: ['admin'],
    scopes: [],
  });
  assert.equal(adm.status, 200);
  assert.equal(adm.allowed, true);
});

test('blocks permanent WS ?token= and allows ?ticket= and Sec-WebSocket-Protocol bearer JWT', () => {
  const blocked = simulateEdgeRequest({
    method: 'GET',
    rawPath: '/api/v10/ws?token=permanent-jwt',
    authMode: 'ws_ticket',
    roles: ['operator'],
    scopes: ['chat:read'],
  });
  assert.equal(blocked.status, 401);
  assert.equal(blocked.stage, 'ws_auth');

  const ticketOk = simulateEdgeRequest({
    method: 'GET',
    rawPath: '/api/v10/ws?ticket=abc123',
    authMode: 'ws_ticket',
    roles: ['operator'],
    scopes: ['chat:read'],
  });
  assert.equal(ticketOk.status, 101);

  const protoOk = simulateEdgeRequest({
    method: 'GET',
    rawPath: '/api/v10/ws/duplex',
    authMode: 'ws_subprotocol_jwt',
    roles: ['operator'],
    scopes: ['chat:read', 'chat:write'],
  });
  assert.equal(protoOk.status, 101);
});

test('SSE stream applies unbuffered headers and requires chat:write scope', () => {
  const denied = simulateEdgeRequest({
    method: 'POST',
    rawPath: '/api/v10/agents/run/stream',
    authMode: 'bearer_jwt',
    roles: ['operator'],
    scopes: ['chat:read'],
  });
  assert.equal(denied.status, 403);

  const allowed = simulateEdgeRequest({
    method: 'POST',
    rawPath: '/api/v10/agents/run/stream',
    authMode: 'bearer_jwt',
    roles: ['operator'],
    scopes: ['chat:write'],
  });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.appliedResponseHeaders['Cache-Control'], 'no-cache, no-transform');
  assert.equal(allowed.appliedResponseHeaders['X-Accel-Buffering'], 'no');
});

test('webhook edge validation checks HMAC + timestamp while backend handles replay (409)', () => {
  const stale = simulateEdgeRequest({
    method: 'POST',
    rawPath: '/api/v10/webhooks/github',
    authMode: 'webhook_hmac',
    roles: [],
    scopes: [],
    hmacValid: true,
    hmacTimestampSkewSec: 450,
  });
  assert.equal(stale.status, 401);

  const replay = simulateEdgeRequest({
    method: 'POST',
    rawPath: '/api/v10/webhooks/github',
    authMode: 'webhook_hmac',
    roles: [],
    scopes: [],
    hmacValid: true,
    hmacTimestampSkewSec: 5,
    replayDetectedByBackend: true,
  });
  assert.equal(replay.status, 409);

  const ok = simulateEdgeRequest({
    method: 'POST',
    rawPath: '/api/v10/webhooks/github',
    authMode: 'webhook_hmac',
    roles: [],
    scopes: [],
    hmacValid: true,
    hmacTimestampSkewSec: 12,
  });
  assert.equal(ok.status, 202);
});

test('sliding-window rate limiter blocks excess requests and recovers after window', () => {
  let state = createSlidingWindowState();
  const t0 = 1_700_000_000_000;
  for (let i = 0; i < 3; i++) {
    const r = consumeSlidingWindow(state, 'auth', t0 + i * 1000, 3, 60);
    assert.equal(r.allowed, true);
    state = r.nextState;
  }
  const blocked = consumeSlidingWindow(state, 'auth', t0 + 3000, 3, 60);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec > 0);

  const recovered = consumeSlidingWindow(blocked.nextState, 'auth', t0 + 61_000, 3, 60);
  assert.equal(recovered.allowed, true);
});

test('Web Crypto HMAC signer and verifier detect tampered payloads and skew', async () => {
  const secret = 'test-edge-hmac-secret-0123456789';
  const now = 1_750_000_000;
  const body = JSON.stringify({ event: 'push', ref: 'refs/heads/main' });
  const sig = await signWebhookHmacHex(secret, now, body);

  const ok = await verifyWebhookHmacEdge(secret, now, body, sig, now + 10);
  assert.equal(ok.valid, true);

  const tampered = await verifyWebhookHmacEdge(secret, now, body + ' ', sig, now + 10);
  assert.equal(tampered.valid, false);

  const expired = await verifyWebhookHmacEdge(secret, now - 301, body, sig, now);
  assert.equal(expired.valid, false);
});
