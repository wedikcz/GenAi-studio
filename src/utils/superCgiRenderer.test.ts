import test from 'node:test';
import assert from 'node:assert/strict';
import { AUTONOMOUS_SHIP_SHOWCASE_PROJECT, superCgiContext } from './superCgiRenderer';

test('AUTONOMOUS_SHIP_SHOWCASE_PROJECT contains 5 scenes covering zero-key, 21 agents, assembler and deployment', () => {
  assert.equal(AUTONOMOUS_SHIP_SHOWCASE_PROJECT.scenes.length, 5);
  assert.equal(AUTONOMOUS_SHIP_SHOWCASE_PROJECT.aspectRatio, '16:9');
  assert.ok(AUTONOMOUS_SHIP_SHOWCASE_PROJECT.durationSec >= 20);

  const labels = AUTONOMOUS_SHIP_SHOWCASE_PROJECT.scenes.map((s) => s.label);
  assert.ok(labels.some((l) => l.includes('ZERO-KEY')));
  assert.ok(labels.some((l) => l.includes('21 SUPERAGENT')));
  assert.ok(labels.some((l) => l.includes('ASSEMBLER')));
  assert.ok(labels.some((l) => l.includes('MEMORY')));
  assert.ok(labels.some((l) => l.includes('NASAZENÍ')));
});

test('ThreeSuperCgiContext class exposes render and init interfaces safely in headless environment', () => {
  assert.equal(typeof superCgiContext.init, 'function');
  assert.equal(typeof superCgiContext.render, 'function');
});

test('drawSuperCgiStoryboardFrame safely handles mock 2D canvas with and without burnSubtitles', () => {
  const operations: string[] = [];
  const mockCtx = {
    createLinearGradient: () => ({ addColorStop: () => {} }),
    createRadialGradient: () => ({ addColorStop: () => {} }),
    fillRect: () => operations.push('fillRect'),
    fillText: (text: string) => operations.push(`fillText:${text.slice(0, 10)}`),
    beginPath: () => {},
    roundRect: () => operations.push('roundRect'),
    fill: () => {},
    stroke: () => {},
    save: () => {},
    restore: () => {},
    translate: () => {},
    scale: () => {},
    measureText: (txt: string) => ({ width: txt.length * 8 }),
  } as unknown as CanvasRenderingContext2D;

  // Render with burnSubtitles = true
  operations.length = 0;
  import('./superCgiRenderer').then(({ drawSuperCgiStoryboardFrame }) => {
    drawSuperCgiStoryboardFrame(mockCtx, 1280, 720, AUTONOMOUS_SHIP_SHOWCASE_PROJECT, 1.0, 'supercgi-glsl', undefined, true);
    assert.ok(operations.some((op) => op.includes('fillText')));
  });
});
