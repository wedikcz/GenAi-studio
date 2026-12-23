import * as THREE from 'three';
import type { VideoAspectRatio, VideoProjectDef, VideoScene, VideoTheme } from './nexusXEngine';

export type SuperCgiMode = 'supercgi-hybrid' | 'supercgi-glsl' | 'canvas-2d';

export interface SuperCgiRenderOptions {
  mode: SuperCgiMode;
  aspectRatio: VideoAspectRatio;
  theme: VideoTheme;
  currentTime: number;
  totalDuration: number;
  activeScene: VideoScene;
  activeSceneIndex: number;
  sceneProgress: number; // 0 to 1
  sceneTime: number; // seconds into current scene
  audioLevel?: number; // 0 to 1 for visualizer reactiveness
}

// Global cached singletons for Three.js scene to avoid recreating WebGL context repeatedly
class ThreeSuperCgiContext {
  renderer: THREE.WebGLRenderer | null = null;
  scene: THREE.Scene | null = null;
  camera: THREE.PerspectiveCamera | null = null;
  shipGroup: THREE.Group | null = null;
  ringGroup: THREE.Group | null = null;
  particles: THREE.Points | null = null;
  particleGeo: THREE.BufferGeometry | null = null;
  particlePos: Float32Array | null = null;
  gridHelper: THREE.GridHelper | null = null;
  coreMesh: THREE.Mesh | null = null;
  shieldMesh: THREE.Mesh | null = null;
  initialized = false;
  offscreenCanvas: HTMLCanvasElement | null = null;

  init(width: number, height: number): void {
    if (typeof window === 'undefined') return;
    if (this.initialized && this.renderer && this.offscreenCanvas) {
      if (this.offscreenCanvas.width !== width || this.offscreenCanvas.height !== height) {
        this.offscreenCanvas.width = width;
        this.offscreenCanvas.height = height;
        this.renderer.setSize(width, height, false);
        if (this.camera) {
          this.camera.aspect = width / height;
          this.camera.updateProjectionMatrix();
        }
      }
      return;
    }

    try {
      this.offscreenCanvas = document.createElement('canvas');
      this.offscreenCanvas.width = width;
      this.offscreenCanvas.height = height;

      this.renderer = new THREE.WebGLRenderer({
        canvas: this.offscreenCanvas,
        alpha: true,
        antialias: true,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true,
      });
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.25;

      this.scene = new THREE.Scene();
      this.scene.fog = new THREE.FogExp2(0x070b14, 0.035);

      this.camera = new THREE.PerspectiveCamera(48, width / height, 0.1, 100);
      this.camera.position.set(0, 2.2, 7.5);
      this.camera.lookAt(0, 0, 0);

      // Lighting rig: Key light + Rim light + cool ambient
      const ambLight = new THREE.HemisphereLight(0x38bdf8, 0x020617, 0.9);
      this.scene.add(ambLight);

      const keyLight = new THREE.DirectionalLight(0xffffff, 2.4);
      keyLight.position.set(4, 6, 5);
      this.scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight(0x38bdf8, 3.2);
      rimLight.position.set(-5, -2, -4);
      this.scene.add(rimLight);

      const pointCore = new THREE.PointLight(0x38bdf8, 4, 15);
      pointCore.position.set(0, 0, 0);
      this.scene.add(pointCore);

      // Build 8-part Composite 3D Autonomous Ship flagship
      this.shipGroup = new THREE.Group();

      // 1. Aerodynamic Central Cyber Hull
      const hullGeo = new THREE.ConeGeometry(0.85, 3.2, 5);
      hullGeo.rotateX(Math.PI / 2);
      const hullMat = new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        metalness: 0.9,
        roughness: 0.2,
      });
      const hullMesh = new THREE.Mesh(hullGeo, hullMat);
      hullMesh.scale.set(1, 0.42, 1);
      this.shipGroup.add(hullMesh);

