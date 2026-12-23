import { evaluateRubricScore } from '../utils/superAgentEngine.ts';

export const ALLOWED_MULTIMODAL_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
  'audio/mpeg',
  'audio/wav',
  'audio/webm',
  'audio/ogg',
  'text/plain',
  'text/markdown',
  'application/json',
]);

export const MAX_ATTACHMENTS = 4;
export const MAX_SINGLE_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const MAX_TOTAL_ATTACHMENT_BYTES = 6 * 1024 * 1024;

export interface RawAttachmentInput {
  name?: string;
  mimeType?: string;
  data?: string;
  note?: string;
}

export interface ValidatedAttachment {
  name: string;
  mimeType: string;
  data: string;
  sizeBytes: number;
  kind: 'image' | 'pdf' | 'audio' | 'text';
  note: string;
}

export function normalizeMimeType(raw: string): string {
  const lower = raw.trim().toLowerCase().split(';')[0];
  if (lower === 'audio/mp3') return 'audio/mpeg';
  if (lower === 'audio/x-wav' || lower === 'audio/wave') return 'audio/wav';
  if (lower === 'image/jpg') return 'image/jpeg';
  return lower;
}

export function estimateBase64Bytes(b64: string): number {
  const cleaned = b64.replace(/\s+/g, '');
  if (!cleaned) return 0;
  const padding = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((cleaned.length * 3) / 4) - padding);
}

export function validateAttachments(rawList: unknown): {
  attachments: ValidatedAttachment[];
  error?: string;
} {
  if (!Array.isArray(rawList) || rawList.length === 0) {
    return { attachments: [] };
  }
  if (rawList.length > MAX_ATTACHMENTS) {
    return { attachments: [], error: `Maximální počet příloh je ${MAX_ATTACHMENTS}.` };
  }

  const out: ValidatedAttachment[] = [];
  let totalBytes = 0;

  for (const item of rawList as RawAttachmentInput[]) {
    if (!item || typeof item !== 'object') continue;
    const rawName = typeof item.name === 'string' ? item.name.trim() : 'priloha';
    const safeName = rawName.replace(/[^a-zA-Z0-9._\-\u00C0-\u024F ]/g, '_').slice(0, 120) || 'priloha';
    const mimeType = normalizeMimeType(typeof item.mimeType === 'string' ? item.mimeType : '');
    if (!ALLOWED_MULTIMODAL_MIMES.has(mimeType)) {
      return { attachments: [], error: `Nepodporovaný typ souboru: ${mimeType || 'neznámý'}.` };
    }
    const rawData = typeof item.data === 'string' ? item.data.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '') : '';
    if (!rawData || !/^[A-Za-z0-9+/=]+$/.test(rawData)) {
      return { attachments: [], error: `Neplatná base64 data u souboru ${safeName}.` };
    }
    const sizeBytes = estimateBase64Bytes(rawData);
    if (sizeBytes === 0 || sizeBytes > MAX_SINGLE_ATTACHMENT_BYTES) {
      return { attachments: [], error: `Soubor ${safeName} přesahuje limit 5 MB.` };
    }
    totalBytes += sizeBytes;
    if (totalBytes > MAX_TOTAL_ATTACHMENT_BYTES) {
      return { attachments: [], error: 'Celková velikost příloh přesahuje limit 6 MB.' };
    }

    const kind: ValidatedAttachment['kind'] = mimeType.startsWith('image/')
      ? 'image'
      : mimeType === 'application/pdf'
        ? 'pdf'
        : mimeType.startsWith('audio/')
          ? 'audio'
          : 'text';

    out.push({
      name: safeName,
      mimeType,
      data: rawData,
      sizeBytes,
      kind,
      note: typeof item.note === 'string' ? item.note.trim().slice(0, 300) : '',
    });
  }

  return { attachments: out };
}

