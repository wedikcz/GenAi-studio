// Pure SRT and WebVTT subtitle parser & cue lookup for Video Factory burn-in.

export interface SubtitleCue {
  index: number;
  startSec: number;
  endSec: number;
  text: string;
}

function parseTimestampToSec(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  const parts = cleaned.split(':');
  if (parts.length === 3) {
    const h = Number(parts[0]);
    const m = Number(parts[1]);
    const s = Number(parts[2]);
    if (![h, m, s].every(Number.isFinite) || h < 0 || m < 0 || s < 0) return null;
    return h * 3600 + m * 60 + s;
  }
  if (parts.length === 2) {
    const m = Number(parts[0]);
    const s = Number(parts[1]);
    if (![m, s].every(Number.isFinite) || m < 0 || s < 0) return null;
    return m * 60 + s;
  }
  return null;
}

export function parseSrtOrVtt(input: string): SubtitleCue[] {
  const normalized = input.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return [];

  const blocks = normalized.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;
    if (/^WEBVTT\b/i.test(lines[0]) || /^NOTE\b/i.test(lines[0])) continue;

    const timingIdx = lines.findIndex((l) => l.includes('-->'));
    if (timingIdx === -1) continue;

    const [rawStart, rawEndPart] = lines[timingIdx].split('-->');
    const rawEnd = (rawEndPart || '').trim().split(/\s+/)[0];
    const startSec = parseTimestampToSec(rawStart || '');
    const endSec = parseTimestampToSec(rawEnd || '');
    if (startSec === null || endSec === null || endSec <= startSec) continue;

    const text = lines
      .slice(timingIdx + 1)
      .join(' ')
      .replace(/<[^>]+>/g, '')
      .trim();
    if (!text) continue;

    cues.push({
      index: cues.length + 1,
      startSec,
      endSec,
      text,
    });
  }

  return cues.sort((a, b) => a.startSec - b.startSec);
}

export function getActiveSubtitleCue(cues: SubtitleCue[], elapsedSec: number): SubtitleCue | null {
  if (!cues.length || !Number.isFinite(elapsedSec)) return null;
  for (const cue of cues) {
    if (elapsedSec >= cue.startSec && elapsedSec < cue.endSec) {
      return cue;
    }
  }
  return null;
}