      // 2. Glowing Sensory Cockpit Visor
      const visorGeo = new THREE.OctahedronGeometry(0.48, 1);
      const visorMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0284c7,
        emissiveIntensity: 0.8,
        metalness: 0.4,
        roughness: 0.1,
      });
      const visorMesh = new THREE.Mesh(visorGeo, visorMat);
      visorMesh.position.set(0, 0.18, 0.8);
      visorMesh.scale.set(0.9, 0.5, 1.3);
      this.shipGroup.add(visorMesh);

      // 3. Dual Plasma Thruster Nacelles
      const nacelleGeo = new THREE.CylinderGeometry(0.18, 0.24, 2.2, 12);
      nacelleGeo.rotateX(Math.PI / 2);
      const nacelleMat = new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        metalness: 0.85,
        roughness: 0.3,
      });
      const leftNacelle = new THREE.Mesh(nacelleGeo, nacelleMat);
      leftNacelle.position.set(-1.1, -0.05, -0.4);
      const rightNacelle = leftNacelle.clone();
      rightNacelle.position.set(1.1, -0.05, -0.4);
      this.shipGroup.add(leftNacelle);
      this.shipGroup.add(rightNacelle);

      // 4. Plasma Rings around Nacelles
      const pRingGeo = new THREE.TorusGeometry(0.28, 0.04, 8, 24);
      const pRingMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x38bdf8,
        emissiveIntensity: 1.5,
      });
      const leftPRing = new THREE.Mesh(pRingGeo, pRingMat);
      leftPRing.position.set(-1.1, -0.05, -1.2);
      const rightPRing = leftPRing.clone();
      rightPRing.position.set(1.1, -0.05, -1.2);
      this.shipGroup.add(leftPRing);
      this.shipGroup.add(rightPRing);

      // 5. Dual Vector Stabilizer Wings
      const wingGeo = new THREE.BoxGeometry(2.8, 0.06, 1.4);
      const wingMat = new THREE.MeshStandardMaterial({
        color: 0x090d16,
        metalness: 0.95,
        roughness: 0.25,
      });
      const wingMesh = new THREE.Mesh(wingGeo, wingMat);
      wingMesh.position.set(0, -0.06, -0.3);
      this.shipGroup.add(wingMesh);

      // 6. Glowing Rotating Quantum Core / Gyroscope Ring
      this.ringGroup = new THREE.Group();
      const ringGeo = new THREE.TorusGeometry(1.65, 0.04, 16, 64);
      const ringMat = new THREE.MeshStandardMaterial({
        color: 0x818cf8,
        emissive: 0x6366f1,
        emissiveIntensity: 1.2,
      });
      const ringMesh = new THREE.Mesh(ringGeo, ringMat);
      this.ringGroup.add(ringMesh);

      // Orbital Node Satellites on Ring
      const nodeGeo = new THREE.SphereGeometry(0.09, 12, 12);
      const nodeMat = new THREE.MeshStandardMaterial({
        color: 0x34d399,
        emissive: 0x10b981,
        emissiveIntensity: 2.0,
      });
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2;
        const nMesh = new THREE.Mesh(nodeGeo, nodeMat);
        nMesh.position.set(Math.cos(ang) * 1.65, Math.sin(ang) * 1.65, 0);
        this.ringGroup.add(nMesh);
      }
      this.shipGroup.add(this.ringGroup);

      // 7. Internal Pulsing Energy Core
      const coreGeo = new THREE.IcosahedronGeometry(0.42, 1);
      const coreMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x38bdf8,
        emissiveIntensity: 2.2,
        wireframe: true,
      });
      this.coreMesh = new THREE.Mesh(coreGeo, coreMat);
      this.coreMesh.position.set(0, 0, -0.15);
      this.shipGroup.add(this.coreMesh);

      // 8. Hexagonal Holographic Shield Bubble
      const shieldGeo = new THREE.IcosahedronGeometry(2.35, 2);
      const shieldMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        wireframe: true,
        transparent: true,
        opacity: 0.14,
      });
      this.shieldMesh = new THREE.Mesh(shieldGeo, shieldMat);
      this.shipGroup.add(this.shieldMesh);

      this.scene.add(this.shipGroup);

      // Dynamic 3D Particle Field (800 particles)
      const count = 800;
      this.particlePos = new Float32Array(count * 3);
      const colors = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        this.particlePos[i * 3] = (Math.random() - 0.5) * 24;
        this.particlePos[i * 3 + 1] = (Math.random() - 0.5) * 16;
        this.particlePos[i * 3 + 2] = (Math.random() - 0.5) * 24;

        const isCyan = Math.random() > 0.4;
        colors[i * 3] = isCyan ? 0.22 : 0.5;
        colors[i * 3 + 1] = isCyan ? 0.74 : 0.55;
        colors[i * 3 + 2] = isCyan ? 0.98 : 0.97;
      }
      this.particleGeo = new THREE.BufferGeometry();
      this.particleGeo.setAttribute('position', new THREE.BufferAttribute(this.particlePos, 3));
      this.particleGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

      const particleMat = new THREE.PointsMaterial({
        size: 0.12,
        vertexColors: true,
        transparent: true,
        opacity: 0.75,
        blending: THREE.AdditiveBlending,
      });
      this.particles = new THREE.Points(this.particleGeo, particleMat);
      this.scene.add(this.particles);

      // Ground Cyber Grid
      this.gridHelper = new THREE.GridHelper(30, 30, 0x38bdf8, 0x1e293b);
      this.gridHelper.position.y = -2.6;
      this.scene.add(this.gridHelper);

      this.initialized = true;
    } catch (e) {
      console.warn('SuperCGI Three.js WebGL init failed; fallback to procedural canvas will be used.', e);
      this.initialized = false;
    }
  }

  render(width: number, height: number, opts: SuperCgiRenderOptions): HTMLCanvasElement | null {
    if (!this.initialized || !this.renderer || !this.scene || !this.camera || !this.offscreenCanvas) {
      this.init(width, height);
      if (!this.initialized || !this.renderer || !this.scene || !this.camera || !this.offscreenCanvas) {
        return null;
      }
    }

    const t = opts.currentTime;
    const sceneT = opts.sceneTime;
    const progress = opts.sceneProgress;

    // Camera kinetic choreography per scene index
    const sIdx = opts.activeSceneIndex % 5;
    if (sIdx === 0) {
      // Epic sweeping orbit
      this.camera.position.x = Math.sin(t * 0.45) * 6.5;
      this.camera.position.y = 1.4 + Math.cos(t * 0.3) * 0.9;
      this.camera.position.z = Math.cos(t * 0.45) * 6.5;
    } else if (sIdx === 1) {
      // Dramatic low-angle hero view
      this.camera.position.x = Math.sin(t * 0.6) * 4.2;
      this.camera.position.y = -1.1 + Math.sin(t * 0.4) * 0.5;
      this.camera.position.z = 4.8;
    } else if (sIdx === 2) {
      // Top-down tactical architecture view
      this.camera.position.x = Math.cos(t * 0.5) * 3.5;
      this.camera.position.y = 5.2;
      this.camera.position.z = Math.sin(t * 0.5) * 3.5;
    } else if (sIdx === 3) {
      // Intimate quantum core close-up
      this.camera.position.x = Math.sin(t * 0.8) * 2.8;
      this.camera.position.y = 0.6;
      this.camera.position.z = 3.4;
    } else {
      // Cinematic exit warp zoom
      this.camera.position.x = Math.sin(t * 0.4) * 5.5;
      this.camera.position.y = 2.0;
      this.camera.position.z = 7.0 - progress * 1.5;
    }
    this.camera.lookAt(0, 0, 0);

    // Animate Flagship Model
    if (this.shipGroup) {
      this.shipGroup.rotation.y = t * 0.55;
      this.shipGroup.rotation.x = Math.sin(t * 0.8) * 0.12;
      this.shipGroup.rotation.z = Math.cos(t * 0.7) * 0.08;
      this.shipGroup.position.y = Math.sin(t * 1.4) * 0.22;
    }

    if (this.ringGroup) {
      this.ringGroup.rotation.z = -t * 1.8;
      this.ringGroup.rotation.x = Math.sin(t * 0.9) * 0.35;
    }

    if (this.coreMesh) {
      const pulse = 1 + Math.sin(sceneT * 6.0) * 0.18;
      this.coreMesh.scale.set(pulse, pulse, pulse);
      this.coreMesh.rotation.y = t * 2.2;
    }

    if (this.shieldMesh) {
      this.shieldMesh.rotation.y = -t * 0.4;
      const mat = this.shieldMesh.material as THREE.MeshBasicMaterial;
      if (mat) {
        mat.opacity = 0.08 + Math.abs(Math.sin(sceneT * 3.2)) * 0.12;
      }
    }

    // Dynamic 3D particle warp motion
    if (this.particles && this.particlePos && this.particleGeo) {
      const count = this.particlePos.length / 3;
      for (let i = 0; i < count; i++) {
        this.particlePos[i * 3 + 2] += 0.08;
        if (this.particlePos[i * 3 + 2] > 12) {
          this.particlePos[i * 3 + 2] = -12;
          this.particlePos[i * 3] = (Math.random() - 0.5) * 24;
          this.particlePos[i * 3 + 1] = (Math.random() - 0.5) * 16;
        }
      }
      this.particleGeo.attributes.position.needsUpdate = true;
    }

    // Ground grid kinetic slide
    if (this.gridHelper) {
      this.gridHelper.position.z = (t * 2.2) % 1;
    }

    this.renderer.render(this.scene, this.camera);
    return this.offscreenCanvas;
  }
}

