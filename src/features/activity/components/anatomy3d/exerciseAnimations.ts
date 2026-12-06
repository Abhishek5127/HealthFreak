import * as THREE from 'three';
import { AnatomicalRig } from './buildAnatomicalRig';
import {
  ExerciseArchetype,
  ExerciseMotionSpec,
  PropMode,
  resolveExerciseMotionSpec,
} from './exerciseMotionCatalog';
import { ExerciseAnimationKey } from './showcaseWorkouts';

export interface CameraPreset {
  azimuth: number;
  polar: number;
  distance: number;
  target: [number, number, number];
}

// Measured directly from rigged Écorché skeletal joint landmarks in anatomy_rigged.glb
const UPPER_ARM_LEN = 0.2659;
const FOREARM_LEN = 0.2479;
const THIGH_LEN = 0.4176;
const SHIN_LEN = 0.406;
const ANKLE_HEIGHT = 0.0774;

// Measured local offset in wristL/wristR frame from wrist joint center to gripped bar axis
const PALM_GRIP_LOCAL = new THREE.Vector3(0, -0.070, 0.022);
const vUnitX = new THREE.Vector3(1, 0, 0);
const vUnitY = new THREE.Vector3(0, 1, 0);

const vS = new THREE.Vector3();
const vW = new THREE.Vector3();
const vD = new THREE.Vector3();
const vPerp = new THREE.Vector3();
const vE = new THREE.Vector3();
const vDir1 = new THREE.Vector3();
const vDir2 = new THREE.Vector3();
const vX = new THREE.Vector3();
const vY = new THREE.Vector3();
const vZ = new THREE.Vector3();
const mW = new THREE.Matrix4();
const qParentWorld = new THREE.Quaternion();
const qTargetWorld = new THREE.Quaternion();
const qRel = new THREE.Quaternion();
const qTmp = new THREE.Quaternion();
const eulerTmp = new THREE.Euler();

const vPushDown = new THREE.Vector3(0, -1, 0);
const vPushFwd = new THREE.Vector3(0, 0, 1);
const vWTargetL = new THREE.Vector3();
const vWTargetR = new THREE.Vector3();
const vWristSolve = new THREE.Vector3();
const vPalmPosL = new THREE.Vector3();
const vPalmPosR = new THREE.Vector3();
const vPalmMid = new THREE.Vector3();
const vBarAxis = new THREE.Vector3();
const vPoleL = new THREE.Vector3();
const vPoleR = new THREE.Vector3();
const vFingerL = new THREE.Vector3();
const vFingerR = new THREE.Vector3();
const vPalmDirL = new THREE.Vector3();
const vPalmDirR = new THREE.Vector3();
const vPulleyW = new THREE.Vector3();
const vCableDiff = new THREE.Vector3();
const vCableDir = new THREE.Vector3();
const vShLWorld = new THREE.Vector3();
const vShRWorld = new THREE.Vector3();
const vHeadWorld = new THREE.Vector3();

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Repetition phase curve [0..1]:
 *   0 = Starting position
 *   1 = Peak contraction / depth
 */
function computeRepDepth(timeSec: number, cycleSec = 3.0): number {
  const p = (((timeSec % cycleSec) + cycleSec) % cycleSec) / cycleSec;
  if (p < 0.42) return smoothstep(0.06, 0.42, p);
  if (p < 0.56) return 1;
  if (p < 0.92) return 1 - smoothstep(0.56, 0.92, p);
  return 0;
}

/** Smooth alternating rep curve (left phase & right phase offset by half a cycle). */
function computeAltDepths(timeSec: number, cycleSec = 2.8, alternating = false): [number, number] {
  if (!alternating) {
    const d = computeRepDepth(timeSec, cycleSec);
    return [d, d];
  }
  const dL = computeRepDepth(timeSec, cycleSec * 1.15);
  const dR = computeRepDepth(timeSec + (cycleSec * 1.15) * 0.5, cycleSec * 1.15);
  return [dL, dR];
}

function rotateFromBind(rig: AnatomicalRig, bone: THREE.Bone, rx: number, ry: number, rz: number): void {
  const bp = rig.bindPoses[bone.name];
  eulerTmp.set(rx, ry, rz);
  qRel.setFromEuler(eulerTmp);
  if (bp) {
    bone.quaternion.copy(bp.quat).multiply(qRel);
  } else {
    bone.quaternion.copy(qRel);
  }
}

function resetRigToBindPose(rig: AnatomicalRig): void {
  for (const [name, bp] of Object.entries(rig.bindPoses)) {
    const bone =
      name === 'pelvis'
        ? rig.pelvis
        : name === 'spine'
        ? rig.spine
        : name === 'chest'
        ? rig.chest
        : name === 'neck'
        ? rig.neck
        : name === 'head'
        ? rig.head
        : null;
    if (bone) {
      bone.position.copy(bp.pos);
      bone.quaternion.copy(bp.quat);
    }
  }
  for (const side of [rig.left, rig.right]) {
    for (const b of [side.shoulder, side.elbow, side.wrist, side.grip, side.tip, side.hip, side.knee, side.ankle]) {
      const bp = rig.bindPoses[b.name];
      if (bp) {
        b.position.copy(bp.pos);
        b.quaternion.copy(bp.quat);
      }
    }
  }
}

function hideAllExerciseProps(rig: AnatomicalRig): void {
  rig.props.floorPad.visible = true;
  rig.props.bench.visible = false;
  rig.props.benchBackrestPivot.rotation.set(0, 0, 0);
  rig.props.barbell.visible = false;
  rig.props.ezBar.visible = false;
  rig.props.dumbbellL.visible = false;
  rig.props.dumbbellR.visible = false;
  rig.props.pullupBar.visible = false;
  rig.props.dipBars.visible = false;
  rig.props.cableRig.root.visible = false;
  rig.props.cableRig.tower.position.set(0, 0, 0);
  rig.props.cableRig.tower.rotation.set(0, 0, 0);
  rig.props.cableRig.handleL.visible = false;
  rig.props.cableRig.handleR.visible = false;
  rig.props.cableRig.cableLineL.visible = false;
  rig.props.cableRig.cableLineR.visible = false;
}

function configurePropsForMode(rig: AnatomicalRig, propMode: PropMode, benchTiltRad: number): void {
  hideAllExerciseProps(rig);
  if (propMode.startsWith('bench')) {
    rig.props.bench.visible = true;
    rig.props.benchBackrestPivot.rotation.set(-benchTiltRad, 0, 0);
  }
  if (propMode === 'barbell' || propMode === 'bench_barbell') {
    rig.props.barbell.visible = true;
  } else if (propMode === 'ez_bar' || propMode === 'bench_ez_bar') {
    rig.props.ezBar.visible = true;
  } else if (propMode === 'dumbbells' || propMode === 'bench_dumbbells') {
    rig.props.dumbbellL.visible = true;
    rig.props.dumbbellR.visible = true;
  } else if (propMode === 'pullup_bar') {
    rig.props.pullupBar.visible = true;
  } else if (propMode === 'dip_bars') {
    rig.props.dipBars.visible = true;
  } else if (propMode.startsWith('cable_')) {
    rig.props.cableRig.root.visible = true;
    rig.props.cableRig.handleL.visible = true;
    rig.props.cableRig.handleR.visible = true;
    rig.props.cableRig.cableLineL.visible = true;
    rig.props.cableRig.cableLineR.visible = true;
  }
}

/**
 * Analytic 3D 2-bone arm IK aligned to MakeHuman/Écorché bone axes
 * (local -Y down segment, +Z palm normal on wrists).
 */
function solveArmIK(
  shoulder: THREE.Bone,
  elbow: THREE.Bone,
  wrist: THREE.Bone,
  targetWristWorld: THREE.Vector3,
  poleDirWorld: THREE.Vector3,
  fingerDirWorld?: THREE.Vector3,
  palmDirWorld?: THREE.Vector3
): void {
  shoulder.parent?.updateMatrixWorld(true);
  shoulder.getWorldPosition(vS);
  vW.copy(targetWristWorld);

  const dist = clamp(vS.distanceTo(vW), 0.1, UPPER_ARM_LEN + FOREARM_LEN - 0.008);
  vD.copy(vW).sub(vS).normalize();

  vPerp.copy(poleDirWorld).sub(vD.clone().multiplyScalar(poleDirWorld.dot(vD)));
  if (vPerp.lengthSq() < 1e-5) {
    vPerp.set(0, 1, 0);
  } else {
    vPerp.normalize();
  }

  const cosA = clamp(
    (UPPER_ARM_LEN * UPPER_ARM_LEN + dist * dist - FOREARM_LEN * FOREARM_LEN) /
      (2 * UPPER_ARM_LEN * dist),
    -1,
    1
  );
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

  vE.copy(vS)
    .addScaledVector(vD, UPPER_ARM_LEN * cosA)
    .addScaledVector(vPerp, UPPER_ARM_LEN * sinA);

  vDir1.copy(vE).sub(vS).normalize();
  vDir2.copy(vW).sub(vE).normalize();

  vY.copy(vDir1).negate();
  vZ.copy(vPerp).negate();
  vX.crossVectors(vY, vZ).normalize();
  vZ.crossVectors(vX, vY).normalize();
  mW.makeBasis(vX, vY, vZ);

  shoulder.parent!.getWorldQuaternion(qParentWorld);
  qTargetWorld.setFromRotationMatrix(mW);
  shoulder.quaternion.copy(qParentWorld).invert().multiply(qTargetWorld);

  const flex = Math.acos(clamp(vDir1.dot(vDir2), -1, 1));
  elbow.quaternion.setFromEuler(eulerTmp.set(-flex, 0, 0));

  if (fingerDirWorld && palmDirWorld && wrist.parent) {
    elbow.updateMatrixWorld(true);
    vY.copy(fingerDirWorld).normalize().negate();
    vZ.copy(palmDirWorld).normalize();
    vX.crossVectors(vY, vZ).normalize();
    vZ.crossVectors(vX, vY).normalize();
    mW.makeBasis(vX, vY, vZ);
    wrist.parent.getWorldQuaternion(qParentWorld);
    qTargetWorld.setFromRotationMatrix(mW);
    wrist.quaternion.copy(qParentWorld).invert().multiply(qTargetWorld);
  }
}

/** Curl fingers in two joints (`curlNorm` in 0..1 wraps MCP & PIP tightly around bar). */
function applyHandGrip(rig: AnatomicalRig, side: AnatomicalRig['left'], curlNorm: number): void {
  const c = clamp(curlNorm, 0, 1);
  if (side.grip.name === 'gripL' || side.grip.name === 'gripR') {
    rotateFromBind(rig, side.grip, -1.28 * c, 0, 0);
  }
  if (side.tip.name === 'tipL' || side.tip.name === 'tipR') {
    rotateFromBind(rig, side.tip, -1.42 * c, 0, 0);
  }
}

