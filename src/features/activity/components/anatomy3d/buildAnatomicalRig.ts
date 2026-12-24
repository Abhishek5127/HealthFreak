import { Platform } from 'react-native';
import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import ANATOMY_GLB_ASSET from '../../../../../assets/models/anatomy_rigged.glb';
import ECORCHE_ALBEDO_ASSET from '../../../../../assets/models/ecorche_albedo.jpg';
import { MuscleRegionId } from '../MuscleAnatomy3D';

export interface AnatomicalSideLimb {
  shoulder: THREE.Bone;
  elbow: THREE.Bone;
  wrist: THREE.Bone;
  grip: THREE.Bone;
  tip: THREE.Bone;
  hip: THREE.Bone;
  knee: THREE.Bone;
  ankle: THREE.Bone;
}

export interface BoneBindPose {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
}

export interface CableRigProps {
  root: THREE.Group;
  tower: THREE.Group;
  pulleyHighL: THREE.Object3D;
  pulleyHighR: THREE.Object3D;
  pulleyLowL: THREE.Object3D;
  pulleyLowR: THREE.Object3D;
  cableLineL: THREE.Mesh;
  cableLineR: THREE.Mesh;
  handleL: THREE.Group;
  handleR: THREE.Group;
}

export interface SmithMachineProps {
  root: THREE.Group;
  barCarriage: THREE.Group;
}

export interface LeverChestMachineProps {
  root: THREE.Group;
  backrestPivot: THREE.Group;
  armPivot: THREE.Group;
  handleL: THREE.Object3D;
  handleR: THREE.Object3D;
}

export interface PecDeckMachineProps {
  root: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  handleL: THREE.Object3D;
  handleR: THREE.Object3D;
}

export interface AnatomicalRig {
  root: THREE.Group;
  pelvis: THREE.Bone;
  spine: THREE.Bone;
  chest: THREE.Bone;
  neck: THREE.Bone;
  head: THREE.Bone;
  left: AnatomicalSideLimb;
  right: AnatomicalSideLimb;
  bindPoses: Record<string, BoneBindPose>;
  props: {
    floorPad: THREE.Group;
    clockMarkers: THREE.Group;
    bench: THREE.Group;
    benchBackrestPivot: THREE.Group;
    benchRearPost: THREE.Mesh;
    benchDeclineRoller: THREE.Group;
    barbell: THREE.Group;
    ezBar: THREE.Group;
    dumbbellL: THREE.Group;
    dumbbellR: THREE.Group;
    pullupBar: THREE.Group;
    dipBars: THREE.Group;
    rowPole: THREE.Group;
    cableRig: CableRigProps;
    smithMachine: SmithMachineProps;
    leverChestMachine: LeverChestMachineProps;
    pecDeckMachine: PecDeckMachineProps;
  };
  /** Optional material overrides per anatomical region */
  muscleMaterials: Partial<Record<MuscleRegionId, THREE.MeshPhongMaterial>>;
  updateMuscleHighlights: (primary: Set<MuscleRegionId>, secondary: Set<MuscleRegionId>) => void;
  dispose: () => void;
}

let cachedGlbArrayBuffer: ArrayBuffer | null = null;

export function ensureThreeRuntimePolyfills(): void {
  const g = globalThis as unknown as Record<string, unknown>;

  if (typeof g.window === 'undefined') {
    g.window = globalThis;
  }
  if (typeof g.self === 'undefined') {
    g.self = globalThis;
  }

  // React Native Hermes defines `navigator` without `userAgent`, which crashes
  // Three.js GLTFLoader (`navigator.userAgent.indexOf('Firefox')`).
  try {
    const nav = g.navigator as Record<string, unknown> | undefined;
    if (!nav || typeof nav !== 'object') {
      g.navigator = { userAgent: 'ReactNative' };
    } else if (typeof nav.userAgent !== 'string') {
      try {
        nav.userAgent = 'ReactNative';
      } catch {
        try {
          Object.defineProperty(nav, 'userAgent', {
            value: 'ReactNative',
            configurable: true,
            writable: true,
          });
        } catch {
          // Sealed/frozen navigator object; handled below
        }
      }
      if (typeof (g.navigator as Record<string, unknown> | undefined)?.userAgent !== 'string') {
        Object.defineProperty(globalThis, 'navigator', {
          value: { ...nav, userAgent: 'ReactNative' },
          configurable: true,
          writable: true,
        });
      }
    }
  } catch {
    // Ignore read-only global navigator
  }

  if (typeof globalThis.TextDecoder === 'undefined') {
    class MinimalUtf8Decoder {
      decode(input?: ArrayBufferView | ArrayBuffer): string {
        if (!input) return '';
        const bytes =
          input instanceof ArrayBuffer
            ? new Uint8Array(input)
            : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
        let out = '';
        for (let i = 0; i < bytes.length; i++) {
          out += String.fromCharCode(bytes[i]);
        }
        return out;
      }
    }
    (globalThis as unknown as { TextDecoder: typeof TextDecoder }).TextDecoder =
      MinimalUtf8Decoder as unknown as typeof TextDecoder;
  }
}

