import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateAdminUserUpdate,
  isWithinByteLimit,
  MAX_FILE_CONTENT_BYTES,
  validateWorkspacePath,
} from './adminPolicy.ts';

test('evaluateAdminUserUpdate rejects unknown roles and empty roles', () => {
  const empty = evaluateAdminUserUpdate({
    targetUserId: 2,
    callerUserId: 1,
    currentRoles: ['operator'],
    currentIsActive: true,
    activeAdminCount: 1,
    nextRoles: [],
  });
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.equal(empty.status, 400);

  const badRole = evaluateAdminUserUpdate({
    targetUserId: 2,
    callerUserId: 1,
    currentRoles: ['operator'],
    currentIsActive: true,
    activeAdminCount: 1,
    nextRoles: ['superadmin'],
  });
  assert.equal(badRole.ok, false);
  if (!badRole.ok) assert.equal(badRole.status, 400);
});

test('evaluateAdminUserUpdate rejects unknown scopes', () => {
  const badScope = evaluateAdminUserUpdate({
    targetUserId: 2,
    callerUserId: 1,
    currentRoles: ['operator'],
    currentIsActive: true,
    activeAdminCount: 1,
    nextScopes: ['chat:read', 'root:exec'],
  });
  assert.equal(badScope.ok, false);
  if (!badScope.ok) assert.equal(badScope.status, 400);
});

test('evaluateAdminUserUpdate blocks self-deactivation and last active admin lockout', () => {
  const selfDeactivate = evaluateAdminUserUpdate({
    targetUserId: 1,
    callerUserId: 1,
    currentRoles: ['admin'],
    currentIsActive: true,
    activeAdminCount: 2,
    nextIsActive: false,
  });
  assert.equal(selfDeactivate.ok, false);
  if (!selfDeactivate.ok) assert.equal(selfDeactivate.status, 409);

  const demoteLastAdmin = evaluateAdminUserUpdate({
    targetUserId: 1,
    callerUserId: 1,
    currentRoles: ['admin', 'operator'],
    currentIsActive: true,
    activeAdminCount: 1,
    nextRoles: ['operator'],
  });
  assert.equal(demoteLastAdmin.ok, false);
  if (!demoteLastAdmin.ok) assert.equal(demoteLastAdmin.status, 409);
});

test('evaluateAdminUserUpdate allows demoting admin when another active admin exists', () => {
  const ok = evaluateAdminUserUpdate({
    targetUserId: 2,
    callerUserId: 1,
    currentRoles: ['admin'],
    currentIsActive: true,
    activeAdminCount: 2,
    nextRoles: ['operator', 'operator'],
    nextScopes: ['chat:read', 'osint:run', 'chat:read'],
  });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.deepEqual(ok.roles, ['operator']);
    assert.deepEqual(ok.scopes, ['chat:read', 'osint:run']);
  }
});

test('validateWorkspacePath blocks path traversal and long paths', () => {
  assert.equal(validateWorkspacePath('docker-compose.yml'), 'docker-compose.yml');
  assert.equal(validateWorkspacePath('services/mcp-runner/plugins/check.py'), 'services/mcp-runner/plugins/check.py');
  assert.throws(() => validateWorkspacePath('../etc/passwd'));
  assert.throws(() => validateWorkspacePath('/etc/passwd'));
  assert.throws(() => validateWorkspacePath('a\\b.py'));
  assert.throws(() => validateWorkspacePath('a/'.repeat(95) + 'x.py'));
});

test('isWithinByteLimit enforces UTF-8 byte cap', () => {
  assert.equal(isWithinByteLimit('ahoj', MAX_FILE_CONTENT_BYTES), true);
  assert.equal(isWithinByteLimit('a'.repeat(MAX_FILE_CONTENT_BYTES + 1), MAX_FILE_CONTENT_BYTES), false);
});
