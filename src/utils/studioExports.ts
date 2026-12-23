// Universal AI Output Export Utilities for GenAI Studio
// Exports individual messages, code patches/artifacts, Markdown, JSON,
// and one-click ZIP bundles with Web Crypto SHA256SUMS.txt integrity manifest.

import JSZip from 'jszip';
import type { ReasoningMessage } from '../components/ArchitectAiView';
import { buildExportSlug } from './frontierMediaEngine';
import type { StudioArtifact, StudioRunRecord } from './superAgentEngine';
import type { SuperPowerDef } from './superPowerEngine';

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function sha256Text(text: string): Promise<string> {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function buildRunMarkdown(run: StudioRunRecord): string {
  const lines: string[] = [
    `# ${run.workflowName}`,
    '',
    `- **Prompt:** ${run.prompt}`,
    `- **Engine:** ${run.engineLabel}`,
    `- **RL skóre:** ${run.rlScoreInitial} → ${run.rlScoreFinal}/100`,
    `- **Vytvořeno:** ${run.createdAt}`,
    '',
    '## Finální výstup',
    '',
    run.finalAnswer || '(prázdný výstup)',
    '',
  ];

  if (run.steps.length > 0) {
    lines.push('## Kroky agentů', '');
    for (const s of run.steps) {
      lines.push(`### ${s.agentName} (${s.role})`, '');
      lines.push(s.output || '', '');
    }
  }

  if (run.artifacts.length > 0) {
    lines.push('## Vygenerované artefakty a patche', '');
    for (const a of run.artifacts) {
      const target = a.path || a.title || a.id;
      lines.push(`### ${target}`, '', '```', a.content, '```', '');
    }
  }

  return lines.join('\n');
}

export function downloadRunMarkdown(run: StudioRunRecord): void {
  const slug = buildExportSlug(run.prompt, 'studio-output');
  const md = buildRunMarkdown(run);
  triggerDownload(new Blob([md], { type: 'text/markdown;charset=utf-8' }), `${slug}.md`);
}

export function downloadRunJson(run: StudioRunRecord): void {
  const slug = buildExportSlug(run.prompt, 'studio-output');
  const json = JSON.stringify(run, null, 2);
  triggerDownload(new Blob([json], { type: 'application/json;charset=utf-8' }), `${slug}.json`);
}

export function downloadMessageMarkdown(msg: ReasoningMessage): void {
  const slug = buildExportSlug(msg.prompt || msg.answer || 'message', 'chat-msg');
  const md = [
    `# Chat výstup (${msg.role})`,
    '',
    msg.prompt ? `**Prompt:** ${msg.prompt}\n` : '',
    msg.runtimeLabel ? `**Engine:** ${msg.runtimeLabel}\n` : '',
    msg.thoughts?.length ? `## Úvahy\n\n${msg.thoughts.join('\n\n')}\n` : '',
    `## Odpověď\n\n${msg.answer || msg.error || ''}`,
  ]
    .filter(Boolean)
    .join('\n');
  triggerDownload(new Blob([md], { type: 'text/markdown;charset=utf-8' }), `${slug}.md`);
}

export function downloadMessageJson(msg: ReasoningMessage): void {
  const slug = buildExportSlug(msg.prompt || msg.answer || 'message', 'chat-msg');
  triggerDownload(
    new Blob([JSON.stringify(msg, null, 2)], { type: 'application/json;charset=utf-8' }),
    `${slug}.json`
  );
}

export function downloadArtifactFile(artifact: StudioArtifact): void {
  const safeBase = (artifact.path || artifact.title || artifact.id)
    .replace(/^\/+/, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 80);
  const ext = safeBase.includes('.') ? '' : '.txt';
  triggerDownload(
    new Blob([artifact.content], { type: 'text/plain;charset=utf-8' }),
    `${safeBase}${ext}`
  );
}

export async function downloadAllOutputsZip(options: {
  activeRun: StudioRunRecord | null;
  messages: ReasoningMessage[];
  runs?: StudioRunRecord[];
  superPowers?: SuperPowerDef[];
}): Promise<{ fileCount: number; filename: string; sizeBytes: number }> {
  const zip = new JSZip();
  const checksums: string[] = [];

  const addTextFile = async (path: string, content: string) => {
    zip.file(path, content);
    const hash = await sha256Text(content);
    checksums.push(`${hash}  ${path}`);
  };

  let fileCount = 0;

  if (options.activeRun) {
    await addTextFile('active-run/report.md', buildRunMarkdown(options.activeRun));
    await addTextFile('active-run/data.json', JSON.stringify(options.activeRun, null, 2));
    fileCount += 2;

    for (let i = 0; i < options.activeRun.artifacts.length; i++) {
      const art = options.activeRun.artifacts[i];
      const safeRel = (art.path || `${art.id || `artifact_${i + 1}`}.txt`)
        .replace(/\\/g, '/')
        .replace(/\.\.+/g, '')
        .replace(/^\/+/, '');
      await addTextFile(`artifacts/${safeRel}`, art.content);
      fileCount++;
    }
  }

  if (options.messages.length > 0) {
    const transcriptMd = options.messages
      .map((m, idx) => {
        const heading = `## ${idx + 1}. ${m.role === 'user' ? 'Uživatel' : 'Asistent'}`;
        return [
          heading,
          m.prompt ? `**Zadání:** ${m.prompt}` : '',
          m.runtimeLabel ? `*Engine: ${m.runtimeLabel}*` : '',
          m.thoughts?.length ? `\n> **Thinking:** ${m.thoughts.join(' / ')}` : '',
          `\n${m.answer || m.error || ''}`,
        ]
          .filter(Boolean)
          .join('\n');
      })
      .join('\n\n---\n\n');
    await addTextFile('chat/transcript.md', transcriptMd);
    await addTextFile('chat/messages.json', JSON.stringify(options.messages, null, 2));
    fileCount += 2;
  }

  if (options.runs && options.runs.length > 0) {
    await addTextFile('history/studio-runs.json', JSON.stringify(options.runs, null, 2));
    fileCount++;
  }

  if (options.superPowers && options.superPowers.length > 0) {
    await addTextFile('superpowers/custom-superpowers.json', JSON.stringify(options.superPowers, null, 2));
    fileCount++;
  }

  if (fileCount === 0) {
    await addTextFile(
      'README.md',
      '# Autonomous Ship v10 — AI Studio Export\n\nZatím nebyly vygenerovány žádné výstupy. Spusťte úkol v GenAI Studiu a export opakujte.\n'
    );
    fileCount++;
  }

  zip.file('SHA256SUMS.txt', checksums.join('\n') + '\n');
  fileCount++;

  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  const slug = buildExportSlug(options.activeRun?.prompt || 'genai-studio', 'nexus-all-outputs');
  const filename = `${slug}-bundle.zip`;
  triggerDownload(blob, filename);
  return { fileCount, filename, sizeBytes: blob.size };
}
