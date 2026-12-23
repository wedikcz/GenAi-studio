import {
  Box,
  Camera,
  Download,
  FilePlus2,
  Film,
  Globe,
  Pause,
  Play,
  RotateCcw,
  Upload,
  Video,
  VideoOff,
} from 'lucide-react';
import { type ChangeEvent, useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildExportSlug } from '../utils/frontierMediaEngine';
import type { VideoAspectRatio } from '../utils/nexusXEngine';
import { encodeCanvasToMp4 } from '../utils/webCodecsMp4';

export type Scene3DPreset = 'autonomous-ship' | 'neural-lattice' | 'habitat-dome';
export type Lighting3DMood = 'obsidian' | 'cobalt' | 'emerald' | 'studio';
export type VisionShaderMode = 'pbr' | 'holo' | 'depth';

function createVisionShaderMaterial(
  mode: 'holo' | 'depth',
  accentHex: string,
  wireframe: boolean,
  timeRef: { uTime: { value: number } }
): THREE.ShaderMaterial {
  const accent = new THREE.Color(accentHex);
  if (mode === 'holo') {
    return new THREE.ShaderMaterial({
      uniforms: {
        uTime: timeRef.uTime,
        uColor: { value: accent },
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        varying vec3 vWorldPos;
        void main() {
          vec4 worldPosition = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPosition.xyz;
          vec4 mvPosition = viewMatrix * worldPosition;
          vViewPos = -mvPosition.xyz;
          vNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uColor;
        varying vec3 vNormal;
        varying vec3 vViewPos;
        varying vec3 vWorldPos;
        void main() {
          vec3 N = normalize(vNormal);
          vec3 V = normalize(vViewPos);
          float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.2);
          float scan = 0.55 + 0.45 * sin(vWorldPos.y * 18.0 - uTime * 5.0);
          float grid = smoothstep(0.92, 1.0, abs(sin(vWorldPos.y * 6.0)));
          vec3 col = uColor * (0.28 + fresnel * 1.1 + grid * 0.45) * scan;
          float alpha = clamp(0.42 + fresnel * 0.55 + grid * 0.2, 0.0, 0.96);
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      wireframe,
      side: THREE.DoubleSide,
    });
  }

  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: timeRef.uTime,
      uColor: { value: accent },
    },
    vertexShader: `
      varying float vDepth;
      varying vec3 vNormal;
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vDepth = clamp((-mvPosition.z - 2.0) / 8.0, 0.0, 1.0);
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      varying float vDepth;
      varying vec3 vNormal;
      void main() {
        float pulse = 0.06 * sin(uTime * 2.5 - vDepth * 10.0);
        float d = clamp(vDepth + pulse, 0.0, 1.0);
        vec3 nearCol = vec3(0.98, 0.92, 0.32);
        vec3 midCol = mix(uColor, vec3(0.95, 0.25, 0.45), 0.55);
        vec3 farCol = vec3(0.06, 0.08, 0.24);
        vec3 col = d < 0.5 ? mix(nearCol, midCol, d * 2.0) : mix(midCol, farCol, (d - 0.5) * 2.0);
        float rim = 0.8 + 0.2 * abs(vNormal.z);
        gl_FragColor = vec4(col * rim, 1.0);
      }
    `,
    wireframe,
  });
}

interface Vision3DStudioPanelProps {
  initialTopic?: string;
  referenceImageUrl?: string;
  onSendSnapshotToVideo?: (dataUrl: string, aspect?: VideoAspectRatio) => void;
  onCreateAsset?: (asset: { path: string; content: string; description: string }) => void;
}

const MOOD_CONFIG: Record<
  Lighting3DMood,
  { bg: number; fog: number; key: number; rim: number; hemiTop: number; hemiBottom: number; accent: string }
> = {
  obsidian: {
    bg: 0x070b14,
    fog: 0x070b14,
    key: 0xffffff,
    rim: 0x38bdf8,
    hemiTop: 0x60a5fa,
    hemiBottom: 0x020617,
    accent: '#38bdf8',
  },
  cobalt: {
    bg: 0x081326,
    fog: 0x081326,
    key: 0xe0f2fe,
    rim: 0x818cf8,
    hemiTop: 0x93c5fd,
    hemiBottom: 0x0f172a,
    accent: '#818cf8',
  },
  emerald: {
    bg: 0x051512,
    fog: 0x051512,
    key: 0xecfdf5,
    rim: 0x34d399,
    hemiTop: 0x6ee7b7,
    hemiBottom: 0x022c22,
    accent: '#34d399',
  },
  studio: {
    bg: 0xe2e8f0,
    fog: 0xe2e8f0,
    key: 0xffffff,
    rim: 0x2563eb,
    hemiTop: 0xf8fafc,
    hemiBottom: 0x94a3b8,
    accent: '#2563eb',
  },
};

