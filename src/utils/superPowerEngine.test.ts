import assert from 'node:assert/strict';
import test from 'node:test';
import { polymorphMultiInjectAllAgents } from './polymorphInjector.ts';
import { BUILTIN_SUPERPOWERS, validateSuperPowerCode } from './superPowerEngine.ts';
import { inspectMp4Boxes } from './webCodecsMp4.ts';

test('validateSuperPowerCode accepts all builtin superpowers cleanly', () => {
  for (const sp of BUILTIN_SUPERPOWERS) {
    const res = validateSuperPowerCode(sp);
    assert.equal(res.syntaxValid, true, `${sp.id} should have valid syntax`);
    assert.equal(res.success, true, `${sp.id} should pass security & syntax checks`);
    assert.ok(res.exportedNames.length > 0, `${sp.id} should expose at least one function`);
    assert.ok(res.sha256.length >= 32, `${sp.id} should return a digest`);
  }
});

test('validateSuperPowerCode strips basic TypeScript annotations safely', () => {
  const res = validateSuperPowerCode({
    codeTemplate: `export function addNumbers(a: number, b: number = 2): number { return a + b; }`,
  });
  assert.equal(res.syntaxValid, true);
  assert.equal(res.success, true);
  assert.deepEqual(res.exportedNames, ['addNumbers']);
});

test('validateSuperPowerCode blocks unsafe APIs before injection', () => {
  const samples = [
    `export function bad1() { return eval('1+1'); }`,
    `export function bad2() { return document.cookie; }`,
    `export function bad3() { return localStorage.getItem('x'); }`,
    `export function bad4(el: any) { el.innerHTML = '<b>x</b>'; }`,
  ];
  for (const codeTemplate of samples) {
    const res = validateSuperPowerCode({ codeTemplate });
    assert.equal(res.securityStatus, 'blocked');
    assert.equal(res.success, false);
  }
});

test('polymorphMultiInjectAllAgents injects into all 21 SuperAgents and blocks unsafe powers', () => {
  const unsafe = {
    ...BUILTIN_SUPERPOWERS[0],
    id: 'sp_blocked_test',
    title: 'Blocked Test',
    codeTemplate: `export function x() { return eval('2'); }`,
  };
  const report = polymorphMultiInjectAllAgents({
    superPowers: [...BUILTIN_SUPERPOWERS, unsafe],
  });
  assert.equal(report.totalAgents, 21);
  assert.equal(report.totalBlocked, 21);
  assert.equal(report.totalInjected, 21 * BUILTIN_SUPERPOWERS.length);
  for (const agentRes of report.results) {
    assert.equal(agentRes.injectedSkills.includes('sp_blocked_test'), false);
    assert.equal(agentRes.injectedSkills.includes('sp_webgpu_tensor'), true);
  }
});

test('inspectMp4Boxes recognizes valid ftyp/moov/mdat box sequences', () => {
  const makeBox = (type: string, payloadLen: number) => {
    const size = 8 + payloadLen;
    const buf = new Uint8Array(size);
    const dv = new DataView(buf.buffer);
    dv.setUint32(0, size, false);
    for (let i = 0; i < 4; i++) buf[4 + i] = type.charCodeAt(i);
    return buf;
  };
  const b1 = makeBox('ftyp', 12);
  const b2 = makeBox('moov', 16);
  const b3 = makeBox('mdat', 24);
  const combined = new Uint8Array(b1.length + b2.length + b3.length);
  combined.set(b1, 0);
  combined.set(b2, b1.length);
  combined.set(b3, b1.length + b2.length);
  const summary = inspectMp4Boxes(combined.buffer);
  assert.equal(summary.valid, true);
  assert.deepEqual(summary.boxes, ['ftyp', 'moov', 'mdat']);
});