/** Solve arm IK targeting the gripped palm/knuckle hollow rather than the wrist hinge. */
function solveArmIKForPalm(
  rig: AnatomicalRig,
  side: AnatomicalRig['left'],
  targetPalmWorld: THREE.Vector3,
  poleDirWorld: THREE.Vector3,
  fingerDirWorld: THREE.Vector3,
  palmDirWorld: THREE.Vector3,
  curlNorm = 1.0
): void {
  const fNorm = vDir1.copy(fingerDirWorld).normalize();
  const pNorm = vDir2.copy(palmDirWorld).normalize();
  vWristSolve
    .copy(targetPalmWorld)
    .addScaledVector(fNorm, PALM_GRIP_LOCAL.y)
    .addScaledVector(pNorm, -PALM_GRIP_LOCAL.z);
  solveArmIK(
    side.shoulder,
    side.elbow,
    side.wrist,
    vWristSolve,
    poleDirWorld,
    fingerDirWorld,
    palmDirWorld
  );
  applyHandGrip(rig, side, curlNorm);
}

function getPalmWorldPos(wrist: THREE.Bone, out: THREE.Vector3): THREE.Vector3 {
  wrist.updateMatrixWorld(true);
  return out.copy(PALM_GRIP_LOCAL).applyMatrix4(wrist.matrixWorld);
}

function snapBarToPalms(rig: AnatomicalRig, barGroup: THREE.Group): void {
  getPalmWorldPos(rig.left.wrist, vPalmPosL);
  getPalmWorldPos(rig.right.wrist, vPalmPosR);
  vPalmMid.addVectors(vPalmPosL, vPalmPosR).multiplyScalar(0.5);
  barGroup.position.copy(vPalmMid);
  vBarAxis.subVectors(vPalmPosL, vPalmPosR);
  if (vBarAxis.lengthSq() > 1e-6) {
    vBarAxis.normalize();
    barGroup.quaternion.setFromUnitVectors(vUnitX, vBarAxis);
  } else {
    barGroup.quaternion.identity();
  }
}

function snapActiveBarOrDumbbell(rig: AnatomicalRig, propMode: PropMode): void {
  getPalmWorldPos(rig.left.wrist, vPalmPosL);
  getPalmWorldPos(rig.right.wrist, vPalmPosR);

  if (propMode === 'barbell' || propMode === 'bench_barbell') {
    snapBarToPalms(rig, rig.props.barbell);
  } else if (propMode === 'ez_bar' || propMode === 'bench_ez_bar') {
    snapBarToPalms(rig, rig.props.ezBar);
  } else if (propMode === 'dumbbells' || propMode === 'bench_dumbbells') {
    rig.left.wrist.getWorldQuaternion(qTmp);
    rig.props.dumbbellL.position.copy(vPalmPosL);
    rig.props.dumbbellL.quaternion.copy(qTmp);
    rig.right.wrist.getWorldQuaternion(qTmp);
    rig.props.dumbbellR.position.copy(vPalmPosR);
    rig.props.dumbbellR.quaternion.copy(qTmp);
  }
}

function updateCableLine(wire: THREE.Mesh, pulleyObj: THREE.Object3D, palmWorld: THREE.Vector3): void {
  pulleyObj.updateMatrixWorld(true);
  pulleyObj.getWorldPosition(vPulleyW);
  vCableDiff.subVectors(palmWorld, vPulleyW);
  const len = Math.max(0.04, vCableDiff.length());
  wire.position.addVectors(vPulleyW, palmWorld).multiplyScalar(0.5);
  wire.scale.set(1, len, 1);
  vCableDir.copy(vCableDiff).divideScalar(len);
  wire.quaternion.setFromUnitVectors(vUnitY, vCableDir);
}

function snapCablesToHands(rig: AnatomicalRig, isHigh: boolean): void {
  getPalmWorldPos(rig.left.wrist, vPalmPosL);
  getPalmWorldPos(rig.right.wrist, vPalmPosR);
  const cr = rig.props.cableRig;
  rig.left.wrist.getWorldQuaternion(qTmp);
  cr.handleL.position.copy(vPalmPosL);
  cr.handleL.quaternion.copy(qTmp);
  rig.right.wrist.getWorldQuaternion(qTmp);
  cr.handleR.position.copy(vPalmPosR);
  cr.handleR.quaternion.copy(qTmp);

  updateCableLine(cr.cableLineL, isHigh ? cr.pulleyHighL : cr.pulleyLowL, vPalmPosL);
  updateCableLine(cr.cableLineR, isHigh ? cr.pulleyHighR : cr.pulleyLowR, vPalmPosR);
}

function poseSeatedOrRecliningBench(
  rig: AnatomicalRig,
  tiltRad: number,
  kneeAngle = 1.48,
  hipFlex = 0.14
): void {
  // Interpolate smoothly from supine flat (0) to upright seated (1.18)
  const uprightFrac = clamp(tiltRad / 1.15, -0.25, 1.0);
  const pelZ = 0.16 - 0.14 * Math.max(0, uprightFrac);
  const pelY = 0.545 + 0.025 * Math.max(0, uprightFrac);
  rig.pelvis.position.set(0, pelY, pelZ);
  rig.pelvis.quaternion.setFromEuler(eulerTmp.set(-Math.PI / 2 + tiltRad, 0, 0));

  const neckFwd = tiltRad > 0.7 ? 0.04 : 0.16;
  rotateFromBind(rig, rig.spine, -0.04, 0, 0);
  rotateFromBind(rig, rig.chest, -0.03, 0, 0);
  rotateFromBind(rig, rig.neck, neckFwd, 0, 0);

  // Align femur + shin so feet rest solidly around front of bench
  const thighPitch = -(tiltRad * 0.92 + hipFlex);
  for (const [side, s] of [
    [rig.left, 1],
    [rig.right, -1],
  ] as const) {
    rotateFromBind(rig, side.hip, thighPitch, s * -0.14, s * 0.16);
    rotateFromBind(rig, side.knee, kneeAngle, 0, 0);
    rotateFromBind(rig, side.ankle, -0.05, 0, s * -0.06);
  }
}

function poseStandingSquatDepth(
  rig: AnatomicalRig,
  d: number,
  maxThigh = 1.06,
  maxShin = 0.34,
  maxLean = 0.40,
  stanceSpread = 0.12
): number {
  const torsoLean = maxLean * d;
  const thighTheta = 0.04 + maxThigh * d;
  const shinTheta = 0.02 + maxShin * d;
  const hipY = ANKLE_HEIGHT + SHIN_LEN * Math.cos(shinTheta) + THIGH_LEN * Math.cos(thighTheta);
  const pelZ = -(THIGH_LEN * Math.sin(thighTheta) - SHIN_LEN * Math.sin(shinTheta));

  rig.pelvis.position.set(0, hipY, pelZ);
  rig.pelvis.quaternion.setFromEuler(eulerTmp.set(torsoLean, 0, 0));
  rotateFromBind(rig, rig.spine, -0.06 * d, 0, 0);
  rotateFromBind(rig, rig.chest, -0.06 * d, 0, 0);
  rotateFromBind(rig, rig.neck, -torsoLean * 0.55, 0, 0);

  for (const [side, s] of [
    [rig.left, 1],
    [rig.right, -1],
  ] as const) {
    rotateFromBind(rig, side.hip, -(torsoLean + thighTheta), s * stanceSpread, s * 0.05);
    rotateFromBind(rig, side.knee, thighTheta + shinTheta, 0, 0);
    rotateFromBind(rig, side.ankle, -shinTheta, 0, s * -0.04);
  }
  return hipY;
}

export function getExerciseCameraPreset(key: ExerciseAnimationKey): CameraPreset {
  const spec = resolveExerciseMotionSpec(key, key);
  switch (spec.archetype) {
    case 'pushup':
    case 'plank':
    case 'side_plank':
    case 'crunch':
    case 'reverse_crunch':
    case 'russian_twist':
    case 'glute_bridge':
    case 'back_extension':
    case 'mountain_climber':
    case 'bear_crawl':
      if (spec.standing || spec.seated) {
        return { azimuth: 0.65, polar: 1.22, distance: 2.75, target: [0, 0.92, 0] };
      }
      if (spec.variant === 'lsit' || spec.variant === 'vsit' || spec.archetype === 'russian_twist') {
        return { azimuth: 0.98, polar: 1.16, distance: 2.45, target: [0, 0.30, 0.24] };
      }
      return { azimuth: 0.88, polar: 1.16, distance: 2.20, target: [0, 0.28, 0.04] };
    case 'bench_press_bar':
    case 'bench_press_db':
    case 'bench_fly':
    case 'pullover':
    case 'skull_crusher':
      return {
        azimuth: 0.86,
        polar: 1.02,
        distance: 2.18,
        target: [0, spec.benchTiltRad > 0.35 ? 0.68 : 0.56, -0.14],
      };
    case 'pullup':
    case 'hanging_leg_raise':
      return { azimuth: 0.62, polar: 1.24, distance: 3.05, target: [0, 1.50, -0.02] };
    case 'inverted_row':
    case 'chest_dip':
    case 'lat_pulldown':
    case 'tricep_pushdown':
    case 'cable_crunch':
      if (spec.standing) {
        return { azimuth: 0.72, polar: 1.20, distance: 2.85, target: [0, 1.02, -0.06] };
      }
      return { azimuth: 0.72, polar: 1.18, distance: 2.82, target: [0, 1.14, -0.12] };
    case 'cable_fly':
    case 'seated_row':
      return { azimuth: 0.82, polar: 1.15, distance: 2.72, target: [0, 0.94, -0.16] };
    case 'leg_press':
    case 'leg_extension':
    case 'leg_curl':
    case 'calf_raise_seated':
      if (spec.standing) {
        return { azimuth: 0.76, polar: 1.24, distance: 2.78, target: [0, 0.92, 0] };
      }
      return { azimuth: 0.92, polar: 1.14, distance: 2.42, target: [0, 0.62, 0.02] };
    case 'bicep_curl':
    case 'preacher_curl':
    case 'overhead_press':
    case 'lateral_raise':
    case 'front_raise':
    case 'rear_delt_fly':
    case 'upright_row':
    case 'shrug':
    case 'tricep_overhead':
    case 'wrist_curl':
    case 'neck_stretch':
      return { azimuth: 0.52, polar: 1.24, distance: 2.68, target: [0, 0.98, 0] };
    default:
      if (spec.variant === 'overhead') {
        return { azimuth: 0.72, polar: 1.22, distance: 2.95, target: [0, 1.02, 0] };
      }
      return { azimuth: 0.72, polar: 1.22, distance: 2.78, target: [0, 0.92, 0] };
  }
}