function detectSoftwareGl(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function sampleDominantHex(img: HTMLImageElement): string {
  try {
    const c = document.createElement('canvas');
    c.width = 24;
    c.height = 24;
    const ctx = c.getContext('2d');
    if (!ctx) return '#38bdf8';
    ctx.drawImage(img, 0, 0, 24, 24);
    const data = ctx.getImageData(0, 0, 24, 24).data;
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      r += data[i];
      g += data[i + 1];
      b += data[i + 2];
      n++;
    }
    if (!n) return '#38bdf8';
    const hex = (v: number) => Math.max(0, Math.min(255, Math.round(v / n))).toString(16).padStart(2, '0');
    return `#${hex(r)}${hex(g)}${hex(b)}`;
  } catch {
    return '#38bdf8';
  }
}

function disposeGroup(group: THREE.Object3D): void {
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.LineSegments) {
      obj.geometry?.dispose();
      const mat = obj.material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat?.dispose();
    }
  });
}

function buildCompositePreset(
  preset: Scene3DPreset,
  accentHex: string,
  wireframe: boolean
): THREE.Group {
  const root = new THREE.Group();
  const accentColor = new THREE.Color(accentHex);

  const darkMetal = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    metalness: 0.85,
    roughness: 0.24,
    wireframe,
  });
  const brushedSilver = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    metalness: 0.78,
    roughness: 0.34,
    wireframe,
  });
  const matteBase = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.2,
    roughness: 0.72,
    wireframe,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    emissive: accentColor,
    emissiveIntensity: 1.35,
    metalness: 0.4,
    roughness: 0.22,
    wireframe,
  });

  // Grounded circular pedestal flush at y = 0
  const basePlate = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.35, 0.14, 48), matteBase);
  basePlate.position.y = 0.07;
  basePlate.receiveShadow = true;
  root.add(basePlate);

  const baseRing = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.03, 12, 64), accentMat);
  baseRing.rotation.x = Math.PI / 2;
  baseRing.position.y = 0.15;
  root.add(baseRing);

  if (preset === 'autonomous-ship') {
    const ship = new THREE.Group();
    ship.position.y = 1.45;
    ship.name = 'heroGroup';

    // 1. Primary hull (lathe/faceted fuselage)
    const hull = new THREE.Mesh(new THREE.ConeGeometry(0.62, 2.8, 6), darkMetal);
    hull.rotation.x = Math.PI / 2;
    hull.castShadow = true;
    ship.add(hull);

    // 2. Spine fairing
    const spine = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 1.85), brushedSilver);
    spine.position.set(0, 0.22, -0.15);
    ship.add(spine);

    // 3. Swept wings (left/right)
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 0);
    wingShape.lineTo(1.65, -0.65);
    wingShape.lineTo(1.5, -1.05);
    wingShape.lineTo(0, -0.8);
    wingShape.closePath();
    const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.08, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02 });
    wingGeo.rotateX(Math.PI / 2);

    const rightWing = new THREE.Mesh(wingGeo, brushedSilver);
    rightWing.position.set(0.28, -0.02, 0.35);
    ship.add(rightWing);

    const leftWing = new THREE.Mesh(wingGeo, brushedSilver);
    leftWing.scale.x = -1;
    leftWing.position.set(-0.28, -0.02, 0.35);
    ship.add(leftWing);

    // 4. Dual engine pods
    for (const side of [-1, 1]) {
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 1.05, 16), darkMetal);
      pod.rotation.x = Math.PI / 2;
      pod.position.set(side * 0.72, -0.08, -0.55);
      ship.add(pod);

      const nozzle = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.035, 12, 24), accentMat);
      nozzle.position.set(side * 0.72, -0.08, -1.08);
      ship.add(nozzle);
    }

    // 5. Cockpit visor dome
    const visor = new THREE.Mesh(new THREE.SphereGeometry(0.26, 20, 14), accentMat);
    visor.scale.set(0.95, 0.62, 1.65);
    visor.position.set(0, 0.26, 0.42);
    ship.add(visor);

    // 6. Gyro telemetry ring
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.025, 12, 64), accentMat);
    ring.name = 'orbitRing';
    ring.rotation.x = Math.PI * 0.36;
    ship.add(ring);

    root.add(ship);
  } else if (preset === 'neural-lattice') {
    const lattice = new THREE.Group();
    lattice.position.y = 1.6;
    lattice.name = 'heroGroup';

    const layerCounts = [4, 6, 4];
    const nodes: THREE.Vector3[] = [];
    const nodeGeo = new THREE.OctahedronGeometry(0.16, 1);

    layerCounts.forEach((count, li) => {
      const x = (li - 1) * 1.15;
      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2;
        const radius = li === 1 ? 0.92 : 0.65;
        const pos = new THREE.Vector3(x, Math.sin(angle) * radius, Math.cos(angle) * radius);
        nodes.push(pos);
        const mesh = new THREE.Mesh(nodeGeo, li === 1 ? accentMat : brushedSilver);
        mesh.position.copy(pos);
        lattice.add(mesh);
      }
    });

    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.32, 1), darkMetal);
    lattice.add(core);

    const linePositions: number[] = [];
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const d = nodes[i].distanceTo(nodes[j]);
        if (d < 1.55) {
          linePositions.push(nodes[i].x, nodes[i].y, nodes[i].z, nodes[j].x, nodes[j].y, nodes[j].z);
        }
      }
    }
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));
    const lineMat = new THREE.LineBasicMaterial({ color: accentColor, transparent: true, opacity: 0.65 });
    lattice.add(new THREE.LineSegments(lineGeo, lineMat));

    const outerRing = new THREE.Mesh(new THREE.TorusGeometry(1.72, 0.025, 10, 72), accentMat);
    outerRing.name = 'orbitRing';
    lattice.add(outerRing);

    root.add(lattice);
  } else {
    const habitat = new THREE.Group();
    habitat.position.y = 0.14;
    habitat.name = 'heroGroup';

    // 1. Concrete foundation ring
    const foundation = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.6, 0.28, 12), darkMetal);
    foundation.position.y = 0.14;
    habitat.add(foundation);

    // 2. Geodesic canopy dome
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(1.22, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
      new THREE.MeshStandardMaterial({
        color: accentColor,
        metalness: 0.25,
        roughness: 0.18,
        transparent: true,
        opacity: 0.38,
        wireframe,
      })
    );
    dome.position.y = 0.28;
    habitat.add(dome);

    // 3. Structural dome ribs
    const ribs = new THREE.Mesh(
      new THREE.SphereGeometry(1.24, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5),
      new THREE.MeshBasicMaterial({ color: accentColor, wireframe: true, transparent: true, opacity: 0.5 })
    );
    ribs.position.y = 0.28;
    habitat.add(ribs);

    // 4. Central command tower & beacon mast
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 1.15, 8), brushedSilver);
    tower.position.y = 0.85;
    habitat.add(tower);

    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.05, 1.0, 8), darkMetal);
    mast.position.y = 1.9;
    habitat.add(mast);

    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 12), accentMat);
    beacon.position.y = 2.42;
    habitat.add(beacon);

    // 5. Solar wings flanking base
    for (const side of [-1, 1]) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.06, 0.52), darkMetal);
      panel.position.set(side * 1.55, 0.36, 0);
      panel.rotation.z = side * -0.18;
      habitat.add(panel);
    }

    const halo = new THREE.Mesh(new THREE.TorusGeometry(1.68, 0.02, 8, 64), accentMat);
    halo.rotation.x = Math.PI / 2;
    halo.position.y = 1.2;
    halo.name = 'orbitRing';
    habitat.add(halo);

    root.add(habitat);
  }

  // Orbiting particle cloud for spatial depth
  const pCount = 160;
  const pPos = new Float32Array(pCount * 3);
  for (let i = 0; i < pCount; i++) {
    const r = 2.2 + Math.random() * 2.2;
    const th = Math.random() * Math.PI * 2;
    const y = 0.2 + Math.random() * 3.0;
    pPos[i * 3] = Math.cos(th) * r;
    pPos[i * 3 + 1] = y;
    pPos[i * 3 + 2] = Math.sin(th) * r;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  const pMat = new THREE.PointsMaterial({ color: accentColor, size: 0.045, transparent: true, opacity: 0.72 });
  const points = new THREE.Points(pGeo, pMat);
  points.name = 'particles';
  root.add(points);

  return root;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Vision3DStudioPanel({
  initialTopic = 'Autonomous Ship v10 3D Vision',
  referenceImageUrl,
  onSendSnapshotToVideo,
  onCreateAsset,
}: Vision3DStudioPanelProps) {
  const [preset, setPreset] = useState<Scene3DPreset>('autonomous-ship');
  const [mood, setMood] = useState<Lighting3DMood>('obsidian');
  const [accentHex, setAccentHex] = useState<string>('#38bdf8');
  const [wireframe, setWireframe] = useState(false);
  const [shaderMode, setShaderMode] = useState<VisionShaderMode>('pbr');
  const [customGlbUrl, setCustomGlbUrl] = useState<string | null>(null);
  const [customGlbName, setCustomGlbName] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [showVisionPlane, setShowVisionPlane] = useState(true);
  const [uploadedTexUrl, setUploadedTexUrl] = useState<string | null>(referenceImageUrl ?? null);
  const [webcamActive, setWebcamActive] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [rendererError, setRendererError] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const modelRef = useRef<THREE.Group | null>(null);
  const visionPlaneRef = useRef<THREE.Mesh | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const isPlayingRef = useRef(isPlaying);
  const speedRef = useRef(speed);
  const orbitRef = useRef({ yaw: 0.45, pitch: 0.25, distance: 6.2, dragging: false, lastX: 0, lastY: 0 });
  const keyLightRef = useRef<THREE.DirectionalLight | null>(null);
  const rimLightRef = useRef<THREE.DirectionalLight | null>(null);
  const hemiLightRef = useRef<THREE.HemisphereLight | null>(null);
  const simTimeRef = useRef(0);
  const shaderTimeRef = useRef({ uTime: { value: 0 } });

  isPlayingRef.current = isPlaying;
  speedRef.current = speed;

  useEffect(() => {
    if (referenceImageUrl) {
      setUploadedTexUrl(referenceImageUrl);
    }
  }, [referenceImageUrl]);

  // Initialize Three.js WebGLRenderer once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      const isSw = detectSoftwareGl();
      renderer = new THREE.WebGLRenderer({
        antialias: !isSw,
        alpha: false,
        preserveDrawingBuffer: true,
        powerPreference: 'high-performance',
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.15;
      renderer.setPixelRatio(isSw ? 1 : Math.min(window.devicePixelRatio || 1, 2));
      renderer.shadowMap.enabled = !isSw;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.setSize(container.clientWidth || 640, 380);
      renderer.domElement.className = 'w-full h-[380px] rounded-xl cursor-grab active:cursor-grabbing block';
      container.innerHTML = '';
      container.appendChild(renderer.domElement);
      rendererRef.current = renderer;
    } catch (err) {
      setRendererError(err instanceof Error ? err.message : 'WebGL není v tomto prohlížeči dostupné.');
      return;
    }

    const scene = new THREE.Scene();
    const initMood = MOOD_CONFIG.obsidian;
    scene.background = new THREE.Color(initMood.bg);
    scene.fog = new THREE.FogExp2(initMood.fog, 0.045);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(45, (container.clientWidth || 640) / 380, 0.1, 100);
    cameraRef.current = camera;

    const hemi = new THREE.HemisphereLight(initMood.hemiTop, initMood.hemiBottom, 0.95);
    const key = new THREE.DirectionalLight(initMood.key, 2.2);
    key.position.set(5, 7, 5);
    key.castShadow = true;
    const rim = new THREE.DirectionalLight(initMood.rim, 2.4);
    rim.position.set(-5, 3, -4);
    scene.add(hemi, key, rim);
    hemiLightRef.current = hemi;
    keyLightRef.current = key;
    rimLightRef.current = rim;

    const grid = new THREE.GridHelper(14, 28, 0x334155, 0x1e293b);
    grid.position.y = 0;
    scene.add(grid);

    // Floating Vision Model reference plane behind the subject
    const planeGeo = new THREE.PlaneGeometry(3.8, 2.14);
    const planeMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      emissive: 0x1e293b,
      emissiveIntensity: 0.45,
      metalness: 0.1,
      roughness: 0.35,
      side: THREE.DoubleSide,
    });
    const planeMesh = new THREE.Mesh(planeGeo, planeMat);
    planeMesh.position.set(0, 1.75, -2.55);
    scene.add(planeMesh);
    visionPlaneRef.current = planeMesh;

    sceneRef.current = scene;

    // ResizeObserver
    const ro = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width || 640;
      const height = 380;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
    });
    ro.observe(container);

    // Animation loop
    let rafId = 0;
    let lastTs = performance.now();
    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      if (isPlayingRef.current) {
        simTimeRef.current += dt * speedRef.current;
        if (!orbitRef.current.dragging) {
          orbitRef.current.yaw += dt * 0.28 * speedRef.current;
        }
      }

      const t = simTimeRef.current;
      shaderTimeRef.current.uTime.value = t;
      const orb = orbitRef.current;
      camera.position.set(
        Math.sin(orb.yaw) * Math.cos(orb.pitch) * orb.distance,
        Math.max(0.45, 1.45 + Math.sin(orb.pitch) * orb.distance * 0.65),
        Math.cos(orb.yaw) * Math.cos(orb.pitch) * orb.distance
      );
      camera.lookAt(0, 1.35, 0);

      const group = modelRef.current;
      if (group) {
        const hero = group.getObjectByName('heroGroup');
        if (hero) {
          if (hero.position.y > 0.5) {
            hero.position.y = (preset === 'neural-lattice' ? 1.6 : 1.45) + Math.sin(t * 1.4) * 0.1;
          }
          hero.rotation.y = t * 0.35;
        }
        const ring = group.getObjectByName('orbitRing');
        if (ring) {
          ring.rotation.z = t * 0.7;
        }
        const particles = group.getObjectByName('particles');
        if (particles) {
          particles.rotation.y = -t * 0.12;
        }
      }

      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      if (modelRef.current) {
        disposeGroup(modelRef.current);
        modelRef.current = null;
      }
      planeGeo.dispose();
      planeMat.dispose();
      envTex.dispose();
      renderer.dispose();
      rendererRef.current = null;
      sceneRef.current = null;
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((tr) => tr.stop());
        mediaStreamRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Rebuild composite 3D preset or load custom GLB/GLTF model, then apply optional GLSL vision shader
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    let cancelled = false;

    const applyShaderOverride = (rootGroup: THREE.Group) => {
      if (shaderMode === 'pbr') return;
      const mat = createVisionShaderMaterial(shaderMode, accentHex, wireframe, shaderTimeRef.current);
      rootGroup.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.material = mat;
        }
      });
    };

    const replaceModel = (group: THREE.Group) => {
      if (modelRef.current) {
        scene.remove(modelRef.current);
        disposeGroup(modelRef.current);
      }
      applyShaderOverride(group);
      modelRef.current = group;
      scene.add(group);
    };

    if (customGlbUrl) {
      const loader = new GLTFLoader();
      loader.load(
        customGlbUrl,
        (gltf) => {
          if (cancelled) return;
          const wrapper = new THREE.Group();
          const hero = gltf.scene;
          hero.name = 'heroGroup';
          const box = new THREE.Box3().setFromObject(hero);
          const size = box.getSize(new THREE.Vector3());
          const maxDim = Math.max(size.x, size.y, size.z, 0.001);
          const scale = 2.6 / maxDim;
          hero.scale.setScalar(scale);
          box.setFromObject(hero);
          const center = box.getCenter(new THREE.Vector3());
          hero.position.set(-center.x, -box.min.y + 0.14, -center.z);
          wrapper.add(hero);
          replaceModel(wrapper);
          setNotice(`Načten 3D model ${customGlbName || 'model.glb'} (shader: ${shaderMode}).`);
        },
        undefined,
        () => {
          if (cancelled) return;
          setNotice('Nepodařilo se načíst GLB/GLTF soubor. Obnovuji vestavěný preset.');
          setCustomGlbUrl(null);
          setCustomGlbName(null);
        }
      );
      return () => {
        cancelled = true;
      };
    }

    const group = buildCompositePreset(preset, accentHex, wireframe);
    replaceModel(group);
  }, [preset, accentHex, wireframe, shaderMode, customGlbUrl, customGlbName]);

  // Update lighting mood
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    const cfg = MOOD_CONFIG[mood];
    scene.background = new THREE.Color(cfg.bg);
    scene.fog = new THREE.FogExp2(cfg.fog, 0.045);
    keyLightRef.current?.color.setHex(cfg.key);
    rimLightRef.current?.color.setHex(cfg.rim);
    hemiLightRef.current?.color.setHex(cfg.hemiTop);
    hemiLightRef.current?.groundColor.setHex(cfg.hemiBottom);
    setAccentHex(cfg.accent);
  }, [mood]);

  // Update Vision holographic plane texture from uploaded image or webcam
  useEffect(() => {
    const plane = visionPlaneRef.current;
    if (!plane) return;
    plane.visible = showVisionPlane;
    if (webcamActive && videoElRef.current) {
      const vidTex = new THREE.VideoTexture(videoElRef.current);
      vidTex.colorSpace = THREE.SRGBColorSpace;
      const mat = plane.material as THREE.MeshStandardMaterial;
      mat.map?.dispose();
      mat.map = vidTex;
      mat.color.setHex(0xffffff);
      mat.emissiveMap = vidTex;
      mat.emissive.setHex(0xffffff);
      mat.emissiveIntensity = 0.55;
      mat.needsUpdate = true;
      return;
    }

    if (uploadedTexUrl) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const tex = new THREE.Texture(img);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.needsUpdate = true;
        const mat = plane.material as THREE.MeshStandardMaterial;
        mat.map?.dispose();
        mat.map = tex;
        mat.color.setHex(0xffffff);
        mat.emissiveMap = tex;
        mat.emissive.setHex(0xffffff);
        mat.emissiveIntensity = 0.45;
        mat.needsUpdate = true;
        setAccentHex(sampleDominantHex(img));
      };
      img.src = uploadedTexUrl;
    }
  }, [uploadedTexUrl, showVisionPlane, webcamActive]);

  const handleToggleWebcam = async () => {
    if (webcamActive) {
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
      setWebcamActive(false);
      setNotice('Live kamera odpojena.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setNotice('Prohlížeč nepodporuje getUserMedia kameru.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      video.playsInline = true;
      await video.play();
      videoElRef.current = video;
      mediaStreamRef.current = stream;
      setWebcamActive(true);
      setShowVisionPlane(true);
      setNotice('Živý obraz kamery namapován na 3D Vision panel.');
    } catch {
      setNotice('Přístup ke kameře byl zamítnut nebo není dostupný.');
    }
  };

  const handleUploadImage = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 5_000_000) {
      setNotice('Obrázek je větší než 5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setWebcamActive(false);
        setUploadedTexUrl(reader.result);
        setShowVisionPlane(true);
        setNotice(`Vision textura „${file.name}“ aplikována + paleta světla přizpůsobena.`);
      }
    };
    reader.readAsDataURL(file);
  };

  const capturePngBlob = useCallback(async (): Promise<Blob | null> => {
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    if (!renderer || !scene || !camera) return null;
    renderer.render(scene, camera);
    return await new Promise((resolve) => renderer.domElement.toBlob((b) => resolve(b), 'image/png'));
  }, []);

  const handleDownloadPng = async () => {
    const blob = await capturePngBlob();
    if (!blob) return;
    const slug = buildExportSlug(initialTopic, 'nexus-3d');
    downloadBlob(blob, `${slug}_${preset}.png`);
    setNotice(`Stažen 3D PNG snímek (${Math.round(blob.size / 1024)} KB).`);
  };

  const handleSendToVideo = async () => {
    if (!onSendSnapshotToVideo) return;
    const blob = await capturePngBlob();
    if (!blob) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onSendSnapshotToVideo(reader.result, '16:9');
      }
    };
    reader.readAsDataURL(blob);
  };

  const handleRecordLoopMp4 = async () => {
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    if (!renderer || !scene || !camera || isRecording) return;
    setIsRecording(true);
    setNotice('Renderuji 4s 3D smyčku přes WebCodecs H.264 MP4…');
    try {
      const slug = buildExportSlug(initialTopic, 'nexus-3d');
      const result = await encodeCanvasToMp4({
        canvas: renderer.domElement,
        durationSec: 4,
        fps: 24,
        renderFrame: (elapsedSec) => {
          orbitRef.current.yaw = 0.45 + elapsedSec * 0.75;
          renderer.render(scene, camera);
        },
      });
      downloadBlob(result.blob, `${slug}_${preset}.h264.mp4`);
      setNotice(
        `3D H.264 MP4 export hotov (${Math.round(result.blob.size / 1024)} KB · SHA-256 ${result.sha256.slice(0, 10)}…).`
      );
    } catch {
      setNotice('WebCodecs H.264 nedostupný — exportujte PNG snímek nebo použijte Video Factory.');
    } finally {
      setIsRecording(false);
    }
  };

  const buildSceneJson = () => ({
    format: 'nexus-vision-3d-v1',
    topic: initialTopic,
    preset,
    mood,
    accentHex,
    wireframe,
    showVisionPlane,
    speed,
    camera: { yaw: Number(orbitRef.current.yaw.toFixed(3)), pitch: Number(orbitRef.current.pitch.toFixed(3)), distance: orbitRef.current.distance },
    createdAt: new Date().toISOString(),
  });

  const handleExportJson = () => {
    const json = JSON.stringify(buildSceneJson(), null, 2);
    const slug = buildExportSlug(initialTopic, 'nexus-3d');
    downloadBlob(new Blob([json], { type: 'application/json;charset=utf-8' }), `${slug}.3d-scene.json`);
    setNotice('Exportován JSON popis 3D scény.');
  };

  const handleExportStandaloneHtml = () => {
    const slug = buildExportSlug(initialTopic, 'nexus-3d');
    const safeTitle = initialTopic.replace(/[<>&"']/g, '');
    const safeAccent = /^#[0-9a-fA-F]{6}$/.test(accentHex) ? accentHex : '#38bdf8';
    const cfg = MOOD_CONFIG[mood];
    const html = `<!doctype html>
<html lang="cs">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${safeTitle} — 3D Vision Export</title>
  <style>
    html,body{margin:0;height:100%;overflow:hidden;background:#070b14;font-family:system-ui,sans-serif;color:#f8fafc}
    .hud{position:fixed;top:14px;left:14px;background:rgba(15,23,42,.75);border:1px solid rgba(148,163,184,.25);padding:8px 12px;border-radius:10px;font-size:12px;backdrop-filter:blur(8px)}
  </style>
</head>
<body>
  <div class="hud"><strong>${safeTitle}</strong> · ${preset} · ${mood} · táhni myší pro rotaci</div>
  <script type="module">
    import * as THREE from 'https://esm.sh/three@0.174.0';
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(${cfg.bg});
    const camera = new THREE.PerspectiveCamera(45, innerWidth/innerHeight, 0.1, 100);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(innerWidth, innerHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    document.body.appendChild(renderer.domElement);
    scene.add(new THREE.HemisphereLight(${cfg.hemiTop}, ${cfg.hemiBottom}, 1.0));
    const key = new THREE.DirectionalLight(${cfg.key}, 2.2); key.position.set(5,7,5); scene.add(key);
    const rim = new THREE.DirectionalLight(${cfg.rim}, 2.2); rim.position.set(-5,3,-4); scene.add(rim);
    scene.add(new THREE.GridHelper(12, 24, 0x334155, 0x1e293b));
    const accentMat = new THREE.MeshStandardMaterial({ color: '${safeAccent}', emissive: '${safeAccent}', emissiveIntensity: 0.9, metalness: 0.4, roughness: 0.25, wireframe: ${wireframe} });
    const hullMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.85, roughness: 0.25, wireframe: ${wireframe} });
    const group = new THREE.Group();
    const core = new THREE.Mesh(new THREE.${preset === 'neural-lattice' ? 'OctahedronGeometry(0.9, 1)' : preset === 'habitat-dome' ? 'SphereGeometry(1.15, 20, 12, 0, Math.PI*2, 0, Math.PI*0.5)' : 'ConeGeometry(0.75, 2.5, 6)'}, hullMat);
    ${preset === 'autonomous-ship' ? 'core.rotation.x = Math.PI / 2;' : ''}
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.03, 12, 64), accentMat);
    ring.rotation.x = Math.PI * 0.35;
    group.position.y = 1.4;
    group.add(core, ring);
    scene.add(group);
    let yaw = 0.5, pitch = 0.25, dist = 6, drag = false, lx = 0, ly = 0;
    addEventListener('pointerdown', e => { drag = true; lx = e.clientX; ly = e.clientY; });
    addEventListener('pointerup', () => drag = false);
    addEventListener('pointermove', e => { if (!drag) return; yaw -= (e.clientX-lx)*0.008; pitch = Math.max(-0.4, Math.min(0.85, pitch+(e.clientY-ly)*0.006)); lx = e.clientX; ly = e.clientY; });
    addEventListener('resize', () => { camera.aspect = innerWidth/innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
    const loop = (t) => { requestAnimationFrame(loop); if (!drag) yaw += 0.004; ring.rotation.z = t * 0.0008; camera.position.set(Math.sin(yaw)*Math.cos(pitch)*dist, 1.3+Math.sin(pitch)*dist*0.65, Math.cos(yaw)*Math.cos(pitch)*dist); camera.lookAt(0,1.3,0); renderer.render(scene, camera); };
    loop(0);
  </script>
</body>
</html>`;
    downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), `${slug}_${preset}.3d.html`);
    setNotice('Exportován samostatný interaktivní 3D HTML soubor.');
  };

  const handleAddJsonToZip = () => {
    if (!onCreateAsset) return;
    const slug = buildExportSlug(initialTopic, 'nexus-3d');
    onCreateAsset({
      path: `frontend/assets/${slug}.3d-scene.json`,
      content: JSON.stringify(buildSceneJson(), null, 2),
      description: `3D Vision scéna (${preset}, ${mood})`,
    });
    setNotice(`Scéna frontend/assets/${slug}.3d-scene.json přidána do ZIP projektu.`);
  };

  return (
    <div className="space-y-3 min-w-0">
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
            <Box className="w-4 h-4 text-blue-700" />
            <span>Real-Time 3D Vision Renderer (Three.js PBR + Vision Texture)</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <select
              aria-label="3D scéna"
              value={preset}
              onChange={(e) => setPreset(e.target.value as Scene3DPreset)}
              className="px-2 py-1 border border-slate-300 rounded-lg bg-slate-50"
            >
              <option value="autonomous-ship">Autonomous Ship Core</option>
              <option value="neural-lattice">Neural Tensor Lattice</option>
              <option value="habitat-dome">Cyber Habitat Dome</option>
            </select>
            <select
              aria-label="Světelné téma"
              value={mood}
              onChange={(e) => setMood(e.target.value as Lighting3DMood)}
              className="px-2 py-1 border border-slate-300 rounded-lg bg-slate-50"
            >
              <option value="obsidian">Obsidian</option>
              <option value="cobalt">Cobalt</option>
              <option value="emerald">Emerald</option>
              <option value="studio">Studio</option>
            </select>
          </div>
        </div>

        {notice && (
          <div className="px-3 py-1.5 text-[11px] rounded-lg border border-blue-200 bg-blue-50 text-blue-900">
            {notice}
          </div>
        )}

        {rendererError ? (
          <div className="p-6 text-center text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl">
            {rendererError}
          </div>
        ) : (
          <div
            ref={containerRef}
            onPointerDown={(e) => {
              orbitRef.current.dragging = true;
              orbitRef.current.lastX = e.clientX;
              orbitRef.current.lastY = e.clientY;
            }}
            onPointerMove={(e) => {
              if (!orbitRef.current.dragging) return;
              const dx = e.clientX - orbitRef.current.lastX;
              const dy = e.clientY - orbitRef.current.lastY;
              orbitRef.current.lastX = e.clientX;
              orbitRef.current.lastY = e.clientY;
              orbitRef.current.yaw -= dx * 0.008;
              orbitRef.current.pitch = Math.max(-0.4, Math.min(0.85, orbitRef.current.pitch + dy * 0.006));
            }}
            onPointerUp={() => {
              orbitRef.current.dragging = false;
            }}
            onPointerLeave={() => {
              orbitRef.current.dragging = false;
            }}
            onWheel={(e) => {
              e.preventDefault();
              orbitRef.current.distance = Math.max(3.2, Math.min(12, orbitRef.current.distance + e.deltaY * 0.004));
            }}
            className="bg-slate-950 rounded-xl overflow-hidden min-h-[380px]"
          />
        )}

        {/* Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsPlaying((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 hover:bg-slate-200 rounded-lg font-medium text-slate-800"
            >
              {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              {isPlaying ? 'Pauza' : 'Animovat'}
            </button>
            <button
              type="button"
              onClick={() => {
                orbitRef.current.yaw = 0.45;
                orbitRef.current.pitch = 0.25;
                orbitRef.current.distance = 6.2;
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 hover:bg-slate-200 rounded-lg text-slate-700"
            >
              <RotateCcw className="w-3 h-3" />
              Reset kamery
            </button>
            <label className="inline-flex items-center gap-1 cursor-pointer text-slate-700">
              <input
                type="checkbox"
                checked={wireframe}
                onChange={(e) => setWireframe(e.target.checked)}
                className="rounded border-slate-300"
              />
              Wireframe
            </label>
            <label className="inline-flex items-center gap-1 cursor-pointer text-slate-700">
              <input
                type="checkbox"
                checked={showVisionPlane}
                onChange={(e) => setShowVisionPlane(e.target.checked)}
                className="rounded border-slate-300"
              />
              Vision panel
            </label>
            <select
              aria-label="Vision Shader režim"
              value={shaderMode}
              onChange={(e) => setShaderMode(e.target.value as VisionShaderMode)}
              className="px-2 py-1 bg-slate-100 border border-slate-200 rounded-lg text-slate-800 text-[11px]"
            >
              <option value="pbr">Shader: PBR Studio</option>
              <option value="holo">Shader: Holo Scanline</option>
              <option value="depth">Shader: Depth Thermal</option>
            </select>
            <label className="inline-flex items-center gap-1.5 text-slate-600">
              <span>Rychlost</span>
              <input
                type="range"
                min={0.2}
                max={2.5}
                step={0.1}
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
                className="w-16 accent-blue-700"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <label className="inline-flex items-center gap-1 px-2.5 py-1 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 rounded-lg cursor-pointer text-indigo-800 font-medium">
              <Upload className="w-3 h-3" />
              <span>{customGlbName ? customGlbName.slice(0, 14) : 'Import GLB/GLTF'}</span>
              <input
                type="file"
                accept=".glb,.gltf,model/gltf-binary,model/gltf+json"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  if (customGlbUrl) URL.revokeObjectURL(customGlbUrl);
                  const url = URL.createObjectURL(file);
                  setCustomGlbUrl(url);
                  setCustomGlbName(file.name);
                }}
                className="hidden"
              />
            </label>
            {customGlbUrl && (
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(customGlbUrl);
                  setCustomGlbUrl(null);
                  setCustomGlbName(null);
                  setNotice('Obnoven vestavěný 3D preset.');
                }}
                className="px-2 py-1 bg-slate-100 hover:bg-slate-200 rounded-lg text-slate-700"
              >
                Reset model
              </button>
            )}
            <label className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer text-slate-700">
              <Upload className="w-3 h-3 text-blue-700" />
              <span>Vision obrázek</span>
              <input type="file" accept="image/*" onChange={handleUploadImage} className="hidden" />
            </label>
            <button
              type="button"
              onClick={() => void handleToggleWebcam()}
              className={`inline-flex items-center gap-1 px-2.5 py-1 border rounded-lg font-medium ${
                webcamActive
                  ? 'bg-red-50 text-red-700 border-red-200'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {webcamActive ? <VideoOff className="w-3 h-3" /> : <Video className="w-3 h-3" />}
              <span>{webcamActive ? 'Stop kamera' : 'Live kamera'}</span>
            </button>
          </div>
        </div>

        {/* Export Bar */}
        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleDownloadPng()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg"
          >
            <Camera className="w-3.5 h-3.5 text-blue-700" />
            Stáhnout PNG
          </button>
          <button
            type="button"
            disabled={isRecording}
            onClick={() => void handleRecordLoopMp4()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg"
          >
            <Download className="w-3.5 h-3.5" />
            {isRecording ? 'Renderuji 3D MP4…' : 'Export 3D H.264 MP4 (4s)'}
          </button>
          {onSendSnapshotToVideo && (
            <button
              type="button"
              onClick={() => void handleSendToVideo()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg"
            >
              <Film className="w-3.5 h-3.5" />
              Odeslat do Video Factory
            </button>
          )}
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-lg"
          >
            <Download className="w-3.5 h-3.5" />
            Scéna JSON
          </button>
          <button
            type="button"
            onClick={handleExportStandaloneHtml}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-indigo-700 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 rounded-lg"
          >
            <Globe className="w-3.5 h-3.5" />
            3D HTML
          </button>
          {onCreateAsset && (
            <button
              type="button"
              onClick={handleAddJsonToZip}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-lg"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              Přidat JSON do ZIP
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
