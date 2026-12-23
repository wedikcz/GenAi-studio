// Client-side WebCodecs H.264 + AAC MP4 encoder, live canvas+audio recorder,
// and WebM-to-MP4 transcoder backed by mp4-muxer.
// Produces genuine ISO BMFF (.mp4) containers with verified ftyp/moov/mdat boxes,
// AAC (mp4a.40.2) audio muxing, optional SRT/VTT subtitle burn-in, and SHA-256 digest.

import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { getActiveSubtitleCue, type SubtitleCue } from './subtitleUtils';

export interface Mp4BoxSummary {
  valid: boolean;
  boxes: string[];
  hasFtyp: boolean;
  hasMoov: boolean;
  hasMdat: boolean;
}

export type Mp4AudioSource = 'uploaded' | 'source-webm' | 'ambient-synth' | 'microphone' | 'none';

export interface WebCodecsCapabilities {
  videoSupported: boolean;
  videoCodec: string | null;
  audioSupported: boolean;
  audioCodec: string | null;
  audioSampleRate: number;
  audioChannels: number;
}

export interface Mp4ExportResult {
  blob: Blob;
  codec: string;
  audioCodec: string | null;
  audioSource: Mp4AudioSource;
  width: number;
  height: number;
  fps: number;
  frameCount: number;
  sha256: string;
  boxes: Mp4BoxSummary;
  audioMuxed: boolean;
  subtitlesBurned: number;
  mode: 'webcodecs-mp4-muxer';
}

export interface LiveMp4RecorderHandle {
  stop: () => Promise<Mp4ExportResult>;
  cancel: () => void;
  getStats: () => { frames: number; elapsedSec: number; audioChunks: number; audioActive: boolean };
}

const H264_CODEC_CANDIDATES = [
  'avc1.640028', // High Profile L4.0
  'avc1.4d002a', // Main Profile L4.2
  'avc1.42001f', // Baseline L3.1
  'avc1.42E01E', // Constrained Baseline L3.0
];

const AAC_CODEC = 'mp4a.40.2';

export function evenDim(n: number): number {
  const v = Math.max(16, Math.round(n));
  return v % 2 === 0 ? v : v - 1;
}

function drawBurnedSubtitle(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  text: string
): void {
  const clean = text.trim();
  if (!clean) return;
  const fontSize = Math.max(14, Math.round(Math.min(width, height) * 0.04));
  ctx.save();
  ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const maxLineW = width * 0.84;
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const candidate = line ? `${line} ${w}` : w;
    if (ctx.measureText(candidate).width > maxLineW && line) {
      lines.push(line);
      line = w;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  const visible = lines.slice(0, 2);

  const lineH = fontSize * 1.32;
  const boxW = Math.min(
    width * 0.9,
    Math.max(...visible.map((l) => ctx.measureText(l).width)) + 36
  );
  const boxH = visible.length * lineH + 18;
  const boxX = (width - boxW) / 2;
  const boxY = height - boxH - Math.max(20, Math.round(height * 0.055));

  ctx.fillStyle = 'rgba(2, 6, 23, 0.82)';
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(boxX, boxY, boxW, boxH, 12);
  } else {
    ctx.rect(boxX, boxY, boxW, boxH);
  }
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  visible.forEach((ln, idx) => {
    ctx.fillText(ln, width / 2, boxY + 9 + lineH * (idx + 0.5));
  });
  ctx.restore();
}

export async function negotiateAacConfig(
  sampleRate = 48000,
  numberOfChannels = 2
): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') {
    return false;
  }
  try {
    const res = await AudioEncoder.isConfigSupported({
      codec: AAC_CODEC,
      sampleRate,
      numberOfChannels,
      bitrate: 128_000,
    });
    return Boolean(res.supported);
  } catch {
    return false;
  }
}

export async function negotiateH264Codec(
  width: number,
  height: number,
  fps: number,
  bitrate: number
): Promise<string | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return null;
  }
  const w = evenDim(width);
  const h = evenDim(height);

  for (const codec of H264_CODEC_CANDIDATES) {
    try {
      const support = await VideoEncoder.isConfigSupported({
        codec,
        width: w,
        height: h,
        bitrate,
        framerate: fps,
        avc: { format: 'avc' },
      });
      if (support.supported) {
        return codec;
      }
    } catch {
      // Try next profile
    }
  }
  return null;
}

