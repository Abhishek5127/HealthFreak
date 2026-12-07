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
    bench: THREE.Group;
    benchBackrestPivot: THREE.Group;
    barbell: THREE.Group;
    ezBar: THREE.Group;
    dumbbellL: THREE.Group;
    dumbbellR: THREE.Group;
    pullupBar: THREE.Group;
    dipBars: THREE.Group;
    cableRig: CableRigProps;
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
  addPropMesh(bench, track(new THREE.BoxGeometry(0.06, 0.41, 0.06)), frameMat, [0, 0.21, -0.58]);
  addPropMesh(bench, track(new THREE.BoxGeometry(0.06, 0.41, 0.06)), frameMat, [0, 0.21, 0.34]);
  addPropMesh(bench, track(new THREE.BoxGeometry(0.055, 0.055, 0.98)), frameMat, [0, 0.39, -0.12]);
  addPropMesh(bench, track(new THREE.BoxGeometry(0.42, 0.045, 0.08)), frameMat, [0, 0.025, -0.58]);
  addPropMesh(bench, track(new THREE.BoxGeometry(0.42, 0.045, 0.08)), frameMat, [0, 0.025, 0.34]);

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
  const uprightGeo = track(new THREE.BoxGeometry(0.055, 2.22, 0.055));
  const footGeo = track(new THREE.BoxGeometry(0.07, 0.04, 0.72));
  addPropMesh(pullupBar, barTopGeo, chromeMat, [0, 2.18, 0.02], [0, 0, Math.PI / 2]);
  for (const s of [-1, 1] as const) {
    addPropMesh(pullupBar, uprightGeo, frameMat, [s * 0.60, 1.11, -0.02]);
    addPropMesh(pullupBar, footGeo, frameMat, [s * 0.60, 0.02, -0.14]);
  }
  addPropMesh(pullupBar, track(new THREE.BoxGeometry(1.24, 0.05, 0.05)), frameMat, [0, 2.20, -0.02]);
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
      bench,
      benchBackrestPivot,
      barbell,
      ezBar,
      dumbbellL,
      dumbbellR,
      pullupBar,
      dipBars,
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
    },
    muscleMaterials,
    updateMuscleHighlights,
    dispose,
  };
}
