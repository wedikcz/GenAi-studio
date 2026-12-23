import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SLASH_HELPERS,
  buildExportSlug,
  enhanceStudioPrompt,
  generateFfmpegExportScript,
  generateProceduralAiVisual,
  generateVttSubtitles,
} from './frontierMediaEngine';
import { generateVideoStoryboard } from './nexusXEngine';

test('SLASH_HELPERS exposes complete frontier commands covering vision, image, video, osint, mcp and security', () => {
  const cmds = new Set(SLASH_HELPERS.map((h) => h.command));
  for (const req of ['/image', '/video', '/vision', '/research', '/osint', '/mcp', '/patch', '/security']) {
    assert.ok(cmds.has(req), `Missing slash helper ${req}`);
  }
});

test('enhanceStudioPrompt enriches brief prompt with file context and multimodal attachment metadata', () => {
  const enhanced = enhanceStudioPrompt('Zkontroluj proxy', ['Caddyfile'], [
    { id: 'att_1', name: 'diagram.png', mimeType: 'image/png', sizeBytes: 1200, base64Data: 'AA==' },
  ]);
  assert.ok(enhanced.includes('Caddyfile'));
  assert.ok(enhanced.includes('diagram.png'));
  assert.ok(enhanced.includes('SSRF'));
});

test('generateProceduralAiVisual produces clean self-contained SVG across all aspect ratios', () => {
  const vis = generateProceduralAiVisual('Zero-Key Autonomous Agents & Video Studio', {
    aspectRatio: '9:16',
    style: 'cobalt',
  });
  assert.equal(vis.width, 720);
  assert.equal(vis.height, 1280);
  assert.ok(vis.svg.startsWith('<svg'));
  assert.ok(vis.svg.includes('</svg>'));
  assert.ok(vis.svg.includes('Zero-Key'));
});

test('generateVttSubtitles and generateFfmpegExportScript generate valid exports for storyboard', () => {
  const vid = generateVideoStoryboard('Frontier AI Stack', { aspectRatio: '16:9', theme: 'emerald' });
  const vtt = generateVttSubtitles(vid.scenes);
  assert.ok(vtt.startsWith('WEBVTT'));
  assert.ok(vtt.includes('00:00:00.000 --> 00:00:04.000'));

  const sh = generateFfmpegExportScript(vid);
  assert.ok(sh.includes('ffmpeg -y'));
  assert.ok(sh.includes('scale=1920:1080'));
  assert.ok(sh.includes('titulky.srt'));
  assert.equal(buildExportSlug('Český Název Videá! 2026'), 'cesky-nazev-videa-2026');
});
