import type { ComputerPaneTab } from './manusStudioHelpers';
import type { VideoAspectRatio, VideoProjectDef, VideoScene, VideoTheme } from './nexusXEngine';

export interface SlashHelperDef {
  command: string;
  label: string;
  description: string;
  workflowId: string;
  targetComputerTab: ComputerPaneTab;
  template: string;
}

export const SLASH_HELPERS: SlashHelperDef[] = [
  {
    command: '/image',
    label: 'AI Generátor obrázků',
    description: 'Vytvoří plakát, architekturu nebo miniaturu (PNG/WebP/SVG)',
    workflowId: 'wf_video_factory',
    targetComputerTab: 'video',
    template: 'Vygeneruj vizuální AI grafiku (PNG/SVG) pro téma: ',
  },
  {
    command: '/video',
    label: 'Video Factory + Export',
    description: '9:16 nebo 16:9 video, WebM/MP4, SRT/VTT, MoviePy & ZIP',
    workflowId: 'wf_video_factory',
    targetComputerTab: 'video',
    template: 'Vytvoř kompletní video storyboard s titulky SRT/VTT a MoviePy skriptem na téma: ',
  },
  {
    command: '/vision',
    label: 'All-Visions Analýza',
    description: 'Rozbor nahraného obrázku, screenshotu UI, PDF nebo audia',
    workflowId: 'wf_autonomous_squad',
    targetComputerTab: 'steps',
    template: 'Analyzuj přiložený obrázek/dokument, popiš architekturu a navrhni konkrétní kroky: ',
  },
  {
    command: '/research',
    label: 'Frontier Deep Research',
    description: 'Hloubkový výzkum s ověřením faktů a RL-Thinking kritikou',
    workflowId: 'wf_autonomous_squad',
    targetComputerTab: 'steps',
    template: 'Proveď vícefázový Deep Research a vypracuj strukturovaný report pro: ',
  },
  {
    command: '/osint',
    label: 'OSINT & TLS/DMARC Audit',
    description: 'Pasivní DNS, MX, DMARC a SSRF bezpečnostní audit domény',
    workflowId: 'wf_osint_audit',
    targetComputerTab: 'terminal',
    template: 'Proveď pasivní OSINT audit (DNS, SPF, DMARC, TLS) domény ',
  },
  {
    command: '/mcp',
    label: 'MCP Plugin Forge',
    description: 'Vygeneruje nový bezpečný Python MCP plugin do ZIP archivu',
    workflowId: 'wf_plugin_forge',
    targetComputerTab: 'diff',
    template: 'Navrhni nový bezklíčový Python MCP plugin s validací vstupů pro: ',
  },
  {
    command: '/patch',
    label: 'Repo Patch & Diff',
    description: 'Navrhne konkrétní diff opravu v souborech projektu',
    workflowId: 'wf_patch_review',
    targetComputerTab: 'diff',
    template: 'Zkontroluj vybrané soubory repozitáře a navrhni bezpečný patch pro: ',
  },
  {
    command: '/security',
    label: 'Guardrail & RBAC Audit',
    description: 'Kontrola RS256 JWT, SSRF, PII redakce a Docker izolace',
    workflowId: 'wf_patch_review',
    targetComputerTab: 'memory',
    template: 'Proveď bezpečnostní audit (RBAC, SSRF, JWT, PII guardrails) pro: ',
  },
  {
    command: '/assemble',
    label: 'Live Module & Graph Assembler',
    description: 'Sestaví nové ZIP moduly, Image-to-Code blueprint a workflow graf',
    workflowId: 'wf_self_improve_assemble',
    targetComputerTab: 'assembler',
    template: 'Sestav nový bezklíčový modul a workflow graf (včetně Image/PDF/Audio specifikace) pro: ',
  },
  {
    command: '/reprogram',
    label: 'Smart Agent Reprogrammer',
    description: 'Přeprogramuje prompty a dovednosti SuperAgentů podle RL skóre s rollbackem',
    workflowId: 'wf_self_improve_assemble',
    targetComputerTab: 'assembler',
    template: 'Přeprogramuj agenty a optimalizuj jejich RL dovednosti pro cíl: ',
  },
  {
    command: '/regenerate',
    label: 'Auto-Regenerátor & Self-Heal',
    description: 'Automaticky opraví chybné patche, JSON/YAML konfigurace a video scény',
    workflowId: 'wf_self_improve_assemble',
    targetComputerTab: 'assembler',
    template: 'Spusť automatickou samoléčbu a regeneraci chyb v projektu a vizuálech: ',
  },
  {
    command: '/evolve',
    label: 'Frontier Multi-Evolution Arena',
    description: 'Paralelní turnaj generací s křížením agentů, RL Pareto výběrem a destilací genů',
    workflowId: 'wf_self_improve_assemble',
    targetComputerTab: 'assembler',
    template: 'Spusť 3-generační multi-evoluční turnaj (křížení SuperAgentů + Pareto RL + validace ZIP) pro: ',
  },
];

