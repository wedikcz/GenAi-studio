import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDeterministicRubric,
  extractAndSanitizeSvg,
  formatOmniSessionMarkdown,
  normalizeMimeType,
  sanitizeExportFilename,
  validateAttachments,
} from './omniHelpers.ts';

test('validateAttachments accepts safe multimodal files and rejects unsafe MIME or bad base64', () => {
  const ok = validateAttachments([
    { name: 'schema.png', mimeType: 'image/png', data: Buffer.from('pngdata').toString('base64') },
    { name: 'voice.mp3', mimeType: 'audio/mp3', data: Buffer.from('mp3data').toString('base64') },
  ]);
  assert.equal(ok.error, undefined);
  assert.equal(ok.attachments.length, 2);
  assert.equal(ok.attachments[1].mimeType, 'audio/mpeg');
  assert.equal(ok.attachments[1].kind, 'audio');

  assert.equal(normalizeMimeType('audio/x-wav; codecs=1'), 'audio/wav');

  const badMime = validateAttachments([
    { name: 'evil.html', mimeType: 'text/html', data: Buffer.from('<script>').toString('base64') },
  ]);
  assert.ok(badMime.error);

  const badB64 = validateAttachments([{ name: 'a.png', mimeType: 'image/png', data: '***invalid***' }]);
  assert.ok(badB64.error);

  const tooMany = validateAttachments(
    Array.from({ length: 5 }, (_, i) => ({
      name: `f${i}.txt`,
      mimeType: 'text/plain',
      data: Buffer.from('ok').toString('base64'),
    }))
  );
  assert.ok(tooMany.error);
});

test('extractAndSanitizeSvg strips scripts, foreignObject, event handlers, and javascript URLs', () => {
  const raw =
    'Here is the diagram:\n```svg\n<svg viewBox="0 0 200 100" onload="alert(1)"><script>evil()</script><foreignObject><div>bad</div></foreignObject><a href="javascript:alert(1)"><rect width="100" height="50"/></a><text x="10" y="20">Nexus</text></svg>\n```';
  const cleaned = extractAndSanitizeSvg(raw);
  assert.ok(cleaned);
  assert.ok(cleaned.includes('xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(!cleaned.includes('<script'));
  assert.ok(!cleaned.includes('foreignObject'));
  assert.ok(!cleaned.includes('onload='));
  assert.ok(!cleaned.includes('javascript:'));
  assert.ok(cleaned.includes('Nexus'));

  assert.equal(extractAndSanitizeSvg('no svg here'), null);
});

test('buildDeterministicRubric and export formatters return clean structured outputs', () => {
  const rubric = buildDeterministicRubric(
    'Zkontroluj bezpečnost auth.py',
    '### Návrh\nZachovat RS256 JWKS, RBAC a SSRF filtr.\nSpusťte `make test`.\n```yaml\nports: []\n```',
    true,
    true
  );
  assert.equal(rubric.source, 'deterministic-rubric');
  assert.ok(rubric.total >= 75 && rubric.total <= 100);
  assert.equal(sanitizeExportFilename('Bezpečnostní audit / v10!', 'md'), 'bezpecnostni-audit-v10.md');

  const md = formatOmniSessionMarkdown({
    title: 'Audit v10',
    mode: 'research',
    engine: 'gemini-helium',
    thinkingLevel: 'high',
    rubricScore: rubric.total,
    messages: [{ role: 'user', text: 'Proveď audit' }],
    artifacts: [{ title: 'diagram.svg', kind: 'visual', content: '<svg/>' }],
    multimodalNotes: [{ name: 'schema.png', mimeType: 'image/png' }],
  });
  assert.ok(md.includes('# Audit v10'));
  assert.ok(md.includes('schema.png'));
  assert.ok(md.includes('diagram.svg'));
});
