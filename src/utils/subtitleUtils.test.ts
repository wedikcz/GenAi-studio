import assert from 'node:assert/strict';
import test from 'node:test';
import { getActiveSubtitleCue, parseSrtOrVtt } from './subtitleUtils';

test('parseSrtOrVtt parses standard SRT cues accurately', () => {
  const srt = `1
00:00:00,500 --> 00:00:02,250
První <b>titulek</b>

2
00:00:03,000 --> 00:00:05,500
Druhý řádek
pokračuje dál
`;
  const cues = parseSrtOrVtt(srt);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].startSec, 0.5);
  assert.equal(cues[0].endSec, 2.25);
  assert.equal(cues[0].text, 'První titulek');
  assert.equal(cues[1].text, 'Druhý řádek pokračuje dál');
});

test('parseSrtOrVtt parses WebVTT headers, NOTE blocks, and MM:SS timestamps', () => {
  const vtt = `WEBVTT

NOTE komentář k titulkům

00:01.200 --> 00:04.000 align:center
Vítejte v GenAI Studiu
`;
  const cues = parseSrtOrVtt(vtt);
  assert.equal(cues.length, 1);
  assert.equal(cues[0].startSec, 1.2);
  assert.equal(cues[0].endSec, 4.0);
  assert.equal(cues[0].text, 'Vítejte v GenAI Studiu');
});

test('getActiveSubtitleCue matches boundaries and ignores empty/malformed cues', () => {
  const cues = parseSrtOrVtt(`1\n00:00:05,000 --> 00:00:02,000\nNeplatný\n\n2\n00:00:01,000 --> 00:00:03,000\nAktivní`);
  assert.equal(cues.length, 1);
  assert.equal(getActiveSubtitleCue(cues, 0.5), null);
  assert.equal(getActiveSubtitleCue(cues, 1.0)?.text, 'Aktivní');
  assert.equal(getActiveSubtitleCue(cues, 2.99)?.text, 'Aktivní');
  assert.equal(getActiveSubtitleCue(cues, 3.0), null);
});