export interface VisionAttachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  base64Data: string;
  previewUrl?: string;
}

export function isImageMime(mimeType: string): boolean {
  return mimeType.toLowerCase().startsWith('image/');
}

export function enhanceStudioPrompt(
  rawPrompt: string,
  contextPaths: string[] = [],
  attachments: VisionAttachment[] = []
): string {
  const base = rawPrompt.trim();
  if (!base) {
    return 'Proveď komplexní architektonický a bezpečnostní audit projektu Autonomous Ship v10 a navrhni prioritní patche i vizuální shrnutí.';
  }

  const additions: string[] = [];
  if (contextPaths.length > 0 && !contextPaths.some((p) => base.includes(p))) {
    additions.push(`Zahrň analýzu souborů: ${contextPaths.join(', ')}.`);
  }
  if (attachments.length > 0) {
    const names = attachments.map((a) => `${a.name} (${a.mimeType})`).join(', ');
    additions.push(`Využij přiložený multimodální vstup: ${names}.`);
  }
  if (!/rl|kritik|ověřen|bezpečnost|ssrf|patch|srt|moviepy/i.test(base)) {
    additions.push('Výstup strukturuj s konkrétními kroky, ověřením bezpečnosti (zero-key / RBAC / SSRF) a měřitelnými doporučeními.');
  }
  return additions.length > 0 ? `${base}\n\n${additions.join(' ')}` : base;
}

// --- AI Image & SVG Procedural Engine (Zero-Key + Optional Gemini SVG Upgrade) ---

export type VisualAspectRatio = '16:9' | '9:16' | '1:1' | '4:3';
export type VisualStylePreset = 'obsidian' | 'cobalt' | 'emerald' | 'blueprint';

export interface GeneratedAiVisual {
  id: string;
  prompt: string;
  title: string;
  subtitle: string;
  aspectRatio: VisualAspectRatio;
  style: VisualStylePreset;
  width: number;
  height: number;
  svg: string;
  source: 'zero-key-studio' | 'gemini-svg';
  referenceImageUrl?: string;
  createdAt: string;
}

export const VISUAL_DIMENSIONS: Record<VisualAspectRatio, { w: number; h: number; label: string }> = {
  '16:9': { w: 1280, h: 720, label: '16:9 HD Landscape' },
  '9:16': { w: 720, h: 1280, label: '9:16 Vertical Shorts' },
  '1:1': { w: 1024, h: 1024, label: '1:1 Social Square' },
  '4:3': { w: 1024, h: 768, label: '4:3 Presentation' },
};

const VISUAL_THEMES: Record<
  VisualStylePreset,
  { bg1: string; bg2: string; accent: string; accent2: string; card: string; text: string; muted: string; grid: string }
