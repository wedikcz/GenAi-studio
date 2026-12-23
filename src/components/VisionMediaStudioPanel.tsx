import {
  Box,
  Download,
  FilePlus2,
  Film,
  Image as ImageIcon,
  Layers,
  Sparkles,
  Upload,
  Wand2,
} from 'lucide-react';
import { type ChangeEvent, useEffect, useMemo, useState } from 'react';
import {
  VISUAL_DIMENSIONS,
  buildExportSlug,
  generateProceduralAiVisual,
  mapThemeToVisualStyle,
  type GeneratedAiVisual,
  type VisualAspectRatio,
  type VisualStylePreset,
} from '../utils/frontierMediaEngine';
import type { VideoAspectRatio } from '../utils/nexusXEngine';
import { runVisualQaAndRegenerate } from '../utils/selfImprovementEngine';
import { VideoFactoryPanel } from './VideoFactoryPanel';
import { Vision3DStudioPanel } from './Vision3DStudioPanel';

export type MediaStudioSubTab = 'video' | 'image' | '3d';

interface VisionMediaStudioPanelProps {
  dbSignedIn: boolean;
  initialTopic?: string;
  initialSubTab?: MediaStudioSubTab;
  embedded?: boolean;
  externalReferenceImageUrl?: string;
  onCreateAsset?: (asset: { path: string; content: string; description: string }) => void;
}

const LOCAL_VISUALS_KEY = 'nexus-v10-ai-visuals-v1';

async function svgToRasterBlob(
  svgString: string,
  width: number,
  height: number,
  mime: 'image/png' | 'image/webp' | 'image/jpeg'
): Promise<Blob> {
  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Nepodařilo se vykreslit SVG do rastru.'));
      el.src = svgUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D kontext není dostupný.');
    if (mime === 'image/jpeg') {
      ctx.fillStyle = '#090d16';
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(img, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Export obrázku selhal.'))),
        mime,
        0.92
      );
    });
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Nepodařilo se převést obrázek.'));
    reader.readAsDataURL(blob);
  });
}