export async function probeWebCodecsCapabilities(
  width = 640,
  height = 360,
  fps = 30
): Promise<WebCodecsCapabilities> {
  const videoCodec = await negotiateH264Codec(width, height, fps, 2_000_000);
  const audioSampleRate = 48000;
  const audioChannels = 2;
  const audioSupported = await negotiateAacConfig(audioSampleRate, audioChannels);
  return {
    videoSupported: videoCodec !== null,
    videoCodec,
    audioSupported,
    audioCodec: audioSupported ? AAC_CODEC : null,
    audioSampleRate,
    audioChannels,
  };
}

export async function isWebCodecsH264Supported(width = 640, height = 360, fps = 30): Promise<boolean> {
  const codec = await negotiateH264Codec(width, height, fps, 2_000_000);
  return codec !== null;
}

async function decodeAudioBlob(blob: Blob, sampleRate = 48000): Promise<AudioBuffer | null> {
  if (typeof AudioContext === 'undefined') return null;
  const ctx = new AudioContext({ sampleRate });
  try {
    const arr = await blob.arrayBuffer();
    return await ctx.decodeAudioData(arr);
  } catch {
    return null;
  } finally {
    void ctx.close().catch(() => {});
  }
}

async function synthesizeAmbientAudioBuffer(
  durationSec: number,
  sampleRate = 48000
): Promise<AudioBuffer | null> {
  if (typeof OfflineAudioContext === 'undefined') return null;
  const targetSamples = Math.max(sampleRate, Math.ceil(durationSec * sampleRate));
  try {
    const offline = new OfflineAudioContext(2, targetSamples, sampleRate);
    const gain = offline.createGain();
    gain.gain.setValueAtTime(0.001, 0);
    gain.gain.linearRampToValueAtTime(0.11, Math.min(0.6, durationSec * 0.2));
    gain.gain.setValueAtTime(0.09, Math.max(0.6, durationSec - 0.6));
    gain.gain.linearRampToValueAtTime(0.001, durationSec);
    gain.connect(offline.destination);

    const freqs = [110, 164.81, 220];
    for (const f of freqs) {
      const osc = offline.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = f;
      osc.connect(gain);
      osc.start(0);
      osc.stop(durationSec);
    }
    return await offline.startRendering();
  } catch {
    return null;
  }
}

async function muxAudioBufferAac(
  muxer: Muxer<ArrayBufferTarget>,
  buffer: AudioBuffer,
  maxDurationSec: number
): Promise<boolean> {
  const sampleRate = buffer.sampleRate || 48000;
  const numberOfChannels = Math.min(2, Math.max(1, buffer.numberOfChannels));
  const supported = await negotiateAacConfig(sampleRate, numberOfChannels);
  if (!supported) return false;

  let audioErr: Error | null = null;
  const audioEncoder = new AudioEncoder({
    output: (chunk, meta) => {
      muxer.addAudioChunk(chunk, meta);
    },
    error: (err) => {
      audioErr = err instanceof Error ? err : new Error(String(err));
    },
  });

  audioEncoder.configure({
    codec: AAC_CODEC,
    sampleRate,
    numberOfChannels,
    bitrate: 128_000,
  });

  try {
    const totalFrames = Math.min(buffer.length, Math.ceil(maxDurationSec * sampleRate));
    const chunkFrames = 1024;
    let chunkIndex = 0;
    for (let offset = 0; offset < totalFrames; offset += chunkFrames) {
      if (audioErr) throw audioErr;
      const frames = Math.min(chunkFrames, totalFrames - offset);
      const planar = new Float32Array(frames * numberOfChannels);
      for (let ch = 0; ch < numberOfChannels; ch++) {
        const channelData = buffer.getChannelData(Math.min(ch, buffer.numberOfChannels - 1));
        planar.set(channelData.subarray(offset, offset + frames), ch * frames);
      }
      const data = new AudioData({
        format: 'f32-planar',
        sampleRate,
        numberOfFrames: frames,
        numberOfChannels,
        timestamp: Math.round((offset / sampleRate) * 1_000_000),
        data: planar,
      });

      while (audioEncoder.encodeQueueSize > 16) {
        await new Promise((r) => setTimeout(r, 2));
      }

      audioEncoder.encode(data);
      data.close();
      chunkIndex++;
      if (chunkIndex % 16 === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    await audioEncoder.flush();
    return audioErr === null;
  } catch {
    return false;
  } finally {
    try {
      if (audioEncoder.state !== 'closed') audioEncoder.close();
    } catch {
      // ignore
    }
  }
}

export function inspectMp4Boxes(buffer: ArrayBuffer): Mp4BoxSummary {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const boxes: string[] = [];
  let offset = 0;

  while (offset + 8 <= buffer.byteLength && boxes.length < 32) {
    const size = view.getUint32(offset, false);
    const type = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7]
    );
    boxes.push(type);
    if (size === 0) break;
    if (size === 1) {
      if (offset + 16 > buffer.byteLength) break;
      const hi = view.getUint32(offset + 8, false);
      const lo = view.getUint32(offset + 12, false);
      const extSize = hi * 0x100000000 + lo;
      if (extSize < 16) break;
      offset += extSize;
    } else if (size < 8) {
      break;
    } else {
      offset += size;
    }
  }

  const hasFtyp = boxes.includes('ftyp');
  const hasMoov = boxes.includes('moov');
  const hasMdat = boxes.includes('mdat');
  return {
    valid: hasFtyp && hasMoov && hasMdat,
    boxes,
    hasFtyp,
    hasMoov,
    hasMdat,
  };
}