> = {
  obsidian: {
    bg1: '#070b14',
    bg2: '#111827',
    accent: '#38bdf8',
    accent2: '#818cf8',
    card: 'rgba(15, 23, 42, 0.84)',
    text: '#f8fafc',
    muted: '#94a3b8',
    grid: 'rgba(148, 163, 184, 0.08)',
  },
  cobalt: {
    bg1: '#091633',
    bg2: '#172554',
    accent: '#60a5fa',
    accent2: '#34d399',
    card: 'rgba(15, 29, 68, 0.84)',
    text: '#f8fafc',
    muted: '#bfdbfe',
    grid: 'rgba(147, 197, 253, 0.09)',
  },
  emerald: {
    bg1: '#041f18',
    bg2: '#064e3b',
    accent: '#34d399',
    accent2: '#fbbf24',
    card: 'rgba(6, 44, 34, 0.84)',
    text: '#ecfdf5',
    muted: '#a7f3d0',
    grid: 'rgba(110, 231, 183, 0.09)',
  },
  blueprint: {
    bg1: '#f8fafc',
    bg2: '#e2e8f0',
    accent: '#1d4ed8',
    accent2: '#0f172a',
    card: 'rgba(255, 255, 255, 0.94)',
    text: '#0f172a',
    muted: '#475569',
    grid: 'rgba(29, 78, 216, 0.08)',
  },
};

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapTextLines(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (candidate.length > maxChars && current) {
      lines.push(current);
      current = w;
      if (lines.length >= maxLines) break;
    } else {
      current = candidate;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  return lines;
}

export function generateProceduralAiVisual(
  prompt: string,
  opts: {
    aspectRatio?: VisualAspectRatio;
    style?: VisualStylePreset;
    referenceImageUrl?: string;
  } = {}
): GeneratedAiVisual {
  const cleanPrompt = prompt.trim() || 'Autonomous Ship v10 Zero-Key AI Architecture';
  const aspectRatio = opts.aspectRatio || '16:9';
  const style = opts.style || 'obsidian';
  const { w, h } = VISUAL_DIMENSIONS[aspectRatio];
  const pal = VISUAL_THEMES[style];

  const titleLines = wrapTextLines(cleanPrompt, aspectRatio === '9:16' ? 20 : 28, 3);
  const subtitle = 'NEXUS X FRONTIER · ZERO-KEY VISUAL STUDIO';
  const keywords = cleanPrompt
    .replace(/[^a-zA-Z0-9áčďéěíňóřšťúůýžÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ\s-]/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 3)
    .slice(0, 4);
  const badges = keywords.length >= 2 ? keywords : ['SuperAgents', 'RL-Thinking', 'Zero-Key', '4K Vector'];

  const pad = Math.round(w * 0.08);
  const headFont = Math.round(w * (aspectRatio === '9:16' ? 0.072 : 0.052));
  const headLineHeight = Math.round(headFont * 1.18);
  const startY = Math.round(h * (aspectRatio === '9:16' ? 0.34 : 0.36));

  // Build deterministic aura & architectural node network from prompt hash
  let seed = 2166136261;
  for (let i = 0; i < cleanPrompt.length; i++) {
    seed ^= cleanPrompt.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }
  const orbX = Math.round(w * (0.25 + ((Math.abs(seed) % 50) / 100)));
  const orbY = Math.round(h * (0.25 + ((Math.abs(seed >> 4) % 45) / 100)));

  const nodeY = Math.round(h * 0.74);
  const nodeW = Math.round((w - pad * 2 - 36) / Math.min(3, badges.length));
  const nodesSvg = badges
    .slice(0, 3)
    .map((label, idx) => {
      const nx = pad + idx * (nodeW + 18);
      return `<g>
        <rect x="${nx}" y="${nodeY}" width="${nodeW}" height="${Math.round(h * 0.1)}" rx="14" fill="${pal.card}" stroke="${pal.accent}" stroke-opacity="0.38" stroke-width="1.5" />
        <circle cx="${nx + 22}" cy="${nodeY + Math.round(h * 0.05)}" r="5" fill="${idx % 2 === 0 ? pal.accent : pal.accent2}" />
        <text x="${nx + 38}" y="${nodeY + Math.round(h * 0.05) + 5}" fill="${pal.text}" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="${Math.round(w * 0.02)}" font-weight="600">${escapeXml(label.slice(0, 16))}</text>
      </g>`;
    })
    .join('\n');

  const safeRefImage =
    opts.referenceImageUrl && /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(opts.referenceImageUrl)
      ? `<image href="${opts.referenceImageUrl}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="xMidYMid slice" opacity="0.28" />`
      : '';

  const titleSvg = titleLines
    .map(
      (ln, idx) =>
        `<text x="${pad}" y="${startY + idx * headLineHeight}" fill="${pal.text}" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="${headFont}" font-weight="800" letter-spacing="-0.02em">${escapeXml(ln)}</text>`
    )
    .join('\n');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
  <defs>
    <linearGradient id="bgGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${pal.bg1}" />
      <stop offset="100%" stop-color="${pal.bg2}" />
    </linearGradient>
    <radialGradient id="aura1" cx="50%" cy="50%" r="55%">
      <stop offset="0%" stop-color="${pal.accent}" stop-opacity="0.34" />
      <stop offset="100%" stop-color="${pal.accent}" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="aura2" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${pal.accent2}" stop-opacity="0.26" />
      <stop offset="100%" stop-color="${pal.accent2}" stop-opacity="0" />
    </radialGradient>
    <pattern id="gridPat" width="64" height="64" patternUnits="userSpaceOnUse">
      <path d="M 64 0 L 0 0 0 64" fill="none" stroke="${pal.grid}" stroke-width="1" />
    </pattern>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#bgGrad)" />
  ${safeRefImage}
  <rect width="${w}" height="${h}" fill="url(#gridPat)" />
  <circle cx="${orbX}" cy="${orbY}" r="${Math.round(w * 0.42)}" fill="url(#aura1)" />
  <circle cx="${w - orbX}" cy="${h - Math.round(orbY * 0.5)}" r="${Math.round(w * 0.36)}" fill="url(#aura2)" />
  <rect x="${pad}" y="${Math.round(h * 0.1)}" width="56" height="5" rx="2.5" fill="${pal.accent}" />
  <text x="${pad}" y="${Math.round(h * 0.16)}" fill="${pal.accent}" font-family="JetBrains Mono, monospace" font-size="${Math.round(w * 0.017)}" font-weight="700" letter-spacing="0.1em">${escapeXml(subtitle)}</text>
  ${titleSvg}
  <text x="${pad}" y="${startY + titleLines.length * headLineHeight + 28}" fill="${pal.muted}" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="${Math.round(w * 0.024)}" font-weight="500">Vektorový &amp; rastrový export (PNG · WebP · SVG) · Připraveno pro Video Factory</text>
  ${nodesSvg}
</svg>`;

  return {
    id: `vis_${Date.now().toString(36)}`,
    prompt: cleanPrompt,
    title: titleLines[0] || cleanPrompt.slice(0, 48),
    subtitle,
    aspectRatio,
    style,
    width: w,
    height: h,
    svg,
    source: 'zero-key-studio',
    referenceImageUrl: opts.referenceImageUrl,
    createdAt: new Date().toISOString(),
  };
}

// --- Video Export Helpers (VTT, FFmpeg Shell, Download Pack Manifest) ---

function formatVttTime(sec: number): string {
  const whole = Math.floor(sec);
  const ms = Math.round((sec - whole) * 1000);
  const hh = String(Math.floor(whole / 3600)).padStart(2, '0');
  const mm = String(Math.floor((whole % 3600) / 60)).padStart(2, '0');
  const ss = String(whole % 60).padStart(2, '0');
  return `${hh}:${mm}:${ss}.${String(ms).padStart(3, '0')}`;
}

export function generateVttSubtitles(scenes: VideoScene[]): string {
  let cursor = 0;
  const cues = scenes
    .map((sc, idx) => {
      const start = cursor;
      const end = cursor + Math.max(1, sc.durationSec);
      cursor = end;
      return `${idx + 1}\n${formatVttTime(start)} --> ${formatVttTime(end)}\n${sc.narration || sc.headline}`;
    })
    .join('\n\n');
  return `WEBVTT\n\n${cues}\n`;
}

export function buildExportSlug(title: string, fallback = 'nexus-x-media'): string {
  return (
    title
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 44) || fallback
  );
}

export function generateFfmpegExportScript(
  project: Pick<VideoProjectDef, 'title' | 'aspectRatio' | 'fps' | 'scenes'>
): string {
  const slug = buildExportSlug(project.title);
  const [w, h] =
    project.aspectRatio === '16:9' ? [1920, 1080] : project.aspectRatio === '1:1' ? [1080, 1080] : [1080, 1920];
  return `#!/usr/bin/env bash
set -euo pipefail
# NEXUS X Video Factory — Offline FFmpeg Export Pipeline (zero API keys)
# Title: ${project.title}
# Format: ${project.aspectRatio} (${w}x${h} @ ${project.fps}fps)

INPUT_VIDEO="\${1:-${slug}.webm}"
OUT_PREFIX="${slug}"

echo "[1/3] Konverze na H.264 MP4 + vypálení SRT titulků..."
ffmpeg -y -i "$INPUT_VIDEO" \\
  -vf "scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,subtitles=titulky.srt" \\
  -c:v libx264 -preset medium -crf 18 -pix_fmt yuv420p -r ${project.fps} \\
  "\${OUT_PREFIX}_1080p.mp4"

echo "[2/3] Export VP9 WebM s alfa kompatibilitou..."
ffmpeg -y -i "$INPUT_VIDEO" -c:v libvpx-vp9 -crf 24 -b:v 0 "\${OUT_PREFIX}_vp9.webm"

echo "[3/3] Export animovaného GIF náhledu (15 fps)..."
ffmpeg -y -i "\${OUT_PREFIX}_1080p.mp4" \\
  -vf "fps=15,scale=540:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse" \\
  "\${OUT_PREFIX}_preview.gif"

echo "Hotovo: \${OUT_PREFIX}_1080p.mp4, \${OUT_PREFIX}_vp9.webm, \${OUT_PREFIX}_preview.gif"
`;
}

export function mapThemeToVisualStyle(theme: VideoTheme): VisualStylePreset {
  if (theme === 'editorial') return 'blueprint';
  if (theme === 'cobalt') return 'cobalt';
  if (theme === 'emerald') return 'emerald';
  return 'obsidian';
}
