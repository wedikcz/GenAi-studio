import JSZip from 'jszip';
import {
  Archive,
  Download,
  FilePlus2,
  Film,
  Image as ImageIcon,
  Mic,
  Pause,
  Play,
  Plus,
  Radio,
  Save,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
  Sparkles,
  Rocket,
  X,
} from 'lucide-react';
import { type ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { nexusFetch } from '../lib/apiClient';
import {
  buildExportSlug,
  generateFfmpegExportScript,
  generateVttSubtitles,
} from '../utils/frontierMediaEngine';
import {
  generateMoviePy2Script,
  generateSrtSubtitles,
  generateVideoStoryboard,
  getVideoThemePalette,
  type VideoAspectRatio,
  type VideoProjectDef,
  type VideoScene,
  type VideoTheme,
} from '../utils/nexusXEngine';
import {
  AUTONOMOUS_SHIP_SHOWCASE_PROJECT,
  cinematicAudio,
  drawSuperCgiStoryboardFrame,
  type SuperCgiMode,
} from '../utils/superCgiRenderer';
import { parseSrtOrVtt, type SubtitleCue } from '../utils/subtitleUtils';
import {
  computeBlobSha256,
  encodeCanvasToMp4,
  probeWebCodecsCapabilities,
  startLiveWebCodecsMp4Recording,
  transcodeWebmBlobToMp4,
  type LiveMp4RecorderHandle,
  type WebCodecsCapabilities,
} from '../utils/webCodecsMp4';

interface VideoFactoryPanelProps {
  dbSignedIn: boolean;
  initialTopic?: string;
  embedded?: boolean;
  externalSceneImage?: { dataUrl: string; aspect?: VideoAspectRatio; nonce: number } | null;
  onCreateAsset?: (asset: { path: string; content: string; description: string }) => void;
}

const LOCAL_VIDEOS_KEY = 'nexus-v10-video-projects-v1';

const ASPECT_DIMENSIONS: Record<VideoAspectRatio, { w: number; h: number }> = {
  '9:16': { w: 540, h: 960 },
  '16:9': { w: 960, h: 540 },
  '1:1': { w: 720, h: 720 },
};

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawStoryboardFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  project: VideoProjectDef,
  elapsedSec: number,
  imageCache?: Map<string, HTMLImageElement>,
  burnSubtitles: boolean = true
): void {
  const palette = getVideoThemePalette(project.theme);
  const totalDur = Math.max(1, project.scenes.reduce((s, sc) => s + Math.max(1, sc.durationSec), 0));
  const clamped = Math.max(0, Math.min(totalDur - 0.001, elapsedSec));

  let cursor = 0;
  let activeScene = project.scenes[0];
  let sceneTime = 0;
  for (const sc of project.scenes) {
    const d = Math.max(1, sc.durationSec);
    if (clamped >= cursor && clamped < cursor + d) {
      activeScene = sc;
      sceneTime = clamped - cursor;
      break;
    }
    cursor += d;
  }

  const scDur = Math.max(1, activeScene.durationSec);
  const progress = Math.min(1, sceneTime / scDur);
  const easeOut = 1 - Math.pow(1 - Math.min(1, sceneTime / 0.65), 3);

  // Background gradient
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, palette.bg);
  grad.addColorStop(1, project.theme === 'editorial' ? '#e2e8f0' : '#020617');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Optional uploaded or AI-generated scene background image with legibility scrim
  if (activeScene.imageUrl && imageCache) {
    const cachedImg = imageCache.get(activeScene.imageUrl);
    if (cachedImg && cachedImg.complete && cachedImg.naturalWidth > 0) {
      const imgAspect = cachedImg.naturalWidth / cachedImg.naturalHeight;
      const boxAspect = width / height;
      let drawW = width;
      let drawH = height;
      let drawX = 0;
      let drawY = 0;
      if (imgAspect > boxAspect) {
        drawW = height * imgAspect;
        drawX = (width - drawW) / 2;
      } else {
        drawH = width / imgAspect;
        drawY = (height - drawH) / 2;
      }
      ctx.save();
      ctx.globalAlpha = 0.34;
      ctx.drawImage(cachedImg, drawX, drawY, drawW, drawH);
      ctx.restore();
      ctx.fillStyle = project.theme === 'editorial' ? 'rgba(248,250,252,0.68)' : 'rgba(2,6,23,0.68)';
      ctx.fillRect(0, 0, width, height);
    }
  }

  // Subtle geometric accent aura (kinetic motion)
  const driftX = Math.sin(elapsedSec * 0.7) * width * 0.05;
  const driftY = Math.cos(elapsedSec * 0.5) * height * 0.04;
  const rad = ctx.createRadialGradient(
    width * 0.5 + driftX,
    height * 0.36 + driftY,
    width * 0.04,
    width * 0.5 + driftX,
    height * 0.36 + driftY,
    width * 0.58
  );
  rad.addColorStop(0, `${activeScene.accent}33`);
  rad.addColorStop(1, 'transparent');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, width, height);

  // Subtle grid texture for architectural feel
  ctx.strokeStyle = project.theme === 'editorial' ? 'rgba(15,23,42,0.04)' : 'rgba(248,250,252,0.04)';
  ctx.lineWidth = 1;
  const step = Math.round(Math.min(width, height) / 10);
  for (let x = step; x < width; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = step; y < height; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // Motion transform
  ctx.save();
  let scale = 1;
  let offsetY = 0;
  let alpha = 1;
  if (activeScene.motion === 'zoom') {
    scale = 0.94 + progress * 0.09;
    alpha = easeOut;
  } else if (activeScene.motion === 'slide') {
    offsetY = (1 - easeOut) * 38;
    alpha = easeOut;
  } else if (activeScene.motion === 'pulse') {
    scale = 1 + Math.sin(sceneTime * 3.1) * 0.025;
    alpha = Math.min(1, sceneTime / 0.35);
  } else {
    alpha = easeOut;
  }
  ctx.globalAlpha = Math.max(0.15, Math.min(1, alpha));
  ctx.translate(width / 2, height / 2 + offsetY);
  ctx.scale(scale, scale);
  ctx.translate(-width / 2, -height / 2);

  // Top label bar
  const padX = Math.round(width * 0.09);
  ctx.fillStyle = activeScene.accent;
  ctx.fillRect(width / 2 - 36, height * 0.25, 72, 4);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = activeScene.accent;
  ctx.font = `700 ${Math.round(Math.min(width, height) * 0.036)}px ui-monospace, SFMono-Regular, monospace`;
  ctx.fillText(activeScene.label.toUpperCase(), width / 2, height * 0.295);

  // Main headline
  const headFont = Math.round(width * (project.aspectRatio === '16:9' ? 0.056 : 0.074));
  ctx.fillStyle = palette.text;
  ctx.font = `800 ${headFont}px system-ui, -apple-system, sans-serif`;
  const headLines = wrapCanvasText(ctx, activeScene.headline, width - padX * 2);
  const headLH = headFont * 1.18;
  const headStartY = height * 0.42 - ((headLines.length - 1) * headLH) / 2;
  headLines.slice(0, 4).forEach((ln, i) => {
    ctx.fillText(ln, width / 2, headStartY + i * headLH);
  });

  // Body copy
  const bodyFont = Math.round(width * (project.aspectRatio === '16:9' ? 0.028 : 0.04));
  ctx.fillStyle = project.theme === 'editorial' ? '#334155' : '#cbd5e1';
  ctx.font = `500 ${bodyFont}px system-ui, -apple-system, sans-serif`;
  const bodyLines = wrapCanvasText(ctx, activeScene.body, width - padX * 2.2);
  const bodyLH = bodyFont * 1.38;
  const bodyStartY = height * 0.62 - ((bodyLines.length - 1) * bodyLH) / 2;
  bodyLines.slice(0, 4).forEach((ln, i) => {
    ctx.fillText(ln, width / 2, bodyStartY + i * bodyLH);
  });

  ctx.restore();

  // Caption / subtitle strip at bottom (VisionOS frosted capsule)
  if (burnSubtitles && activeScene.narration.trim()) {
    const capFont = Math.round(width * (project.aspectRatio === '16:9' ? 0.022 : 0.032));
    ctx.font = `600 ${capFont}px system-ui, -apple-system, sans-serif`;
    const capLines = wrapCanvasText(ctx, activeScene.narration, width * 0.84).slice(0, 2);
    const boxH = capLines.length * (capFont * 1.35) + 22;
    const boxY = height - boxH - height * 0.065;
    ctx.save();
    ctx.fillStyle = project.theme === 'editorial' ? 'rgba(15,23,42,0.88)' : 'rgba(7,11,22,0.85)';
    ctx.strokeStyle = activeScene.accent ? `${activeScene.accent}66` : 'rgba(56,189,248,0.4)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(width * 0.06, boxY, width * 0.88, boxH, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
    ctx.shadowBlur = 4;
    capLines.forEach((ln, i) => {
      ctx.fillText(ln, width / 2, boxY + 11 + capFont * 0.68 + i * (capFont * 1.35));
    });
    ctx.restore();
  }

  // Overall progress bar at bottom edge
  const barRatio = clamped / totalDur;
  ctx.fillStyle = project.theme === 'editorial' ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.14)';
  ctx.fillRect(0, height - 8, width, 8);
  ctx.fillStyle = activeScene.accent;
  ctx.fillRect(0, height - 8, width * barRatio, 8);

  // Subtle top brand mark
  ctx.textAlign = 'left';
  ctx.fillStyle = project.theme === 'editorial' ? 'rgba(15,23,42,0.55)' : 'rgba(248,250,252,0.55)';
  ctx.font = `600 ${Math.round(Math.min(width, height) * 0.024)}px ui-monospace, SFMono-Regular, monospace`;
  ctx.fillText('NEXUS X · ZERO-KEY FACTORY', Math.round(width * 0.06), Math.round(height * 0.045));
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function VideoFactoryPanel({
  dbSignedIn,
  initialTopic = 'Autonomous Ship v10 Zero-Key AI Stack',
  embedded = false,
  externalSceneImage,
  onCreateAsset,
}: VideoFactoryPanelProps) {
  const [topic, setTopic] = useState(initialTopic);
  const [aspectRatio, setAspectRatio] = useState<VideoAspectRatio>('9:16');
  const [theme, setTheme] = useState<VideoTheme>('obsidian');
  const [project, setProject] = useState<VideoProjectDef>(() =>
    generateVideoStoryboard(initialTopic, { aspectRatio: '9:16', theme: 'obsidian', fps: 30 })
  );
  const [savedProjects, setSavedProjects] = useState<VideoProjectDef[]>(() => {
    try {
      const raw = window.localStorage.getItem(LOCAL_VIDEOS_KEY);
      return raw ? (JSON.parse(raw) as VideoProjectDef[]) : [];
    } catch {
      return [];
    }
  });

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0.8);
  const [isRendering, setIsRendering] = useState(false);
  const [renderPct, setRenderPct] = useState(0);
  const [isBundlingZip, setIsBundlingZip] = useState(false);
  const [includeAudioTrack, setIncludeAudioTrack] = useState(true);
  const [voiceNarration, setVoiceNarration] = useState(false);
  const [burnSubtitles, setBurnSubtitles] = useState(true);
  const [useWebCodecsMp4, setUseWebCodecsMp4] = useState(true);
  const [webCodecsReady, setWebCodecsReady] = useState<boolean | null>(null);
  const [webCodecsCaps, setWebCodecsCaps] = useState<WebCodecsCapabilities | null>(null);
  const [lastExportDigest, setLastExportDigest] = useState<{
    filename: string;
    sha256: string;
    boxes?: string;
    videoCodec?: string;
    audioCodec?: string | null;
    audioSource?: string;
  } | null>(null);
  const [isTranscoding, setIsTranscoding] = useState(false);
  const [isLiveRecording, setIsLiveRecording] = useState(false);
  const [liveStats, setLiveStats] = useState<{ frames: number; elapsedSec: number; audioChunks: number; audioActive: boolean }>({
    frames: 0,
    elapsedSec: 0,
    audioChunks: 0,
    audioActive: false,
  });
  const [liveUseMic, setLiveUseMic] = useState(false);
  const [externalAudioFile, setExternalAudioFile] = useState<File | null>(null);
  const [externalSubtitleCues, setExternalSubtitleCues] = useState<SubtitleCue[]>([]);
  const [externalSubtitleName, setExternalSubtitleName] = useState<string | null>(null);
  const [superCgiMode, setSuperCgiMode] = useState<SuperCgiMode>('supercgi-hybrid');
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number>(0);
  const lastSceneIndexRef = useRef<number>(-1);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const liveMp4Ref = useRef<LiveMp4RecorderHandle | null>(null);
  const cancelRenderRef = useRef<boolean>(false);
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const consumedBridgeNonceRef = useRef<number>(0);

  useEffect(() => {
    let active = true;
    void probeWebCodecsCapabilities(640, 360, 30).then((caps) => {
      if (active) {
        setWebCodecsCaps(caps);
        setWebCodecsReady(caps.videoSupported);
      }
    });
    return () => {
      active = false;
      liveMp4Ref.current?.cancel();
      liveMp4Ref.current = null;
    };
  }, []);

  const totalDuration = useMemo(
    () => Math.max(1, project.scenes.reduce((s, sc) => s + Math.max(1, sc.durationSec), 0)),
    [project.scenes]
  );

  const canvasSize = ASPECT_DIMENSIONS[project.aspectRatio];
  const exportSlug = useMemo(() => buildExportSlug(project.title), [project.title]);
  const vttSubtitles = useMemo(() => generateVttSubtitles(project.scenes), [project.scenes]);
  const ffmpegScript = useMemo(() => generateFfmpegExportScript(project), [project]);

  const syncProjectDerived = useCallback((next: VideoProjectDef): VideoProjectDef => {
    const durationSec = next.scenes.reduce((s, sc) => s + Math.max(1, sc.durationSec), 0);
    const updated: VideoProjectDef = { ...next, durationSec };
    updated.subtitlesSrt = generateSrtSubtitles(updated.scenes);
    updated.moviepyScript = generateMoviePy2Script(updated);
    return updated;
  }, []);

  // Hydrate saved videos from PostgreSQL when authenticated
  useEffect(() => {
    if (!dbSignedIn) return;
    let active = true;
    void nexusFetch('/api/v10/nexusx/videos')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { videos?: VideoProjectDef[] } | null) => {
        if (active && Array.isArray(data?.videos)) {
          setSavedProjects(data.videos);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [dbSignedIn]);

  // Preload any scene image URLs into cache
  useEffect(() => {
    for (const sc of project.scenes) {
      if (sc.imageUrl && !imageCacheRef.current.has(sc.imageUrl)) {
        const img = new Image();
        img.onload = () => {
          const canvas = canvasRef.current;
          const ctx = canvas?.getContext('2d');
          if (canvas && ctx) {
            drawStoryboardFrame(ctx, canvas.width, canvas.height, project, currentTime, imageCacheRef.current);
          }
        };
        img.src = sc.imageUrl;
        imageCacheRef.current.set(sc.imageUrl, img);
      }
    }
  }, [project, currentTime]);

  // Accept AI-generated image from Vision & Image Studio directly into scene 1
  useEffect(() => {
    if (!externalSceneImage || consumedBridgeNonceRef.current === externalSceneImage.nonce) return;
    consumedBridgeNonceRef.current = externalSceneImage.nonce;
    const nextAr = externalSceneImage.aspect ?? project.aspectRatio;
    setAspectRatio(nextAr);
    setProject((prev) =>
      syncProjectDerived({
        ...prev,
        aspectRatio: nextAr,
        scenes: prev.scenes.map((sc, i) => (i === 0 ? { ...sc, imageUrl: externalSceneImage.dataUrl } : sc)),
      })
    );
    setNotice('AI obrázek byl nasazen jako pozadí 1. scény videa.');
  }, [externalSceneImage, project.aspectRatio, syncProjectDerived]);

  useEffect(() => {
    try {
      const stripped = savedProjects.slice(0, 12).map((p) => ({
        ...p,
        scenes: p.scenes.map((sc) => ({
          ...sc,
          imageUrl: sc.imageUrl && sc.imageUrl.length > 50_000 ? undefined : sc.imageUrl,
        })),
      }));
      window.localStorage.setItem(LOCAL_VIDEOS_KEY, JSON.stringify(stripped));
    } catch {
      // Ignore storage error
    }
  }, [savedProjects]);

  const paintFrame = useCallback(
    (t: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      if (superCgiMode === 'canvas-2d') {
        drawStoryboardFrame(ctx, canvas.width, canvas.height, project, t, imageCacheRef.current, burnSubtitles);
      } else {
        drawSuperCgiStoryboardFrame(ctx, canvas.width, canvas.height, project, t, superCgiMode, imageCacheRef.current, burnSubtitles);
      }
    },
    [project, superCgiMode, burnSubtitles]
  );

  useEffect(() => {
    paintFrame(currentTime);
  }, [paintFrame, currentTime, canvasSize.w, canvasSize.h]);

  useEffect(() => {
    if (!isPlaying || isRendering) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      cinematicAudio.stop();
      return;
    }
    if (includeAudioTrack) {
      cinematicAudio.start();
    }
    if (voiceNarration && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const text = project.scenes.map((sc) => sc.narration || sc.headline).join('. ');
        const utt = new SpeechSynthesisUtterance(text);
        utt.lang = 'cs-CZ';
        utt.rate = 1.05;
        window.speechSynthesis.speak(utt);
      } catch {
        // Ignore TTS unsupported errors
      }
    }
    lastFrameRef.current = performance.now();
    const tick = (now: number) => {
      const dt = Math.max(0, (now - lastFrameRef.current) / 1000);
      lastFrameRef.current = now;
      setCurrentTime((prev) => {
        const next = prev + dt;
        const curTime = next >= totalDuration ? 0 : next;
        // Detect scene transition for audio stinger
        let cur = 0;
        let sIdx = 0;
        for (let i = 0; i < project.scenes.length; i++) {
          const d = Math.max(1, project.scenes[i].durationSec);
          if (curTime >= cur && curTime < cur + d) {
            sIdx = i;
            break;
          }
          cur += d;
        }
        if (sIdx !== lastSceneIndexRef.current) {
          lastSceneIndexRef.current = sIdx;
          if (includeAudioTrack) {
            cinematicAudio.triggerSceneStinger(project.scenes[sIdx]?.accent);
          }
        }
        return curTime;
      });
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      cinematicAudio.stop();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [isPlaying, isRendering, totalDuration, voiceNarration, includeAudioTrack, project.scenes]);

  const handleGenerate = () => {
    setErrorMsg(null);
    const next = generateVideoStoryboard(topic, { aspectRatio, theme, fps: 30 });
    setProject(next);
    setCurrentTime(0.6);
    setNotice(`Vygenerován ${aspectRatio} storyboard (${next.scenes.length} scén, ${next.durationSec} s) bez API klíčů.`);
  };

  const handleSceneChange = (idx: number, patch: Partial<VideoScene>) => {
    const nextScenes = project.scenes.map((sc, i) => (i === idx ? { ...sc, ...patch } : sc));
    setProject(syncProjectDerived({ ...project, scenes: nextScenes }));
  };

  const handleUploadSceneBg = (idx: number, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 4_000_000) {
      setErrorMsg('Obrázek scény nesmí přesáhnout 4 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        handleSceneChange(idx, { imageUrl: reader.result });
        setNotice(`Nahrán vlastní obrázek pro scénu ${idx + 1}.`);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleAddScene = () => {
    if (project.scenes.length >= 12) return;
    const palette = getVideoThemePalette(project.theme);
    const newScene: VideoScene = {
      id: `sc_${Date.now().toString(36)}`,
      label: `0${project.scenes.length + 1} · Scéna`,
      headline: 'Nový bod příběhu',
      body: 'Stručný popis klíčové hodnoty bez zbytečné omáčky.',
      narration: 'Přidejte vlastní komentář pro SRT titulky.',
      durationSec: 4,
      accent: project.scenes.length % 2 === 0 ? palette.primary : palette.secondary,
      motion: 'slide',
    };
    setProject(syncProjectDerived({ ...project, scenes: [...project.scenes, newScene] }));
  };

  const handleRemoveScene = (idx: number) => {
    if (project.scenes.length <= 1) return;
    setProject(syncProjectDerived({ ...project, scenes: project.scenes.filter((_, i) => i !== idx) }));
  };

  const handleCancelRender = () => {
    cancelRenderRef.current = true;
    try {
      recorderRef.current?.stop();
    } catch {
      // Ignore
    }
    setIsRendering(false);
    setRenderPct(0);
    setNotice('Renderování bylo zrušeno.');
  };

  const handleUploadSubtitleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const cues = parseSrtOrVtt(text);
      if (cues.length === 0) {
        setErrorMsg('Soubor neobsahuje žádné platné SRT/VTT titulky.');
        return;
      }
      setExternalSubtitleCues(cues);
      setExternalSubtitleName(file.name);
      setErrorMsg(null);
      setNotice(`Načteno ${cues.length} titulků z ${file.name} pro vypálení do MP4.`);
    } catch {
      setErrorMsg('Nepodařilo se přečíst soubor s titulky.');
    }
  };

  const handleUploadAudioFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setExternalAudioFile(file);
    setErrorMsg(null);
    setNotice(`Připravena audio stopa ${file.name} pro AAC muxing do MP4.`);
  };

  const handleStartLiveMp4Recording = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setErrorMsg(null);
    setNotice(null);
    try {
      const audioMode = !includeAudioTrack
        ? 'none'
        : liveUseMic
          ? 'microphone'
          : 'ambient-synth';
      const handle = await startLiveWebCodecsMp4Recording({
        canvas,
        fps: Math.min(30, project.fps),
        audioMode,
        subtitleCues: burnSubtitles && externalSubtitleCues.length > 0 ? externalSubtitleCues : undefined,
        onTick: (stats) => setLiveStats(stats),
      });
      liveMp4Ref.current = handle;
      setIsLiveRecording(true);
      setIsPlaying(true);
      setNotice(
        `Živý WebCodecs záznam běží přímo do H.264 MP4 (${audioMode === 'microphone' ? 'mikrofon AAC' : audioMode === 'ambient-synth' ? 'Web Audio AAC' : 'bez audia'}) — bez WebM mezikroku.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Živý WebCodecs MP4 záznam nelze spustit.');
    }
  };

  const handleStopLiveMp4Recording = async () => {
    const handle = liveMp4Ref.current;
    if (!handle) return;
    liveMp4Ref.current = null;
    setIsLiveRecording(false);
    setIsPlaying(false);
    try {
      const result = await handle.stop();
      const mp4Name = `${exportSlug}-live.h264.mp4`;
      downloadBlob(result.blob, mp4Name);
      setLastExportDigest({
        filename: mp4Name,
        sha256: result.sha256,
        boxes: result.boxes.boxes.join('/'),
        videoCodec: result.codec,
        audioCodec: result.audioCodec,
        audioSource: result.audioSource,
      });
      setNotice(
        `Živý záznam uložen: ${mp4Name} (${Math.round(result.blob.size / 1024)} KB · ${result.codec}${
          result.audioMuxed ? ` + ${result.audioCodec} (${result.audioSource})` : ' · video-only'
        } · ${result.frameCount} snímků · ${
          result.boxes.valid ? 'ftyp/moov/mdat OK' : 'kontejner ověřte'
        } · SHA-256 ${result.sha256.slice(0, 12)}…).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ukončení živého záznamu selhalo.');
    }
  };

  const handleCancelLiveMp4Recording = () => {
    liveMp4Ref.current?.cancel();
    liveMp4Ref.current = null;
    setIsLiveRecording(false);
    setIsPlaying(false);
    setLiveStats({ frames: 0, elapsedSec: 0, audioChunks: 0, audioActive: false });
    setNotice('Živý WebCodecs záznam byl zrušen.');
  };

  const handleTranscodeWebmFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setNotice(null);
    setIsTranscoding(true);
    setRenderPct(0);
    cancelRenderRef.current = false;

    try {
      const result = await transcodeWebmBlobToMp4({
        webmBlob: file,
        fps: Math.min(30, project.fps),
        subtitleCues: burnSubtitles ? externalSubtitleCues : undefined,
        audioBlob: includeAudioTrack ? externalAudioFile : null,
        preserveSourceAudio: includeAudioTrack,
        onProgress: (pct) => setRenderPct(pct),
        shouldCancel: () => cancelRenderRef.current,
      });
      const baseName = file.name.replace(/\.[^.]+$/, '') || exportSlug;
      const mp4Name = `${baseName}.h264.mp4`;
      downloadBlob(result.blob, mp4Name);
      setLastExportDigest({
        filename: mp4Name,
        sha256: result.sha256,
        boxes: result.boxes.boxes.join('/'),
        videoCodec: result.codec,
        audioCodec: result.audioCodec,
        audioSource: result.audioSource,
      });
      setNotice(
        `WebM → H.264 MP4 hotovo: ${mp4Name} (${Math.round(result.blob.size / 1024)} KB · ${result.codec}${
          result.audioMuxed ? ` + ${result.audioCodec} (${result.audioSource})` : ' · video-only'
        } · ${result.frameCount} snímků${result.subtitlesBurned > 0 ? ` · ${result.subtitlesBurned} titulků` : ''} · ${
          result.boxes.valid ? 'ftyp/moov/mdat OK' : 'neúplný kontejner'
        } · SHA-256 ${result.sha256.slice(0, 12)}…).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Transkódování WebM → MP4 selhalo.';
      if (msg !== 'CANCELLED') {
        setErrorMsg(`${msg} Tip: prohlížeč může vyžadovat Chromium/Edge nebo lokální FFmpeg skript z ZIP exportu.`);
      }
    } finally {
      setIsTranscoding(false);
      setRenderPct(0);
    }
  };

  const handleRenderVideo = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setErrorMsg(null);
    setNotice(null);

    if (useWebCodecsMp4) {
      setIsPlaying(false);
      setIsRendering(true);
      setRenderPct(0);
      cancelRenderRef.current = false;

      void (async () => {
        try {
          const cuesToBurn =
            burnSubtitles && externalSubtitleCues.length > 0
              ? externalSubtitleCues
              : undefined;
          const result = await encodeCanvasToMp4({
            canvas,
            durationSec: totalDuration,
            fps: project.fps,
            subtitleCues: cuesToBurn,
            audioBlob: includeAudioTrack ? externalAudioFile : null,
            synthesizeAmbientAudio: includeAudioTrack && !externalAudioFile,
            renderFrame: (elapsedSec) => {
              setCurrentTime(elapsedSec);
              paintFrame(elapsedSec);
            },
            onProgress: (pct) => setRenderPct(pct),
            shouldCancel: () => cancelRenderRef.current,
          });
          const mp4Name = `${exportSlug}.h264.mp4`;
          downloadBlob(result.blob, mp4Name);
          setLastExportDigest({
            filename: mp4Name,
            sha256: result.sha256,
            boxes: result.boxes.boxes.join('/'),
            videoCodec: result.codec,
            audioCodec: result.audioCodec,
            audioSource: result.audioSource,
          });
          setNotice(
            `Hotovo! Skutečné WebCodecs H.264 MP4: ${mp4Name} (${Math.round(
              result.blob.size / 1024
            )} KB · ${result.codec}${
              result.audioMuxed ? ` + ${result.audioCodec} (${result.audioSource})` : ' · video-only'
            } · ${result.frameCount} snímků${result.subtitlesBurned > 0 ? ` · ${result.subtitlesBurned} titulků` : ''} · ${
              result.boxes.valid ? 'ISO BMFF ftyp/moov/mdat OK' : 'kontejner ověřte'
            } · SHA-256 ${result.sha256.slice(0, 12)}…).`
          );
          setIsRendering(false);
          setRenderPct(100);
          return;
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          if (msg === 'CANCELLED') {
            setIsRendering(false);
            setRenderPct(0);
            return;
          }
          setErrorMsg(
            `WebCodecs H.264 MP4 není v tomto prohlížeči dostupný (${msg || 'fallback'}) — spouštím MediaRecorder WebM.`
          );
          startMediaRecorderFallback(canvas);
        }
      })();
      return;
    }

    startMediaRecorderFallback(canvas);
  };

  const startMediaRecorderFallback = (canvas: HTMLCanvasElement) => {
    if (typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function') {
      setIsRendering(false);
      setErrorMsg('Tento prohlížeč nepodporuje MediaRecorder / captureStream. Použijte export ZIP / MoviePy 2.x.');
      return;
    }

    const candidates = [
      'video/mp4;codecs=avc1.42E01E',
      'video/mp4',
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
    ];
    const mimeType = candidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
    const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';

    setIsPlaying(false);
    setIsRendering(true);
    setRenderPct(0);
    cancelRenderRef.current = false;

    const stream = canvas.captureStream(project.fps);
    let audioCtx: AudioContext | null = null;
    let osc: OscillatorNode | null = null;
    if (includeAudioTrack) {
      cinematicAudio.start();
      const destNode = cinematicAudio.getMediaStreamDestination();
      if (destNode) {
        for (const track of destNode.stream.getAudioTracks()) {
          stream.addTrack(track);
        }
      } else if (typeof AudioContext !== 'undefined') {
        try {
          audioCtx = new AudioContext();
          const dest = audioCtx.createMediaStreamDestination();
          osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          osc.type = 'sine';
          osc.frequency.value = 110;
          gain.gain.value = 0.025;
          osc.connect(gain);
          gain.connect(dest);
          osc.start();
          for (const track of dest.stream.getAudioTracks()) {
            stream.addTrack(track);
          }
        } catch {
          audioCtx = null;
        }
      }
    }

    const chunks: BlobPart[] = [];
    let recorder: MediaRecorder;
    try {
      recorder = mimeType
        ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2_800_000 })
        : new MediaRecorder(stream);
    } catch {
      recorder = new MediaRecorder(stream);
    }
    recorderRef.current = recorder;

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      cinematicAudio.stop();
      try {
        osc?.stop();
        void audioCtx?.close();
      } catch {
        // Ignore
      }
      recorderRef.current = null;
      if (cancelRenderRef.current) return;
      const webmBlob = new Blob(chunks, { type: mimeType || 'video/webm' });
      const filename = `${exportSlug}.${ext}`;
      downloadBlob(webmBlob, filename);
      setIsRendering(false);
      setRenderPct(100);
      void computeBlobSha256(webmBlob).then((sha256) => {
        setLastExportDigest({ filename, sha256 });
        setNotice(
          `Hotovo! Vygenerováno validní video ${filename} (${Math.round(
            webmBlob.size / 1024
          )} KB · SHA-256 ${sha256.slice(0, 12)}…) — 0 API klíčů.`
        );
      });
    };

    const startWall = performance.now();
    recorder.start(100);

    const stepFrame = () => {
      if (cancelRenderRef.current) return;
      const elapsed = (performance.now() - startWall) / 1000;
      const clamped = Math.min(totalDuration, elapsed);
      setCurrentTime(clamped);
      paintFrame(clamped);
      setRenderPct(Math.min(99, Math.round((clamped / totalDuration) * 100)));
      if (elapsed >= totalDuration) {
        try {
          recorder.stop();
        } catch {
          setIsRendering(false);
        }
        return;
      }
      requestAnimationFrame(stepFrame);
    };
    requestAnimationFrame(stepFrame);
  };

  const handleDownloadFrameImage = (fmt: 'png' | 'webp') => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    paintFrame(currentTime);
    const mime = fmt === 'png' ? 'image/png' : 'image/webp';
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setErrorMsg('Nepodařilo se exportovat snímek.');
          return;
        }
        downloadBlob(blob, `${exportSlug}_frame.${fmt}`);
        setNotice(`Stažen aktuální snímek ${exportSlug}_frame.${fmt} (${Math.round(blob.size / 1024)} KB).`);
      },
      mime,
      0.94
    );
  };

  const handleDownload4kSuperCgiPoster = () => {
    setErrorMsg(null);
    try {
      const offscreen = document.createElement('canvas');
      const isVertical = project.aspectRatio === '9:16';
      const isSquare = project.aspectRatio === '1:1';
      offscreen.width = isVertical ? 2160 : isSquare ? 3840 : 3840;
      offscreen.height = isVertical ? 3840 : isSquare ? 3840 : 2160;
      const ctx = offscreen.getContext('2d');
      if (!ctx) throw new Error('2D kontext pro 4K offscreen canvas není dostupný.');
      drawSuperCgiStoryboardFrame(ctx, offscreen.width, offscreen.height, project, currentTime, superCgiMode, imageCacheRef.current, burnSubtitles);
      offscreen.toBlob((blob) => {
        if (!blob) {
          setErrorMsg('Nepodařilo se vygenerovat 4K SuperCGI plakát.');
          return;
        }
        downloadBlob(blob, `${exportSlug}_supercgi_4K.png`);
        setNotice(`Stažen 4K Ultra-HD SuperCGI plakát ${exportSlug}_supercgi_4K.png (${Math.round(blob.size / 1024)} KB)!`);
      }, 'image/png');
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Chyba při exportu 4K plakátu.');
    }
  };

  const handleLoadSuperCgiMasterShowcase = () => {
    setErrorMsg(null);
    const master = { ...AUTONOMOUS_SHIP_SHOWCASE_PROJECT };
    master.subtitlesSrt = generateSrtSubtitles(master.scenes);
    master.moviepyScript = generateMoviePy2Script(master);
    setProject(master);
    setTopic(master.title);
    setAspectRatio(master.aspectRatio);
    setSuperCgiMode('supercgi-hybrid');
    setCurrentTime(0.6);
    setNotice('🚀 Načtena oficiální SuperCGI ukázka Autonomous Ship v10 (16:9 & 9:16) s Three.js 3D jádrem a částicemi!');
  };

  const handleDownloadFullExportZip = async () => {
    if (isBundlingZip) return;
    setIsBundlingZip(true);
    setErrorMsg(null);
    try {
      const zip = new JSZip();
      const folder = zip.folder(exportSlug) ?? zip;

      const offscreen = document.createElement('canvas');
      offscreen.width = canvasSize.w;
      offscreen.height = canvasSize.h;
      const ctx = offscreen.getContext('2d');

      if (ctx) {
        let cursor = 0.5;
        for (let i = 0; i < project.scenes.length; i++) {
          const sc = project.scenes[i];
          if (superCgiMode === 'canvas-2d') {
            drawStoryboardFrame(ctx, offscreen.width, offscreen.height, project, cursor, imageCacheRef.current, burnSubtitles);
          } else {
            drawSuperCgiStoryboardFrame(ctx, offscreen.width, offscreen.height, project, cursor, superCgiMode, imageCacheRef.current, burnSubtitles);
          }
          const pngBlob = await new Promise<Blob | null>((resolve) =>
            offscreen.toBlob((b) => resolve(b), 'image/png')
          );
          if (pngBlob) {
            folder.file(`frames/scena_${String(i + 1).padStart(2, '0')}.png`, pngBlob);
            if (i === 0) folder.file('thumbnail.png', pngBlob);
          }
          cursor += Math.max(1, sc.durationSec);
        }
      }

      folder.file('titulky.srt', project.subtitlesSrt);
      folder.file('titulky.vtt', vttSubtitles);
      folder.file('moviepy_render.py', project.moviepyScript);
      folder.file('ffmpeg_export.sh', ffmpegScript, { unixPermissions: '755' });
      folder.file(
        'storyboard.json',
        JSON.stringify(
          {
            title: project.title,
            aspectRatio: project.aspectRatio,
            theme: project.theme,
            fps: project.fps,
            durationSec: totalDuration,
            scenes: project.scenes.map((s) => ({ ...s, imageUrl: s.imageUrl ? '[attached]' : undefined })),
          },
          null,
          2
        )
      );

      const zipBlob = await zip.generateAsync({ type: 'blob' });
      downloadBlob(zipBlob, `${exportSlug}-export-pack.zip`);
      setNotice(
        `Stažen kompletní export balíček ${exportSlug}-export-pack.zip (${project.scenes.length} PNG snímků + SRT + VTT + MoviePy + FFmpeg).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Vytvoření exportního ZIPu selhalo.');
    } finally {
      setIsBundlingZip(false);
    }
  };

  const handleSaveProject = async () => {
    setSaving(true);
    setErrorMsg(null);
    const updated: VideoProjectDef = { ...project, updatedAt: new Date().toISOString() };
    setSavedProjects((prev) => [updated, ...prev.filter((p) => p.id !== updated.id)].slice(0, 20));
    try {
      if (dbSignedIn) {
        const resp = await nexusFetch('/api/v10/nexusx/videos', {
          method: 'POST',
          body: JSON.stringify({
            id: updated.id,
            title: updated.title,
            aspectRatio: updated.aspectRatio,
            theme: updated.theme,
            fps: updated.fps,
            scenes: updated.scenes.map((s) => ({ ...s, imageUrl: undefined })),
          }),
        });
        if (!resp.ok) {
          setErrorMsg(`Uloženo lokálně, ale PostgreSQL vrátil HTTP ${resp.status}.`);
          return;
        }
        setNotice(`Video projekt „${updated.title}“ uložen do PostgreSQL.`);
      } else {
        setNotice(`Video projekt „${updated.title}“ uložen lokálně (pro PostgreSQL se přihlaste v Auth Lab).`);
      }
    } catch {
      setErrorMsg('Chyba sítě — projekt zůstal uložen lokálně.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProject = async (id: string) => {
    setSavedProjects((prev) => prev.filter((p) => p.id !== id));
    if (dbSignedIn) {
      await nexusFetch(`/api/v10/nexusx/videos/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
    }
  };

  const handleAddToZip = () => {
    if (!onCreateAsset) return;
    onCreateAsset({
      path: 'services/video-factory/storyboard.json',
      content: JSON.stringify(
        {
          title: project.title,
          aspectRatio: project.aspectRatio,
          theme: project.theme,
          fps: project.fps,
          durationSec: totalDuration,
          scenes: project.scenes.map((s) => ({ ...s, imageUrl: undefined })),
        },
        null,
        2
      ),
      description: 'Storyboard JSON pro MoviePy 2.x Video Factory',
    });
    onCreateAsset({
      path: 'services/video-factory/moviepy_custom.py',
      content: project.moviepyScript,
      description: 'Vygenerovaný MoviePy 2.x skript z Video Factory',
    });
    onCreateAsset({
      path: 'services/video-factory/ffmpeg_export.sh',
      content: ffmpegScript,
      description: 'Offline FFmpeg pipeline (MP4/WebM/GIF) bez API klíčů',
    });
    onCreateAsset({
      path: 'services/video-factory/subtitles.vtt',
      content: vttSubtitles,
      description: 'WebVTT titulky pro webový přehrávač',
    });
    setNotice('Přidány soubory storyboard.json, moviepy_custom.py, ffmpeg_export.sh a subtitles.vtt do ZIP projektu.');
  };

  return (
    <div className="space-y-4 min-w-0">
      {/* Top generator bar */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Film className="w-4 h-4 text-blue-700 shrink-0" />
            <h2 className="text-xs font-bold text-slate-900">
              NEXUS X Video Factory · Zero-Key Renderer &amp; Export Studio
            </h2>
          </div>
          <span className="text-[11px] font-mono text-slate-500">
            HTML5 Canvas + Audio + MoviePy 2.x + FFmpeg
          </span>
        </div>

        {/* SuperCGI Master Showcase Launcher */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 p-3 bg-gradient-to-r from-slate-950 via-slate-900 to-blue-950 border border-blue-500/30 rounded-xl text-white shadow-xs">
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded bg-blue-500/20 text-blue-300 border border-blue-400/30">
              SuperCGI v10 Flagship
            </span>
            <span className="text-xs font-semibold text-slate-100">
              Autonomous Ship v10 Master Showcase
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleLoadSuperCgiMasterShowcase}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-500 rounded-lg shadow-sm transition-all"
            >
              <Rocket className="w-3.5 h-3.5 text-blue-200" />
              🚀 Spustit SuperCGI Master Showcase (16:9 &amp; 9:16)
            </button>
            <div className="flex items-center gap-1 bg-slate-800/80 p-0.5 rounded-lg border border-slate-700 text-xs">
              <button
                type="button"
                onClick={() => {
                  setAspectRatio('16:9');
                  setProject(syncProjectDerived({ ...project, aspectRatio: '16:9' }));
                }}
                className={`px-2 py-1 rounded text-[11px] font-mono transition-colors ${
                  project.aspectRatio === '16:9' ? 'bg-blue-600 text-white font-semibold' : 'text-slate-400 hover:text-white'
                }`}
              >
                16:9 Trailer
              </button>
              <button
                type="button"
                onClick={() => {
                  setAspectRatio('9:16');
                  setProject(syncProjectDerived({ ...project, aspectRatio: '9:16' }));
                }}
                className={`px-2 py-1 rounded text-[11px] font-mono transition-colors ${
                  project.aspectRatio === '9:16' ? 'bg-blue-600 text-white font-semibold' : 'text-slate-400 hover:text-white'
                }`}
              >
                9:16 Shorts
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            aria-label="Téma videa"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="Téma videa, např. Jak funguje Zero-Key AI Agent Stack…"
            className="flex-1 min-w-0 px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <button
            type="button"
            onClick={handleGenerate}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-blue-700 rounded-lg whitespace-nowrap shrink-0"
          >
            <Wand2 className="w-3.5 h-3.5 shrink-0" />
            Generovat
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-700">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="SuperCGI Engine"
              value={superCgiMode}
              onChange={(e) => setSuperCgiMode(e.target.value as SuperCgiMode)}
              className="px-2.5 py-1.5 text-xs font-medium bg-blue-50/70 text-blue-900 border border-blue-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="supercgi-hybrid">Three.js 3D + WebGL částice (SuperCGI)</option>
              <option value="supercgi-glsl">GLSL procedurální shadery</option>
              <option value="canvas-2d">HTML5 2D Canvas</option>
            </select>
            <select
              aria-label="Poměr stran"
              value={aspectRatio}
              onChange={(e) => {
                const nextAr = e.target.value as VideoAspectRatio;
                setAspectRatio(nextAr);
                setProject(syncProjectDerived({ ...project, aspectRatio: nextAr }));
              }}
              className="px-2.5 py-1.5 text-xs font-mono bg-slate-50 border border-slate-300 rounded-lg"
            >
              <option value="9:16">9:16 Shorts</option>
              <option value="16:9">16:9 YouTube</option>
              <option value="1:1">1:1 Feed</option>
            </select>
            <select
              aria-label="Vizuální téma"
              value={theme}
              onChange={(e) => {
                const nextTh = e.target.value as VideoTheme;
                setTheme(nextTh);
                setProject(syncProjectDerived({ ...project, theme: nextTh }));
              }}
              className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg"
            >
              <option value="obsidian">Obsidian</option>
              <option value="cobalt">Cobalt</option>
              <option value="emerald">Emerald</option>
              <option value="editorial">Editorial</option>
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium text-slate-800">
              <input
                type="checkbox"
                checked={burnSubtitles}
                onChange={(e) => setBurnSubtitles(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              Vpálit titulky do videa (MP4/WebM)
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium text-blue-700">
              <input
                type="checkbox"
                checked={useWebCodecsMp4}
                onChange={(e) => setUseWebCodecsMp4(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              WebCodecs H.264 + AAC MP4
              {webCodecsReady !== null && (
                <span className="text-[10px] font-mono text-slate-600">
                  [
                  {webCodecsCaps?.videoSupported
                    ? `${webCodecsCaps.videoCodec}${webCodecsCaps.audioSupported ? ` + ${webCodecsCaps.audioCodec}` : ' · video-only'}`
                    : 'fallback WebM'}
                  ]
                </span>
              )}
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={includeAudioTrack}
                onChange={(e) => setIncludeAudioTrack(e.target.checked)}
                className="rounded border-slate-300"
              />
              AAC Audio stopa
            </label>
            <label className="inline-flex items-center gap-1 cursor-pointer text-slate-700" title="Použít mikrofon při živém WebCodecs MP4 záznamu">
              <input
                type="checkbox"
                checked={liveUseMic}
                disabled={!includeAudioTrack}
                onChange={(e) => setLiveUseMic(e.target.checked)}
                className="rounded border-slate-300"
              />
              <Mic className="w-3 h-3 text-slate-500" />
              Mikrofon (živě)
            </label>
            <button
              type="button"
              onClick={() => setVoiceNarration((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border whitespace-nowrap ${
                voiceNarration
                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                  : 'bg-slate-50 text-slate-600 border-slate-200'
              }`}
            >
              {voiceNarration ? <Volume2 className="w-3 h-3" /> : <VolumeX className="w-3 h-3" />}
              TTS přednes: {voiceNarration ? 'Zapnut' : 'Vypnut'}
            </button>
          </div>
        </div>

        {notice && (
          <div className="px-3 py-2 text-xs rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-900">
            {notice}
          </div>
        )}
        {errorMsg && (
          <div className="px-3 py-2 text-xs rounded-lg border border-amber-200 bg-amber-50 text-amber-900">
            {errorMsg}
          </div>
        )}
      </section>

      <div className={`grid grid-cols-1 ${embedded ? '2xl:grid-cols-12' : 'lg:grid-cols-12'} gap-4 items-start`}>
        {/* Left: Live Canvas Preview & All Exports */}
        <div className={`${embedded ? '2xl:col-span-5' : 'lg:col-span-5'} space-y-3 min-w-0`}>
          <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900">Náhled &amp; všechny exporty</span>
              <span className="font-mono text-[11px] text-slate-500">
                {currentTime.toFixed(1)} / {totalDuration} s · {project.aspectRatio}
              </span>
            </div>

            <div className="bg-slate-950 rounded-xl p-3 flex items-center justify-center overflow-hidden">
              <canvas
                ref={canvasRef}
                width={canvasSize.w}
                height={canvasSize.h}
                className={`rounded-lg shadow-lg max-w-full ${
                  project.aspectRatio === '9:16'
                    ? 'max-h-[420px] w-auto'
                    : project.aspectRatio === '1:1'
                      ? 'max-h-[340px] w-auto'
                      : 'w-full h-auto'
                }`}
              />
            </div>

            {/* Scrubber */}
            <input
              type="range"
              aria-label="Časová osa videa"
              min={0}
              max={totalDuration}
              step={0.1}
              value={Math.min(currentTime, totalDuration)}
              disabled={isRendering}
              onChange={(e) => {
                setIsPlaying(false);
                setCurrentTime(Number(e.target.value));
              }}
              className="w-full accent-blue-700"
            />

            {/* Primary Controls */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isRendering}
                onClick={() => setIsPlaying((p) => !p)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {isPlaying ? 'Pauza' : 'Přehrát'}
              </button>
              {isLiveRecording ? (
                <>
                  <button
                    type="button"
                    onClick={() => void handleStopLiveMp4Recording()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                  >
                    <Square className="w-3.5 h-3.5" />
                    Uložit MP4 ({liveStats.elapsedSec.toFixed(1)} s · {liveStats.frames} sn.{liveStats.audioActive ? ' · AAC' : ''})
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelLiveMp4Recording}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg"
                  >
                    Zrušit
                  </button>
                </>
              ) : isRendering || isTranscoding ? (
                <button
                  type="button"
                  onClick={handleCancelRender}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg"
                >
                  <Square className="w-3.5 h-3.5" />
                  Zrušit ({renderPct} %)
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleRenderVideo}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {useWebCodecsMp4 ? 'Export H.264 + AAC MP4' : 'Renderovat WebM'}
                  </button>
                  <button
                    type="button"
                    disabled={webCodecsReady === false}
                    onClick={() => void handleStartLiveMp4Recording()}
                    title="Přímý živý záznam canvas + audio rovnou do MP4 přes WebCodecs API (bez WebM)"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-40 rounded-lg"
                  >
                    <Radio className="w-3.5 h-3.5" />
                    Živě MP4 + AAC
                  </button>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    Převést WebM → MP4
                    <input
                      type="file"
                      accept="video/webm,.webm"
                      onChange={(e) => void handleTranscodeWebmFile(e)}
                      className="hidden"
                    />
                  </label>
                  <label
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium border rounded-lg cursor-pointer ${
                      externalAudioFile
                        ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                        : 'text-slate-700 bg-slate-50 border-slate-200 hover:bg-slate-100'
                    }`}
                    title="Nahrát vlastní audio stopu pro AAC muxing do MP4"
                  >
                    <Volume2 className="w-3 h-3" />
                    {externalAudioFile ? externalAudioFile.name.slice(0, 16) : 'Audio (.mp3/.wav)'}
                    <input
                      type="file"
                      accept="audio/*,.mp3,.wav,.m4a,.ogg"
                      onChange={handleUploadAudioFile}
                      className="hidden"
                    />
                  </label>
                  {externalAudioFile && (
                    <button
                      type="button"
                      aria-label="Odebrat nahrané audio"
                      onClick={() => setExternalAudioFile(null)}
                      className="p-1 text-slate-400 hover:text-red-700 rounded"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                  <label
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium border rounded-lg cursor-pointer ${
                      externalSubtitleName
                        ? 'text-indigo-800 bg-indigo-50 border-indigo-200'
                        : 'text-slate-700 bg-slate-50 border-slate-200 hover:bg-slate-100'
                    }`}
                    title="Nahrát titulky SRT/VTT pro vypálení přímo do MP4"
                  >
                    <Upload className="w-3 h-3" />
                    {externalSubtitleName ? `${externalSubtitleCues.length} titulků` : 'Titulky (.srt/.vtt)'}
                    <input
                      type="file"
                      accept=".srt,.vtt,text/vtt,text/plain"
                      onChange={(e) => void handleUploadSubtitleFile(e)}
                      className="hidden"
                    />
                  </label>
                  {externalSubtitleName && (
                    <button
                      type="button"
                      aria-label="Odebrat nahrané titulky"
                      onClick={() => {
                        setExternalSubtitleCues([]);
                        setExternalSubtitleName(null);
                      }}
                      className="p-1 text-slate-400 hover:text-red-700 rounded"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </>
              )}
              <button
                type="button"
                disabled={isBundlingZip}
                onClick={() => void handleDownloadFullExportZip()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg"
              >
                <Archive className="w-3.5 h-3.5" />
                {isBundlingZip ? 'Balím…' : 'Export Pack (.zip)'}
              </button>
              {lastExportDigest && (
                <button
                  type="button"
                  onClick={() => {
                    const text = [
                      `${lastExportDigest.sha256}  ${lastExportDigest.filename}`,
                      lastExportDigest.boxes ? `# ISO BMFF boxes: ${lastExportDigest.boxes}` : '',
                      lastExportDigest.videoCodec ? `# Video codec: ${lastExportDigest.videoCodec}` : '',
                      lastExportDigest.audioCodec
                        ? `# Audio codec: ${lastExportDigest.audioCodec} (${lastExportDigest.audioSource || 'muxed'})`
                        : '# Audio codec: none',
                    ]
                      .filter(Boolean)
                      .join('\n') + '\n';
                    downloadBlob(
                      new Blob([text], { type: 'text/plain;charset=utf-8' }),
                      `${lastExportDigest.filename}.sha256.txt`
                    );
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-mono text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg"
                  title="Stáhnout SHA-256 kontrolní součet a metadata kodeků"
                >
                  SHA-256: {lastExportDigest.sha256.slice(0, 8)}…
                  {lastExportDigest.audioCodec ? ' · AAC' : ''}
                </button>
              )}
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveProject()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 border border-slate-300 hover:bg-slate-50 rounded-lg"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Ukládám…' : dbSignedIn ? 'Uložit PG' : 'Uložit lokálně'}
              </button>
            </div>

            {/* Individual Format Downloads */}
            <div className="pt-2 border-t border-slate-100 space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Jednotlivé exporty ke stažení
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={handleDownload4kSuperCgiPoster}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-blue-700 bg-blue-50 border border-blue-300 hover:bg-blue-100 rounded-md shadow-2xs"
                >
                  <Sparkles className="w-3 h-3 text-blue-600" />
                  4K SuperCGI PNG
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadFrameImage('png')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-md"
                >
                  <ImageIcon className="w-3 h-3 text-blue-700" />
                  Snímek PNG
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadFrameImage('webp')}
                  className="px-2.5 py-1 text-[11px] font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-md"
                >
                  Snímek WebP
                </button>
                <button
                  type="button"
                  onClick={() => downloadBlob(new Blob([project.subtitlesSrt], { type: 'text/plain;charset=utf-8' }), `${exportSlug}.srt`)}
                  className="px-2.5 py-1 text-[11px] font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-md"
                >
                  SRT
                </button>
                <button
                  type="button"
                  onClick={() => downloadBlob(new Blob([vttSubtitles], { type: 'text/vtt;charset=utf-8' }), `${exportSlug}.vtt`)}
                  className="px-2.5 py-1 text-[11px] font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-md"
                >
                  WebVTT
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadBlob(
                      new Blob(
                        [JSON.stringify({ ...project, scenes: project.scenes.map((s) => ({ ...s, imageUrl: undefined })) }, null, 2)],
                        { type: 'application/json;charset=utf-8' }
                      ),
                      `${exportSlug}.json`
                    )
                  }
                  className="px-2.5 py-1 text-[11px] font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-md"
                >
                  Storyboard JSON
                </button>
                <button
                  type="button"
                  onClick={() => downloadBlob(new Blob([project.moviepyScript], { type: 'text/x-python;charset=utf-8' }), 'moviepy_render.py')}
                  className="px-2.5 py-1 text-[11px] font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-md"
                >
                  MoviePy 2.x (.py)
                </button>
                <button
                  type="button"
                  onClick={() => downloadBlob(new Blob([ffmpegScript], { type: 'text/x-shellscript;charset=utf-8' }), 'ffmpeg_export.sh')}
                  className="px-2.5 py-1 text-[11px] font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-md"
                >
                  FFmpeg (.sh)
                </button>
                {onCreateAsset && (
                  <button
                    type="button"
                    onClick={handleAddToZip}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-md"
                  >
                    <FilePlus2 className="w-3 h-3" />
                    Přidat do ZIP projektu
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* Saved projects */}
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-xs font-semibold text-slate-900">
              <span>Uložené video projekty ({savedProjects.length})</span>
              <span className="font-mono text-[10px] font-normal text-slate-500">
                {dbSignedIn ? 'PostgreSQL' : 'lokálně'}
              </span>
            </div>
            {savedProjects.length === 0 ? (
              <div className="p-4 text-[11px] text-slate-500 text-center">
                Zatím žádné uložené video projekty.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {savedProjects.slice(0, 8).map((p) => (
                  <div key={p.id} className="px-4 py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-slate-900 truncate">{p.title}</div>
                      <div className="text-[10px] font-mono text-slate-500">
                        {p.aspectRatio} · {p.theme} · {p.scenes.length} scén · {p.durationSec} s
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setProject(syncProjectDerived(p));
                          setTopic(p.title);
                          setAspectRatio(p.aspectRatio);
                          setTheme(p.theme);
                          setCurrentTime(0.6);
                        }}
                        className="px-2 py-1 text-[10px] text-blue-700 bg-blue-50 border border-blue-200 rounded"
                      >
                        Otevřít
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteProject(p.id)}
                        className="p-1 text-red-700 border border-red-200 hover:bg-red-50 rounded"
                        title="Smazat video projekt"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right: Editable Storyboard Scenes + MoviePy 2.x Code */}
        <div className={`${embedded ? '2xl:col-span-7' : 'lg:col-span-7'} space-y-4 min-w-0`}>
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-xs font-semibold text-slate-900">
              <span>Storyboard scény ({project.scenes.length}) · celkem {totalDuration} s</span>
              <button
                type="button"
                onClick={handleAddScene}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline"
              >
                <Plus className="w-3.5 h-3.5" />
                Přidat scénu
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {project.scenes.map((sc, idx) => (
                <div key={sc.id} className="p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
                      <input
                        type="text"
                        aria-label={`Štítek scény ${idx + 1}`}
                        value={sc.label}
                        onChange={(e) => handleSceneChange(idx, { label: e.target.value })}
                        className="w-36 px-2 py-1 text-[11px] font-mono border border-slate-200 rounded bg-slate-50"
                      />
                      <select
                        aria-label={`Animace scény ${idx + 1}`}
                        value={sc.motion}
                        onChange={(e) => handleSceneChange(idx, { motion: e.target.value as VideoScene['motion'] })}
                        className="px-2 py-1 text-[11px] font-mono border border-slate-200 rounded bg-slate-50"
                      >
                        <option value="zoom">zoom</option>
                        <option value="slide">slide</option>
                        <option value="pulse">pulse</option>
                        <option value="fade">fade</option>
                      </select>
                      <label className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-600">
                        <input
                          type="number"
                          min={1}
                          max={30}
                          value={sc.durationSec}
                          onChange={(e) => handleSceneChange(idx, { durationSec: Math.max(1, Math.min(30, Number(e.target.value) || 1)) })}
                          className="w-12 px-1.5 py-1 text-[11px] border border-slate-200 rounded"
                        />
                        s
                      </label>
                      <label className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded cursor-pointer">
                        <Upload className="w-3 h-3" />
                        <span>{sc.imageUrl ? 'Pozadí OK' : 'Pozadí foto'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => handleUploadSceneBg(idx, e)}
                          className="hidden"
                        />
                      </label>
                      {sc.imageUrl && (
                        <button
                          type="button"
                          onClick={() => handleSceneChange(idx, { imageUrl: undefined })}
                          className="text-[10px] text-red-700 hover:underline"
                        >
                          Odebrat foto
                        </button>
                      )}
                    </div>
                    {project.scenes.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveScene(idx)}
                        className="p-1 text-red-700 hover:bg-red-50 rounded"
                        title="Odebrat scénu"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    aria-label={`Titulek scény ${idx + 1}`}
                    value={sc.headline}
                    onChange={(e) => handleSceneChange(idx, { headline: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg"
                    placeholder="Hlavní titulek scény"
                  />
                  <input
                    type="text"
                    aria-label={`Text scény ${idx + 1}`}
                    value={sc.body}
                    onChange={(e) => handleSceneChange(idx, { body: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs text-slate-700 border border-slate-200 rounded-lg"
                    placeholder="Doplňující text"
                  />
                  <input
                    type="text"
                    aria-label={`Titulky SRT scény ${idx + 1}`}
                    value={sc.narration}
                    onChange={(e) => handleSceneChange(idx, { narration: e.target.value })}
                    className="w-full px-2.5 py-1 text-[11px] font-mono text-slate-600 bg-slate-50 border border-slate-200 rounded-lg"
                    placeholder="Titulek / komentář (SRT)"
                  />
                </div>
              ))}
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-100 text-xs font-semibold text-slate-900">
              Exportovaný MoviePy 2.x skript (bez API klíčů)
            </div>
            <pre className="p-3.5 text-[11px] font-mono bg-slate-950 text-slate-200 overflow-x-auto max-h-60 whitespace-pre">
              {project.moviepyScript}
            </pre>
          </section>
        </div>
      </div>
    </div>
  );
}
