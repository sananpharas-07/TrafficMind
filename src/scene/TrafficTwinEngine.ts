import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { CongestionLevel, VehicleCounts, VehicleType } from '../types/traffic';
import {
  createAsphaltTexture,
  createBuildingFacadeTexture,
  createContactShadowTexture,
  createGridGroundTexture,
} from './textures';
import { buildVehicle, type VehicleRig } from './vehicles';

export type CameraPreset = 'overview' | 'intersection' | 'overhead' | 'approach';

export type SignalPhase =
  | 'ns-green'
  | 'ns-amber'
  | 'all-red-ew'
  | 'ew-green'
  | 'ew-amber'
  | 'all-red-ns';

export type ManualSignalMode = 'auto' | 'ns-green' | 'ew-green' | 'all-red';

export interface SignalTimingConfig {
  nsGreenSec: number;
  ewGreenSec: number;
  amberSec: number;
  allRedSec: number;
}

export interface TwinTelemetry {
  phase: SignalPhase;
  phaseRemainingSec: number;
  phaseDurationSec: number;
  mode: ManualSignalMode;
  vehicleCount: number;
  nsQueue: number;
  ewQueue: number;
  avgSpeedKmh: number;
  throughputPerMin: number;
  selectedVehicle: {
    id: number;
    type: VehicleType;
    laneLabel: string;
    speedKmh: number;
    stopped: boolean;
  } | null;
}

export interface TwinSceneState {
  congestionLevel: CongestionLevel | 'No Data';
  congestionPercentage: number;
  vehicleDistribution: VehicleCounts;
  activeIncidents: number;
}

interface LaneConfig {
  id: string;
  label: string;
  axis: 'x' | 'z';
  dir: 1 | -1;
  offset: number;
  stopPos: number;
  baseSpeed: number;
}

interface MovingVehicle {
  id: number;
  rig: VehicleRig;
  lane: LaneConfig;
  pos: number;
  speed: number;
  personalSpeedMult: number;
  hasCrossedThisPass: boolean;
}

const CAMERA_PRESETS: Record<CameraPreset, { pos: THREE.Vector3; target: THREE.Vector3 }> = {
  overview: { pos: new THREE.Vector3(36, 26, 38), target: new THREE.Vector3(0, 0, 0) },
  intersection: { pos: new THREE.Vector3(16, 9.5, 18), target: new THREE.Vector3(0, 1, 0) },
  overhead: { pos: new THREE.Vector3(0.5, 58, 8), target: new THREE.Vector3(0, 0, 0) },
  approach: { pos: new THREE.Vector3(-4, 7.2, 40), target: new THREE.Vector3(0, 1.8, -6) },
};

// Reusable math objects outside render loop to avoid GC pressure
const _targetPos = new THREE.Vector3();
const _targetLook = new THREE.Vector3();
const _pointer = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();