export function extractAndSanitizeSvg(rawText: string): string | null {
  const fenced = rawText.match(/```(?:svg|xml)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : rawText).trim();
  const start = candidate.search(/<svg\b/i);
  const end = candidate.toLowerCase().lastIndexOf('</svg>');
  if (start === -1 || end === -1 || end <= start) return null;

  let svg = candidate.slice(start, end + 6);
  // Strip executable / active elements and dangerous attributes
  svg = svg.replace(/<script\b[\s\S]*?<\/script>/gi, '');
  svg = svg.replace(/<foreignObject\b[\s\S]*?<\/foreignObject>/gi, '');
  svg = svg.replace(/<(?:iframe|object|embed|link|meta)\b[^>]*\/?>/gi, '');
  svg = svg.replace(/<\/(?:iframe|object|embed)>/gi, '');
  svg = svg.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  svg = svg.replace(
    /\s+(?:xlink:)?href\s*=\s*(?:"\s*(?:javascript|vbscript|data:text\/html)[^"]*"|'\s*(?:javascript|vbscript|data:text\/html)[^']*')/gi,
    ''
  );
  svg = svg.replace(/\s+src\s*=\s*(?:"\s*(?:javascript|vbscript)[^"]*"|'\s*(?:javascript|vbscript)[^']*')/gi, '');

  if (!/^<svg\b/i.test(svg) || !/<\/svg>$/i.test(svg)) return null;
  if (!/\bxmlns\s*=/i.test(svg)) {
    svg = svg.replace(/^<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  return svg;
}

export interface CalibratedRubricResult {
  source: 'gemini-decision-2' | 'deterministic-rubric';
  total: number;
  safeToShipProbability: number | null;
  recommendedAction: string;
  dimensions: {
    security: number;
    completeness: number;
    actionability: number;
    grounding: number;
    clarity: number;
  };
  confidence: number;
  notes: string[];
}

export function buildDeterministicRubric(
  prompt: string,
  answer: string,
  hasToolEvidence: boolean,
  hasCodeOrPatch: boolean
): CalibratedRubricResult {
  const promptRequiresSecurity = /auth|jwt|rbac|ssrf|bezpeč|security|secret|tls|firewall|audit/i.test(prompt);
  const base = evaluateRubricScore(answer, { hasToolEvidence, hasCodeOrPatch, promptRequiresSecurity });
  return {
    source: 'deterministic-rubric',
    total: base.total,
    safeToShipProbability: null,
    recommendedAction: base.total >= 80 ? 'ready_to_apply' : 'refine_with_tools',
    dimensions: {
      security: Math.round((base.security / 25) * 100),
      completeness: Math.round((base.completeness / 25) * 100),
      actionability: Math.round((base.actionability / 20) * 100),
      grounding: Math.round((base.toolGrounding / 15) * 100),
      clarity: Math.round((base.clarity / 15) * 100),
    },
    confidence: 0.72,
    notes: base.critiques.length > 0 ? base.critiques : ['Výstup splňuje všechny deterministické body rubriky.'],
  };
}

export function sanitizeExportFilename(title: string, ext: 'md' | 'json'): string {
  const slug = title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `${slug || 'omni-session'}.${ext}`;
}

export function formatOmniSessionMarkdown(session: {
  title: string;
  mode: string;
  engine: string;
  thinkingLevel: string;
  rubricScore: number;
  messages: Array<Record<string, unknown>>;
  artifacts: Array<Record<string, unknown>>;
  multimodalNotes: Array<Record<string, unknown>>;
}): string {
  const lines: string[] = [
    `# ${session.title}`,
    '',
    `- **Režim**: ${session.mode}`,
    `- **Engine**: ${session.engine}`,
    `- **Thinking**: ${session.thinkingLevel}`,
    `- **Rubrika**: ${session.rubricScore}/100`,
    '',
  ];
  if (session.multimodalNotes.length > 0) {
    lines.push('## Multimodální přílohy');
    for (const note of session.multimodalNotes) {
      lines.push(`- \`${String(note.name || 'soubor')}\` (${String(note.mimeType || '')})`);
    }
    lines.push('');
  }
  lines.push('## Konverzace');
  for (const msg of session.messages) {
    const role = msg.role === 'user' ? 'Uživatel' : 'Omni Studio';
    lines.push(`### ${role}`, '', String(msg.text || ''), '');
  }
  if (session.artifacts.length > 0) {
    lines.push('## Artefakty');
    for (const art of session.artifacts) {
      lines.push(`### ${String(art.title || art.kind || 'Artefakt')}`, '');
      if (art.content) {
        lines.push('```', String(art.content), '```', '');
      }
    }
  }
  return lines.join('\n');
}
