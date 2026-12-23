import test from 'node:test';
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { createRateLimiter } from './rateLimiter';

function createMockRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: unknown = null;
  const res = {
    setHeader(k: string, v: string) {
      headers[k] = v;
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: unknown) {
      body = payload;
      return this;
    },
  } as unknown as Response;
  return { res, headers, getStatus: () => statusCode, getBody: () => body };
}

test('createRateLimiter allows within cap and blocks excess with 429 and Retry-After', () => {
  const limiter = createRateLimiter({ name: 'test-bucket', limit: 2, windowMs: 60_000 });
  const req = { headers: { 'x-forwarded-for': '203.0.113.10' }, ip: '203.0.113.10', socket: {} } as unknown as Request;

  for (let i = 0; i < 2; i++) {
    let called = false;
    const m = createMockRes();
    limiter(req, m.res, () => {
      called = true;
    });
    assert.equal(called, true);
    assert.equal(m.getStatus(), 200);
    assert.equal(m.headers['X-RateLimit-Limit'], '2');
  }

  let blockedCalled = false;
  const blocked = createMockRes();
  limiter(req, blocked.res, () => {
    blockedCalled = true;
  });
  assert.equal(blockedCalled, false);
  assert.equal(blocked.getStatus(), 429);
  assert.ok(Number(blocked.headers['Retry-After']) >= 1);
  assert.equal(blocked.headers['X-RateLimit-Remaining'], '0');
});