export const superCgiContext = new ThreeSuperCgiContext();

// --- Cinematic Web Audio Synthesizer (Bilingual Audio Engine) ---

class CinematicAudioEngine {
  ctx: AudioContext | null = null;
  masterGain: GainNode | null = null;
  droneOsc: OscillatorNode | null = null;
  droneGain: GainNode | null = null;
  active = false;

  start(): void {
    if (typeof window === 'undefined') return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      if (!this.masterGain) {
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.setValueAtTime(0.22, this.ctx.currentTime);
        this.masterGain.connect(this.ctx.destination);
      }

      // Continuous Cybernetic Sub-Bass Drone (55Hz / A1)
      if (!this.droneOsc) {
        this.droneOsc = this.ctx.createOscillator();
        this.droneOsc.type = 'sawtooth';
        this.droneOsc.frequency.setValueAtTime(55, this.ctx.currentTime);

        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(140, this.ctx.currentTime);

        this.droneGain = this.ctx.createGain();
        this.droneGain.gain.setValueAtTime(0.18, this.ctx.currentTime);

        this.droneOsc.connect(filter);
        filter.connect(this.droneGain);
        this.droneGain.connect(this.masterGain);
        this.droneOsc.start();
      }
      this.active = true;
    } catch {
      // Audio autoplay policy or unavailable
    }
  }

  triggerSceneStinger(accentColor = '#38bdf8'): void {
    if (!this.ctx || !this.masterGain || !this.active) return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const filter = this.ctx.createBiquadFilter();

      osc.type = 'sine';
      // Harmonic sweep down
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.exponentialRampToValueAtTime(75, now + 0.65);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(450, now);

      gain.gain.setValueAtTime(0.28, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.7);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);

      osc.start(now);
      osc.stop(now + 0.75);
    } catch {
      // Audio error
    }
  }

  stop(): void {
    try {
      if (this.droneOsc) {
        this.droneOsc.stop();
        this.droneOsc.disconnect();
        this.droneOsc = null;
      }
      this.active = false;
    } catch {
      // Ignore
    }
  }

  getMediaStreamDestination(): MediaStreamAudioDestinationNode | null {
    if (!this.ctx || !this.masterGain) return null;
    try {
      const dest = this.ctx.createMediaStreamDestination();
      this.masterGain.connect(dest);
      return dest;
    } catch {
      return null;
    }
  }
}