async function loadGlbArrayBuffer(): Promise<ArrayBuffer> {
  if (cachedGlbArrayBuffer) return cachedGlbArrayBuffer;

  const asset = Asset.fromModule(ANATOMY_GLB_ASSET);
  await asset.downloadAsync();

  const uri = asset.localUri || asset.uri;
  if (!uri) {
    throw new Error('Failed to resolve bundled 3D anatomy GLB asset URI.');
  }

  let buffer: ArrayBuffer;
  if (Platform.OS !== 'web' && uri.startsWith('file://')) {
    const bytes = await new File(uri).bytes();
    buffer =
      bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
        ? (bytes.buffer as ArrayBuffer)
        : (bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  } else {
    const resp = await fetch(uri);
    if (!resp.ok) {
      throw new Error(`Failed to fetch 3D anatomy asset (${resp.status})`);
    }
    buffer = await resp.arrayBuffer();
  }

  cachedGlbArrayBuffer = buffer;
  return buffer;
}

function addPropMesh(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  pos: [number, number, number],
  rot: [number, number, number] = [0, 0, 0]
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(pos[0], pos[1], pos[2]);
  mesh.rotation.set(rot[0], rot[1], rot[2]);
  parent.add(mesh);
  return mesh;
}

/**
 * Loads the rigged `.glb` Écorché humanoid (`22` skeletal bones, smooth joint skinning) and attaches
 * shared procedural gym props (floor mat ring, reclining bench, barbell, EZ bar, dumbbells, pull-up/dip bars, cables).
 */
export async function buildAnatomicalRig(scene: THREE.Scene): Promise<AnatomicalRig> {
  ensureThreeRuntimePolyfills();
  const buffer = await loadGlbArrayBuffer();

  let ecorcheTexture: THREE.Texture | null = null;
  if (Platform.OS === 'web') {
    try {
      const texAsset = Asset.fromModule(ECORCHE_ALBEDO_ASSET);
      await texAsset.downloadAsync();
      const texUri = texAsset.localUri || texAsset.uri;
      if (texUri) {
        ecorcheTexture = await new THREE.TextureLoader().loadAsync(texUri);
        ecorcheTexture.flipY = false;
        ecorcheTexture.needsUpdate = true;
      }
    } catch {
      // Fallback to baked COLOR_0 vertex colors if texture load fails
      ecorcheTexture = null;
    }
  }

  const loader = new GLTFLoader();
  const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
    loader.parse(
      buffer,
      '',
      (parsed) => resolve({ scene: parsed.scene }),
      (err) => reject(err instanceof Error ? err : new Error(String(err)))
    );
  });

  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const bones: Record<string, THREE.Bone> = {};
  const bindPoses: Record<string, BoneBindPose> = {};
  const muscleMaterials: Partial<Record<MuscleRegionId, THREE.MeshPhongMaterial>> = {};

  const modelRoot = gltf.scene;
  if (ecorcheTexture) track(ecorcheTexture);
  const ecoMat = track(
    new THREE.MeshPhongMaterial({
      color: new THREE.Color('#FFFFFF'),
      specular: new THREE.Color('#6A6E6C'),
      shininess: 22,
      emissive: new THREE.Color('#161817'),
      emissiveIntensity: 0.14,
      map: ecorcheTexture,
      vertexColors: !ecorcheTexture,
    })
  );

  modelRoot.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) {
      const b = obj as THREE.Bone;
      bones[b.name] = b;
      bindPoses[b.name] = {
        pos: b.position.clone(),
        quat: b.quaternion.clone(),
      };
    }

    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.frustumCulled = false;
      track(mesh.geometry);
      mesh.material = ecoMat;
    }
  });

  const reqBone = (name: string): THREE.Bone => {
    const b = bones[name];
    if (!b) throw new Error(`Missing skeleton bone '${name}' in anatomy_rigged.glb`);
    return b;
  };

  scene.add(modelRoot);

  // === STUDIO MAT & EXERCISE PROPS ===
  const propsGroup = new THREE.Group();
  scene.add(propsGroup);

  const floorPad = new THREE.Group();
  const matSurfaceGeo = track(new THREE.CylinderGeometry(1.12, 1.15, 0.015, 48));
  const matSurfaceMat = track(
    new THREE.MeshPhongMaterial({
      color: new THREE.Color('#131916'),
      specular: new THREE.Color('#27302B'),
      shininess: 14,
    })
  );
  addPropMesh(floorPad, matSurfaceGeo, matSurfaceMat, [0, -0.008, 0]);

  const ringGeo = track(new THREE.TorusGeometry(1.1, 0.01, 10, 64));
  const ringMat = track(
    new THREE.MeshPhongMaterial({
      color: new THREE.Color('#4AB87A'),
      specular: new THREE.Color('#9BF5C1'),
      shininess: 48,
      emissive: new THREE.Color('#1D5E3A'),
      emissiveIntensity: 0.72,
    })
  );
  addPropMesh(floorPad, ringGeo, ringMat, [0, 0.002, 0], [Math.PI / 2, 0, 0]);

  const clockMarkers = new THREE.Group();
  const clockTickGeo = track(new THREE.BoxGeometry(0.022, 0.005, 0.11));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const r = 0.98;
    addPropMesh(
      clockMarkers,
      clockTickGeo,
      ringMat,
      [Math.sin(a) * r, 0.005, Math.cos(a) * r],
      [0, a, 0]
    );
  }
  addPropMesh(clockMarkers, track(new THREE.CylinderGeometry(0.045, 0.045, 0.005, 16)), ringMat, [0, 0.004, 0]);
  clockMarkers.visible = false;
  floorPad.add(clockMarkers);
  propsGroup.add(floorPad);

  const bench = new THREE.Group();
  const leatherMat = track(
    new THREE.MeshPhongMaterial({
      color: new THREE.Color('#1F2522'),
      specular: new THREE.Color('#48524C'),
      shininess: 22,
    })
  );
  const frameMat = track(
    new THREE.MeshPhongMaterial({
      color: new THREE.Color('#636B66'),
      specular: new THREE.Color('#E2EAE5'),
      shininess: 78,
    })
  );
  // Front fixed seat cushion & support frame
  addPropMesh(bench, track(new THREE.BoxGeometry(0.28, 0.068, 0.42)), leatherMat, [0, 0.445, 0.21]);
  const benchRearPost = addPropMesh(bench, track(new THREE.BoxGeometry(0.06, 0.41, 0.06)), frameMat, [0, 0.21, -0.58]);
  addPropMesh(bench, track(new THREE.BoxGeometry(0.06, 0.41, 0.06)), frameMat, [0, 0.21, 0.34]);
  // Lower horizontal spine beam to base level (y = 0.12) so decline backrests & bodies never hit a mid-air rail
  addPropMesh(bench, track(new THREE.BoxGeometry(0.055, 0.055, 0.98)), frameMat, [0, 0.12, -0.12]);
  addPropMesh(bench, track(new THREE.BoxGeometry(0.42, 0.045, 0.08)), frameMat, [0, 0.025, -0.58]);
  addPropMesh(bench, track(new THREE.BoxGeometry(0.42, 0.045, 0.08)), frameMat, [0, 0.025, 0.34]);

  // Decline leg-lock ankle roller (visible when benchTiltRad < -0.05)
  const benchDeclineRoller = new THREE.Group();
  addPropMesh(benchDeclineRoller, track(new THREE.BoxGeometry(0.045, 0.16, 0.045)), frameMat, [0, 0.48, 0.44]);
  addPropMesh(benchDeclineRoller, track(new THREE.CylinderGeometry(0.052, 0.052, 0.38, 16)), leatherMat, [0, 0.56, 0.46], [0, 0, Math.PI / 2]);
  benchDeclineRoller.visible = false;
  bench.add(benchDeclineRoller);

  // Articulated backrest pivoting from z = -0.02 toward head (-Z) or upright (+Y)
  const benchBackrestPivot = new THREE.Group();
  benchBackrestPivot.position.set(0, 0.445, -0.02);
  addPropMesh(benchBackrestPivot, track(new THREE.BoxGeometry(0.28, 0.068, 0.80)), leatherMat, [0, 0, -0.41]);
  addPropMesh(benchBackrestPivot, track(new THREE.BoxGeometry(0.055, 0.045, 0.72)), frameMat, [0, -0.05, -0.37]);
  bench.add(benchBackrestPivot);
  bench.visible = false;
  propsGroup.add(bench);

  const barbell = new THREE.Group();
  const chromeMat = track(
    new THREE.MeshPhongMaterial({
      color: new THREE.Color('#D6DCD8'),
      specular: new THREE.Color('#FFFFFF'),
      shininess: 110,
    })
  );
  const plateMat = track(
    new THREE.MeshPhongMaterial({
      color: new THREE.Color('#272E2A'),
      specular: new THREE.Color('#5A645E'),
      shininess: 28,
    })
  );
  const collarMat = track(
    new THREE.MeshPhongMaterial({
      color: new THREE.Color('#4AB87A'),
      specular: new THREE.Color('#A8F8CA'),
      shininess: 65,
    })
  );
  addPropMesh(
    barbell,
    track(new THREE.CylinderGeometry(0.015, 0.015, 1.62, 16)),
    chromeMat,
    [0, 0, 0],
    [0, 0, Math.PI / 2]
  );
  const bigPlateGeo = track(new THREE.CylinderGeometry(0.16, 0.16, 0.04, 24));
  const smallPlateGeo = track(new THREE.CylinderGeometry(0.125, 0.125, 0.035, 24));
  const collarGeo = track(new THREE.CylinderGeometry(0.028, 0.028, 0.025, 16));
  for (const s of [-1, 1] as const) {
    addPropMesh(barbell, bigPlateGeo, plateMat, [s * 0.6, 0, 0], [0, 0, Math.PI / 2]);
    addPropMesh(barbell, smallPlateGeo, plateMat, [s * 0.65, 0, 0], [0, 0, Math.PI / 2]);
    addPropMesh(barbell, collarGeo, collarMat, [s * 0.565, 0, 0], [0, 0, Math.PI / 2]);
  }
  barbell.visible = false;
  propsGroup.add(barbell);

  // EZ-Bar: cambered grip shaft centered between grip points at x = ±0.16..0.24
  const ezBar = new THREE.Group();
  addPropMesh(ezBar, track(new THREE.CylinderGeometry(0.014, 0.014, 0.14, 12)), chromeMat, [0, 0.022, 0], [0, 0, Math.PI / 2]);
  const ezPlateGeo = track(new THREE.CylinderGeometry(0.12, 0.12, 0.035, 20));
  for (const s of [-1, 1] as const) {
    addPropMesh(ezBar, track(new THREE.CylinderGeometry(0.014, 0.014, 0.22, 12)), chromeMat, [s * 0.17, 0.005, 0], [0, 0, Math.PI / 2 - s * 0.22]);
    addPropMesh(ezBar, track(new THREE.CylinderGeometry(0.014, 0.014, 0.30, 12)), chromeMat, [s * 0.41, 0, 0], [0, 0, Math.PI / 2]);
    addPropMesh(ezBar, ezPlateGeo, plateMat, [s * 0.48, 0, 0], [0, 0, Math.PI / 2]);
    addPropMesh(ezBar, collarGeo, collarMat, [s * 0.445, 0, 0], [0, 0, Math.PI / 2]);
  }
  ezBar.visible = false;
  propsGroup.add(ezBar);

  // Pair of hex dumbbells aligned along local +X (matches gripped palm/wrist X shaft axis)
  const buildDumbbell = () => {
    const g = new THREE.Group();
    addPropMesh(g, track(new THREE.CylinderGeometry(0.014, 0.014, 0.15, 14)), chromeMat, [0, 0, 0], [0, 0, Math.PI / 2]);
    const headGeo = track(new THREE.CylinderGeometry(0.068, 0.068, 0.048, 6));
    const trimGeo = track(new THREE.CylinderGeometry(0.048, 0.048, 0.052, 6));
    for (const s of [-1, 1] as const) {
      addPropMesh(g, headGeo, plateMat, [s * 0.095, 0, 0], [0, 0, Math.PI / 2]);
      addPropMesh(g, trimGeo, collarMat, [s * 0.095, 0, 0], [0, 0, Math.PI / 2]);
    }
    g.visible = false;
    propsGroup.add(g);
    return g;
  };
  const dumbbellL = buildDumbbell();
  const dumbbellR = buildDumbbell();

  // Pull-Up Station: tall crossbar + sturdy matte uprights
  const pullupBar = new THREE.Group();
  const barTopGeo = track(new THREE.CylinderGeometry(0.017, 0.017, 1.24, 16));
  const uprightGeo = track(new THREE.BoxGeometry(0.055, 2.30, 0.055));
  const footGeo = track(new THREE.BoxGeometry(0.07, 0.04, 0.86));
  // Cantilever chrome pull-up bar well forward (z=+0.10, y=2.24) while placing rear frame far behind at z=-0.34 so head/skull never hit steel
  addPropMesh(pullupBar, barTopGeo, chromeMat, [0, 2.24, 0.10], [0, 0, Math.PI / 2]);
  for (const s of [-1, 1] as const) {
    addPropMesh(pullupBar, uprightGeo, frameMat, [s * 0.60, 1.15, -0.34]);
    addPropMesh(pullupBar, track(new THREE.BoxGeometry(0.05, 0.05, 0.48)), frameMat, [s * 0.60, 2.24, -0.12]);
    addPropMesh(pullupBar, footGeo, frameMat, [s * 0.60, 0.02, -0.14]);
  }
  addPropMesh(pullupBar, track(new THREE.BoxGeometry(1.24, 0.05, 0.05)), frameMat, [0, 2.30, -0.34]);
  pullupBar.visible = false;
  propsGroup.add(pullupBar);

  // Parallel Dip Bars
  const dipBars = new THREE.Group();
  const railGeo = track(new THREE.CylinderGeometry(0.018, 0.018, 0.72, 16));
  const dipPostGeo = track(new THREE.BoxGeometry(0.05, 1.04, 0.05));
  for (const s of [-1, 1] as const) {
    addPropMesh(dipBars, railGeo, chromeMat, [s * 0.28, 1.04, 0.02], [Math.PI / 2, 0, 0]);
    addPropMesh(dipBars, dipPostGeo, frameMat, [s * 0.28, 0.52, -0.26]);
    addPropMesh(dipBars, track(new THREE.BoxGeometry(0.08, 0.04, 0.58)), frameMat, [s * 0.28, 0.02, -0.04]);
  }
  addPropMesh(dipBars, track(new THREE.BoxGeometry(0.60, 0.05, 0.05)), frameMat, [0, 0.04, -0.26]);
  dipBars.visible = false;
  propsGroup.add(dipBars);

  // Vertical Row / Anchor Pole + Wide Horizontal T-Bar Crossbar (distinguishes standard wide vs close-grip center bodyweight row)
  const rowPole = new THREE.Group();
  addPropMesh(rowPole, track(new THREE.CylinderGeometry(0.24, 0.26, 0.04, 24)), frameMat, [0, 0.02, 0.48]);
  addPropMesh(rowPole, track(new THREE.CylinderGeometry(0.028, 0.028, 2.08, 18)), chromeMat, [0, 1.04, 0.48]);
  addPropMesh(rowPole, track(new THREE.CylinderGeometry(0.036, 0.036, 0.34, 18)), leatherMat, [0, 1.18, 0.48]);
  addPropMesh(rowPole, track(new THREE.CylinderGeometry(0.018, 0.018, 0.72, 16)), chromeMat, [0, 1.18, 0.48], [0, 0, Math.PI / 2]);
  rowPole.visible = false;
  propsGroup.add(rowPole);

  // Modular Cable Tower + Dynamic Taut Cables + Handles
  const cableRoot = new THREE.Group();
  const cableTower = new THREE.Group();
  cableRoot.add(cableTower);
  for (const s of [-1, 1] as const) {
    addPropMesh(cableTower, track(new THREE.BoxGeometry(0.06, 2.18, 0.06)), frameMat, [s * 0.62, 1.09, -0.92]);
    addPropMesh(cableTower, track(new THREE.BoxGeometry(0.08, 0.04, 0.44)), frameMat, [s * 0.62, 0.02, -0.92]);
  }
  addPropMesh(cableTower, track(new THREE.BoxGeometry(1.32, 0.06, 0.07)), frameMat, [0, 2.18, -0.92]);
  const weightStackGeo = track(new THREE.BoxGeometry(0.24, 0.95, 0.14));
  addPropMesh(cableTower, weightStackGeo, plateMat, [0, 0.56, -0.94]);

  const pulleyHighL = new THREE.Object3D(); pulleyHighL.position.set(0.58, 2.08, -0.88); cableTower.add(pulleyHighL);
  const pulleyHighR = new THREE.Object3D(); pulleyHighR.position.set(-0.58, 2.08, -0.88); cableTower.add(pulleyHighR);
  const pulleyLowL = new THREE.Object3D(); pulleyLowL.position.set(0.58, 0.22, -0.88); cableTower.add(pulleyLowL);
  const pulleyLowR = new THREE.Object3D(); pulleyLowR.position.set(-0.58, 0.22, -0.88); cableTower.add(pulleyLowR);

  const wireMat = track(
    new THREE.MeshPhongMaterial({
      color: new THREE.Color('#82948A'),
      specular: new THREE.Color('#DDF5E8'),
      shininess: 65,
    })
  );
  const unitWireGeo = track(new THREE.CylinderGeometry(0.0045, 0.0045, 1, 8));
  const cableLineL = new THREE.Mesh(unitWireGeo, wireMat);
  const cableLineR = new THREE.Mesh(unitWireGeo, wireMat);
  cableRoot.add(cableLineL, cableLineR);

  const buildCableHandle = () => {
    const h = new THREE.Group();
    addPropMesh(h, track(new THREE.CylinderGeometry(0.013, 0.013, 0.15, 14)), chromeMat, [0, 0, 0], [0, 0, Math.PI / 2]);
    h.visible = false;
    cableRoot.add(h);
    return h;
  };
  const handleL = buildCableHandle();
  const handleR = buildCableHandle();
  cableRoot.visible = false;
  propsGroup.add(cableRoot);

  // === SMITH MACHINE (Guided Twin-Rail Rack + Sliding Carriage Bar) ===
  const smithRoot = new THREE.Group();
  const guideX = 0.56;
  const railZ = -0.26;
  for (const s of [-1, 1] as const) {
    // Base floor rails & side frame
    addPropMesh(smithRoot, track(new THREE.BoxGeometry(0.07, 0.045, 1.16)), frameMat, [s * 0.65, 0.022, -0.24]);
    // Front/main upright & rear support post
    addPropMesh(smithRoot, track(new THREE.BoxGeometry(0.065, 2.08, 0.065)), frameMat, [s * 0.65, 1.04, -0.22]);
    addPropMesh(smithRoot, track(new THREE.BoxGeometry(0.055, 2.08, 0.055)), frameMat, [s * 0.65, 1.04, -0.76]);
    addPropMesh(smithRoot, track(new THREE.BoxGeometry(0.06, 0.06, 0.56)), frameMat, [s * 0.65, 2.06, -0.49]);
    // Chrome vertical guide rail & linear bearing safety stop
    addPropMesh(smithRoot, track(new THREE.CylinderGeometry(0.015, 0.015, 2.04, 14)), chromeMat, [s * guideX, 1.04, railZ]);
    addPropMesh(smithRoot, track(new THREE.CylinderGeometry(0.032, 0.032, 0.06, 14)), collarMat, [s * guideX, 0.66, railZ]);
  }
  // Top overhead crossbar & rear weight-storage brace
  addPropMesh(smithRoot, track(new THREE.BoxGeometry(1.38, 0.065, 0.075)), frameMat, [0, 2.08, -0.24]);
  addPropMesh(smithRoot, track(new THREE.BoxGeometry(1.38, 0.055, 0.06)), frameMat, [0, 2.06, -0.76]);
  addPropMesh(smithRoot, track(new THREE.BoxGeometry(1.38, 0.05, 0.06)), frameMat, [0, 0.05, -0.76]);

  const smithBarCarriage = new THREE.Group();
  smithBarCarriage.position.set(0, 1.05, railZ);
  addPropMesh(smithBarCarriage, track(new THREE.CylinderGeometry(0.016, 0.016, 1.66, 16)), chromeMat, [0, 0, 0], [0, 0, Math.PI / 2]);
  const sleeveGeo = track(new THREE.CylinderGeometry(0.034, 0.034, 0.14, 16));
  for (const s of [-1, 1] as const) {
    addPropMesh(smithBarCarriage, sleeveGeo, frameMat, [s * guideX, 0, 0]);
    addPropMesh(smithBarCarriage, bigPlateGeo, plateMat, [s * 0.69, 0, 0], [0, 0, Math.PI / 2]);
    addPropMesh(smithBarCarriage, smallPlateGeo, plateMat, [s * 0.74, 0, 0], [0, 0, Math.PI / 2]);
    addPropMesh(smithBarCarriage, collarGeo, collarMat, [s * 0.645, 0, 0], [0, 0, Math.PI / 2]);
  }
  smithRoot.add(smithBarCarriage);
  smithRoot.visible = false;
  propsGroup.add(smithRoot);

  // === LEVER CHEST PRESS / INCLINE LEVER PRESS MACHINE ===
  const leverChestRoot = new THREE.Group();
  addPropMesh(leverChestRoot, track(new THREE.BoxGeometry(0.56, 0.045, 1.06)), frameMat, [0, 0.022, -0.10]);
  addPropMesh(leverChestRoot, track(new THREE.BoxGeometry(0.08, 1.66, 0.08)), frameMat, [0, 0.84, -0.56]);
  addPropMesh(leverChestRoot, track(new THREE.BoxGeometry(0.08, 0.07, 0.60)), frameMat, [0, 1.66, -0.28]);
  addPropMesh(leverChestRoot, track(new THREE.BoxGeometry(0.68, 0.06, 0.06)), frameMat, [0, 1.66, -0.02]);
  // Seat cushion & post
  addPropMesh(leverChestRoot, track(new THREE.BoxGeometry(0.30, 0.065, 0.38)), leatherMat, [0, 0.445, 0.16]);
  addPropMesh(leverChestRoot, track(new THREE.BoxGeometry(0.06, 0.41, 0.06)), frameMat, [0, 0.22, 0.20]);
  const leverBackrestPivot = new THREE.Group();
  leverBackrestPivot.position.set(0, 0.445, -0.02);
  addPropMesh(leverBackrestPivot, track(new THREE.BoxGeometry(0.28, 0.068, 0.78)), leatherMat, [0, 0, -0.40]);
  addPropMesh(leverBackrestPivot, track(new THREE.BoxGeometry(0.055, 0.045, 0.70)), frameMat, [0, -0.05, -0.36]);
  leverChestRoot.add(leverBackrestPivot);

  const leverArmPivot = new THREE.Group();
  leverArmPivot.position.set(0, 1.66, -0.02);
  const leverHandleL = new THREE.Object3D();
  const leverHandleR = new THREE.Object3D();
  for (const [s, handleObj] of [[1, leverHandleL], [-1, leverHandleR]] as const) {
    addPropMesh(leverArmPivot, track(new THREE.BoxGeometry(0.045, 0.76, 0.045)), frameMat, [s * 0.32, -0.38, 0.06]);
    addPropMesh(leverArmPivot, track(new THREE.CylinderGeometry(0.017, 0.017, 0.16, 12)), chromeMat, [s * 0.25, -0.74, 0.10], [0, 0, Math.PI / 2]);
    // Rear plate horn & loaded plates
    addPropMesh(leverArmPivot, track(new THREE.CylinderGeometry(0.015, 0.015, 0.26, 12)), chromeMat, [s * 0.37, -0.22, -0.14], [0, 0, Math.PI / 2]);
    addPropMesh(leverArmPivot, bigPlateGeo, plateMat, [s * 0.42, -0.22, -0.14], [0, 0, Math.PI / 2]);
    addPropMesh(leverArmPivot, collarGeo, collarMat, [s * 0.455, -0.22, -0.14], [0, 0, Math.PI / 2]);
    handleObj.position.set(s * 0.24, -0.74, 0.12);
    leverArmPivot.add(handleObj);
  }
  leverChestRoot.add(leverArmPivot);
  leverChestRoot.visible = false;
  propsGroup.add(leverChestRoot);

  // === PEC-DECK / LEVER SEATED FLY MACHINE (NO DUMBBELLS) ===
  const pecDeckRoot = new THREE.Group();
  addPropMesh(pecDeckRoot, track(new THREE.BoxGeometry(0.56, 0.045, 1.14)), frameMat, [0, 0.022, -0.16]);
  addPropMesh(pecDeckRoot, track(new THREE.BoxGeometry(0.28, 1.50, 0.22)), plateMat, [0, 0.76, -0.62]);
  addPropMesh(pecDeckRoot, track(new THREE.BoxGeometry(0.20, 0.90, 0.16)), frameMat, [0, 0.64, -0.62]);
  addPropMesh(pecDeckRoot, track(new THREE.BoxGeometry(0.08, 0.06, 0.68)), frameMat, [0, 1.56, -0.30]);
  addPropMesh(pecDeckRoot, track(new THREE.BoxGeometry(0.90, 0.055, 0.06)), frameMat, [0, 1.56, 0.04]);
  // Upright seat + vertical backrest pad positioned cleanly behind character's back
  addPropMesh(pecDeckRoot, track(new THREE.BoxGeometry(0.32, 0.065, 0.38)), leatherMat, [0, 0.445, 0.18]);
  addPropMesh(pecDeckRoot, track(new THREE.BoxGeometry(0.06, 0.42, 0.06)), frameMat, [0, 0.22, 0.22]);
  addPropMesh(pecDeckRoot, track(new THREE.BoxGeometry(0.26, 0.78, 0.065)), leatherMat, [0, 0.88, -0.11], [-0.04, 0, 0]);

  const buildPecArm = (s: 1 | -1) => {
    const arm = new THREE.Group();
    arm.position.set(s * 0.42, 1.54, 0.04);
    addPropMesh(arm, track(new THREE.BoxGeometry(0.045, 0.045, 0.42)), frameMat, [0, 0, 0.21]);
    addPropMesh(arm, track(new THREE.BoxGeometry(0.042, 0.56, 0.042)), frameMat, [0, -0.28, 0.40]);
    addPropMesh(arm, track(new THREE.CylinderGeometry(0.032, 0.032, 0.20, 12)), leatherMat, [s * -0.03, -0.44, 0.38]);
    addPropMesh(arm, track(new THREE.CylinderGeometry(0.015, 0.015, 0.22, 12)), chromeMat, [s * -0.04, -0.50, 0.44]);
    const handle = new THREE.Object3D();
    handle.position.set(s * -0.04, -0.50, 0.44);
    arm.add(handle);
    pecDeckRoot.add(arm);
    return { arm, handle };
  };
  const pecLeft = buildPecArm(1);
  const pecRight = buildPecArm(-1);
  pecDeckRoot.visible = false;
  propsGroup.add(pecDeckRoot);

  const updateMuscleHighlights = (
    _primary: Set<MuscleRegionId>,
    _secondary: Set<MuscleRegionId>
  ) => {};

  const dispose = () => {
    for (const d of disposables) {
      try {
        d.dispose();
      } catch {
        // Ignore duplicate disposal
      }
    }
  };

  return {
    root: modelRoot,
    pelvis: reqBone('pelvis'),
    spine: reqBone('spine'),
    chest: reqBone('chest'),
    neck: reqBone('neck'),
    head: reqBone('head'),
    left: {
      shoulder: reqBone('shoulderL'),
      elbow: reqBone('elbowL'),
      wrist: reqBone('wristL'),
      grip: bones['gripL'] || reqBone('wristL'),
      tip: bones['tipL'] || bones['gripL'] || reqBone('wristL'),
      hip: reqBone('hipL'),
      knee: reqBone('kneeL'),
      ankle: reqBone('ankleL'),
    },
    right: {
      shoulder: reqBone('shoulderR'),
      elbow: reqBone('elbowR'),
      wrist: reqBone('wristR'),
      grip: bones['gripR'] || reqBone('wristR'),
      tip: bones['tipR'] || bones['gripR'] || reqBone('wristR'),
      hip: reqBone('hipR'),
      knee: reqBone('kneeR'),
      ankle: reqBone('ankleR'),
    },
    bindPoses,
    props: {
      floorPad,
      clockMarkers,
      bench,
      benchBackrestPivot,
      benchRearPost,
      benchDeclineRoller,
      barbell,
      ezBar,
      dumbbellL,
      dumbbellR,
      pullupBar,
      dipBars,
      rowPole,
      cableRig: {
        root: cableRoot,
        tower: cableTower,
        pulleyHighL,
        pulleyHighR,
        pulleyLowL,
        pulleyLowR,
        cableLineL,
        cableLineR,
        handleL,
        handleR,
      },
      smithMachine: {
        root: smithRoot,
        barCarriage: smithBarCarriage,
      },
      leverChestMachine: {
        root: leverChestRoot,
        backrestPivot: leverBackrestPivot,
        armPivot: leverArmPivot,
        handleL: leverHandleL,
        handleR: leverHandleR,
      },
      pecDeckMachine: {
        root: pecDeckRoot,
        armL: pecLeft.arm,
        armR: pecRight.arm,
        handleL: pecLeft.handle,
        handleR: pecRight.handle,
      },
    },
    muscleMaterials,
    updateMuscleHighlights,
    dispose,
  };
}
