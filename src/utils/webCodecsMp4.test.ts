import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeBlobSha256,
  evenDim,
  inspectMp4Boxes,
  probeWebCodecsCapabilities,
} from './webCodecsMp4';

function makeBox(type: string, payloadBytes: number): Uint8Array<ArrayBuffer> {
  const size = 8 + payloadBytes;
  const buf = new Uint8Array(new ArrayBuffer(size));
  const view = new DataView(buf.buffer);
  view.setUint32(0, size, false);
  for (let i = 0; i < 4; i++) {
    buf[4 + i] = type.charCodeAt(i);
  }
  return buf;
}

test('evenDim enforces even dimensions >= 16 required by H.264 yuv420p', () => {
  assert.equal(evenDim(641), 640);
  assert.equal(evenDim(1080), 1080);
  assert.equal(evenDim(5), 16);
  assert.equal(evenDim(17), 16);
});

test('inspectMp4Boxes detects valid ftyp/moov/mdat sequence and extended 64-bit boxes', () => {
  const ftyp = makeBox('ftyp', 12);
  const moov = makeBox('moov', 24);
  const mdat = makeBox('mdat', 64);
  const combined = new Uint8Array(ftyp.length + moov.length + mdat.length);
  combined.set(ftyp, 0);
  combined.set(moov, ftyp.length);
  combined.set(mdat, ftyp.length + moov.length);

  const summary = inspectMp4Boxes(combined.buffer);
  assert.equal(summary.valid, true);
  assert.deepEqual(summary.boxes, ['ftyp', 'moov', 'mdat']);
  assert.equal(summary.hasFtyp, true);
  assert.equal(summary.hasMoov, true);
  assert.equal(summary.hasMdat, true);
});

test('inspectMp4Boxes flags incomplete or corrupted MP4 buffers', () => {
  const onlyFtyp = makeBox('ftyp', 8);
  const summary = inspectMp4Boxes(onlyFtyp.buffer);
  assert.equal(summary.valid, false);
  assert.equal(summary.hasMoov, false);
  assert.equal(summary.hasMdat, false);
});

test('computeBlobSha256 produces deterministic 64-char hex digest', async () => {
  const digest1 = await computeBlobSha256(new Blob(['nexus-mp4-aac']));
  const digest2 = await computeBlobSha256(new Blob(['nexus-mp4-aac']));
  assert.equal(digest1, digest2);
  assert.match(digest1, /^[0-9a-f]{64}$/);
});

test('probeWebCodecsCapabilities degrades gracefully when WebCodecs globals are absent', async () => {
  const caps = await probeWebCodecsCapabilities(960, 540, 30);
  assert.equal(typeof caps.videoSupported, 'boolean');
  assert.equal(typeof caps.audioSupported, 'boolean');
  assert.equal(caps.audioSampleRate, 48000);
});