export function evaluateExerciseAnimation(
  rig: AnatomicalRig,
  key: ExerciseAnimationKey,
  timeSec: number,
  isPlaying: boolean
): void {
  const spec: ExerciseMotionSpec = resolveExerciseMotionSpec(key, key);
  resetRigToBindPose(rig);
  configurePropsForMode(rig, spec.propMode, spec.benchTiltRad);

  const activeTime = isPlaying ? timeSec : 0;
  const d = computeRepDepth(activeTime, spec.tempoSec);
  const [dL, dR] = computeAltDepths(activeTime, spec.tempoSec, spec.alternating);

  const a: ExerciseArchetype = spec.archetype;

  // === PUSH-UPS (Standard / Wide / Close / Diamond / Kneeling / Archer / Shoulder Tap / Scapula / Hindu) ===
  if (a === 'pushup') {
    const isScap = spec.variant === 'scapula';
    const isHindu = spec.variant === 'hindu';
    const isArcher = spec.variant === 'archer';
    const isTap = spec.variant === 'tap';

    const minPitch = spec.kneeling ? 0.22 : isHindu ? 0.14 : isScap ? 0.30 : 0.15;
    const maxPitch = spec.kneeling ? 0.44 : isHindu ? 0.56 : 0.36;
    const pitch = maxPitch - (maxPitch - minPitch) * (isTap ? 0 : d);
    const rx = Math.PI / 2 - pitch;
    const span = spec.kneeling ? 0.66 : 0.84;
    const shiftX = isArcher ? Math.sin(activeTime * 2.1) * 0.17 : 0;
    const hipY = (isScap ? 0.14 - 0.05 * d : 0.10) + Math.sin(pitch) * span;
    const hipZ = -0.78 + Math.cos(pitch) * span;

    rig.pelvis.position.set(shiftX, hipY, hipZ);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(rx, 0, 0));
    rotateFromBind(rig, rig.spine, isHindu ? -0.34 * d : -0.04 * d, 0, 0);
    rotateFromBind(rig, rig.chest, isHindu ? -0.36 * d : isScap ? 0.10 * d : 0.03 * d, 0, 0);
    rotateFromBind(rig, rig.neck, -0.32, 0, 0);
    rotateFromBind(rig, rig.head, -0.14, 0, 0);
    for (const side of [rig.left, rig.right]) {
      if (spec.kneeling) rotateFromBind(rig, side.knee, 1.32, 0, 0);
      rotateFromBind(rig, side.ankle, pitch + 0.18, 0, 0);
    }

    const baseHandX =
      spec.variant === 'close' ? 0.068 : spec.variant === 'wide' || isArcher ? 0.37 : 0.27;
    const handYFloor = spec.variant === 'close' ? 0.055 : 0.045;
    const tapWave = Math.sin(activeTime * 2.8);
    const lTapLift = isTap ? smoothstep(0.1, 0.85, tapWave) : 0;
    const rTapLift = isTap ? smoothstep(0.1, 0.85, -tapWave) : 0;

    rig.chest.updateMatrixWorld(true);
    rig.left.shoulder.getWorldPosition(vShLWorld);
    rig.right.shoulder.getWorldPosition(vShRWorld);

    // Offset outside the deltoid surface (y+0.05 upward/forward, x outward) so fingers touch shoulder cleanly without chest penetration
    vWTargetL.set(baseHandX, handYFloor, 0.46);
    vWTargetR.set(-baseHandX, handYFloor, 0.46);
    if (lTapLift > 0.01) {
      vWTargetL.lerp(
        vDir1.set(vShRWorld.x - 0.04, vShRWorld.y + 0.045, vShRWorld.z + 0.095),
        lTapLift
      );
    }
    if (rTapLift > 0.01) {
      vWTargetR.lerp(
        vDir2.set(vShLWorld.x + 0.04, vShLWorld.y + 0.045, vShLWorld.z + 0.095),
        rTapLift
      );
    }
    const poleX = spec.variant === 'close' ? 0.24 : 0.68;
    vPoleL.set(poleX, 0.6, -0.78);
    vPoleR.set(-poleX, 0.6, -0.78);
    solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vPushFwd, vPushDown);
    solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vPushFwd, vPushDown);
    applyHandGrip(rig, rig.left, 0);
    applyHandGrip(rig, rig.right, 0);
    return;
  }

  // === BENCH PRESS (BARBELL / SMITH / EZ / MACHINE) & SKULL CRUSHER ===
  if (a === 'bench_press_bar' || a === 'skull_crusher') {
    const tilt = spec.benchTiltRad;
    poseSeatedOrRecliningBench(rig, tilt);
    const isSkull = a === 'skull_crusher';
    const gripX = isSkull ? 0.14 : clamp(spec.gripHalfWidth, 0.16, 0.37);

    const startY = tilt > 0.7 ? 1.56 : 1.05 + tilt * 0.25;
    const startZ = tilt > 0.7 ? 0.08 : -0.32 + tilt * 0.22;
    const endY = isSkull ? 0.72 : startY - 0.30;
    const endZ = isSkull ? -0.58 : startZ + 0.08;

    const barY = startY + (endY - startY) * d;
    const barZ = startZ + (endZ - startZ) * d;

    vFingerL.set(0, 0.92, -0.38);
    vPalmDirL.set(0, 0.38, 0.92);
    vWTargetL.set(gripX, barY, barZ);
    vWTargetR.set(-gripX, barY, barZ);
    vPoleL.set(isSkull ? 0.22 : 0.56, -0.78, 0.44);
    vPoleR.set(isSkull ? -0.22 : -0.56, -0.78, 0.44);

    solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
    solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerL, vPalmDirL, 1.0);
    snapActiveBarOrDumbbell(rig, spec.propMode);
    return;
  }

  // === DUMBBELL BENCH PRESS / FLYES / PULLOVER ===
  if (a === 'bench_press_db' || a === 'bench_fly' || a === 'pullover') {
    const tilt = spec.benchTiltRad;
    poseSeatedOrRecliningBench(rig, tilt);

    if (a === 'pullover') {
      const ang = d * 1.32;
      const hx = 0.08;
      const hy = 1.02 - Math.sin(ang) * 0.48;
      const hz = -0.30 - Math.sin(ang) * 0.48;
      vFingerL.set(0, 0.65, 0.75);
      vPalmDirL.set(0, 0.75, -0.65);
      vWTargetL.set(hx, hy, hz);
      vWTargetR.set(-hx, hy, hz);
      vPoleL.set(0.32, -0.75, 0.55);
      vPoleR.set(-0.32, -0.75, 0.55);
      solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
      solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerL, vPalmDirL, 1.0);
      snapActiveBarOrDumbbell(rig, spec.propMode);
      return;
    }

    const isFly = a === 'bench_fly';
    const topY = tilt > 0.7 ? 1.48 : 1.05 + tilt * 0.22;
    const topZ = tilt > 0.7 ? 0.14 : -0.30 + tilt * 0.20;

    for (const [side, s, di] of [
      [rig.left, 1, dL],
      [rig.right, -1, dR],
    ] as const) {
      const handX = s * (isFly ? 0.13 + 0.44 * di : 0.22 + 0.13 * di);
      const handY = topY - (isFly ? 0.28 : 0.30) * di;
      const handZ = topZ + (isFly ? 0.04 : 0.07) * di;
      const targ = s > 0 ? vWTargetL : vWTargetR;
      const pole = s > 0 ? vPoleL : vPoleR;
      targ.set(handX, handY, handZ);
      pole.set(s * 0.62, -0.75, 0.45);
      if (isFly) {
        vFingerL.set(-s * 0.9, 0.4, 0);
        vPalmDirL.set(0, 0.2, 0.98);
      } else {
        vFingerL.set(0, 0.92, -0.38);
        vPalmDirL.set(0, 0.38, 0.92);
      }
      solveArmIKForPalm(rig, side, targ, pole, vFingerL, vPalmDirL, 1.0);
    }
    snapActiveBarOrDumbbell(rig, spec.propMode);
    return;
  }

  // === CHEST DIPS ===
  if (a === 'chest_dip') {
    const dipDrop = 0.26 * d;
    rig.pelvis.position.set(0, 0.98 - dipDrop, 0.04);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(spec.variant === 'close' ? 0.10 : 0.32, 0, 0));
    rotateFromBind(rig, rig.chest, 0.12, 0, 0);
    for (const [side, s] of [
      [rig.left, 1],
      [rig.right, -1],
    ] as const) {
      rotateFromBind(rig, side.hip, -0.25, s * 0.05, 0);
      rotateFromBind(rig, side.knee, 1.35, 0, 0);
    }
    vWTargetL.set(0.28, 1.06, 0.02);
    vWTargetR.set(-0.28, 1.06, 0.02);
    vPoleL.set(0.22, -0.15, -0.96);
    vPoleR.set(-0.22, -0.15, -0.96);
    vFingerL.set(0.95, 0, 0.3);
    vFingerR.set(-0.95, 0, 0.3);
    vPalmDirL.set(0, -1, 0);
    solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
    solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerR, vPalmDirL, 1.0);
    return;
  }

  // === PULL-UPS / CHIN-UPS / INVERTED ROW / HANGING LEG RAISE ===
  if (a === 'pullup' || a === 'hanging_leg_raise' || a === 'inverted_row') {
    if (a === 'inverted_row') {
      rig.props.pullupBar.position.set(0, -1.15, 0.15);
      rig.pelvis.position.set(0, 0.42 + 0.30 * d, -0.15);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(-Math.PI / 2 + 0.46 + 0.12 * d, 0, 0));
      vWTargetL.set(0.28, 1.03, 0.17);
      vWTargetR.set(-0.28, 1.03, 0.17);
      vPoleL.set(0.55, -0.45, -0.6);
      vPoleR.set(-0.55, -0.45, -0.6);
      vFingerL.set(0, 0.9, -0.35);
      vPalmDirL.set(0, 0.35, 0.92);
      solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
      solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerL, vPalmDirL, 1.0);
      return;
    }

    rig.props.pullupBar.position.set(0, 0, 0);
    const pullLift = a === 'hanging_leg_raise' ? 0 : spec.variant === 'scapula' ? 0.08 * d : 0.42 * d;
    rig.pelvis.position.set(0, 1.24 + pullLift, -0.02);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.08 * pullLift, 0, 0));

    if (a === 'hanging_leg_raise') {
      for (const [side, s] of [
        [rig.left, 1],
        [rig.right, -1],
      ] as const) {
        rotateFromBind(rig, side.hip, -1.65 * d, s * 0.06, 0);
        rotateFromBind(rig, side.knee, 0.25 * (1 - d) + 0.15 * d, 0, 0);
      }
    } else {
      for (const [side, s] of [
        [rig.left, 1],
        [rig.right, -1],
      ] as const) {
        rotateFromBind(rig, side.hip, -0.12, s * 0.04, 0);
        rotateFromBind(rig, side.knee, 0.85, 0, 0);
      }
    }

    const hw = clamp(spec.gripHalfWidth, 0.17, 0.42);
    vWTargetL.set(hw, 2.18, 0.02);
    vWTargetR.set(-hw, 2.18, 0.02);
    vPoleL.set(0.55, -0.25, 0.8);
    vPoleR.set(-0.55, -0.25, 0.8);
    vFingerL.set(0, 0.32, spec.reverseGrip ? 0.94 : -0.94);
    vPalmDirL.set(0, -0.94, spec.reverseGrip ? 0.32 : -0.32);
    solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
    solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerL, vPalmDirL, 1.0);
    return;
  }

  // === LAT PULLDOWN (HIGH CABLE) ===
  if (a === 'lat_pulldown') {
    rig.props.cableRig.tower.position.set(0, 0, 0.45);
    rig.pelvis.position.set(0, 0.72, 0.02);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(-0.12 - 0.10 * d, 0, 0));
    for (const [side, s] of [
      [rig.left, 1],
      [rig.right, -1],
    ] as const) {
      rotateFromBind(rig, side.hip, -1.35, s * 0.14, 0);
      rotateFromBind(rig, side.knee, 1.48, 0, 0);
    }
    const barW = spec.variant === 'wide' ? 0.38 : 0.28;
    const pullY = 1.88 - 0.50 * d;
    const pullZ = -0.14 + 0.10 * d;
    vWTargetL.set(barW, pullY, pullZ);
    vWTargetR.set(-barW, pullY, pullZ);
    vPoleL.set(0.65, -0.25, 0.65);
    vPoleR.set(-0.65, -0.25, 0.65);
    vFingerL.set(0, 0.35, -0.93);
    vPalmDirL.set(0, -0.93, -0.35);
    solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
    solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerL, vPalmDirL, 1.0);
    snapCablesToHands(rig, true);
    return;
  }

  // === CABLE FLY / STANDING CHEST PRESS ===
  if (a === 'cable_fly') {
    rig.props.cableRig.tower.position.set(0, 0, 0.25);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.16, 0, 0));
    rotateFromBind(rig, rig.left.hip, -0.14, 0.06, 0);
    rotateFromBind(rig, rig.right.hip, 0.18, -0.06, 0);
    rotateFromBind(rig, rig.left.knee, 0.22, 0, 0);
    rotateFromBind(rig, rig.right.knee, 0.15, 0, 0);

    const spread = 0.56 - 0.44 * d;
    const fwdZ = 0.12 + 0.34 * d;
    const midY = spec.propMode === 'cable_low' ? 0.92 + 0.42 * d : 1.24 - 0.08 * d;
    vWTargetL.set(spread, midY, fwdZ);
    vWTargetR.set(-spread, midY, fwdZ);
    vPoleL.set(0.75, -0.2, -0.6);
    vPoleR.set(-0.75, -0.2, -0.6);
    vFingerL.set(-0.3, 0, 0.95);
    vFingerR.set(0.3, 0, 0.95);
    vPalmDirL.set(-0.92, 0, 0.38);
    vPalmDirR.set(0.92, 0, 0.38);
    solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
    solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerR, vPalmDirR, 1.0);
    snapCablesToHands(rig, spec.propMode !== 'cable_low');
    return;
  }

  // === SEATED CABLE ROW ===
  if (a === 'seated_row') {
    rig.props.cableRig.tower.position.set(0, 0, 0.28);
    rig.props.cableRig.tower.rotation.set(0, Math.PI, 0);
    rig.pelvis.position.set(0, 0.22, -0.18);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(-0.08 - 0.12 * d, 0, 0));
    rotateFromBind(rig, rig.chest, 0.08 * (1 - d) - 0.10 * d, 0, 0);
    for (const [side, s] of [
      [rig.left, 1],
      [rig.right, -1],
    ] as const) {
      rotateFromBind(rig, side.hip, -1.48, s * 0.08, 0);
      rotateFromBind(rig, side.knee, 0.18, 0, 0);
    }
    const pullZ = 0.38 - 0.34 * d;
    vWTargetL.set(0.14, 0.46, pullZ);
    vWTargetR.set(-0.14, 0.46, pullZ);
    vPoleL.set(0.38, -0.35, -0.85);
    vPoleR.set(-0.38, -0.35, -0.85);
    vFingerL.set(-0.85, 0, 0.5);
    vFingerR.set(0.85, 0, 0.5);
    vPalmDirL.set(-0.95, 0, 0.25);
    vPalmDirR.set(0.95, 0, 0.25);
    solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
    solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerR, vPalmDirR, 1.0);
    snapCablesToHands(rig, false);
    return;
  }

  // === BENT-OVER ROWS (BARBELL / DUMBBELL) ===
  if (a === 'bent_row_bar' || a === 'bent_row_db') {
    const lean = 0.72;
    rig.pelvis.position.set(0, 0.87, -0.12);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(lean, 0, 0));
    for (const [side, s] of [
      [rig.left, 1],
      [rig.right, -1],
    ] as const) {
      rotateFromBind(rig, side.hip, -(lean + 0.34), s * 0.08, 0);
      rotateFromBind(rig, side.knee, 0.46, 0, 0);
      rotateFromBind(rig, side.ankle, -0.12, 0, 0);
    }
    const gripX = a === 'bent_row_bar' ? 0.29 : 0.23;
    for (const [side, s, di] of [
      [rig.left, 1, dL],
      [rig.right, -1, dR],
    ] as const) {
      const hy = 0.64 + 0.30 * di;
      const hz = 0.36 - 0.14 * di;
      const targ = s > 0 ? vWTargetL : vWTargetR;
      const pole = s > 0 ? vPoleL : vPoleR;
      targ.set(s * gripX, hy, hz);
      pole.set(s * 0.35, 0.65, -0.68);
      vFingerL.set(0, -0.35, -0.92);
      vPalmDirL.set(0, 0.92, -0.35);
      solveArmIKForPalm(rig, side, targ, pole, vFingerL, vPalmDirL, 1.0);
    }
    snapActiveBarOrDumbbell(rig, spec.propMode);
    return;
  }

  // === SQUATS / SPLIT SQUATS / LUNGES ===
  if (a === 'squat' || a === 'split_squat' || a === 'lunge') {
    if (a === 'lunge' || a === 'split_squat') {
      const dip = d;
      rig.pelvis.position.set(0, 0.915 - 0.31 * dip, -0.04 * dip);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.14 * dip, 0, 0));
      rotateFromBind(rig, rig.left.hip, -(0.45 + 1.02 * dip), 0.06, 0);
      rotateFromBind(rig, rig.left.knee, 0.35 + 1.25 * dip, 0, 0);
      rotateFromBind(rig, rig.left.ankle, -0.15 - 0.22 * dip, 0, 0);

      rotateFromBind(rig, rig.right.hip, 0.32 + 0.30 * dip, -0.06, 0);
      rotateFromBind(rig, rig.right.knee, 0.22 + 1.28 * dip, 0, 0);
      rotateFromBind(rig, rig.right.ankle, 0.42, 0, 0);

      if (spec.propMode === 'barbell') {
        vWTargetL.set(0.32, 1.38 - 0.30 * dip, -0.09);
        vWTargetR.set(-0.32, 1.38 - 0.30 * dip, -0.09);
        vPoleL.set(0.45, -0.65, -0.58);
        vPoleR.set(-0.45, -0.65, -0.58);
        vFingerL.set(0, 0.94, 0.34);
        vPalmDirL.set(0, -0.34, 0.94);
        solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
        solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerL, vPalmDirL, 1.0);
        snapActiveBarOrDumbbell(rig, spec.propMode);
      } else if (spec.propMode === 'dumbbells') {
        vWTargetL.set(0.26, 0.78 - 0.28 * dip, 0.04);
        vWTargetR.set(-0.26, 0.78 - 0.28 * dip, 0.04);
        vPoleL.set(0.35, -0.3, -0.9);
        vPoleR.set(-0.35, -0.3, -0.9);
        vFingerL.set(-0.4, -0.9, 0);
        vFingerR.set(0.4, -0.9, 0);
        vPalmDirL.set(-0.92, 0.38, 0);
        vPalmDirR.set(0.92, 0.38, 0);
        solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
        solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerR, vPalmDirR, 1.0);
        snapActiveBarOrDumbbell(rig, spec.propMode);
      } else {
        vWTargetL.set(0.24, 1.15 - 0.26 * dip, 0.32 * dip);
        vWTargetR.set(-0.24, 1.15 - 0.26 * dip, 0.32 * dip);
        vPoleL.set(0.3, -0.5, -0.8);
        vPoleR.set(-0.3, -0.5, -0.8);
        solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
        solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
      }
      return;
    }

    if (spec.variant === 'farmers') {
      const walk = Math.sin(activeTime * 3.8);
      rig.pelvis.position.set(0, 0.915 + 0.024 * Math.abs(walk), 0);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.05, walk * 0.06, walk * 0.04));
      rotateFromBind(rig, rig.spine, -0.04, -walk * 0.06, 0);
      rotateFromBind(rig, rig.chest, -0.02, -walk * 0.08, 0);
      rotateFromBind(rig, rig.left.hip, -0.34 * walk, 0, 0);
      rotateFromBind(rig, rig.left.knee, 0.44 * Math.max(0, walk), 0, 0);
      rotateFromBind(rig, rig.right.hip, 0.34 * walk, 0, 0);
      rotateFromBind(rig, rig.right.knee, 0.44 * Math.max(0, -walk), 0, 0);
      vWTargetL.set(0.25, 0.88, 0.04 + 0.10 * walk);
      vWTargetR.set(-0.25, 0.88, 0.04 - 0.10 * walk);
      vPoleL.set(0.32, -0.2, -0.92);
      vPoleR.set(-0.32, -0.2, -0.92);
      vFingerL.set(-0.3, -0.94, 0.1);
      vFingerR.set(0.3, -0.94, 0.1);
      vPalmDirL.set(-0.95, 0.28, 0);
      vPalmDirR.set(0.95, 0.28, 0);
      solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
      solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerR, vPalmDirR, 1.0);
      snapActiveBarOrDumbbell(rig, spec.propMode);
      return;
    }

    const hipY = poseStandingSquatDepth(rig, d, 1.08, 0.34, 0.42, spec.variant === 'sumo' ? 0.26 : 0.14);
    const pelZ = rig.pelvis.position.z;
    if (spec.propMode === 'barbell') {
      const shoulderY = hipY + 0.46;
      const barOffZ = spec.variant === 'front' ? 0.16 : -0.10;
      const barOffY = spec.variant === 'overhead' ? 0.56 : 0.03;
      vWTargetL.set(0.32, shoulderY + barOffY, pelZ + barOffZ);
      vWTargetR.set(-0.32, shoulderY + barOffY, pelZ + barOffZ);
      vPoleL.set(0.48, -0.65, -0.55);
      vPoleR.set(-0.48, -0.65, -0.55);
      vFingerL.set(0, 0.94, 0.34);
      vPalmDirL.set(0, -0.34, 0.94);
      solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
      solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerL, vPalmDirL, 1.0);
      snapActiveBarOrDumbbell(rig, spec.propMode);
    } else if (spec.propMode === 'dumbbells') {
      vWTargetL.set(0.24, hipY - 0.04, pelZ + 0.14);
      vWTargetR.set(-0.24, hipY - 0.04, pelZ + 0.14);
      vPoleL.set(0.35, -0.4, -0.85);
      vPoleR.set(-0.35, -0.4, -0.85);
      vFingerL.set(-0.3, -0.92, 0.2);
      vFingerR.set(0.3, -0.92, 0.2);
      vPalmDirL.set(-0.95, 0.28, 0);
      vPalmDirR.set(0.95, 0.28, 0);
      solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
      solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerR, vPalmDirR, 1.0);
      snapActiveBarOrDumbbell(rig, spec.propMode);
    } else {
      const armReachY = hipY + 0.25 * d;
      const armReachZ = pelZ + 0.12 + 0.4 * d;
      vWTargetL.set(0.28, armReachY, armReachZ);
      vWTargetR.set(-0.28, armReachY, armReachZ);
      vPoleL.set(0.38, -0.55, -0.75);
      vPoleR.set(-0.38, -0.55, -0.75);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
    }
    return;
  }

  // === DEADLIFT / ROMANIAN DEADLIFT / GOOD MORNING ===
  if (a === 'deadlift') {
    const hipY = poseStandingSquatDepth(rig, d, 0.58, 0.18, 0.92, spec.variant === 'sumo' ? 0.28 : 0.10);
    const barY = 0.78 - 0.40 * d;
    const barZ = 0.22 + 0.04 * d;
    vWTargetL.set(0.26, Math.min(hipY - 0.06, barY), barZ);
    vWTargetR.set(-0.26, Math.min(hipY - 0.06, barY), barZ);
    vPoleL.set(0.28, 0.15, -0.95);
    vPoleR.set(-0.28, 0.15, -0.95);
    vFingerL.set(0, -0.94, 0.34);
    vPalmDirL.set(0, -0.34, -0.94);
    solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
    solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerL, vPalmDirL, 1.0);
    snapActiveBarOrDumbbell(rig, spec.propMode);
    return;
  }

    // Seated & floor glute-bridge lower legs keep feet solidly planted on floor (ankleY >= 0.08)
    if (a === 'glute_bridge') {
      const lift = d;
      rig.pelvis.position.set(0, 0.13 + 0.23 * lift, 0.18);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(-Math.PI / 2 - 0.34 * lift, 0, 0));
      rotateFromBind(rig, rig.spine, 0.14 * lift, 0, 0);
      rotateFromBind(rig, rig.chest, 0.24 * (1 - lift) + 0.10 * lift, 0, 0);
      const alt = Math.sin(activeTime * 2.8);
      for (const [side, s] of [
        [rig.left, 1],
        [rig.right, -1],
      ] as const) {
        const marchRaise =
          spec.variant === 'march' ? 0.55 * Math.max(0, s > 0 ? alt : -alt) : 0;
        rotateFromBind(rig, side.hip, -1.08 + 0.52 * lift - marchRaise, s * 0.12, 0);
        rotateFromBind(rig, side.knee, 1.82 - 0.28 * lift - marchRaise * 0.5, 0, 0);
      }
      vWTargetL.set(0.28, 0.06, 0.08);
      vWTargetR.set(-0.28, 0.06, 0.08);
      vPoleL.set(0.45, 0.3, -0.8);
      vPoleR.set(-0.45, 0.3, -0.8);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
      if (spec.propMode === 'barbell') {
        rig.props.barbell.position.set(0, 0.22 + 0.23 * lift, 0.18);
        rig.props.barbell.quaternion.identity();
      }
      return;
    }

  // === SEATED LEG PRESS / EXTENSION / CURL / HIP ABDUCTION / SEATED CALF ===
  if (
    a === 'leg_press' ||
    a === 'leg_extension' ||
    a === 'leg_curl' ||
    a === 'hip_abduction' ||
    a === 'calf_raise_seated'
  ) {
    if (a === 'leg_curl' && spec.standing) {
      rig.pelvis.position.set(0, 0.915, 0);
      rotateFromBind(rig, rig.spine, 0.06 * d, 0, 0);
      rotateFromBind(rig, rig.left.hip, 0.12 * d, 0, 0);
      rotateFromBind(rig, rig.left.knee, 1.62 * d, 0, 0);
      vWTargetL.set(0.28, 0.94, 0.06);
      vWTargetR.set(-0.28, 0.94, 0.06);
      vPoleL.set(0.32, 0, -0.94);
      vPoleR.set(-0.32, 0, -0.94);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
      return;
    }
    if (a === 'leg_curl' && !spec.propMode.includes('bench')) {
      // Prone lying leg curl (pelvis high enough that toes clear floor)
      rig.pelvis.position.set(0, 0.18, 0.10);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(Math.PI / 2 - 0.06, 0, 0));
      rotateFromBind(rig, rig.spine, -0.14, 0, 0);
      rotateFromBind(rig, rig.chest, -0.14, 0, 0);
      rotateFromBind(rig, rig.left.knee, 0.15 + 1.48 * d, 0, 0);
      rotateFromBind(rig, rig.right.knee, 0.15 + 1.48 * d, 0, 0);
      vWTargetL.set(0.24, 0.045, 0.45);
      vWTargetR.set(-0.24, 0.045, 0.45);
      vPoleL.set(0.4, 0.6, -0.6);
      vPoleR.set(-0.4, 0.6, -0.6);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vPushFwd, vPushDown);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vPushFwd, vPushDown);
      return;
    }
    if (a === 'hip_abduction' && spec.sideLying) {
      // Side-lying along -X torso axis, chest slightly elevated & legs stacked >= 0.10m above floor
      rig.pelvis.position.set(0, 0.26, 0.04);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0, 0, Math.PI / 2 - 0.16));
      rotateFromBind(rig, rig.spine, 0, 0, -0.14);
      rotateFromBind(rig, rig.chest, 0, 0, -0.12);
      rotateFromBind(rig, rig.left.hip, 0, 0, 0.68 * d);
      rotateFromBind(rig, rig.right.hip, 0, 0, 0.04);
      vWTargetL.set(-0.22, 0.42, 0.18);
      vWTargetR.set(-0.62, 0.06, 0.20);
      vPoleL.set(-0.1, 0.65, -0.5);
      vPoleR.set(-0.7, 0.4, -0.5);
      vFingerL.set(0, 0.2, 0.98);
      vPalmDirL.set(0, -0.98, 0.2);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vFingerL, vPalmDirL);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vPushFwd, vPushDown);
      return;
    }
    if (a === 'hip_abduction' && spec.propMode === 'none') {
      rig.pelvis.position.set(0, 0.915, 0);
      rotateFromBind(rig, rig.left.hip, 0, 0, 0.64 * d);
      return;
    }

    poseSeatedOrRecliningBench(rig, spec.benchTiltRad || 1.15);
    for (const [side, s] of [
      [rig.left, 1],
      [rig.right, -1],
    ] as const) {
      if (a === 'leg_press') {
        rotateFromBind(rig, side.hip, -1.65 + 0.65 * d, s * 0.1, 0);
        rotateFromBind(rig, side.knee, 1.55 - 1.32 * d, 0, 0);
      } else if (a === 'leg_extension') {
        rotateFromBind(rig, side.hip, -1.42, s * 0.06, 0);
        rotateFromBind(rig, side.knee, 1.55 * (1 - d) + 0.12 * d, 0, 0);
      } else if (a === 'leg_curl') {
        rotateFromBind(rig, side.hip, -1.42, s * 0.06, 0);
        rotateFromBind(rig, side.knee, 0.25 + 1.45 * d, 0, 0);
      } else if (a === 'hip_abduction') {
        rotateFromBind(rig, side.hip, -1.42, s * (0.06 + 0.44 * d), s * 0.35 * d);
        rotateFromBind(rig, side.knee, 1.42, 0, 0);
      } else {
        // seated calf raise
        rotateFromBind(rig, side.hip, -1.42, s * 0.06, 0);
        rotateFromBind(rig, side.knee, 1.52, 0, 0);
        rotateFromBind(rig, side.ankle, -0.35 * d, 0, 0);
      }
    }
    vWTargetL.set(0.24, 0.56, 0.18);
    vWTargetR.set(-0.24, 0.56, 0.18);
    vPoleL.set(0.35, -0.35, -0.85);
    vPoleR.set(-0.35, -0.35, -0.85);
    solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
    solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
    snapActiveBarOrDumbbell(rig, spec.propMode);
    return;
  }

  // === STANDING / DONKEY CALF RAISE ===
  if (a === 'calf_raise_standing') {
    const raise = d;
    if (spec.variant === 'donkey') {
      rig.pelvis.position.set(0, 0.915 + 0.075 * raise, -0.10);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(1.05, 0, 0));
      for (const side of [rig.left, rig.right]) {
        rotateFromBind(rig, side.hip, -1.05, 0, 0);
        rotateFromBind(rig, side.ankle, 0.42 * raise, 0, 0);
      }
      vWTargetL.set(0.22, 0.84, 0.56);
      vWTargetR.set(-0.22, 0.84, 0.56);
      vPoleL.set(0.35, -0.4, -0.8);
      vPoleR.set(-0.35, -0.4, -0.8);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
      return;
    }
    rig.pelvis.position.set(0, 0.915 + 0.075 * raise, 0);
    for (const [side, s] of [
      [rig.left, 1],
      [rig.right, -1],
    ] as const) {
      rotateFromBind(rig, side.ankle, 0.42 * raise, 0, s * -0.02);
    }
    if (spec.propMode === 'barbell') {
      vWTargetL.set(0.32, 1.42 + 0.075 * raise, -0.09);
      vWTargetR.set(-0.32, 1.42 + 0.075 * raise, -0.09);
      vPoleL.set(0.45, -0.65, -0.58);
      vPoleR.set(-0.45, -0.65, -0.58);
      vFingerL.set(0, 0.94, 0.34);
      vPalmDirL.set(0, -0.34, 0.94);
      solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
      solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerL, vPalmDirL, 1.0);
    } else {
      vWTargetL.set(0.24, 0.88 + 0.075 * raise, 0.04);
      vWTargetR.set(-0.24, 0.88 + 0.075 * raise, 0.04);
      vPoleL.set(0.35, -0.25, -0.9);
      vPoleR.set(-0.35, -0.25, -0.9);
      vFingerL.set(-0.3, -0.94, 0);
      vFingerR.set(0.3, -0.94, 0);
      vPalmDirL.set(-0.95, 0.28, 0);
      vPalmDirR.set(0.95, 0.28, 0);
      solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, spec.propMode === 'none' ? 0 : 1);
      solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerR, vPalmDirR, spec.propMode === 'none' ? 0 : 1);
    }
    snapActiveBarOrDumbbell(rig, spec.propMode);
    return;
  }

  // === STANDING / SEATED OVERHEAD PRESS ===
  if (a === 'overhead_press') {
    const isSeated = spec.propMode.startsWith('bench_');
    if (isSeated) {
      poseSeatedOrRecliningBench(rig, 1.22);
    }
    const baseY = isSeated ? 1.18 : 1.44;
    const baseZ = isSeated ? 0.02 : 0.14;

    for (const [side, s, di] of [
      [rig.left, 1, dL],
      [rig.right, -1, dR],
    ] as const) {
      const hx = s * (0.28 - 0.12 * di);
      const hy = baseY + 0.42 * di;
      const hz = baseZ - 0.08 * di;
      const targ = s > 0 ? vWTargetL : vWTargetR;
      const pole = s > 0 ? vPoleL : vPoleR;
      targ.set(hx, hy, hz);
      pole.set(s * 0.55, -0.5, 0.65);
      vFingerL.set(0, 0.94, 0.34);
      vPalmDirL.set(0, -0.34, 0.94);
      solveArmIKForPalm(rig, side, targ, pole, vFingerL, vPalmDirL, 1.0);
    }
    snapActiveBarOrDumbbell(rig, spec.propMode);
    if (spec.propMode.startsWith('cable_')) snapCablesToHands(rig, false);
    return;
  }

  // === LATERAL RAISE / FRONT RAISE / REAR DELT FLY / UPRIGHT ROW / SHRUG ===
  if (
    a === 'lateral_raise' ||
    a === 'front_raise' ||
    a === 'rear_delt_fly' ||
    a === 'upright_row' ||
    a === 'shrug'
  ) {
    const isRear = a === 'rear_delt_fly';
    const isSeated = spec.propMode.startsWith('bench_') && !isRear;
    if (isSeated) {
      poseSeatedOrRecliningBench(rig, 1.16);
    } else if (isRear) {
      rig.pelvis.position.set(0, 0.87, -0.10);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.68, 0, 0));
      for (const side of [rig.left, rig.right]) {
        rotateFromBind(rig, side.hip, -0.95, 0, 0);
        rotateFromBind(rig, side.knee, 0.38, 0, 0);
      }
    }

    const shoulderY = isSeated ? 1.12 : isRear ? 1.12 : 1.38;
    const armLen = 0.48;
    for (const [side, s, di] of [
      [rig.left, 1, dL],
      [rig.right, -1, dR],
    ] as const) {
      let hx = s * 0.24;
      let hy = shoulderY - 0.44;
      let hz = 0.08;
      if (a === 'lateral_raise') {
        const th = 0.14 + 1.38 * di;
        hx = s * (0.19 + armLen * Math.sin(th));
        hy = shoulderY - armLen * Math.cos(th);
        hz = 0.08 + 0.06 * di;
      } else if (a === 'front_raise') {
        const th = 0.15 + 1.42 * di;
        hx = s * 0.20;
        hy = shoulderY - armLen * Math.cos(th);
        hz = 0.08 + armLen * Math.sin(th);
      } else if (a === 'rear_delt_fly') {
        const th = 0.15 + 1.32 * di;
        hx = s * (0.18 + 0.42 * Math.sin(th));
        hy = 1.05 - 0.38 * Math.cos(th);
        hz = 0.34 - 0.06 * di;
      } else if (a === 'upright_row') {
        hx = s * (0.14 + 0.05 * di);
        hy = 0.90 + 0.44 * di;
        hz = 0.16;
      } else {
        // shrug
        rotateFromBind(rig, side.shoulder, 0, 0, s * -0.12 * di);
        hx = s * 0.25;
        hy = 0.88 + 0.08 * di;
        hz = 0.04;
      }
      const targ = s > 0 ? vWTargetL : vWTargetR;
      const pole = s > 0 ? vPoleL : vPoleR;
      targ.set(hx, hy, hz);
      pole.set(s * 0.55, a === 'upright_row' ? 0.65 : 0.15, -0.75);
      vFingerL.set(s * -0.45, -0.88, 0.12);
      vPalmDirL.set(s * -0.88, 0.45, 0);
      solveArmIKForPalm(rig, side, targ, pole, vFingerL, vPalmDirL, 1.0);
    }
    snapActiveBarOrDumbbell(rig, spec.propMode);
    if (spec.propMode.startsWith('cable_')) snapCablesToHands(rig, false);
    return;
  }

  // === BICEP CURL / PREACHER CURL / WRIST CURL ===
  if (a === 'bicep_curl' || a === 'preacher_curl' || a === 'wrist_curl') {
    const isSeated = spec.propMode.startsWith('bench_');
    if (isSeated) {
      poseSeatedOrRecliningBench(rig, a === 'preacher_curl' ? 1.12 : 1.05);
    }
    const baseY = isSeated ? 0.94 : 1.24;
    const baseZ = isSeated ? 0.14 : 0.08;
    const isWrist = a === 'wrist_curl';

    for (const [side, s, di] of [
      [rig.left, 1, dL],
      [rig.right, -1, dR],
    ] as const) {
      const curlAng = isWrist ? 0.15 + 0.45 * di : 0.18 + 2.05 * di;
      const r = isWrist ? 0.22 : 0.24;
      const hx = s * (spec.propMode.includes('bar') || spec.propMode.includes('ez') ? 0.22 : 0.24);
      const hy = baseY - (isWrist ? 0.18 : 0.12) - r * Math.cos(curlAng);
      const hz = baseZ + (a === 'preacher_curl' ? 0.12 : 0) + r * Math.sin(curlAng);
      const targ = s > 0 ? vWTargetL : vWTargetR;
      const pole = s > 0 ? vPoleL : vPoleR;
      targ.set(hx, hy, hz);
      pole.set(s * 0.25, -0.35, -0.90);
      vFingerL.set(0, 0.15, 0.98);
      vPalmDirL.set(0, 0.98, -0.15);
      solveArmIKForPalm(
        rig,
        side,
        targ,
        pole,
        vFingerL,
        vPalmDirL,
        spec.propMode === 'none' ? 0.25 : 1.0
      );
    }
    snapActiveBarOrDumbbell(rig, spec.propMode);
    if (spec.propMode.startsWith('cable_')) snapCablesToHands(rig, false);
    return;
  }

  // === TRICEPS PUSHDOWN / OVERHEAD EXTENSION / KICKBACK ===
  if (a === 'tricep_pushdown' || a === 'tricep_overhead' || a === 'tricep_kickback') {
    if (a === 'tricep_kickback') {
      rig.pelvis.position.set(0, 0.88, -0.06);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.66, 0, 0));
      for (const side of [rig.left, rig.right]) {
        rotateFromBind(rig, side.hip, -0.92, 0, 0);
        rotateFromBind(rig, side.knee, 0.34, 0, 0);
      }
      for (const [side, s, di] of [
        [rig.left, 1, dL],
        [rig.right, -1, dR],
      ] as const) {
        const ang = 0.25 + 1.35 * di;
        const targ = s > 0 ? vWTargetL : vWTargetR;
        const pole = s > 0 ? vPoleL : vPoleR;
        targ.set(s * 0.22, 1.06 - 0.22 * Math.cos(ang), 0.14 - 0.22 * Math.sin(ang));
        pole.set(s * 0.24, 0.72, -0.65);
        vFingerL.set(-s * 0.6, -0.8, 0);
        vPalmDirL.set(-s * 0.8, 0.6, 0);
        solveArmIKForPalm(rig, side, targ, pole, vFingerL, vPalmDirL, 1.0);
      }
      snapActiveBarOrDumbbell(rig, spec.propMode);
      if (spec.propMode.startsWith('cable_')) snapCablesToHands(rig, false);
      return;
    }

    if (a === 'tricep_pushdown') {
      rig.props.cableRig.tower.position.set(0, 0, 0.45);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.14, 0, 0));
      for (const [side, s, di] of [
        [rig.left, 1, dL],
        [rig.right, -1, dR],
      ] as const) {
        const ext = 0.25 + 1.55 * di;
        const targ = s > 0 ? vWTargetL : vWTargetR;
        const pole = s > 0 ? vPoleL : vPoleR;
        targ.set(s * 0.15, 1.24 - 0.22 * Math.sin(ext), 0.22 + 0.14 * Math.cos(ext));
        pole.set(s * 0.25, -0.25, -0.92);
        vFingerL.set(0, -0.2, 0.98);
        vPalmDirL.set(0, -0.98, -0.2);
        solveArmIKForPalm(rig, side, targ, pole, vFingerL, vPalmDirL, 1.0);
      }
      snapCablesToHands(rig, true);
      return;
    }

    // Overhead tricep extension
    const isSeated = spec.propMode.startsWith('bench_');
    if (isSeated) poseSeatedOrRecliningBench(rig, 1.20);
    const headTop = isSeated ? 1.56 : 1.78;
    for (const [side, s, di] of [
      [rig.left, 1, dL],
      [rig.right, -1, dR],
    ] as const) {
      const targ = s > 0 ? vWTargetL : vWTargetR;
      const pole = s > 0 ? vPoleL : vPoleR;
      targ.set(s * 0.12, headTop - 0.18 + 0.26 * di, 0.02 + 0.08 * di);
      pole.set(s * 0.26, 0.2, 0.94);
      vFingerL.set(0, 0.85, -0.5);
      vPalmDirL.set(0, 0.5, 0.85);
      solveArmIKForPalm(rig, side, targ, pole, vFingerL, vPalmDirL, 1.0);
    }
    snapActiveBarOrDumbbell(rig, spec.propMode);
    if (spec.propMode.startsWith('cable_')) snapCablesToHands(rig, true);
    return;
  }

  // === CORE: CRUNCH / REVERSE CRUNCH / RUSSIAN TWIST / CABLE CRUNCH / SIDE BEND ===
  if (a === 'crunch' || a === 'reverse_crunch' || a === 'russian_twist' || a === 'cable_crunch' || a === 'side_bend') {
    if (a === 'side_bend') {
      const lean = Math.sin(activeTime * 2.2) * 0.28;
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0, 0, lean * 0.25));
      rotateFromBind(rig, rig.spine, 0, 0, lean);
      rotateFromBind(rig, rig.chest, 0, 0, lean * 0.9);
      vWTargetL.set(0.26, 0.92 - lean * 0.18, 0.04);
      vWTargetR.set(-0.26, 0.92 + lean * 0.18, 0.04);
      vPoleL.set(0.35, 0, -0.9);
      vPoleR.set(-0.35, 0, -0.9);
      solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vPushDown, vPushFwd, spec.propMode === 'none' ? 0 : 1);
      solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vPushDown, vPushFwd, spec.propMode === 'none' ? 0 : 1);
      snapActiveBarOrDumbbell(rig, spec.propMode);
      return;
    }

    if (a === 'cable_crunch') {
      rig.props.cableRig.tower.position.set(0, 0, 0);
      rig.props.cableRig.tower.rotation.set(0, 0, 0);
      if (spec.standing) {
        rig.pelvis.position.set(0, 0.915, 0.04);
        rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.08 + 0.14 * d, 0, 0));
        rotateFromBind(rig, rig.spine, 0.28 * d, 0, 0);
        rotateFromBind(rig, rig.chest, 0.34 * d, 0, 0);
        vWTargetL.set(0.16, 1.54 - 0.32 * d, 0.14 + 0.18 * d);
        vWTargetR.set(-0.16, 1.54 - 0.32 * d, 0.14 + 0.18 * d);
      } else if (spec.seated || spec.propMode === 'bench') {
        poseSeatedOrRecliningBench(rig, 1.15);
        rotateFromBind(rig, rig.spine, 0.26 * d, 0, 0);
        rotateFromBind(rig, rig.chest, 0.32 * d, 0, 0);
        vWTargetL.set(0.20, 1.18 - 0.26 * d, 0.24 + 0.14 * d);
        vWTargetR.set(-0.20, 1.18 - 0.26 * d, 0.24 + 0.14 * d);
      } else {
        rig.pelvis.position.set(0, 0.55, 0.06);
        rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.10 + 0.18 * d, 0, 0));
        rotateFromBind(rig, rig.spine, 0.24 * d, 0, 0);
        rotateFromBind(rig, rig.chest, 0.32 * d, 0, 0);
        for (const side of [rig.left, rig.right]) {
          rotateFromBind(rig, side.hip, -0.08, 0, 0);
          rotateFromBind(rig, side.knee, 1.48, 0, 0);
          rotateFromBind(rig, side.ankle, -0.20, 0, 0);
        }
        vWTargetL.set(0.16, 1.24 - 0.32 * d, 0.18 + 0.22 * d);
        vWTargetR.set(-0.16, 1.24 - 0.32 * d, 0.18 + 0.22 * d);
      }
      vPoleL.set(0.35, 0.1, 0.9);
      vPoleR.set(-0.35, 0.1, 0.9);
      solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vPushFwd, vPushDown, 1.0);
      solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vPushFwd, vPushDown, 1.0);
      if (spec.propMode.startsWith('cable_')) snapCablesToHands(rig, true);
      return;
    }

    if (a === 'russian_twist') {
      const tw = Math.sin(activeTime * 3.0) * 0.54;
      if (spec.standing || spec.propMode === 'cable_mid') {
        rig.props.cableRig.tower.position.set(0, 0, 0);
        rig.props.cableRig.tower.rotation.set(0, Math.PI / 2, 0);
        rig.pelvis.position.set(0, 0.915, 0);
        rotateFromBind(rig, rig.spine, 0.06, tw * 0.55, 0);
        rotateFromBind(rig, rig.chest, 0.06, tw * 0.85, 0);
        vWTargetL.set(Math.sin(tw) * 0.34 + 0.06, 1.24, 0.36);
        vWTargetR.set(Math.sin(tw) * 0.34 - 0.06, 1.24, 0.36);
        vPoleL.set(0.45, -0.3, -0.75);
        vPoleR.set(-0.45, -0.3, -0.75);
        solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vPushFwd, vPushDown, 1.0);
        solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vPushFwd, vPushDown, 1.0);
        if (spec.propMode.startsWith('cable_')) snapCablesToHands(rig, false);
        return;
      }

      // Floor Russian Twist (feet cleanly hovering above mat, ankles >= 0.20m)
      rig.pelvis.position.set(0, 0.22, 0.10);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(-0.56, 0, 0));
      rotateFromBind(rig, rig.spine, 0.12, tw * 0.5, 0);
      rotateFromBind(rig, rig.chest, 0.14, tw, 0);
      for (const side of [rig.left, rig.right]) {
        rotateFromBind(rig, side.hip, -1.28, 0, 0);
        rotateFromBind(rig, side.knee, 0.96, 0, 0);
      }
      const handX = Math.sin(tw) * 0.38;
      vWTargetL.set(handX + 0.06, 0.48, 0.38);
      vWTargetR.set(handX - 0.06, 0.48, 0.38);
      vPoleL.set(0.45, -0.4, -0.75);
      vPoleR.set(-0.45, -0.4, -0.75);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
      return;
    }

    // L-Sit On Floor: arms planted vertically beside pelvis lifting body + straight legs forward horizontally
    if (spec.variant === 'lsit') {
      const pulse = d * 0.06;
      rig.pelvis.position.set(0, 0.27 + pulse, -0.02);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.06, 0, 0));
      rotateFromBind(rig, rig.spine, 0.08 + 0.08 * d, 0, 0);
      rotateFromBind(rig, rig.chest, 0.08 + 0.06 * d, 0, 0);
      rotateFromBind(rig, rig.neck, -0.10, 0, 0);
      for (const [side, s] of [
        [rig.left, 1],
        [rig.right, -1],
      ] as const) {
        rotateFromBind(rig, side.hip, -1.62 + 0.22 * d, s * 0.05, 0);
        rotateFromBind(rig, side.knee, 0.05, 0, 0);
      }
      vWTargetL.set(0.27, 0.04, 0.08);
      vWTargetR.set(-0.27, 0.04, 0.08);
      vPoleL.set(0.35, -0.2, -0.9);
      vPoleR.set(-0.35, -0.2, -0.9);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vPushFwd, vPushDown);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vPushFwd, vPushDown);
      return;
    }

    // V-Sit On Floor: balanced on glutes with torso reclined back and straight legs raised up in a V
    if (spec.variant === 'vsit') {
      const fold = d;
      rig.pelvis.position.set(0, 0.16, 0.02);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(-0.62 + 0.14 * fold, 0, 0));
      rotateFromBind(rig, rig.spine, 0.14 + 0.10 * fold, 0, 0);
      rotateFromBind(rig, rig.chest, 0.14 + 0.10 * fold, 0, 0);
      rotateFromBind(rig, rig.neck, 0.18, 0, 0);
      for (const [side, s] of [
        [rig.left, 1],
        [rig.right, -1],
      ] as const) {
        rotateFromBind(rig, side.hip, -1.12 - 0.24 * fold, s * 0.06, 0);
        rotateFromBind(rig, side.knee, 0.08, 0, 0);
      }
      vWTargetL.set(0.24, 0.56 + 0.08 * fold, 0.42);
      vWTargetR.set(-0.24, 0.56 + 0.08 * fold, 0.42);
      vPoleL.set(0.42, -0.55, -0.70);
      vPoleR.set(-0.42, -0.55, -0.70);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
      return;
    }

    // Jackknife Sit-Up: simultaneous straight-leg lift + segmental upper-torso fold reaching toward shins
    if (spec.variant === 'jackknife') {
      const fold = d;
      rig.pelvis.position.set(0, 0.14, 0.08);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(-Math.PI / 2 + 0.16 * fold, 0, 0));
      rotateFromBind(rig, rig.spine, 0.34 * fold, 0, 0);
      rotateFromBind(rig, rig.chest, 0.38 * fold, 0, 0);
      rotateFromBind(rig, rig.neck, 0.22 * fold, 0, 0);
      for (const [side, s] of [
        [rig.left, 1],
        [rig.right, -1],
      ] as const) {
        rotateFromBind(rig, side.hip, -0.14 - 1.15 * fold, s * 0.06, 0);
        rotateFromBind(rig, side.knee, 0.06, 0, 0);
      }
      vWTargetL.set(0.22, 0.18 + 0.48 * fold, -0.34 + 0.68 * fold);
      vWTargetR.set(-0.22, 0.18 + 0.48 * fold, -0.34 + 0.68 * fold);
      vPoleL.set(0.45, 0.45, 0.25);
      vPoleR.set(-0.45, 0.45, 0.25);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
      return;
    }

    // Dead Bug: supine anchored pelvis, tabletop knees, alternating opposite arm-leg extension cleanly above floor
    if (spec.variant === 'dead_bug') {
      const cyc = Math.sin(activeTime * 2.4);
      const extL = smoothstep(0.1, 0.85, cyc);
      const extR = smoothstep(0.1, 0.85, -cyc);
      rig.pelvis.position.set(0, 0.14, 0.08);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(-Math.PI / 2, 0, 0));
      rotateFromBind(rig, rig.spine, 0.04, 0, 0);
      rotateFromBind(rig, rig.chest, 0.06, 0, 0);
      rotateFromBind(rig, rig.left.hip, -1.52 + 1.24 * extL, 0.06, 0);
      rotateFromBind(rig, rig.left.knee, 1.52 - 1.38 * extL, 0, 0);
      rotateFromBind(rig, rig.right.hip, -1.52 + 1.24 * extR, -0.06, 0);
      rotateFromBind(rig, rig.right.knee, 1.52 - 1.38 * extR, 0, 0);

      vWTargetL.set(0.22, 0.56 - 0.30 * extR, -0.22 - 0.36 * extR);
      vWTargetR.set(-0.22, 0.56 - 0.30 * extL, -0.22 - 0.36 * extL);
      vPoleL.set(0.45, -0.3, 0.8);
      vPoleR.set(-0.45, -0.3, 0.8);
      vFingerL.set(0, 0.45, -0.88);
      vPalmDirL.set(0, 0.88, 0.45);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vFingerL, vPalmDirL);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vFingerL, vPalmDirL);
      return;
    }

    // Supine Floor & Decline-Bench Crunch / Air Bike / Reverse Crunch / Heel Touch
    const curl = d;
    if (spec.propMode === 'bench') {
      poseSeatedOrRecliningBench(rig, spec.benchTiltRad || -0.26, 1.55, 0.10);
      rotateFromBind(rig, rig.spine, 0.28 * curl, 0, 0);
      rotateFromBind(rig, rig.chest, 0.34 * curl, 0, 0);
      rotateFromBind(rig, rig.neck, 0.16 * curl, 0, 0);
    } else {
      rig.pelvis.position.set(0, 0.14, 0.12);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(-Math.PI / 2, 0, 0));

      if (a === 'reverse_crunch') {
        rotateFromBind(rig, rig.spine, 0.18 * curl, 0, 0);
        rotateFromBind(rig, rig.chest, 0.14 * curl, 0, 0);
        for (const [side, s] of [
          [rig.left, 1],
          [rig.right, -1],
        ] as const) {
          rotateFromBind(rig, side.hip, -0.58 - 1.18 * curl, s * 0.05, 0);
          rotateFromBind(rig, side.knee, 1.38, 0, 0);
        }
        vWTargetL.set(0.26, 0.045, 0.12);
        vWTargetR.set(-0.26, 0.045, 0.12);
        vPoleL.set(0.45, 0.3, -0.8);
        vPoleR.set(-0.45, 0.3, -0.8);
        solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vPushFwd, vPushDown);
        solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vPushFwd, vPushDown);
        return;
      }

      if (spec.variant === 'bicycle') {
        const cyc = Math.sin(activeTime * 3.6);
        rotateFromBind(rig, rig.spine, 0.24, cyc * 0.28, 0);
        rotateFromBind(rig, rig.chest, 0.28, cyc * 0.42, 0);
        rotateFromBind(rig, rig.neck, 0.18, 0, 0);
        rotateFromBind(rig, rig.left.hip, -0.96 - 0.44 * cyc, 0.06, 0);
        rotateFromBind(rig, rig.left.knee, 1.05 + 0.65 * Math.max(0, cyc), 0, 0);
        rotateFromBind(rig, rig.right.hip, -0.96 + 0.44 * cyc, -0.06, 0);
        rotateFromBind(rig, rig.right.knee, 1.05 + 0.65 * Math.max(0, -cyc), 0, 0);
      } else {
        const sideSway = spec.variant === 'heel_touch' ? Math.sin(activeTime * 3.0) * 0.36 : 0;
        rotateFromBind(rig, rig.spine, 0.34 * curl, 0, sideSway * 0.5);
        rotateFromBind(rig, rig.chest, 0.40 * curl, 0, sideSway);
        rotateFromBind(rig, rig.neck, 0.18 * curl, 0, 0);
        for (const [side, s] of [
          [rig.left, 1],
          [rig.right, -1],
        ] as const) {
          rotateFromBind(rig, side.hip, -1.04, s * 0.09, 0);
          rotateFromBind(rig, side.knee, 1.86, 0, 0);
        }
      }
    }

    // Track skull/temples dynamically in world space with fingers pointing upward (above floor!)
    rig.head.updateMatrixWorld(true);
    rig.head.getWorldPosition(vHeadWorld);
    if (spec.variant === 'heel_touch') {
      vWTargetL.set(0.28, 0.18, 0.28);
      vWTargetR.set(-0.28, 0.18, 0.28);
      vFingerL.set(0, 0.2, 0.98);
      vPalmDirL.set(-0.98, 0.2, 0);
    } else {
      vWTargetL.set(vHeadWorld.x + 0.19, Math.max(0.24, vHeadWorld.y + 0.07), vHeadWorld.z - 0.02);
      vWTargetR.set(vHeadWorld.x - 0.19, Math.max(0.24, vHeadWorld.y + 0.07), vHeadWorld.z - 0.02);
      vFingerL.set(0, 0.85, -0.52);
      vPalmDirL.set(0, -0.52, -0.85);
    }
    vPoleL.set(0.55, 0.45, 0.15);
    vPoleR.set(-0.55, 0.45, 0.15);
    solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vFingerL, vPalmDirL);
    solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vFingerL, vPalmDirL);
    return;
  }

  // === PLANK / SIDE PLANK / REVERSE PLANK / SHOULDER TAP / MOUNTAIN CLIMBER / BEAR CRAWL / BACK EXTENSION ===
  if (a === 'plank' || a === 'side_plank' || a === 'mountain_climber' || a === 'bear_crawl' || a === 'back_extension') {
    if (a === 'back_extension') {
      if (spec.seated || spec.propMode === 'bench') {
        poseSeatedOrRecliningBench(rig, 1.12);
        rotateFromBind(rig, rig.spine, 0.28 * (1 - d) - 0.18 * d, 0, 0);
        rotateFromBind(rig, rig.chest, 0.22 * (1 - d) - 0.14 * d, 0, 0);
        vWTargetL.set(0.24, 0.92, 0.12);
        vWTargetR.set(-0.24, 0.92, 0.12);
        vPoleL.set(0.4, -0.4, -0.8);
        vPoleR.set(-0.4, -0.4, -0.8);
        solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
        solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
        return;
      }
      if (spec.variant === 'sphinx' || spec.variant === 'updog') {
        const up = spec.variant === 'updog' ? 0.22 + 0.12 * d : 0.14 + 0.06 * d;
        rig.pelvis.position.set(0, 0.14 + (spec.variant === 'updog' ? 0.05 * d : 0), 0.04);
        rig.pelvis.quaternion.setFromEuler(eulerTmp.set(Math.PI / 2 - 0.06, 0, 0));
        rotateFromBind(rig, rig.spine, -up * 1.4, 0, 0);
        rotateFromBind(rig, rig.chest, -up * 1.6, 0, 0);
        rotateFromBind(rig, rig.neck, -0.18, 0, 0);
        vWTargetL.set(0.24, 0.04, 0.42);
        vWTargetR.set(-0.24, 0.04, 0.42);
        vPoleL.set(0.45, 0.5, -0.6);
        vPoleR.set(-0.45, 0.5, -0.6);
        solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vPushFwd, vPushDown);
        solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vPushFwd, vPushDown);
        return;
      }
      rig.pelvis.position.set(0, 0.18, 0.08);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(Math.PI / 2 - 0.04, 0, 0));
      rotateFromBind(rig, rig.spine, -0.28 * d, 0, 0);
      rotateFromBind(rig, rig.chest, -0.34 * d, 0, 0);
      vWTargetL.set(0.30, 0.28 + 0.18 * d, 0.42);
      vWTargetR.set(-0.30, 0.28 + 0.18 * d, 0.42);
      vPoleL.set(0.55, 0.4, -0.5);
      vPoleR.set(-0.55, 0.4, -0.5);
      vFingerL.set(0, 0.3, 0.95);
      vPalmDirL.set(0, -0.95, 0.3);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vFingerL, vPalmDirL);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vFingerL, vPalmDirL);
      return;
    }

    // Reverse plank with alternating straight leg lift (supine bridge facing upward, heels >= 0.08m)
    if (a === 'plank' && spec.variant === 'reverse') {
      const alt = Math.sin(activeTime * 2.6);
      rig.pelvis.position.set(0, 0.34, 0.04);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(-Math.PI / 2 + 0.28, 0, 0));
      rotateFromBind(rig, rig.neck, 0.24, 0, 0);
      rotateFromBind(rig, rig.left.hip, -0.62 * Math.max(0, alt), 0.06, 0);
      rotateFromBind(rig, rig.right.hip, -0.62 * Math.max(0, -alt), -0.06, 0);
      vWTargetL.set(0.24, 0.035, -0.26);
      vWTargetR.set(-0.24, 0.035, -0.26);
      vPoleL.set(0.32, 0.2, -0.9);
      vPoleR.set(-0.32, 0.2, -0.9);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
      return;
    }

    // Side plank with dynamic oblique hip dip, top-leg lift & overhead reach
    if (a === 'side_plank') {
      const wave = Math.sin(activeTime * 2.6) * 0.5 + 0.5;
      const dip = 0.14 * wave;
      rig.pelvis.position.set(0, 0.44 - dip, -0.02);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(Math.PI / 2 - 0.24, 0, 1.18 + dip * 1.1));
      rotateFromBind(rig, rig.neck, -0.22, 0, 0);
      rotateFromBind(rig, rig.spine, 0, 0, -dip * 1.1);
      rotateFromBind(rig, rig.right.hip, 0, 0, -0.32 * (1 - wave));
      vWTargetL.set(0.20, 0.035, 0.42);
      vWTargetR.set(-0.08 + 0.14 * wave, 0.96 - dip * 0.8, 0.34);
      vPoleL.set(0.55, 0.3, -0.78);
      vPoleR.set(-0.45, 0.3, -0.78);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vPushFwd, vPushDown);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
      return;
    }

    const climb = a === 'mountain_climber' || a === 'bear_crawl' ? Math.sin(activeTime * 4.5) : 0;
    const isTap = a === 'plank' && spec.variant === 'tap';
    const isTwist = a === 'plank' && spec.variant === 'twist';
    const tapWave = Math.sin(activeTime * 2.8);
    const lTapLift = isTap ? smoothstep(0.1, 0.85, tapWave) : 0;
    const rTapLift = isTap ? smoothstep(0.1, 0.85, -tapWave) : 0;
    const hipTwistRoll = isTwist ? Math.sin(activeTime * 2.8) * 0.46 : !climb && !isTap ? Math.sin(activeTime * 2.2) * 0.14 : 0;

    const pitch = 0.28;
    rig.pelvis.position.set(0, 0.38, -0.02);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(Math.PI / 2 - pitch, 0, hipTwistRoll));
    rotateFromBind(rig, rig.neck, -0.28, 0, 0);
    rotateFromBind(rig, rig.spine, 0, -hipTwistRoll * 0.45, -hipTwistRoll * 0.35);
    rotateFromBind(rig, rig.left.hip, -0.52 * Math.max(0, climb), 0, 0);
    rotateFromBind(rig, rig.left.knee, 0.82 * Math.max(0, climb), 0, 0);
    rotateFromBind(rig, rig.right.hip, -0.52 * Math.max(0, -climb), 0, 0);
    rotateFromBind(rig, rig.right.knee, 0.82 * Math.max(0, -climb), 0, 0);

    // Resolve actual moving deltoid world positions BEFORE solving tap arm IK so hand never clips chest
    rig.chest.updateMatrixWorld(true);
    rig.left.shoulder.getWorldPosition(vShLWorld);
    rig.right.shoulder.getWorldPosition(vShRWorld);

    vWTargetL.set(0.25, 0.035, 0.44);
    vWTargetR.set(-0.25, 0.035, 0.44);
    if (lTapLift > 0.01) {
      vWTargetL.lerp(
        vDir1.set(vShRWorld.x - 0.05, vShRWorld.y + 0.05, vShRWorld.z + 0.10),
        lTapLift
      );
    }
    if (rTapLift > 0.01) {
      vWTargetR.lerp(
        vDir2.set(vShLWorld.x + 0.05, vShLWorld.y + 0.05, vShLWorld.z + 0.10),
        rTapLift
      );
    }
    vPoleL.set(0.55, 0.3, -0.78);
    vPoleR.set(-0.55, 0.3, -0.78);
    solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vPushFwd, vPushDown);
    solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vPushFwd, vPushDown);
    return;
  }

  // === CARDIO & NECK MOBILITY ===
  if (a === 'neck_stretch') {
    const tilt = Math.sin(activeTime * 1.8) * 0.34;
    rotateFromBind(rig, rig.neck, 0, 0, tilt);
    rotateFromBind(rig, rig.head, 0, 0, tilt * 0.65);
    vWTargetL.set(0.32, 0.94, 0.04);
    vWTargetR.set(-0.32, 0.94, 0.04);
    vPoleL.set(0.35, 0, -0.92);
    vPoleR.set(-0.35, 0, -0.92);
    solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
    solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
    return;
  }

  // Cardio athletic locomotion: jumping jack, burpee, skater hop, treadmill/elliptical stride
  const stride = Math.sin(activeTime * 4.2);
  if (a === 'burpee') {
    if (d > 0.45) {
      const plankDepth = smoothstep(0.45, 0.85, d);
      rig.pelvis.position.set(0, 0.90 - 0.54 * plankDepth, 0);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set((Math.PI / 2 - 0.28) * plankDepth, 0, 0));
      vWTargetL.set(0.26, 0.04 + 0.90 * (1 - plankDepth), 0.44 * plankDepth);
      vWTargetR.set(-0.26, 0.04 + 0.90 * (1 - plankDepth), 0.44 * plankDepth);
    } else {
      const jumpUp = smoothstep(0.0, 0.40, d);
      rig.pelvis.position.set(0, 0.915 + 0.16 * jumpUp, 0);
      vWTargetL.set(0.22, 1.38 + 0.42 * jumpUp, 0.08);
      vWTargetR.set(-0.22, 1.38 + 0.42 * jumpUp, 0.08);
    }
    vPoleL.set(0.45, -0.25, -0.82);
    vPoleR.set(-0.45, -0.25, -0.82);
    solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
    solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
    snapActiveBarOrDumbbell(rig, spec.propMode);
    return;
  }

  const jumpPhase = a === 'jumping_jack' ? Math.max(0, stride) : 0;
  rig.pelvis.position.set(a === 'skater_hop' ? stride * 0.18 : 0, 0.915 + 0.08 * Math.abs(stride), 0);
  if (a === 'jumping_jack') {
    rotateFromBind(rig, rig.left.hip, 0, 0, 0.34 * jumpPhase);
    rotateFromBind(rig, rig.right.hip, 0, 0, -0.34 * jumpPhase);
    vWTargetL.set(0.28 + 0.18 * jumpPhase, 1.05 + 0.68 * jumpPhase, 0.06);
    vWTargetR.set(-(0.28 + 0.18 * jumpPhase), 1.05 + 0.68 * jumpPhase, 0.06);
  } else {
    rotateFromBind(rig, rig.left.hip, -0.58 * stride, 0, 0);
    rotateFromBind(rig, rig.left.knee, 0.72 * Math.max(0, stride), 0, 0);
    rotateFromBind(rig, rig.right.hip, 0.58 * stride, 0, 0);
    rotateFromBind(rig, rig.right.knee, 0.72 * Math.max(0, -stride), 0, 0);
    vWTargetL.set(0.24, 1.10, 0.12 - 0.18 * stride);
    vWTargetR.set(-0.24, 1.10, 0.12 + 0.18 * stride);
  }
  vPoleL.set(0.35, -0.15, -0.90);
  vPoleR.set(-0.35, -0.15, -0.90);
  solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
  solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
}