function detectSoftwareGl(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export const DEFAULT_SIGNAL_TIMING: SignalTimingConfig = {
  nsGreenSec: 9,
  ewGreenSec: 8,
  amberSec: 2.5,
  allRedSec: 1.0,
};

export class TrafficTwinEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private isSoftwareGl: boolean;
  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;

  // Dynamic traffic & signal timing state
  private twinState: TwinSceneState;
  private paused = false;
  private speedMultiplier = 1;
  private vehicleCountOverride: number | null = null;
  private timingConfig: SignalTimingConfig = { ...DEFAULT_SIGNAL_TIMING };
  private manualMode: ManualSignalMode = 'auto';
  private activePreset: CameraPreset | null = null;
  private transitioningCamera = false;

  // Telemetry callback & counters
  private onTelemetry?: (telemetry: TwinTelemetry) => void;
  private telemetryAccum = 0;
  private simTimeSec = 0;
  private clearanceTimestamps: number[] = [];
  private nextVehicleId = 1;
  private selectedVehicleId: number | null = null;
  private selectionRing: THREE.Mesh;

  // Scene objects
  private vehicles: MovingVehicle[] = [];
  private vehicleGroup = new THREE.Group();
  private signalLamps: {
    nsRed: THREE.MeshStandardMaterial;
    nsAmber: THREE.MeshStandardMaterial;
    nsGreen: THREE.MeshStandardMaterial;
    ewRed: THREE.MeshStandardMaterial;
    ewAmber: THREE.MeshStandardMaterial;
    ewGreen: THREE.MeshStandardMaterial;
    nsStrip: THREE.MeshBasicMaterial;
    ewStrip: THREE.MeshBasicMaterial;
  };
  private signalTimer = 0;
  private currentPhase: SignalPhase = 'ns-green';
  private heatmapMat: THREE.MeshBasicMaterial;
  private incidentBeacon: THREE.Group;
  private scanPivot: THREE.Group;
  private shadowTex: THREE.CanvasTexture;
  private lanes: LaneConfig[] = [];
  private resizeObserver: ResizeObserver;
  private contextLostHandler: (e: Event) => void;
  private contextRestoredHandler: () => void;
  private pointerDownPos = { x: 0, y: 0 };
  private pointerDownHandler: (e: PointerEvent) => void;
  private pointerUpHandler: (e: PointerEvent) => void;

  constructor(
    container: HTMLElement,
    initialState: TwinSceneState,
    onTelemetry?: (telemetry: TwinTelemetry) => void
  ) {
    this.container = container;
    this.twinState = initialState;
    this.onTelemetry = onTelemetry;
    this.isSoftwareGl = detectSoftwareGl();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 260);
    this.renderer.setSize(width, height);
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x060d1f);
    this.scene.fog = new THREE.FogExp2(0x060d1f, 0.011);

    // Procedural PBR studio reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.5, 260);
    this.camera.position.copy(CAMERA_PRESETS.overview.pos);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.06;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.08;
    this.controls.minDistance = 11;
    this.controls.maxDistance = 95;
    this.controls.target.copy(CAMERA_PRESETS.overview.target);
    this.controls.addEventListener('start', () => {
      this.transitioningCamera = false;
      this.activePreset = null;
    });

    // Three-point warm/cool lighting rig
    const hemi = new THREE.HemisphereLight(0x7dd3fc, 0x0b152b, 0.9);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.55);
    keyLight.position.set(28, 42, 24);
    keyLight.castShadow = !this.isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 5;
    keyLight.shadow.camera.far = 120;
    const d = 44;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.78);
    rimLight.position.set(-30, 18, -28);
    this.scene.add(rimLight);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.shadowTex = createContactShadowTexture();

    this.heatmapMat = new THREE.MeshBasicMaterial({
      color: 0x06b6d4,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });

    this.buildGroundAndRoads(maxAniso);
    this.buildBuildings(maxAniso);
    this.signalLamps = this.buildTrafficSignalsAndLamps();
    this.scanPivot = this.buildOverheadGantry();
    this.incidentBeacon = this.buildIncidentBeacon();

    // Subtle selection highlight ring for clicked vehicles
    const ringGeo = new THREE.RingGeometry(1.75, 2.15, 28);
    ringGeo.rotateX(-Math.PI / 2);
    this.selectionRing = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.selectionRing.position.y = 0.06;
    this.selectionRing.visible = false;
    this.scene.add(this.selectionRing);

    this.scene.add(this.vehicleGroup);

    // 4-way dual-lane road definitions
    this.lanes = [
      { id: 's-inner', label: 'Southbound · Lane 1', axis: 'z', dir: 1, offset: -2.4, stopPos: -10.3, baseSpeed: 10.6 },
      { id: 's-outer', label: 'Southbound · Lane 2', axis: 'z', dir: 1, offset: -5.2, stopPos: -10.3, baseSpeed: 9.2 },
      { id: 'n-inner', label: 'Northbound · Lane 1', axis: 'z', dir: -1, offset: 2.4, stopPos: 10.3, baseSpeed: 10.8 },
      { id: 'n-outer', label: 'Northbound · Lane 2', axis: 'z', dir: -1, offset: 5.2, stopPos: 10.3, baseSpeed: 9.0 },
      { id: 'e-inner', label: 'Eastbound · Lane 1', axis: 'x', dir: 1, offset: 2.4, stopPos: -10.3, baseSpeed: 10.2 },
      { id: 'e-outer', label: 'Eastbound · Lane 2', axis: 'x', dir: 1, offset: 5.2, stopPos: -10.3, baseSpeed: 8.8 },
      { id: 'w-inner', label: 'Westbound · Lane 1', axis: 'x', dir: -1, offset: -2.4, stopPos: 10.3, baseSpeed: 10.4 },
      { id: 'w-outer', label: 'Westbound · Lane 2', axis: 'x', dir: -1, offset: -5.2, stopPos: 10.3, baseSpeed: 9.1 },
    ];

    this.syncVehiclesToState();
    this.updateHeatmapAndBeacon();
    this.applySignalVisuals();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Click-to-inspect vehicle raycasting
    this.pointerDownHandler = (e: PointerEvent) => {
      this.pointerDownPos.x = e.clientX;
      this.pointerDownPos.y = e.clientY;
    };
    this.pointerUpHandler = (e: PointerEvent) => {
      const dx = e.clientX - this.pointerDownPos.x;
      const dy = e.clientY - this.pointerDownPos.y;
      if (dx * dx + dy * dy > 36) return; // ignore orbit drags
      this.handleVehiclePick(e);
    };
    this.renderer.domElement.addEventListener('pointerdown', this.pointerDownHandler);
    this.renderer.domElement.addEventListener('pointerup', this.pointerUpHandler);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.contextLostHandler = (e: Event) => {
      e.preventDefault();
      cancelAnimationFrame(this.frameId);
      clearTimeout(this.frameId);
    };
    this.contextRestoredHandler = () => {
      if (!this.disposed) this.startLoop();
    };
    this.renderer.domElement.addEventListener('webglcontextlost', this.contextLostHandler);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.contextRestoredHandler);

    this.emitTelemetry();
    this.startLoop();
  }

  private handleVehiclePick(e: PointerEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    _raycaster.setFromCamera(_pointer, this.camera);
    const hits = _raycaster.intersectObjects(this.vehicleGroup.children, true);
    if (hits.length === 0) {
      this.selectedVehicleId = null;
      this.selectionRing.visible = false;
      this.emitTelemetry();
      return;
    }

    let node: THREE.Object3D | null = hits[0].object;
    while (node && node.parent !== this.vehicleGroup) {
      node = node.parent;
    }
    const found = this.vehicles.find((v) => v.rig.group === node);
    this.selectedVehicleId = found ? found.id : null;
    this.emitTelemetry();
  }

  private buildGroundAndRoads(maxAniso: number): void {
    const groundTex = createGridGroundTexture(maxAniso);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 240),
      new THREE.MeshStandardMaterial({
        map: groundTex,
        roughness: 0.92,
        metalness: 0.08,
      })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.05;
    ground.receiveShadow = true;
    this.scene.add(ground);

    const asphaltTex = createAsphaltTexture(maxAniso);
    const roadMat = new THREE.MeshStandardMaterial({
      map: asphaltTex,
      roughness: 0.85,
      metalness: 0.05,
    });

    const roadNS = new THREE.Mesh(new THREE.PlaneGeometry(14.5, 140), roadMat);
    roadNS.rotation.x = -Math.PI / 2;
    roadNS.position.y = 0.01;
    roadNS.receiveShadow = true;
    this.scene.add(roadNS);

    const roadEW = new THREE.Mesh(new THREE.PlaneGeometry(140, 14.5), roadMat);
    roadEW.rotation.x = -Math.PI / 2;
    roadEW.position.y = 0.015;
    roadEW.receiveShadow = true;
    this.scene.add(roadEW);

    const apron = new THREE.Mesh(
      new THREE.PlaneGeometry(14.6, 14.6),
      new THREE.MeshStandardMaterial({
        color: 0x161d2e,
        roughness: 0.86,
        metalness: 0.06,
      })
    );
    apron.rotation.x = -Math.PI / 2;
    apron.position.y = 0.02;
    apron.receiveShadow = true;
    this.scene.add(apron);

    const heatNS = new THREE.Mesh(new THREE.PlaneGeometry(12.6, 70), this.heatmapMat);
    heatNS.rotation.x = -Math.PI / 2;
    heatNS.position.y = 0.032;
    const heatEW = new THREE.Mesh(new THREE.PlaneGeometry(70, 12.6), this.heatmapMat);
    heatEW.rotation.x = -Math.PI / 2;
    heatEW.position.y = 0.033;
    this.scene.add(heatNS, heatEW);

    const yellowMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const whiteMat = new THREE.MeshBasicMaterial({
      color: 0xcbd5e1,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });

    const addDivider = (x: number, z: number, w: number, l: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.036, z);
      this.scene.add(m);
    };

    for (const sign of [-1, 1]) {
      addDivider(-0.18, sign * 39, 0.14, 62, yellowMat);
      addDivider(0.18, sign * 39, 0.14, 62, yellowMat);
      addDivider(sign * 39, -0.18, 62, 0.14, yellowMat);
      addDivider(sign * 39, 0.18, 62, 0.14, yellowMat);

      addDivider(-3.8, sign * 8.1, 6.2, 0.45, whiteMat);
      addDivider(3.8, sign * 8.1, 6.2, 0.45, whiteMat);
      addDivider(sign * 8.1, -3.8, 0.45, 6.2, whiteMat);
      addDivider(sign * 8.1, 3.8, 0.45, 6.2, whiteMat);

      for (let i = -5.6; i <= 5.6; i += 1.4) {
        addDivider(i, sign * 9.3, 0.65, 1.9, whiteMat);
        addDivider(sign * 9.3, i, 1.9, 0.65, whiteMat);
      }

      for (let d = 13; d < 65; d += 5) {
        addDivider(-3.8, sign * d, 0.12, 2.2, whiteMat);
        addDivider(3.8, sign * d, 0.12, 2.2, whiteMat);
        addDivider(sign * d, -3.8, 2.2, 0.12, whiteMat);
        addDivider(sign * d, 3.8, 2.2, 0.12, whiteMat);
      }
    }

    // Directional pavement arrows for clarity
    const arrowShape = new THREE.Shape();
    arrowShape.moveTo(0, 1.0);
    arrowShape.lineTo(0.45, 0.25);
    arrowShape.lineTo(0.18, 0.25);
    arrowShape.lineTo(0.18, -0.85);
    arrowShape.lineTo(-0.18, -0.85);
    arrowShape.lineTo(-0.18, 0.25);
    arrowShape.lineTo(-0.45, 0.25);
    arrowShape.closePath();
    const arrowGeo = new THREE.ShapeGeometry(arrowShape);
    arrowGeo.rotateX(-Math.PI / 2);
    const arrowMat = new THREE.MeshBasicMaterial({
      color: 0xe2e8f0,
      transparent: true,
      opacity: 0.72,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });

    const arrowSpots: Array<[number, number, number]> = [
      [-2.4, -14.2, Math.PI],
      [-5.2, -14.2, Math.PI],
      [2.4, 14.2, 0],
      [5.2, 14.2, 0],
      [-14.2, 2.4, -Math.PI / 2],
      [-14.2, 5.2, -Math.PI / 2],
      [14.2, -2.4, Math.PI / 2],
      [14.2, -5.2, Math.PI / 2],
    ];
    for (const [ax, az, rot] of arrowSpots) {
      const m = new THREE.Mesh(arrowGeo, arrowMat);
      m.position.set(ax, 0.038, az);
      m.rotation.y = rot;
      this.scene.add(m);
    }

    // Raised sidewalks on 4 corners
    const curbMat = new THREE.MeshStandardMaterial({
      color: 0x1e2b45,
      roughness: 0.78,
      metalness: 0.1,
    });
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const block = new THREE.Mesh(new THREE.BoxGeometry(28, 0.35, 28), curbMat);
        block.position.set(sx * 22, 0.16, sz * 22);
        block.receiveShadow = true;
        this.scene.add(block);
      }
    }
  }

  private buildBuildings(maxAniso: number): void {
    const specs = [
      { x: -20, z: -20, w: 12, d: 11, h: 18 },
      { x: -31, z: -18, w: 8, d: 10, h: 12 },
      { x: -19, z: -32, w: 11, d: 8, h: 24 },
      { x: 20, z: -20, w: 13, d: 12, h: 22 },
      { x: 32, z: -28, w: 9, d: 11, h: 15 },
      { x: -20, z: 20, w: 11, d: 12, h: 16 },
      { x: -32, z: 26, w: 9, d: 9, h: 11 },
      { x: 20, z: 21, w: 12, d: 11, h: 19 },
      { x: 32, z: 18, w: 8, d: 10, h: 13 },
    ];

    specs.forEach((b, idx) => {
      const tex = createBuildingFacadeTexture(maxAniso, idx);
      const sideMat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.38,
        metalness: 0.45,
      });
      const roofMat = new THREE.MeshStandardMaterial({
        color: 0x0f1a33,
        roughness: 0.65,
        metalness: 0.35,
      });

      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(b.w, b.h, b.d),
        [sideMat, sideMat, roofMat, roofMat, sideMat, sideMat]
      );
      mesh.position.set(b.x, b.h / 2 + 0.3, b.z);
      mesh.castShadow = !this.isSoftwareGl;
      mesh.receiveShadow = true;
      this.scene.add(mesh);

      if (b.h >= 18) {
        const trim = new THREE.Mesh(
          new THREE.BoxGeometry(b.w + 0.14, 0.2, b.d + 0.14),
          new THREE.MeshStandardMaterial({
            color: 0x38bdf8,
            emissive: 0x0284c7,
            emissiveIntensity: 0.7,
            roughness: 0.25,
          })
        );
        trim.position.set(b.x, b.h + 0.28, b.z);
        this.scene.add(trim);
      }
    });
  }

  private buildTrafficSignalsAndLamps() {
    const poleMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      metalness: 0.78,
      roughness: 0.34,
    });
    const housingMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      metalness: 0.4,
      roughness: 0.5,
    });

    const nsRed = new THREE.MeshStandardMaterial({ color: 0x450a0a, emissive: 0xef4444, emissiveIntensity: 0 });
    const nsAmber = new THREE.MeshStandardMaterial({ color: 0x451a03, emissive: 0xf59e0b, emissiveIntensity: 0 });
    const nsGreen = new THREE.MeshStandardMaterial({ color: 0x052e16, emissive: 0x10b981, emissiveIntensity: 2.4 });
    const ewRed = new THREE.MeshStandardMaterial({ color: 0x450a0a, emissive: 0xef4444, emissiveIntensity: 2.4 });
    const ewAmber = new THREE.MeshStandardMaterial({ color: 0x451a03, emissive: 0xf59e0b, emissiveIntensity: 0 });
    const ewGreen = new THREE.MeshStandardMaterial({ color: 0x052e16, emissive: 0x10b981, emissiveIntensity: 0 });

    // Glowing pavement stop-bar status strips (legible from Overhead view!)
    const nsStrip = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.75,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const ewStrip = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.75,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });

    const addStrip = (x: number, z: number, w: number, l: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.045, z);
      this.scene.add(m);
    };
    addStrip(-3.8, -8.55, 6.2, 0.28, nsStrip);
    addStrip(3.8, 8.55, 6.2, 0.28, nsStrip);
    addStrip(-8.55, 3.8, 0.28, 6.2, ewStrip);
    addStrip(8.55, -3.8, 0.28, 6.2, ewStrip);

    const lampGeo = new THREE.SphereGeometry(0.19, 10, 10);

    const corners: Array<{ x: number; z: number; rotY: number; isNS: boolean }> = [
      { x: 8.6, z: 8.6, rotY: 0, isNS: true },
      { x: -8.6, z: -8.6, rotY: Math.PI, isNS: true },
      { x: -8.6, z: 8.6, rotY: -Math.PI / 2, isNS: false },
      { x: 8.6, z: -8.6, rotY: Math.PI / 2, isNS: false },
    ];

    for (const c of corners) {
      const mast = new THREE.Group();
      mast.position.set(c.x, 0.3, c.z);
      mast.rotation.y = c.rotY;

      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.19, 6.2, 10), poleMat);
      post.position.y = 3.1;
      post.castShadow = !this.isSoftwareGl;
      mast.add(post);

      const arm = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.16, 0.16), poleMat);
      arm.position.set(-2.0, 5.8, 0);
      mast.add(arm);

      const box = new THREE.Mesh(new THREE.BoxGeometry(0.58, 1.4, 0.42), housingMat);
      box.position.set(-3.4, 5.4, 0.18);
      mast.add(box);

      const rMat = c.isNS ? nsRed : ewRed;
      const aMat = c.isNS ? nsAmber : ewAmber;
      const gMat = c.isNS ? nsGreen : ewGreen;

      const lr = new THREE.Mesh(lampGeo, rMat);
      lr.position.set(-3.4, 5.8, 0.38);
      const la = new THREE.Mesh(lampGeo, aMat);
      la.position.set(-3.4, 5.4, 0.38);
      const lg = new THREE.Mesh(lampGeo, gMat);
      lg.position.set(-3.4, 5.0, 0.38);
      mast.add(lr, la, lg);

      // Pedestrian signal housing on pole
      const pedBox = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.45, 0.25), housingMat);
      pedBox.position.set(0, 2.75, 0.18);
      const pedLight = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.06), c.isNS ? ewGreen : nsGreen);
      pedLight.position.set(0, 2.75, 0.32);
      mast.add(pedBox, pedLight);

      this.scene.add(mast);
    }

    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: 0xbae6fd,
      emissiveIntensity: 1.6,
    });
    for (const pos of [-24, 24]) {
      for (const side of [-8.2, 8.2]) {
        const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 5.2, 8), poleMat);
        lamp.position.set(side, 2.6, pos);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.14, 0.25), bulbMat);
        cap.position.set(side + (side > 0 ? -0.3 : 0.3), 5.2, pos);
        this.scene.add(lamp, cap);
      }
    }

    return { nsRed, nsAmber, nsGreen, ewRed, ewAmber, ewGreen, nsStrip, ewStrip };
  }

  private buildOverheadGantry(): THREE.Group {
    const trussMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      metalness: 0.78,
      roughness: 0.35,
    });

    const gantry = new THREE.Group();
    const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 8.8, 8), trussMat);
    legL.position.set(-8.6, 4.4, -15);
    const legR = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 8.8, 8), trussMat);
    legR.position.set(8.6, 4.4, -15);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(17.8, 0.45, 0.45), trussMat);
    beam.position.set(0, 8.6, -15);
    gantry.add(legL, legR, beam);

    const camBox = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 0.5, 0.7),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4, metalness: 0.6 })
    );
    camBox.position.set(0, 8.15, -15);
    gantry.add(camBox);

    const scanPivot = new THREE.Group();
    scanPivot.position.set(0, 7.9, -15);

    const coneGeo = new THREE.ConeGeometry(7.2, 8.0, 20, 1, true);
    coneGeo.translate(0, -4.0, 0);
    const coneMat = new THREE.MeshBasicMaterial({
      color: 0x06b6d4,
      transparent: true,
      opacity: 0.08,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.rotation.x = 0.5;
    scanPivot.add(cone);

    gantry.add(scanPivot);
    this.scene.add(gantry);
    return scanPivot;
  }

  private buildIncidentBeacon(): THREE.Group {
    const g = new THREE.Group();
    g.position.set(3.2, 0.08, -11.5);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(2.1, 2.5, 32),
      new THREE.MeshBasicMaterial({
        color: 0xef4444,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    g.add(ring);

    const diamond = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.9, 0),
      new THREE.MeshStandardMaterial({
        color: 0xef4444,
        emissive: 0xdc2626,
        emissiveIntensity: 1.4,
        roughness: 0.2,
        wireframe: true,
      })
    );
    diamond.position.y = 4.2;
    g.add(diamond);

    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.05, 3.8, 6),
      new THREE.MeshBasicMaterial({ color: 0xf87171, transparent: true, opacity: 0.55 })
    );
    pole.position.y = 1.9;
    g.add(pole);

    g.visible = false;
    this.scene.add(g);
    return g;
  }

  private pickVehicleTypePool(): VehicleType[] {
    const dist = this.twinState.vehicleDistribution;
    const total = dist.car + dist.bus + dist.truck + dist.motorcycle + dist.bicycle;
    if (total === 0) {
      return ['car', 'car', 'car', 'bus', 'truck', 'car', 'motorcycle', 'bicycle', 'car'];
    }
    const pool: VehicleType[] = [];
    const targetCount = Math.min(28, Math.max(8, Math.round(total * 0.45)));
    const pushRatio = (type: VehicleType, count: number) => {
      const n = Math.round((count / total) * targetCount);
      for (let i = 0; i < n; i++) pool.push(type);
    };
    pushRatio('car', dist.car);
    pushRatio('bus', dist.bus);
    pushRatio('truck', dist.truck);
    pushRatio('motorcycle', dist.motorcycle);
    pushRatio('bicycle', dist.bicycle);
    if (pool.length === 0) pool.push('car');
    return pool;
  }

  private getDesiredVehicleCount(): number {
    if (this.vehicleCountOverride !== null) {
      return Math.max(4, Math.min(32, Math.round(this.vehicleCountOverride)));
    }
    if (this.twinState.congestionLevel === 'Low') return 8;
    if (this.twinState.congestionLevel === 'Moderate') return 14;
    if (this.twinState.congestionLevel === 'Heavy') return 20;
    if (this.twinState.congestionLevel === 'Critical') return 24;
    return 12;
  }

  private syncVehiclesToState(): void {
    while (this.vehicleGroup.children.length > 0) {
      this.vehicleGroup.remove(this.vehicleGroup.children[0]);
    }
    this.vehicles = [];
    this.selectedVehicleId = null;
    this.selectionRing.visible = false;

    const pool = this.pickVehicleTypePool();
    const desiredCount = this.getDesiredVehicleCount();

    for (let i = 0; i < desiredCount; i++) {
      const type = pool[i % pool.length];
      const lane = this.lanes[i % this.lanes.length];
      const rig = buildVehicle(type, i, this.shadowTex);
      const laneSlot = Math.floor(i / this.lanes.length);
      const startPos = -50 + ((laneSlot * 24 + (i % 4) * 7) % 100);

      this.positionVehicle(rig, lane, startPos);
      this.vehicleGroup.add(rig.group);
      this.vehicles.push({
        id: this.nextVehicleId++,
        rig,
        lane,
        pos: startPos,
        speed: lane.baseSpeed,
        personalSpeedMult: 0.88 + ((i * 37) % 10) * 0.025,
        hasCrossedThisPass: startPos * lane.dir > 0,
      });
    }
  }

  private positionVehicle(rig: VehicleRig, lane: LaneConfig, pos: number): void {
    if (lane.axis === 'z') {
      rig.group.position.set(lane.offset, 0, pos);
      rig.group.rotation.y = lane.dir === 1 ? 0 : Math.PI;
    } else {
      rig.group.position.set(pos, 0, lane.offset);
      rig.group.rotation.y = lane.dir === 1 ? Math.PI / 2 : -Math.PI / 2;
    }
  }

  private updateHeatmapAndBeacon(): void {
    const level = this.twinState.congestionLevel;
    if (level === 'Critical') {
      this.heatmapMat.color.setHex(0xef4444);
      this.heatmapMat.opacity = 0.22;
    } else if (level === 'Heavy') {
      this.heatmapMat.color.setHex(0xf59e0b);
      this.heatmapMat.opacity = 0.18;
    } else if (level === 'Moderate') {
      this.heatmapMat.color.setHex(0x38bdf8);
      this.heatmapMat.opacity = 0.13;
    } else {
      this.heatmapMat.color.setHex(0x06b6d4);
      this.heatmapMat.opacity = 0.08;
    }

    this.incidentBeacon.visible = this.twinState.activeIncidents > 0;
  }

  public updateState(next: TwinSceneState): void {
    const changedLevel = next.congestionLevel !== this.twinState.congestionLevel;
    const changedDist =
      JSON.stringify(next.vehicleDistribution) !==
      JSON.stringify(this.twinState.vehicleDistribution);
    this.twinState = next;
    this.updateHeatmapAndBeacon();
    if (changedLevel || changedDist) {
      this.syncVehiclesToState();
    }
  }

  public setCameraPreset(preset: CameraPreset): void {
    this.activePreset = preset;
    this.transitioningCamera = true;
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    this.emitTelemetry();
  }

  public setSpeedMultiplier(mult: number): void {
    this.speedMultiplier = Math.max(0.25, Math.min(2.5, mult));
  }

  public setVehicleCountOverride(count: number | null): void {
    this.vehicleCountOverride = count;
    this.syncVehiclesToState();
    this.emitTelemetry();
  }

  public setSignalTiming(timing: SignalTimingConfig): void {
    this.timingConfig = {
      nsGreenSec: Math.max(4, Math.min(24, timing.nsGreenSec)),
      ewGreenSec: Math.max(4, Math.min(24, timing.ewGreenSec)),
      amberSec: Math.max(2, Math.min(6, timing.amberSec)),
      allRedSec: Math.max(0, Math.min(4, timing.allRedSec)),
    };
    this.emitTelemetry();
  }

  public setManualSignalMode(mode: ManualSignalMode): void {
    this.manualMode = mode;
    this.signalTimer = 0;
    if (mode === 'ns-green') this.currentPhase = 'ns-green';
    else if (mode === 'ew-green') this.currentPhase = 'ew-green';
    else if (mode === 'all-red') this.currentPhase = 'all-red-ns';
    this.applySignalVisuals();
    this.emitTelemetry();
  }

  public clearVehicleSelection(): void {
    this.selectedVehicleId = null;
    this.selectionRing.visible = false;
    this.emitTelemetry();
  }

  public resetSimulation(): void {
    this.timingConfig = { ...DEFAULT_SIGNAL_TIMING };
    this.manualMode = 'auto';
    this.currentPhase = 'ns-green';
    this.signalTimer = 0;
    this.speedMultiplier = 1;
    this.paused = false;
    this.vehicleCountOverride = null;
    this.clearanceTimestamps = [];
    this.syncVehiclesToState();
    this.applySignalVisuals();
    this.setCameraPreset('overview');
    this.emitTelemetry();
  }

  private getCurrentPhaseDuration(): number {
    switch (this.currentPhase) {
      case 'ns-green':
        return this.timingConfig.nsGreenSec;
      case 'ew-green':
        return this.timingConfig.ewGreenSec;
      case 'ns-amber':
      case 'ew-amber':
        return this.timingConfig.amberSec;
      case 'all-red-ew':
      case 'all-red-ns':
        return Math.max(0.1, this.timingConfig.allRedSec);
    }
  }

  private advanceSignalPhase(): void {
    if (this.currentPhase === 'ns-green') this.currentPhase = 'ns-amber';
    else if (this.currentPhase === 'ns-amber') {
      this.currentPhase = this.timingConfig.allRedSec > 0 ? 'all-red-ew' : 'ew-green';
    } else if (this.currentPhase === 'all-red-ew') this.currentPhase = 'ew-green';
    else if (this.currentPhase === 'ew-green') this.currentPhase = 'ew-amber';
    else if (this.currentPhase === 'ew-amber') {
      this.currentPhase = this.timingConfig.allRedSec > 0 ? 'all-red-ns' : 'ns-green';
    } else this.currentPhase = 'ns-green';
  }

  private applySignalVisuals(): void {
    const nsG = this.currentPhase === 'ns-green';
    const nsA = this.currentPhase === 'ns-amber';
    const nsR = !nsG && !nsA;
    const ewG = this.currentPhase === 'ew-green';
    const ewA = this.currentPhase === 'ew-amber';
    const ewR = !ewG && !ewA;

    this.signalLamps.nsGreen.emissiveIntensity = nsG ? 2.5 : 0;
    this.signalLamps.nsAmber.emissiveIntensity = nsA ? 2.5 : 0;
    this.signalLamps.nsRed.emissiveIntensity = nsR ? 2.5 : 0;
    this.signalLamps.ewGreen.emissiveIntensity = ewG ? 2.5 : 0;
    this.signalLamps.ewAmber.emissiveIntensity = ewA ? 2.5 : 0;
    this.signalLamps.ewRed.emissiveIntensity = ewR ? 2.5 : 0;

    this.signalLamps.nsStrip.color.setHex(nsG ? 0x10b981 : nsA ? 0xf59e0b : 0xef4444);
    this.signalLamps.ewStrip.color.setHex(ewG ? 0x10b981 : ewA ? 0xf59e0b : 0xef4444);
  }

  private updateSignals(dt: number): void {
    if (this.manualMode === 'auto') {
      this.signalTimer += dt;
      if (this.signalTimer >= this.getCurrentPhaseDuration()) {
        this.signalTimer = 0;
        this.advanceSignalPhase();
      }
    }
    this.applySignalVisuals();
  }

  private updateVehicles(dt: number): void {
    const levelSpeedFactor =
      this.twinState.congestionLevel === 'Critical'
        ? 0.56
        : this.twinState.congestionLevel === 'Heavy'
          ? 0.72
          : this.twinState.congestionLevel === 'Moderate'
            ? 0.9
            : 1.08;

    for (const v of this.vehicles) {
      let targetSpeed =
        v.lane.baseSpeed * v.personalSpeedMult * levelSpeedFactor * this.speedMultiplier;

      const mustStop =
        v.lane.axis === 'z'
          ? this.currentPhase !== 'ns-green'
          : this.currentPhase !== 'ew-green';

      if (mustStop) {
        const distToStop = (v.lane.stopPos - v.pos) * v.lane.dir;
        if (distToStop > 0.1 && distToStop < 9.5) {
          targetSpeed = distToStop < 2.2 ? 0 : Math.min(targetSpeed, distToStop * 0.9);
        }
      }

      // Safe headway following distance behind vehicle ahead
      for (const other of this.vehicles) {
        if (other === v || other.lane !== v.lane) continue;
        const gap = (other.pos - v.pos) * v.lane.dir;
        const minGap = (v.rig.length + other.rig.length) * 0.5 + 3.0;
        if (gap > 0 && gap < minGap + 4.5) {
          const factor = Math.max(0, (gap - minGap) / 4.5);
          targetSpeed = Math.min(targetSpeed, other.speed * factor);
        }
      }

      v.speed = THREE.MathUtils.damp(v.speed, targetSpeed, 6.2, dt);
      if (v.speed < 0.08 && targetSpeed === 0) v.speed = 0;
      v.rig.brakeLights.emissiveIntensity = v.speed < 2.2 ? 3.0 : 0.6;

      v.pos += v.speed * v.lane.dir * dt;

      // Track intersection throughput clearance
      if (!v.hasCrossedThisPass && v.pos * v.lane.dir > 8.5) {
        v.hasCrossedThisPass = true;
        this.clearanceTimestamps.push(this.simTimeSec);
      }

      if (v.lane.dir === 1 && v.pos > 58) {
        v.pos = -58;
        v.hasCrossedThisPass = false;
      } else if (v.lane.dir === -1 && v.pos < -58) {
        v.pos = 58;
        v.hasCrossedThisPass = false;
      }

      this.positionVehicle(v.rig, v.lane, v.pos);

      const spin = v.speed * dt * 1.4;
      for (const w of v.rig.wheels) {
        w.rotation.x += spin;
      }
    }

    // Keep last 60s of clearance timestamps
    const cutoff = this.simTimeSec - 60;
    while (this.clearanceTimestamps.length > 0 && this.clearanceTimestamps[0] < cutoff) {
      this.clearanceTimestamps.shift();
    }

    // Sync selection ring to clicked vehicle
    if (this.selectedVehicleId !== null) {
      const sel = this.vehicles.find((v) => v.id === this.selectedVehicleId);
      if (sel) {
        this.selectionRing.visible = true;
        this.selectionRing.position.set(sel.rig.group.position.x, 0.06, sel.rig.group.position.z);
        const s = sel.rig.type === 'bus' || sel.rig.type === 'truck' ? 1.85 : sel.rig.type === 'car' ? 1.2 : 0.85;
        this.selectionRing.scale.set(s, s, s);
      } else {
        this.selectionRing.visible = false;
      }
    }
  }

  private emitTelemetry(): void {
    if (!this.onTelemetry) return;

    let nsQueue = 0;
    let ewQueue = 0;
    let speedSum = 0;
    for (const v of this.vehicles) {
      speedSum += v.speed;
      if (v.speed < 1.8) {
        if (v.lane.axis === 'z') nsQueue++;
        else ewQueue++;
      }
    }
    const avgMs = this.vehicles.length > 0 ? speedSum / this.vehicles.length : 0;
    const avgSpeedKmh = Math.round(avgMs * 3.6);
    const duration = this.getCurrentPhaseDuration();
    const remaining =
      this.manualMode === 'auto' ? Math.max(0, duration - this.signalTimer) : 0;
    const windowSec = Math.max(8, Math.min(60, this.simTimeSec));
    const throughputPerMin =
      this.simTimeSec > 1
        ? Math.round((this.clearanceTimestamps.length / windowSec) * 60)
        : 0;

    const sel =
      this.selectedVehicleId !== null
        ? this.vehicles.find((v) => v.id === this.selectedVehicleId)
        : undefined;

    this.onTelemetry({
      phase: this.currentPhase,
      phaseRemainingSec: Math.round(remaining * 10) / 10,
      phaseDurationSec: duration,
      mode: this.manualMode,
      vehicleCount: this.vehicles.length,
      nsQueue,
      ewQueue,
      avgSpeedKmh,
      throughputPerMin,
      selectedVehicle: sel
        ? {
            id: sel.id,
            type: sel.rig.type,
            laneLabel: sel.lane.label,
            speedKmh: Math.round(sel.speed * 3.6),
            stopped: sel.speed < 1.2,
          }
        : null,
    });
  }

  private tick = (): void => {
    if (this.disposed) return;

    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.elapsedTime;

    if (!this.paused) {
      const scaledDt = dt * (this.manualMode === 'auto' ? this.speedMultiplier : 1);
      this.simTimeSec += dt * this.speedMultiplier;
      this.updateSignals(scaledDt);
      this.updateVehicles(dt);
      this.scanPivot.rotation.y = Math.sin(elapsed * 0.85) * 0.45;
      if (this.incidentBeacon.visible) {
        this.incidentBeacon.children[1].rotation.y += dt * 1.5;
        this.incidentBeacon.children[1].position.y = 4.2 + Math.sin(elapsed * 3) * 0.35;
      }

      this.telemetryAccum += dt;
      if (this.telemetryAccum >= 0.22) {
        this.telemetryAccum = 0;
        this.emitTelemetry();
      }
    }

    if (this.transitioningCamera && this.activePreset) {
      const preset = CAMERA_PRESETS[this.activePreset];
      _targetPos.copy(preset.pos);
      _targetLook.copy(preset.target);
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _targetPos.x, 4.5, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _targetPos.y, 4.5, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _targetPos.z, 4.5, dt);
      this.controls.target.x = THREE.MathUtils.damp(this.controls.target.x, _targetLook.x, 4.5, dt);
      this.controls.target.y = THREE.MathUtils.damp(this.controls.target.y, _targetLook.y, 4.5, dt);
      this.controls.target.z = THREE.MathUtils.damp(this.controls.target.z, _targetLook.z, 4.5, dt);
      if (this.camera.position.distanceTo(_targetPos) < 0.15) {
        this.transitioningCamera = false;
      }
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 90);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 6);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 6);
  }

  private startLoop(): void {
    this.clock.getDelta();
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private handleResize(): void {
    if (this.disposed) return;
    const width = Math.max(this.container.clientWidth, 240);
    const height = Math.max(this.container.clientHeight, 200);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.renderer.domElement.removeEventListener('pointerdown', this.pointerDownHandler);
    this.renderer.domElement.removeEventListener('pointerup', this.pointerUpHandler);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.contextLostHandler);
    this.renderer.domElement.removeEventListener(
      'webglcontextrestored',
      this.contextRestoredHandler
    );

    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry?.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material?.dispose();
        }
      }
    });
    this.shadowTex.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