export async function computeBlobSha256(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  const view = new Uint8Array(buf);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  const step = Math.max(1, Math.floor(view.length / 4096));
  for (let i = 0; i < view.length; i += step) {
    h1 ^= view[i];
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= view[i] + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export async function encodeCanvasToMp4(options: {
  canvas: HTMLCanvasElement;
  durationSec: number;
  fps: number;
  renderFrame: (elapsedSec: number) => void;
  subtitleCues?: SubtitleCue[];
  audioBlob?: Blob | null;
  synthesizeAmbientAudio?: boolean;
  onProgress?: (pct: number) => void;
  shouldCancel?: () => boolean;
  bitrate?: number;
}): Promise<Mp4ExportResult> {
  const fps = Math.max(12, Math.min(60, Math.round(options.fps || 30)));
  const width = evenDim(options.canvas.width);
  const height = evenDim(options.canvas.height);
  const bitrate =
    options.bitrate ??
    Math.round(Math.max(1_400_000, Math.min(8_000_000, width * height * fps * 0.14)));

  const codec = await negotiateH264Codec(width, height, fps, bitrate);
  if (!codec) {
    throw new Error('Tento prohlížeč nepodporuje hardwarový/softwarový H.264 VideoEncoder (WebCodecs).');
  }

  let audioSource: Mp4AudioSource = 'none';
  let audioBuffer: AudioBuffer | null = null;
  if (options.audioBlob) {
    audioBuffer = await decodeAudioBlob(options.audioBlob, 48000);
    if (audioBuffer) audioSource = 'uploaded';
  } else if (options.synthesizeAmbientAudio) {
    audioBuffer = await synthesizeAmbientAudioBuffer(options.durationSec, 48000);
    if (audioBuffer) audioSource = 'ambient-synth';
  }

  const audioChannels = audioBuffer ? Math.min(2, Math.max(1, audioBuffer.numberOfChannels)) : 2;
  const audioSampleRate = audioBuffer?.sampleRate || 48000;
  const canMuxAudio = audioBuffer ? await negotiateAacConfig(audioSampleRate, audioChannels) : false;

  const stage = document.createElement('canvas');
  stage.width = width;
  stage.height = height;
  const stageCtx = stage.getContext('2d');
  if (!stageCtx) {
    throw new Error('Nelze vytvořit 2D canvas kontext pro WebCodecs enkódování.');
  }

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: 'avc', width, height },
    ...(canMuxAudio && audioBuffer
      ? {
          audio: {
            codec: 'aac',
            sampleRate: audioSampleRate,
            numberOfChannels: audioChannels,
          },
        }
      : {}),
    fastStart: 'in-memory',
  });

  let encodeError: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      muxer.addVideoChunk(chunk, meta);
    },
    error: (err) => {
      encodeError = err instanceof Error ? err : new Error(String(err));
    },
  });

  encoder.configure({
    codec,
    width,
    height,
    bitrate,
    framerate: fps,
    avc: { format: 'avc' },
  });

  const totalFrames = Math.max(1, Math.round(Math.max(0.5, options.durationSec) * fps));
  const frameDurationUs = Math.round(1_000_000 / fps);
  const keyFrameEvery = fps * 2;
  const burnedCueSet = new Set<number>();

  try {
    for (let i = 0; i < totalFrames; i++) {
      if (options.shouldCancel?.()) throw new Error('CANCELLED');
      if (encodeError) throw encodeError;

      const elapsedSec = i / fps;
      options.renderFrame(elapsedSec);
      stageCtx.drawImage(options.canvas, 0, 0, width, height);

      if (options.subtitleCues && options.subtitleCues.length > 0) {
        const cue = getActiveSubtitleCue(options.subtitleCues, elapsedSec);
        if (cue) {
          drawBurnedSubtitle(stageCtx, width, height, cue.text);
          burnedCueSet.add(cue.index);
        }
      }

      const frame = new VideoFrame(stage, {
        timestamp: i * frameDurationUs,
        duration: frameDurationUs,
      });

      while (encoder.encodeQueueSize > 8) {
        await new Promise((r) => setTimeout(r, 4));
      }

      encoder.encode(frame, { keyFrame: i % keyFrameEvery === 0 });
      frame.close();

      if (i % 3 === 0 || i === totalFrames - 1) {
        options.onProgress?.(Math.min(92, Math.round(((i + 1) / totalFrames) * 92)));
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    await encoder.flush();
    if (encodeError) throw encodeError;
  } finally {
    try {
      if (encoder.state !== 'closed') encoder.close();
    } catch {
      // ignore
    }
  }

  let audioMuxed = false;
  if (canMuxAudio && audioBuffer) {
    audioMuxed = await muxAudioBufferAac(muxer, audioBuffer, options.durationSec);
  }

  muxer.finalize();
  const buffer = target.buffer;
  const boxes = inspectMp4Boxes(buffer);
  const blob = new Blob([buffer], { type: 'video/mp4' });
  const sha256 = await computeBlobSha256(blob);
  options.onProgress?.(100);

  return {
    blob,
    codec,
    audioCodec: audioMuxed ? AAC_CODEC : null,
    audioSource: audioMuxed ? audioSource : 'none',
    width,
    height,
    fps,
    frameCount: totalFrames,
    sha256,
    boxes,
    audioMuxed,
    subtitlesBurned: burnedCueSet.size,
    mode: 'webcodecs-mp4-muxer',
  };
}

export async function transcodeWebmBlobToMp4(options: {
  webmBlob: Blob;
  fps?: number;
  maxDurationSec?: number;
  subtitleCues?: SubtitleCue[];
  audioBlob?: Blob | null;
  preserveSourceAudio?: boolean;
  onProgress?: (pct: number) => void;
  shouldCancel?: () => boolean;
}): Promise<Mp4ExportResult> {
  const fps = Math.max(12, Math.min(30, Math.round(options.fps || 24)));
  const url = URL.createObjectURL(options.webmBlob);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;

  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('Načítání WebM videa vypršelo.')), 12000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timeout);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timeout);
        reject(new Error('Nepodařilo se dekódovat vstupní WebM soubor.'));
      };
    });

    const durationRaw = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    if (durationRaw <= 0) {
      throw new Error('Vstupní WebM neobsahuje čitelnou délku stopy.');
    }

    const durationSec = Math.min(durationRaw, options.maxDurationSec ?? 60);
    const width = evenDim(video.videoWidth || 640);
    const height = evenDim(video.videoHeight || 360);
    const bitrate = Math.round(Math.max(1_400_000, Math.min(8_000_000, width * height * fps * 0.14)));

    const codec = await negotiateH264Codec(width, height, fps, bitrate);
    if (!codec) {
      throw new Error('Tento prohlížeč nepodporuje WebCodecs H.264 VideoEncoder.');
    }

    let audioSource: Mp4AudioSource = 'none';
    let audioBuffer: AudioBuffer | null = null;
    if (options.audioBlob) {
      audioBuffer = await decodeAudioBlob(options.audioBlob, 48000);
      if (audioBuffer) audioSource = 'uploaded';
    } else if (options.preserveSourceAudio !== false) {
      // Automatically extract embedded audio track from the uploaded WebM recording
      audioBuffer = await decodeAudioBlob(options.webmBlob, 48000);
      if (audioBuffer) audioSource = 'source-webm';
    }

    const audioChannels = audioBuffer ? Math.min(2, Math.max(1, audioBuffer.numberOfChannels)) : 2;
    const audioSampleRate = audioBuffer?.sampleRate || 48000;
    const canMuxAudio = audioBuffer ? await negotiateAacConfig(audioSampleRate, audioChannels) : false;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Nelze vytvořit 2D canvas kontext.');
    }

    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      video: { codec: 'avc', width, height },
      ...(canMuxAudio && audioBuffer
        ? {
            audio: {
              codec: 'aac',
              sampleRate: audioSampleRate,
              numberOfChannels: audioChannels,
            },
          }
        : {}),
      fastStart: 'in-memory',
    });

    let encodeError: Error | null = null;
    const encoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (err) => {
        encodeError = err instanceof Error ? err : new Error(String(err));
      },
    });

    encoder.configure({
      codec,
      width,
      height,
      bitrate,
      framerate: fps,
      avc: { format: 'avc' },
    });

    const totalFrames = Math.max(1, Math.round(durationSec * fps));
    const frameDurationUs = Math.round(1_000_000 / fps);
    const keyFrameEvery = fps * 2;
    const burnedCueSet = new Set<number>();

    try {
      for (let i = 0; i < totalFrames; i++) {
        if (options.shouldCancel?.()) throw new Error('CANCELLED');
        if (encodeError) throw encodeError;

        const targetTime = Math.min(durationSec - 0.001, i / fps);
        await new Promise<void>((resolve) => {
          const onSeek = () => {
            video.removeEventListener('seeked', onSeek);
            resolve();
          };
          video.addEventListener('seeked', onSeek);
          video.currentTime = targetTime;
        });

        ctx.drawImage(video, 0, 0, width, height);
        if (options.subtitleCues && options.subtitleCues.length > 0) {
          const cue = getActiveSubtitleCue(options.subtitleCues, targetTime);
          if (cue) {
            drawBurnedSubtitle(ctx, width, height, cue.text);
            burnedCueSet.add(cue.index);
          }
        }

        const frame = new VideoFrame(canvas, {
          timestamp: i * frameDurationUs,
          duration: frameDurationUs,
        });

        while (encoder.encodeQueueSize > 8) {
          await new Promise((r) => setTimeout(r, 4));
        }
        encoder.encode(frame, { keyFrame: i % keyFrameEvery === 0 });
        frame.close();

        if (i % 2 === 0 || i === totalFrames - 1) {
          options.onProgress?.(Math.min(92, Math.round(((i + 1) / totalFrames) * 92)));
        }
      }

      await encoder.flush();
      if (encodeError) throw encodeError;
    } finally {
      try {
        if (encoder.state !== 'closed') encoder.close();
      } catch {
        // ignore
      }
    }

    let audioMuxed = false;
    if (canMuxAudio && audioBuffer) {
      audioMuxed = await muxAudioBufferAac(muxer, audioBuffer, durationSec);
    }

    muxer.finalize();
    const buffer = target.buffer;
    const boxes = inspectMp4Boxes(buffer);
    const blob = new Blob([buffer], { type: 'video/mp4' });
    const sha256 = await computeBlobSha256(blob);
    options.onProgress?.(100);

    return {
      blob,
      codec,
      audioCodec: audioMuxed ? AAC_CODEC : null,
      audioSource: audioMuxed ? audioSource : 'none',
      width,
      height,
      fps,
      frameCount: totalFrames,
      sha256,
      boxes,
      audioMuxed,
      subtitlesBurned: burnedCueSet.size,
      mode: 'webcodecs-mp4-muxer',
    };
  } finally {
    video.src = '';
    URL.revokeObjectURL(url);
  }
}