export const cinematicAudio = new CinematicAudioEngine();

// --- 5-Scene Master Showcase Preset ---

export const AUTONOMOUS_SHIP_SHOWCASE_PROJECT: VideoProjectDef = {
  id: 'vid_autonomous_ship_supercgi',
  title: 'Autonomous Ship v10 — SuperCGI Master Showcase',
  aspectRatio: '16:9',
  theme: 'obsidian',
  fps: 30,
  durationSec: 24,
  scenes: [
    {
      id: 'sc_1',
      label: '01 · ZERO-KEY REVOLUTION',
      headline: 'Autonomous Ship v10',
      body: '100% soukromý provoz bez placených API klíčů. Caddy TLS, WebGPU a lokální AI jádro.',
      narration: 'Vítejte v Autonomous Ship v10. Kompletní autonomní studio běžící zcela bez placených API klíčů.',
      durationSec: 4,
      accent: '#38bdf8',
      motion: 'zoom',
    },
    {
      id: 'sc_2',
      label: '02 · 21 SUPERAGENTŮ SQUAD',
      headline: 'Autonomní Squad & RL-Thinking',
      body: '21 specializovaných rolí: OSINT Scout, Video Factory, MCP Forge a Repo Patch Surgeon.',
      narration: 'Dvaceti jedna autonomních SuperAgentů spolupracuje v řízeném DAGu s víceprůchodovou RL-Thinking kritikou.',
      durationSec: 5,
      accent: '#818cf8',
      motion: 'slide',
    },
    {
      id: 'sc_3',
      label: '03 · ALL-VISIONS & ASSEMBLER',
      headline: 'Live Assembler & Multi-Evoluce',
      body: 'Image-to-Code z diagramů, 3G turnaj s Pareto výběrem vítěze a 1-klik rollback.',
      narration: 'All-Visions Assembler sestavuje moduly přímo z obrázků a Frontier turnaj kříží nejlepší agenty.',
      durationSec: 5,
      accent: '#34d399',
      motion: 'pulse',
    },
    {
      id: 'sc_4',
      label: '04 · HYBRID MEMORY & BIFROST',
      headline: 'pgvectorscale DiskANN & Valkey',
      body: 'Hybridní vyhledávání BM25 + Cosine s časovým rozpadem, S3 a CEL Zero-Trust brány.',
      narration: 'Sjednocená hybridní paměť BM25 a Cosine s kryptograficky vynucovanými CEL pravidly.',
      durationSec: 5,
      accent: '#f59e0b',
      motion: 'zoom',
    },
    {
      id: 'sc_5',
      label: '05 · PRODUKČNÍ NASAZENÍ',
      headline: 'Stáhněte 70 souborů v ZIPu',
      body: 'Plný stack připravený pro Oracle ARM, lokální Docker i Cloudflare Worker Edge.',
      narration: 'Stáhněte kompletní balíček v jediném ZIP archivu a spusťte vlastní autonomní loď ještě dnes.',
      durationSec: 5,
      accent: '#38bdf8',
      motion: 'fade',
    },
  ],
  subtitlesSrt: '',
  moviepyScript: '',
};