export function VisionMediaStudioPanel({
  dbSignedIn,
  initialTopic = 'Autonomous Ship v10 Zero-Key AI Stack',
  initialSubTab = 'video',
  embedded = false,
  externalReferenceImageUrl,
  onCreateAsset,
}: VisionMediaStudioPanelProps) {
  const [subTab, setSubTab] = useState<MediaStudioSubTab>(initialSubTab);
  const [imgPrompt, setImgPrompt] = useState(initialTopic);
  const [imgAspect, setImgAspect] = useState<VisualAspectRatio>('16:9');
  const [imgStyle, setImgStyle] = useState<VisualStylePreset>('obsidian');
  const [referenceImageUrl, setReferenceImageUrl] = useState<string | undefined>(externalReferenceImageUrl);
  const [useFreeGeminiSvg, setUseFreeGeminiSvg] = useState(false);
  const [generatingImg, setGeneratingImg] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<string | null>(null);
  const [imgNotice, setImgNotice] = useState<string | null>(null);

  const [visuals, setVisuals] = useState<GeneratedAiVisual[]>(() => {
    try {
      const raw = window.localStorage.getItem(LOCAL_VISUALS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as GeneratedAiVisual[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return [generateProceduralAiVisual(initialTopic, { aspectRatio: '16:9', style: 'obsidian' })];
  });
  const [activeVisualId, setActiveVisualId] = useState<string>(visuals[0]?.id ?? '');
  const [bridgeVideoImage, setBridgeVideoImage] = useState<{ dataUrl: string; aspect?: VideoAspectRatio; nonce: number } | null>(null);

  useEffect(() => {
    if (externalReferenceImageUrl) {
      setReferenceImageUrl(externalReferenceImageUrl);
    }
  }, [externalReferenceImageUrl]);

  useEffect(() => {
    if (initialTopic && initialTopic.trim()) {
      setImgPrompt(initialTopic);
    }
  }, [initialTopic]);

  useEffect(() => {
    try {
      window.localStorage.setItem(LOCAL_VISUALS_KEY, JSON.stringify(visuals.slice(0, 12)));
    } catch {
      // ignore quota errors
    }
  }, [visuals]);

  const activeVisual = useMemo(
    () => visuals.find((v) => v.id === activeVisualId) ?? visuals[0],
    [visuals, activeVisualId]
  );

  const handleUploadReference = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 4_000_000) {
      setImgNotice('Referenční obrázek je větší než 4 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setReferenceImageUrl(reader.result);
        setImgNotice(`Nahrán referenční snímek: ${file.name}`);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleGenerateImage = async () => {
    if (generatingImg) return;
    setGeneratingImg(true);
    setImgNotice(null);

    try {
      if (useFreeGeminiSvg) {
        const resp = await fetch('/api/v10/omni/visual', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: `${imgPrompt} (formát ${imgAspect}, styl ${imgStyle})`,
            style: imgStyle === 'blueprint' ? 'architecture' : 'poster',
          }),
        });
        if (resp.ok) {
          const data = (await resp.json()) as { svg?: string };
          if (data.svg && data.svg.includes('<svg')) {
            const dims = VISUAL_DIMENSIONS[imgAspect];
            const gemVis: GeneratedAiVisual = {
              id: `vis_gem_${Date.now().toString(36)}`,
              prompt: imgPrompt,
              title: imgPrompt.slice(0, 48),
              subtitle: 'GEMINI FREE VECTOR SVG',
              aspectRatio: imgAspect,
              style: imgStyle,
              width: dims.w,
              height: dims.h,
              svg: data.svg,
              source: 'gemini-svg',
              createdAt: new Date().toISOString(),
            };
            setVisuals((prev) => [gemVis, ...prev].slice(0, 12));
            setActiveVisualId(gemVis.id);
            setImgNotice('Vygenerován vektorový AI vizuál přes bezplatný serverový Gemini model.');
            return;
          }
        }
        setImgNotice('Serverový Gemini klíč není aktivní — použit Zero-Key AI Visual Studio generátor.');
      }

      const generated = generateProceduralAiVisual(imgPrompt, {
        aspectRatio: imgAspect,
        style: imgStyle,
        referenceImageUrl,
      });
      setVisuals((prev) => [generated, ...prev].slice(0, 12));
      setActiveVisualId(generated.id);
      setImgNotice(`Vygenerován ${imgAspect} vizuál (${generated.width}×${generated.height} px) bez API klíčů.`);
    } finally {
      setGeneratingImg(false);
    }
  };

  const handleDownloadRaster = async (format: 'png' | 'webp' | 'jpeg' | 'svg') => {
    if (!activeVisual || exportingFormat) return;
    setExportingFormat(format);
    setImgNotice(null);
    const slug = buildExportSlug(activeVisual.title, 'nexus-visual');
    try {
      if (format === 'svg') {
        triggerDownload(new Blob([activeVisual.svg], { type: 'image/svg+xml;charset=utf-8' }), `${slug}.svg`);
        setImgNotice(`Stažen vektorový soubor ${slug}.svg`);
        return;
      }
      const mime = format === 'png' ? 'image/png' : format === 'webp' ? 'image/webp' : 'image/jpeg';
      const blob = await svgToRasterBlob(activeVisual.svg, activeVisual.width, activeVisual.height, mime);
      triggerDownload(blob, `${slug}.${format}`);
      setImgNotice(`Stažen obrázek ${slug}.${format} (${Math.round(blob.size / 1024)} KB).`);
    } catch (err) {
      setImgNotice(err instanceof Error ? err.message : 'Export obrázku selhal.');
    } finally {
      setExportingFormat(null);
    }
  };

  const handleDownload4kPng = async () => {
    if (!activeVisual || exportingFormat) return;
    setExportingFormat('png-4k');
    setImgNotice(null);
    const slug = buildExportSlug(activeVisual.title, 'nexus-visual-4k');
    try {
      const isVertical = activeVisual.aspectRatio === '9:16';
      const isSquare = activeVisual.aspectRatio === '1:1';
      const w = isVertical ? 2160 : isSquare ? 3840 : 3840;
      const h = isVertical ? 3840 : isSquare ? 3840 : 2160;
      const blob = await svgToRasterBlob(activeVisual.svg, w, h, 'image/png');
      triggerDownload(blob, `${slug}.png`);
      setImgNotice(`Stažen 4K Ultra-HD plakát ${slug}.png (${w}×${h} px, ${Math.round(blob.size / 1024)} KB)!`);
    } catch (err) {
      setImgNotice(err instanceof Error ? err.message : 'Export 4K obrázku selhal.');
    } finally {
      setExportingFormat(null);
    }
  };

  const handleSendImageToVideo = async () => {
    if (!activeVisual) return;
    try {
      const pngBlob = await svgToRasterBlob(activeVisual.svg, activeVisual.width, activeVisual.height, 'image/png');
      const dataUrl = await blobToDataUrl(pngBlob);
      const videoAr: VideoAspectRatio =
        activeVisual.aspectRatio === '9:16'
          ? '9:16'
          : activeVisual.aspectRatio === '1:1'
            ? '1:1'
            : '16:9';
      setBridgeVideoImage({ dataUrl, aspect: videoAr, nonce: Date.now() });
      setSubTab('video');
      setImgNotice('Obrázek připraven jako pozadí aktivního Video Factory projektu.');
    } catch {
      setImgNotice('Nepodařilo se převést obrázek do Video Factory.');
    }
  };

  const handleRunVisualQa = () => {
    if (!activeVisual) return;
    const qa = runVisualQaAndRegenerate({ visual: activeVisual });
    if (qa.regeneratedVisual) {
      setVisuals((prev) => prev.map((v) => (v.id === activeVisual.id ? qa.regeneratedVisual! : v)));
    }
    setImgNotice(qa.evolution.summary);
  };

  const handleAddVisualToProjectZip = () => {
    if (!activeVisual || !onCreateAsset) return;
    const slug = buildExportSlug(activeVisual.title, 'nexus-visual');
    onCreateAsset({
      path: `frontend/assets/${slug}.svg`,
      content: activeVisual.svg,
      description: `Vygenerovaný AI vizuál (${activeVisual.aspectRatio}, ${activeVisual.style})`,
    });
    setImgNotice(`Vizuál frontend/assets/${slug}.svg přidán do ZIP balíčku projektu.`);
  };

  return (
    <div className="space-y-3 min-w-0">
      {/* Unified Media Studio Header Switcher */}
      <div className="bg-white border border-slate-200 rounded-2xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg text-xs">
          <button
            type="button"
            onClick={() => setSubTab('video')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
              subTab === 'video' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Film className="w-3.5 h-3.5 text-blue-700" />
            <span>Video Factory &amp; Exporty</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('image')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
              subTab === 'image' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5 text-blue-700" />
            <span>AI Obrázky (PNG/WebP/SVG)</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('3d')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
              subTab === '3d' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Box className="w-3.5 h-3.5 text-blue-700" />
            <span>3D Vision (Three.js)</span>
          </button>
        </div>

        <span className="text-[11px] font-mono text-slate-500">
          {subTab === 'video'
            ? 'WebCodecs H.264 MP4 · WebM → MP4 · SHA-256 · ZIP pack'
            : subTab === '3d'
              ? 'Real-time Three.js PBR · Live Vision/Kamera · PNG & H.264 MP4'
              : 'Zero-Key 4K SVG/PNG/WebP Studio + volitelný Gemini Vector'}
        </span>
      </div>

      {subTab === 'video' ? (
        <VideoFactoryPanel
          dbSignedIn={dbSignedIn}
          initialTopic={initialTopic}
          embedded={embedded}
          externalSceneImage={bridgeVideoImage}
          onCreateAsset={onCreateAsset}
        />
      ) : subTab === '3d' ? (
        <Vision3DStudioPanel
          initialTopic={initialTopic}
          referenceImageUrl={referenceImageUrl}
          onSendSnapshotToVideo={(dataUrl, aspect) => {
            setBridgeVideoImage({ dataUrl, aspect: aspect ?? '16:9', nonce: Date.now() });
            setSubTab('video');
          }}
          onCreateAsset={onCreateAsset}
        />
      ) : (
        <div className="space-y-4 min-w-0">
          {/* AI Image Generator Controls */}
          <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-blue-700" />
                <h2 className="text-xs font-bold text-slate-900">
                  All-Visions AI Generátor obrázků &amp; vektorů
                </h2>
              </div>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useFreeGeminiSvg}
                  onChange={(e) => setUseFreeGeminiSvg(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Zkusit Gemini Free SVG (server)
              </label>
            </div>

            {/* SuperCGI 4K Poster Presets */}
            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-gradient-to-r from-slate-950 via-slate-900 to-indigo-950 border border-indigo-500/30 rounded-xl text-white shadow-xs">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded bg-indigo-500/20 text-indigo-300 border border-indigo-400/30">
                  GenAI Studio SuperCGI
                </span>
                <span className="text-xs font-semibold text-slate-100">
                  Autonomous Ship v10 4K Plakáty
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setImgPrompt('Autonomous Ship v10 SuperCGI Flagship Cyber Core & Quantum Shaders');
                    setImgAspect('16:9');
                    setImgStyle('obsidian');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Preset 16:9 4K Plakát
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setImgPrompt('Autonomous Ship v10 SuperCGI Flagship Cyber Core & Quantum Shaders');
                    setImgAspect('9:16');
                    setImgStyle('obsidian');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-indigo-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg transition-colors"
                >
                  Preset 9:16 Shorts
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                aria-label="Zadání AI obrázku"
                value={imgPrompt}
                onChange={(e) => setImgPrompt(e.target.value)}
                placeholder="Popište scénu, plakát, miniaturu nebo schéma architektury…"
                className="flex-1 min-w-0 px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="button"
                disabled={generatingImg}
                onClick={() => void handleGenerateImage()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-blue-700 disabled:bg-slate-400 rounded-lg whitespace-nowrap shrink-0"
              >
                <Wand2 className="w-3.5 h-3.5 shrink-0" />
                {generatingImg ? 'Tvořím…' : 'Generovat AI'}
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px]">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Formát obrázku"
                  value={imgAspect}
                  onChange={(e) => setImgAspect(e.target.value as VisualAspectRatio)}
                  className="px-2.5 py-1.5 text-xs font-mono bg-slate-50 border border-slate-300 rounded-lg"
                >
                  <option value="16:9">16:9 HD</option>
                  <option value="9:16">9:16 Shorts</option>
                  <option value="1:1">1:1 Square</option>
                  <option value="4:3">4:3 Slides</option>
                </select>
                <select
                  aria-label="Styl obrázku"
                  value={imgStyle}
                  onChange={(e) => setImgStyle(e.target.value as VisualStylePreset)}
                  className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                >
                  <option value="obsidian">Obsidian Dark</option>
                  <option value="cobalt">Cobalt Neon</option>
                  <option value="emerald">Emerald Cyber</option>
                  <option value="blueprint">Editorial Light</option>
                </select>
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg cursor-pointer whitespace-nowrap">
                  <Upload className="w-3.5 h-3.5 text-slate-500" />
                  <span>{referenceImageUrl ? 'Změnit referenční foto' : 'Nahrát referenční obrázek'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleUploadReference}
                    className="hidden"
                  />
                </label>
                {referenceImageUrl && (
                  <button
                    type="button"
                    onClick={() => setReferenceImageUrl(undefined)}
                    className="text-red-700 hover:underline whitespace-nowrap"
                  >
                    Odebrat referenci
                  </button>
                )}
              </div>
              <span className="font-mono text-slate-500 whitespace-nowrap">
                Výstup: {VISUAL_DIMENSIONS[imgAspect].w}×{VISUAL_DIMENSIONS[imgAspect].h} px
              </span>
            </div>

            {imgNotice && (
              <div className="px-3 py-2 text-xs rounded-lg border border-blue-200 bg-blue-50 text-blue-900">
                {imgNotice}
              </div>
            )}
          </section>

          {/* Preview + All Image Exports */}
          {activeVisual && (
            <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 truncate">{activeVisual.title}</div>
                  <div className="text-[10px] font-mono text-slate-500">
                    {activeVisual.aspectRatio} · {activeVisual.width}×{activeVisual.height} ·{' '}
                    {activeVisual.source === 'gemini-svg' ? 'Gemini Free SVG' : 'Zero-Key Studio'}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleRunVisualQa}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Visual QA
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSendImageToVideo()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg shrink-0"
                  >
                    <Film className="w-3.5 h-3.5" />
                    Použít ve Video Factory
                  </button>
                </div>
              </div>

              <div className="bg-slate-950 rounded-xl p-3 flex items-center justify-center overflow-hidden">
                <img
                  src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(activeVisual.svg)}`}
                  alt={activeVisual.title}
                  className="max-h-[400px] w-auto rounded-lg shadow-lg"
                />
              </div>

              {/* Export Bar: 4K PNG, PNG, WebP, JPEG, SVG, Add to ZIP */}
              <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={exportingFormat !== null}
                  onClick={() => void handleDownload4kPng()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 disabled:opacity-50 rounded-lg shadow-2xs"
                >
                  <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                  Stáhnout 4K PNG (3840px)
                </button>
                {(['png', 'webp', 'jpeg', 'svg'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    disabled={exportingFormat !== null}
                    onClick={() => void handleDownloadRaster(fmt)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg"
                  >
                    <Download className="w-3.5 h-3.5 text-blue-700" />
                    Stáhnout {fmt.toUpperCase()}
                  </button>
                ))}
                {onCreateAsset && (
                  <button
                    type="button"
                    onClick={handleAddVisualToProjectZip}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg"
                  >
                    <FilePlus2 className="w-3.5 h-3.5" />
                    Přidat SVG do ZIP projektu
                  </button>
                )}
              </div>
            </section>
          )}

          {/* Gallery History */}
          {visuals.length > 1 && (
            <section className="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                <Layers className="w-3.5 h-3.5 text-slate-500" />
                Galerie vygenerovaných vizuálů ({visuals.length})
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {visuals.slice(0, 8).map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setActiveVisualId(v.id)}
                    className={`text-left border rounded-xl p-1.5 transition-colors ${
                      v.id === activeVisual?.id ? 'border-blue-600 bg-blue-50/40' : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="bg-slate-950 rounded-lg aspect-video flex items-center justify-center overflow-hidden mb-1">
                      <img
                        src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(v.svg)}`}
                        alt={v.title}
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <div className="text-[10px] font-medium text-slate-800 truncate">{v.title}</div>
                    <div className="text-[9px] font-mono text-slate-500">
                      {v.aspectRatio} · {mapThemeToVisualStyle(v.style === 'blueprint' ? 'editorial' : v.style)}
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