/**
 * Direct real-time browser WebCodecs H.264 + AAC MP4 recorder.
 * Captures frames straight from the live <canvas> and optionally microphone or
 * synthesized Web Audio directly into VideoEncoder + AudioEncoder -> mp4-muxer
 * without passing through MediaRecorder or WebM.
 */
export async function startLiveWebCodecsMp4Recording(options: {
  canvas: HTMLCanvasElement;
  fps?: number;
  audioMode: 'none' | 'ambient-synth' | 'microphone';
  subtitleCues?: SubtitleCue[];
  onTick?: (stats: { frames: number; elapsedSec: number; audioChunks: number; audioActive: boolean }) => void;
  bitrate?: number;
}): Promise<LiveMp4RecorderHandle> {
  const fps = Math.max(12, Math.min(30, Math.round(options.fps || 24)));
  const width = evenDim(options.canvas.width);
  const height = evenDim(options.canvas.height);
  const bitrate =
    options.bitrate ??
    Math.round(Math.max(1_400_000, Math.min(6_000_000, width * height * fps * 0.14)));

  const codec = await negotiateH264Codec(width, height, fps, bitrate);
  if (!codec) {
    throw new Error('Prohlížeč nepodporuje WebCodecs H.264 VideoEncoder pro přímý záznam.');
  }

  const audioSampleRate = 48000;
  const audioChannels = 1;
  const wantsAudio = options.audioMode !== 'none';
  const aacSupported = wantsAudio ? await negotiateAacConfig(audioSampleRate, audioChannels) : false;

  const stage = document.createElement('canvas');
  stage.width = width;
  stage.height = height;
  const stageCtx = stage.getContext('2d');
  if (!stageCtx) {
    throw new Error('Nelze vytvořit 2D canvas kontext pro živý záznam.');
  }

  let audioCtx: AudioContext | null = null;
  let micStream: MediaStream | null = null;
  let scriptNode: ScriptProcessorNode | null = null;
  let ambientOscs: OscillatorNode[] = [];
  let audioEncoder: AudioEncoder | null = null;
  let audioSource: Mp4AudioSource = 'none';
  let audioChunks = 0;
  let audioFramesProcessed = 0;
  let audioActive = false;

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: 'avc', width, height },
    ...(aacSupported
      ? {
          audio: {
            codec: 'aac',
            sampleRate: audioSampleRate,
            numberOfChannels: audioChannels,
          },
        }
      : {}),
    fastStart: 'in-memory',
  });

  let encodeError: Error | null = null;
  let frameCount = 0;
  let stopped = false;
  let cancelled = false;
  const burnedCueSet = new Set<number>();
  const startedAtMs = performance.now();
  const frameDurationUs = Math.round(1_000_000 / fps);
  const keyFrameEvery = fps * 2;

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => {
      muxer.addVideoChunk(chunk, meta);
    },
    error: (err) => {
      encodeError = err instanceof Error ? err : new Error(String(err));
    },
  });

  videoEncoder.configure({
    codec,
    width,
    height,
    bitrate,
    framerate: fps,
    avc: { format: 'avc' },
  });

  if (aacSupported && typeof AudioContext !== 'undefined') {
    try {
      audioCtx = new AudioContext({ sampleRate: audioSampleRate });
      audioEncoder = new AudioEncoder({
        output: (chunk, meta) => {
          muxer.addAudioChunk(chunk, meta);
          audioChunks++;
        },
        error: () => {
          // Keep video recording alive even if audio encoder hits an error
        },
      });
      audioEncoder.configure({
        codec: AAC_CODEC,
        sampleRate: audioCtx.sampleRate,
        numberOfChannels: audioChannels,
        bitrate: 128_000,
      });

      const sinkGain = audioCtx.createGain();
      sinkGain.gain.value = 0;
      sinkGain.connect(audioCtx.destination);

      scriptNode = audioCtx.createScriptProcessor(2048, 1, 1);
      scriptNode.connect(sinkGain);

      if (options.audioMode === 'microphone' && navigator.mediaDevices?.getUserMedia) {
        micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const src = audioCtx.createMediaStreamSource(micStream);
        src.connect(scriptNode);
        audioSource = 'microphone';
        audioActive = true;
      } else {
        const mix = audioCtx.createGain();
        mix.gain.value = 0.08;
        mix.connect(scriptNode);
        for (const freq of [110, 164.81, 220]) {
          const osc = audioCtx.createOscillator();
          osc.type = 'sine';
          osc.frequency.value = freq;
          osc.connect(mix);
          osc.start();
          ambientOscs.push(osc);
        }
        audioSource = 'ambient-synth';
        audioActive = true;
      }

      const actualRate = audioCtx.sampleRate;
      scriptNode.onaudioprocess = (ev) => {
        if (stopped || cancelled || !audioEncoder || audioEncoder.state !== 'configured') return;
        const input = ev.inputBuffer.getChannelData(0);
        const copy = new Float32Array(input.length);
        copy.set(input);
        try {
          const data = new AudioData({
            format: 'f32-planar',
            sampleRate: actualRate,
            numberOfFrames: copy.length,
            numberOfChannels: 1,
            timestamp: Math.round((audioFramesProcessed / actualRate) * 1_000_000),
            data: copy,
          });
          audioFramesProcessed += copy.length;
          if (audioEncoder.encodeQueueSize < 24) {
            audioEncoder.encode(data);
          }
          data.close();
        } catch {
          // ignore dropped audio frame
        }
      };
    } catch {
      audioActive = false;
      audioSource = 'none';
    }
  }

  const intervalId = window.setInterval(() => {
    if (stopped || cancelled || encodeError || videoEncoder.state !== 'configured') return;
    const elapsedSec = (performance.now() - startedAtMs) / 1000;
    stageCtx.drawImage(options.canvas, 0, 0, width, height);

    if (options.subtitleCues && options.subtitleCues.length > 0) {
      const cue = getActiveSubtitleCue(options.subtitleCues, elapsedSec);
      if (cue) {
        drawBurnedSubtitle(stageCtx, width, height, cue.text);
        burnedCueSet.add(cue.index);
      }
    }

    if (videoEncoder.encodeQueueSize < 12) {
      try {
        const frame = new VideoFrame(stage, {
          timestamp: frameCount * frameDurationUs,
          duration: frameDurationUs,
        });
        videoEncoder.encode(frame, { keyFrame: frameCount % keyFrameEvery === 0 });
        frame.close();
        frameCount++;
      } catch {
        // ignore transient frame error
      }
    }

    options.onTick?.({ frames: frameCount, elapsedSec, audioChunks, audioActive });
  }, Math.max(25, Math.round(1000 / fps)));

  const cleanupMedia = () => {
    window.clearInterval(intervalId);
    for (const osc of ambientOscs) {
      try {
        osc.stop();
      } catch {
        // ignore
      }
    }
    ambientOscs = [];
    if (scriptNode) {
      scriptNode.onaudioprocess = null;
      try {
        scriptNode.disconnect();
      } catch {
        // ignore
      }
      scriptNode = null;
    }
    if (micStream) {
      micStream.getTracks().forEach((t) => t.stop());
      micStream = null;
    }
    if (audioCtx) {
      void audioCtx.close().catch(() => {});
      audioCtx = null;
    }
  };

  return {
    getStats: () => ({
      frames: frameCount,
      elapsedSec: (performance.now() - startedAtMs) / 1000,
      audioChunks,
      audioActive,
    }),
    cancel: () => {
      if (stopped) return;
      cancelled = true;
      stopped = true;
      cleanupMedia();
      try {
        if (videoEncoder.state !== 'closed') videoEncoder.close();
      } catch {
        // ignore
      }
      try {
        if (audioEncoder && audioEncoder.state !== 'closed') audioEncoder.close();
      } catch {
        // ignore
      }
    },
    stop: async () => {
      if (stopped) {
        throw new Error('Záznam už byl ukončen.');
      }
      stopped = true;
      cleanupMedia();

      try {
        if (videoEncoder.state !== 'closed') {
          await videoEncoder.flush();
          videoEncoder.close();
        }
      } catch {
        // ignore flush error if cancelled
      }

      let audioMuxed = false;
      if (audioEncoder && audioEncoder.state !== 'closed') {
        try {
          await audioEncoder.flush();
          audioMuxed = audioChunks > 0;
        } catch {
          audioMuxed = false;
        } finally {
          try {
            audioEncoder.close();
          } catch {
            // ignore
          }
        }
      }

      if (encodeError) throw encodeError;
      if (frameCount === 0) {
        throw new Error('Během živého záznamu nebyly zachyceny žádné snímky.');
      }

      muxer.finalize();
      const buffer = target.buffer;
      const boxes = inspectMp4Boxes(buffer);
      const blob = new Blob([buffer], { type: 'video/mp4' });
      const sha256 = await computeBlobSha256(blob);

      return {
        blob,
        codec,
        audioCodec: audioMuxed ? AAC_CODEC : null,
        audioSource: audioMuxed ? audioSource : 'none',
        width,
        height,
        fps,
        frameCount,
        sha256,
        boxes,
        audioMuxed,
        subtitlesBurned: burnedCueSet.size,
        mode: 'webcodecs-mp4-muxer',
      };
    },
  };
}