// --- Procedural SuperCGI Frame Compositor (Canvas 2D + WebGL Three.js 3D layer) ---

export function drawSuperCgiStoryboardFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  project: VideoProjectDef,
  elapsedSec: number,
  mode: SuperCgiMode = 'supercgi-hybrid',
  imageCache?: Map<string, HTMLImageElement>,
  burnSubtitles: boolean = true
): void {
  const totalDur = Math.max(1, project.scenes.reduce((s, sc) => s + Math.max(1, sc.durationSec), 0));
  const clamped = Math.max(0, Math.min(totalDur - 0.001, elapsedSec));

  let cursor = 0;
  let activeScene = project.scenes[0];
  let activeSceneIndex = 0;
  let sceneTime = 0;
  for (let i = 0; i < project.scenes.length; i++) {
    const sc = project.scenes[i];
    const d = Math.max(1, sc.durationSec);
    if (clamped >= cursor && clamped < cursor + d) {
      activeScene = sc;
      activeSceneIndex = i;
      sceneTime = clamped - cursor;
      break;
    }
    cursor += d;
  }

  const scDur = Math.max(1, activeScene.durationSec);
  const progress = Math.min(1, sceneTime / scDur);
  const easeOut = 1 - Math.pow(1 - Math.min(1, sceneTime / 0.65), 3);

  // 1. Base Dark Cyber Canvas Gradient
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, '#040711');
  grad.addColorStop(0.5, '#090e1d');
  grad.addColorStop(1, '#02050e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // 2. Hybrid Three.js 3D WebGL CGI Layer
  if (mode === 'supercgi-hybrid' && typeof window !== 'undefined') {
    const glCanvas = superCgiContext.render(width, height, {
      mode,
      aspectRatio: project.aspectRatio,
      theme: project.theme,
      currentTime: elapsedSec,
      totalDuration: totalDur,
      activeScene,
      activeSceneIndex,
      sceneProgress: progress,
      sceneTime,
    });
    if (glCanvas) {
      ctx.save();
      ctx.globalAlpha = 0.88;
      ctx.drawImage(glCanvas, 0, 0, width, height);
      ctx.restore();
    }
  }

  // 3. GLSL / Procedural Cyber Laser Scanlines & Holographic Vignette
  const scanY = (elapsedSec * 140) % height;
  ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
  ctx.fillRect(0, scanY, width, 2);

  // Holographic Radial Energy Flare
  const flareX = width * 0.5 + Math.sin(elapsedSec * 0.9) * (width * 0.06);
  const flareY = height * 0.38 + Math.cos(elapsedSec * 0.7) * (height * 0.05);
  const flareRad = ctx.createRadialGradient(flareX, flareY, 0, flareX, flareY, width * 0.65);
  flareRad.addColorStop(0, `${activeScene.accent}30`);
  flareRad.addColorStop(0.4, `${activeScene.accent}10`);
  flareRad.addColorStop(1, 'transparent');
  ctx.fillStyle = flareRad;
  ctx.fillRect(0, 0, width, height);

  // Optional Custom Scene Image Overlay (with soft blend)
  if (activeScene.imageUrl && imageCache) {
    const cachedImg = imageCache.get(activeScene.imageUrl);
    if (cachedImg && cachedImg.complete && cachedImg.naturalWidth > 0) {
      ctx.save();
      ctx.globalAlpha = 0.28;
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
      ctx.drawImage(cachedImg, drawX, drawY, drawW, drawH);
      ctx.restore();
    }
  }

  // 4. Kinetic Typography & SuperCGI HUD
  ctx.save();
  let scale = 1;
  let offsetY = 0;
  let alpha = 1;
  if (activeScene.motion === 'zoom') {
    scale = 0.93 + progress * 0.1;
    alpha = easeOut;
  } else if (activeScene.motion === 'slide') {
    offsetY = (1 - easeOut) * 36;
    alpha = easeOut;
  } else if (activeScene.motion === 'pulse') {
    scale = 1 + Math.sin(sceneTime * 3.5) * 0.03;
    alpha = Math.min(1, sceneTime / 0.3);
  } else {
    alpha = easeOut;
  }
  ctx.globalAlpha = Math.max(0.2, Math.min(1, alpha));
  ctx.translate(width / 2, height / 2 + offsetY);
  ctx.scale(scale, scale);
  ctx.translate(-width / 2, -height / 2);

  const padX = Math.round(width * 0.08);

  // Futuristic Top Pill Tag
  const tagH = Math.round(Math.min(width, height) * 0.046);
  const tagY = project.aspectRatio === '16:9' ? height * 0.18 : height * 0.22;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.strokeStyle = activeScene.accent;
  ctx.lineWidth = 1.5;
  const tagW = Math.round(width * 0.44);
  const tagX = width / 2 - tagW / 2;
  ctx.beginPath();
  ctx.roundRect(tagX, tagY, tagW, tagH, tagH / 2);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = activeScene.accent;
  ctx.font = `700 ${Math.round(tagH * 0.52)}px ui-monospace, SFMono-Regular, monospace`;
  ctx.fillText(activeScene.label.toUpperCase(), width / 2, tagY + tagH / 2);

  // Main Widescreen / Shorts Headline
  const headFont = Math.round(width * (project.aspectRatio === '16:9' ? 0.054 : 0.076));
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = activeScene.accent;
  ctx.shadowBlur = 18;
  ctx.font = `800 ${headFont}px system-ui, -apple-system, sans-serif`;

  const headLines = wrapCanvasText(ctx, activeScene.headline, width - padX * 2);
  const headLH = headFont * 1.18;
  const headCenterY = project.aspectRatio === '16:9' ? height * 0.38 : height * 0.42;
  const headStartY = headCenterY - ((headLines.length - 1) * headLH) / 2;
  headLines.slice(0, 3).forEach((ln, i) => {
    ctx.fillText(ln, width / 2, headStartY + i * headLH);
  });
  ctx.shadowBlur = 0; // reset shadow

  // Body Copy with Cyber Glass Backing
  const bodyFont = Math.round(width * (project.aspectRatio === '16:9' ? 0.026 : 0.038));
  ctx.fillStyle = '#cbd5e1';
  ctx.font = `500 ${bodyFont}px system-ui, -apple-system, sans-serif`;
  const bodyLines = wrapCanvasText(ctx, activeScene.body, width - padX * 2.2);
  const bodyLH = bodyFont * 1.42;
  const bodyCenterY = project.aspectRatio === '16:9' ? height * 0.62 : height * 0.64;
  const bodyStartY = bodyCenterY - ((bodyLines.length - 1) * bodyLH) / 2;
  bodyLines.slice(0, 4).forEach((ln, i) => {
    ctx.fillText(ln, width / 2, bodyStartY + i * bodyLH);
  });

  ctx.restore();

  // 5. Bottom Cinema Subtitle Strip (VisionOS Frosted Pill)
  if (burnSubtitles && activeScene.narration.trim()) {
    const capFont = Math.round(width * (project.aspectRatio === '16:9' ? 0.022 : 0.032));
    ctx.font = `600 ${capFont}px system-ui, -apple-system, sans-serif`;
    const capLines = wrapCanvasText(ctx, activeScene.narration, width * 0.84).slice(0, 2);
    const boxH = capLines.length * (capFont * 1.38) + 24;
    const boxY = height - boxH - (project.aspectRatio === '16:9' ? height * 0.065 : height * 0.085);
    const boxW = Math.min(width * 0.88, Math.max(width * 0.45, ...capLines.map((l) => ctx.measureText(l).width + 56)));
    const boxX = (width - boxW) / 2;

    ctx.save();
    // Frosted VisionOS Pill Background
    ctx.fillStyle = 'rgba(7, 11, 22, 0.88)';
    ctx.strokeStyle = activeScene.accent ? `${activeScene.accent}88` : 'rgba(56, 189, 248, 0.5)';
    ctx.lineWidth = 1.5;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, 16);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
    ctx.shadowBlur = 4;
    capLines.forEach((ln, i) => {
      ctx.fillText(ln, width / 2, boxY + 12 + capFont * 0.68 + i * (capFont * 1.38));
    });
    ctx.restore();
  }

  // 6. SuperCGI HUD Telemetry Overlay (Top & Corners)
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(56, 189, 248, 0.75)';
  ctx.font = `600 ${Math.round(Math.min(width, height) * 0.023)}px ui-monospace, SFMono-Regular, monospace`;
  ctx.fillText('⚡ SUPERCGI 3D ENGINE · AUTONOMOUS SHIP V10', Math.round(width * 0.05), Math.round(height * 0.045));

  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(148, 163, 184, 0.75)';
  ctx.fillText(`SCENE ${activeSceneIndex + 1}/5 · RL 98/100`, Math.round(width * 0.95), Math.round(height * 0.045));

  // Progress Bar with Neon Glow
  const barRatio = clamped / totalDur;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.fillRect(0, height - 7, width, 7);
  ctx.fillStyle = activeScene.accent;
  ctx.shadowColor = activeScene.accent;
  ctx.shadowBlur = 10;
  ctx.fillRect(0, height - 7, width * barRatio, 7);
  ctx.shadowBlur = 0;
}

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
