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
const vKneeLWorld = new THREE.Vector3();
const vKneeRWorld = new THREE.Vector3();
const vFootUpWorld = new THREE.Vector3(0, 1, 0);
const vToeFwdWorld = new THREE.Vector3(0, 0, 1);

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
  rig.props.clockMarkers.visible = false;
  rig.props.bench.visible = false;
  rig.props.benchBackrestPivot.rotation.set(0, 0, 0);
  rig.props.benchRearPost.scale.set(1, 1, 1);
  rig.props.benchRearPost.position.set(0, 0.21, -0.58);
  rig.props.benchDeclineRoller.visible = false;
  rig.props.barbell.visible = false;
  rig.props.ezBar.visible = false;
  rig.props.dumbbellL.visible = false;
  rig.props.dumbbellR.visible = false;
  rig.props.pullupBar.visible = false;
  rig.props.dipBars.visible = false;
  rig.props.rowPole.visible = false;
  rig.props.cableRig.root.visible = false;
  rig.props.cableRig.tower.position.set(0, 0, 0);
  rig.props.cableRig.tower.rotation.set(0, 0, 0);
  rig.props.cableRig.handleL.visible = false;
  rig.props.cableRig.handleR.visible = false;
  rig.props.cableRig.cableLineL.visible = false;
  rig.props.cableRig.cableLineR.visible = false;
  rig.props.smithMachine.root.visible = false;
  rig.props.smithMachine.root.position.set(0, 0, 0);
  rig.props.smithMachine.barCarriage.position.set(0, 1.05, -0.26);
  rig.props.leverChestMachine.root.visible = false;
  rig.props.leverChestMachine.backrestPivot.rotation.set(0, 0, 0);
  rig.props.leverChestMachine.armPivot.rotation.set(0, 0, 0);
  rig.props.pecDeckMachine.root.visible = false;
  rig.props.pecDeckMachine.armL.rotation.set(0, 0, 0);
  rig.props.pecDeckMachine.armR.rotation.set(0, 0, 0);
}

function configurePropsForMode(rig: AnatomicalRig, propMode: PropMode, benchTiltRad: number): void {
  hideAllExerciseProps(rig);
  if (propMode.startsWith('bench') || propMode === 'smith_bench') {
    rig.props.bench.visible = true;
    // +benchTiltRad tilts backrest (-Z) upward for incline (>0) and downward for decline (<0)
    rig.props.benchBackrestPivot.rotation.set(benchTiltRad, 0, 0);
    if (benchTiltRad < -0.05) {
      rig.props.benchDeclineRoller.visible = true;
      rig.props.benchRearPost.scale.set(1, 0.52, 1);
      rig.props.benchRearPost.position.set(0, 0.105, -0.58);
    }
  }
  if (propMode === 'barbell' || propMode === 'bench_barbell') {
    rig.props.barbell.visible = true;
  } else if (propMode === 'ez_bar' || propMode === 'bench_ez_bar') {
    rig.props.ezBar.visible = true;
  } else if (propMode === 'dumbbells' || propMode === 'bench_dumbbells') {
    rig.props.dumbbellL.visible = true;
    rig.props.dumbbellR.visible = true;
  } else if (propMode === 'bench_dumbbell_single') {
    rig.props.dumbbellL.visible = true;
  } else if (propMode === 'smith_bench') {
    rig.props.smithMachine.root.visible = true;
  } else if (propMode === 'lever_chest') {
    rig.props.leverChestMachine.root.visible = true;
    rig.props.leverChestMachine.backrestPivot.rotation.set(benchTiltRad, 0, 0);
  } else if (propMode === 'lever_fly') {
    rig.props.pecDeckMachine.root.visible = true;
  } else if (propMode === 'pullup_bar') {
    rig.props.pullupBar.visible = true;
  } else if (propMode === 'dip_bars') {
    rig.props.dipBars.visible = true;
  } else if (propMode === 'row_pole') {
    rig.props.rowPole.visible = true;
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

/**
 * Analytic 3D 2-bone leg IK aligned to MakeHuman/Ecorche bone axes
 * (local -Y down segment, +Z kneecap / toe-forward axis).
 */
function solveLegIK(
  hip: THREE.Bone,
  knee: THREE.Bone,
  ankle: THREE.Bone,
  targetAnkleWorld: THREE.Vector3,
  poleDirWorld: THREE.Vector3,
  footUpWorld?: THREE.Vector3,
  toeDirWorld?: THREE.Vector3
): void {
  hip.parent?.updateMatrixWorld(true);
  hip.getWorldPosition(vS);
  vW.copy(targetAnkleWorld);

  const dist = clamp(vS.distanceTo(vW), 0.18, THIGH_LEN + SHIN_LEN - 0.008);
  vD.copy(vW).sub(vS).normalize();

  vPerp.copy(poleDirWorld).sub(vD.clone().multiplyScalar(poleDirWorld.dot(vD)));
  if (vPerp.lengthSq() < 1e-5) {
    vPerp.set(0, 1, 0);
  } else {
    vPerp.normalize();
  }

  const cosA = clamp(
    (THIGH_LEN * THIGH_LEN + dist * dist - SHIN_LEN * SHIN_LEN) / (2 * THIGH_LEN * dist),
    -1,
    1
  );
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

  vE.copy(vS)
    .addScaledVector(vD, THIGH_LEN * cosA)
    .addScaledVector(vPerp, THIGH_LEN * sinA);

  vDir1.copy(vE).sub(vS).normalize();
  vDir2.copy(vW).sub(vE).normalize();

  vY.copy(vDir1).negate();
  vZ.copy(vPerp);
  vX.crossVectors(vY, vZ).normalize();
  vZ.crossVectors(vX, vY).normalize();
  mW.makeBasis(vX, vY, vZ);

  hip.parent!.getWorldQuaternion(qParentWorld);
  qTargetWorld.setFromRotationMatrix(mW);
  hip.quaternion.copy(qParentWorld).invert().multiply(qTargetWorld);

  const flex = Math.acos(clamp(vDir1.dot(vDir2), -1, 1));
  knee.quaternion.setFromEuler(eulerTmp.set(flex, 0, 0));

  if (footUpWorld && toeDirWorld && ankle.parent) {
    knee.updateMatrixWorld(true);
    vY.copy(footUpWorld).normalize();
    vZ.copy(toeDirWorld).normalize();
    vX.crossVectors(vY, vZ).normalize();
    vZ.crossVectors(vX, vY).normalize();
    mW.makeBasis(vX, vY, vZ);
    ankle.parent.getWorldQuaternion(qParentWorld);
    qTargetWorld.setFromRotationMatrix(mW);
    ankle.quaternion.copy(qParentWorld).invert().multiply(qTargetWorld);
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
  } else if (propMode === 'bench_dumbbell_single') {
    // Single vertical dumbbell held by top hex plate between cupped palms
    vPalmMid.addVectors(vPalmPosL, vPalmPosR).multiplyScalar(0.5);
    rig.left.shoulder.getWorldPosition(vShLWorld);
    rig.right.shoulder.getWorldPosition(vShRWorld);
    vBarAxis.addVectors(vShLWorld, vShRWorld).multiplyScalar(0.5);
    vDir1.subVectors(vPalmMid, vBarAxis);
    if (vDir1.lengthSq() > 1e-6) {
      vDir1.normalize();
    } else {
      vDir1.set(0, 1, 0);
    }
    rig.props.dumbbellL.position.copy(vPalmMid).addScaledVector(vDir1, -0.055);
    rig.props.dumbbellL.quaternion.setFromUnitVectors(vUnitX, vDir1);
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

function snapCableToAnkle(rig: AnatomicalRig, ankle: THREE.Bone): void {
  const cr = rig.props.cableRig;
  ankle.updateMatrixWorld(true);
  ankle.getWorldPosition(vPalmPosL);
  vPalmPosL.y -= 0.015;
  ankle.getWorldQuaternion(qTmp);
  cr.handleL.visible = true;
  cr.cableLineL.visible = true;
  cr.handleL.position.copy(vPalmPosL);
  cr.handleL.quaternion.copy(qTmp);
  cr.handleR.visible = false;
  cr.cableLineR.visible = false;
  updateCableLine(cr.cableLineL, cr.pulleyLowL, vPalmPosL);
}

function poseSeatedOrRecliningBench(
  rig: AnatomicalRig,
  tiltRad: number,
  kneeAngle = 1.48,
  hipFlex = 0.14,
  barbellBenchArch = false
): void {
  // Interpolate smoothly from decline (<0) -> supine flat (0) -> upright seated (1.18)
  const uprightFrac = clamp(tiltRad / 1.15, -0.25, 1.0);
  const archOffsetZ = barbellBenchArch ? -0.10 : 0;
  const pelZ = 0.16 - 0.14 * Math.max(0, uprightFrac) + archOffsetZ;
  const pelY =
    tiltRad < -0.05
      ? 0.595
      : 0.57 + 0.025 * Math.max(0, uprightFrac);
  rig.pelvis.position.set(0, pelY, pelZ);
  rig.pelvis.quaternion.setFromEuler(eulerTmp.set(-Math.PI / 2 + tiltRad, 0, 0));

  const neckFwd = tiltRad > 0.7 ? 0.04 : 0.16;
  // Barbell bench adds subtle athletic lumbar arch while keeping upper back & glutes planted on pad
  rotateFromBind(rig, rig.spine, barbellBenchArch ? 0.11 : -0.04, 0, 0);
  rotateFromBind(rig, rig.chest, barbellBenchArch ? -0.09 : -0.03, 0, 0);
  rotateFromBind(rig, rig.neck, neckFwd, 0, 0);

  // Align femur + shin so feet plant wide and solidly on floor around front of bench (or hooked on decline roller)
  const thighPitch =
    tiltRad < -0.05
      ? -(tiltRad * 0.65 + 0.10)
      : -(tiltRad * 0.92 + hipFlex);
  const effectiveKnee = tiltRad < -0.05 ? 1.56 : kneeAngle;
  const hipSpread = barbellBenchArch ? 0.25 : 0.16;
  const hipYaw = barbellBenchArch ? -0.22 : -0.14;
  for (const [side, s] of [
    [rig.left, 1],
    [rig.right, -1],
  ] as const) {
    rotateFromBind(rig, side.hip, thighPitch, s * hipYaw, s * hipSpread);
    rotateFromBind(rig, side.knee, effectiveKnee, 0, 0);
    rotateFromBind(rig, side.ankle, -0.05, 0, s * -0.06);
  }
  // Anchor both feet firmly atop floor mat for flat, incline, and seated bench postures (decline hooks onto roller)
  if (tiltRad >= -0.05) {
    const footZ = tiltRad < 0.35 ? 0.58 : pelZ + 0.36;
    const footX = barbellBenchArch ? 0.21 : 0.18;
    vWTargetL.set(footX, 0.082, footZ);
    vWTargetR.set(-footX, 0.082, footZ);
    vPoleL.set(footX, 0.45, 0.92);
    vPoleR.set(-footX, 0.45, 0.92);
    vFingerL.set(0, 1, 0);
    vPalmDirL.set(0, 0, 1);
    solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL, vFingerL, vPalmDirL);
    solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR, vFingerL, vPalmDirL);
  }
}

/** Anchors plank ankles strictly to fixed floor coordinates; lowers pelvis only above ankle pivot height so toes never sink below mat. */
function anchorPlankToMat(
  rig: AnatomicalRig,
  ankleAnchor: [number, number, number],
  maxArmReach = 0.498,
  pinHandL?: THREE.Vector3,
  pinHandR?: THREE.Vector3
): void {
  rig.pelvis.updateMatrixWorld(true);
  rig.left.ankle.getWorldPosition(vDir1);
  rig.right.ankle.getWorldPosition(vDir2);
  vPalmMid.addVectors(vDir1, vDir2).multiplyScalar(0.5);
  rig.pelvis.position.x += ankleAnchor[0] - vPalmMid.x;
  rig.pelvis.position.y += ankleAnchor[1] - vPalmMid.y;
  rig.pelvis.position.z += ankleAnchor[2] - vPalmMid.z;

  if (pinHandL && pinHandR) {
    rig.pelvis.updateMatrixWorld(true);
    rig.left.shoulder.getWorldPosition(vShLWorld);
    rig.right.shoulder.getWorldPosition(vShRWorld);
    const overL = vShLWorld.distanceTo(pinHandL) - maxArmReach;
    const overR = vShRWorld.distanceTo(pinHandR) - maxArmReach;
    const over = Math.max(overL, overR);
    if (over > 0) {
      // Pivot torso downward around ankleAnchor (world X) instead of translating toes through the mat!
      const dTheta = Math.min(0.22, (over + 0.006) / 1.05);
      const ry = rig.pelvis.position.y - ankleAnchor[1];
      const rz = rig.pelvis.position.z - ankleAnchor[2];
      const c = Math.cos(dTheta);
      const s = Math.sin(dTheta);
      rig.pelvis.position.y = ankleAnchor[1] + ry * c - rz * s;
      rig.pelvis.position.z = ankleAnchor[2] + ry * s + rz * c;
      rig.pelvis.quaternion.premultiply(qTargetWorld.setFromAxisAngle(vUnitX, dTheta));
      rig.pelvis.updateMatrixWorld(true);
      rig.left.ankle.getWorldPosition(vDir1);
      rig.right.ankle.getWorldPosition(vDir2);
      vPalmMid.addVectors(vDir1, vDir2).multiplyScalar(0.5);
      rig.pelvis.position.x += ankleAnchor[0] - vPalmMid.x;
      rig.pelvis.position.y += ankleAnchor[1] - vPalmMid.y;
      rig.pelvis.position.z += ankleAnchor[2] - vPalmMid.z;
    }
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
  rig.pelvis.updateMatrixWorld(true);
  rig.left.ankle.getWorldPosition(vDir1);
  rig.right.ankle.getWorldPosition(vDir2);
  rig.pelvis.position.y += 0.091 - Math.min(vDir1.y, vDir2.y);
  return rig.pelvis.position.y;
}

export function getExerciseKeyFrameTime(key: ExerciseAnimationKey): number {
  const spec = resolveExerciseMotionSpec(key, key);
  const a = spec.archetype;
  if ((a === 'pushup' || a === 'plank') && (spec.variant === 'tap' || spec.variant === 'twist')) {
    return Math.PI / (2 * 2.8); // Peak tap / hip-twist frame (~0.561s)
  }
  if (a === 'plank' && spec.variant === 'reverse') {
    return Math.PI / (2 * 2.6); // Peak single-leg raise
  }
  if (a === 'side_plank') {
    return Math.PI / 2.8; // Peak hip dip / top-leg abduction
  }
  if (a === 'mountain_climber' || a === 'bear_crawl' || a === 'skater_hop' || a === 'treadmill_walk' || a === 'elliptical') {
    return Math.PI / (2 * 4.2); // Peak knee drive / stride
  }
  if (a === 'neck_stretch') {
    return Math.PI / (2 * 2.4); // Peak lateral tilt + hand cradle
  }
  if (a === 'side_bend') {
    return Math.PI / (2 * 2.2); // Peak lateral flexion
  }
  if (a === 'russian_twist' || (a === 'crunch' && (spec.variant === 'oblique' || spec.variant === 'heel_touch'))) {
    return Math.PI / (2 * 3.0); // Peak oblique twist / heel touch
  }
  if (a === 'crunch' && spec.variant === 'bicycle') {
    return Math.PI / (2 * 3.6); // Peak bicycle rotation
  }
  if (a === 'crunch' && spec.variant === 'dead_bug') {
    return Math.PI / (2 * 2.4); // Peak opposite arm/leg extension
  }
  if (a === 'burpee') {
    return spec.tempoSec * 0.20; // Iconic jump-up overhead reach (d ~ 0.34 <= 0.45, crisp mid-jump pose)
  }
  if (a === 'cat_cow') {
    return (3 * Math.PI) / (2 * 2.0);
  }
  if (a === 'athletic_drill') {
    if (spec.variant === 'lateral_shuffle') return Math.PI / (2 * 3.8);
    if (spec.variant === 'butt_kicks') return Math.PI / (2 * 5.2);
    return Math.PI / (2 * 4.4); // Peak A-skip knee drive
  }
  if (
    a === 'seated_meditation' ||
    a === 'vajrasana' ||
    a === 'legs_up_wall' ||
    a === 'warrior_pose' ||
    a === 'tree_pose' ||
    a === 'downward_dog' ||
    a === 'childs_pose'
  ) {
    return spec.tempoSec * 0.45;
  }
  if (spec.alternating) {
    return spec.tempoSec * 1.15 * 0.49; // Peak left-side contraction while right rests
  }
  return spec.tempoSec * 0.49; // Exact peak contraction / depth (d = 1)
}

/** Places the rig symmetrically cross-legged on the studio mat with zero ankle/shin clipping. */
function poseSeatedCrossLegged(rig: AnatomicalRig, isLotus: boolean, breath = 0.5): void {
  rig.pelvis.position.set(0, isLotus ? 0.165 : 0.155, -0.04);
  rig.pelvis.quaternion.setFromEuler(eulerTmp.set(-0.04, 0, 0));
  rotateFromBind(rig, rig.spine, -0.04 * breath, 0, 0);
  rotateFromBind(rig, rig.chest, -0.06 * breath, 0, 0);
  rotateFromBind(rig, rig.neck, 0.03, 0, 0);

  if (isLotus) {
    vWTargetL.set(-0.15, 0.185, 0.17);
    vWTargetR.set(0.15, 0.212, 0.19);
    vPoleL.set(0.88, -0.04, 0.46);
    vPoleR.set(-0.88, -0.04, 0.46);
  } else {
    vWTargetL.set(-0.11, 0.098, 0.24);
    vWTargetR.set(0.11, 0.122, 0.30);
    vPoleL.set(0.82, 0.04, 0.57);
    vPoleR.set(-0.82, 0.04, 0.57);
  }
  solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL);
  solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR);
  rotateFromBind(rig, rig.left.ankle, -0.55, 0, -0.25);
  rotateFromBind(rig, rig.right.ankle, -0.55, 0, 0.25);
  rig.pelvis.updateMatrixWorld(true);
  rig.left.ankle.getWorldPosition(vDir1);
  rig.right.ankle.getWorldPosition(vDir2);
  const minAnkY = Math.min(vDir1.y, vDir2.y);
  if (minAnkY < 0.088) {
    rig.pelvis.position.y += 0.088 - minAnkY;
    rig.pelvis.updateMatrixWorld(true);
  }
}

export function getExerciseCameraPreset(key: ExerciseAnimationKey): CameraPreset {
  const spec = resolveExerciseMotionSpec(key, key);
  if (spec.archetype === 'hip_abduction' && spec.sideLying) {
    return { azimuth: 0.32, polar: 1.12, distance: 3.18, target: [-0.05, 0.34, 0.04] };
  }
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
      if (spec.variant === 'clock') {
        return { azimuth: 0.48, polar: 0.80, distance: 3.35, target: [0, 0.24, 0] };
      }
      if (spec.variant === 'tap') {
        return { azimuth: 0.92, polar: 1.08, distance: 3.12, target: [0, 0.42, 0.04] };
      }
      if (spec.variant === 'reverse_pushup') {
        return { azimuth: 0.95, polar: 1.12, distance: 2.95, target: [0, 0.22, 0.04] };
      }
      if (spec.archetype === 'side_plank') {
        return { azimuth: 0.32, polar: 1.12, distance: 3.18, target: [-0.05, 0.34, 0.04] };
      }
      if (spec.archetype === 'plank' && spec.variant === 'reverse') {
        return { azimuth: 1.02, polar: 1.12, distance: 3.15, target: [0, 0.34, 0.08] };
      }
      if (spec.variant === 'lsit' || spec.variant === 'vsit' || spec.archetype === 'russian_twist') {
        return spec.standing || spec.propMode === 'cable_mid'
          ? { azimuth: 0.65, polar: 1.22, distance: 3.28, target: [0, 0.94, 0] }
          : { azimuth: 1.02, polar: 1.14, distance: 3.08, target: [0, 0.32, 0.14] };
      }
      if (spec.standing || spec.seated) {
        if (spec.seated && spec.propMode === 'bench') {
          return { azimuth: 0.72, polar: 1.14, distance: 3.05, target: [0, 0.78, 0.08] };
        }
        return { azimuth: 0.65, polar: 1.22, distance: 3.28, target: [0, 0.94, 0] };
      }
      return { azimuth: 0.94, polar: 1.12, distance: 3.08, target: [0, 0.30, 0.02] };
    case 'bench_press_bar':
    case 'bench_press_db':
    case 'bench_fly':
    case 'pullover':
    case 'skull_crusher':
      if (spec.propMode === 'smith_bench' || spec.propMode === 'lever_chest' || spec.propMode === 'lever_fly') {
        return {
          azimuth: 0.78,
          polar: 1.12,
          distance: 3.35,
          target: [0, spec.benchTiltRad > 0.35 ? 0.78 : 0.68, -0.04],
        };
      }
      if (spec.benchTiltRad > 0.85) {
        return { azimuth: 0.72, polar: 1.14, distance: 3.05, target: [0, 0.78, 0.08] };
      }
      return {
        azimuth: 0.88,
        polar: 1.06,
        distance: 3.12,
        target: [0, spec.benchTiltRad > 0.35 ? 0.66 : 0.56, 0.04],
      };
    case 'pullup':
    case 'hanging_leg_raise':
      return { azimuth: 0.58, polar: 1.22, distance: 3.72, target: [0, 1.38, 0.0] };
    case 'inverted_row':
      return { azimuth: 0.92, polar: 1.14, distance: 3.25, target: [0, 0.75, -0.05] };
    case 'chest_dip':
    case 'lat_pulldown':
    case 'tricep_pushdown':
    case 'cable_crunch':
      if (spec.standing) {
        return { azimuth: 0.72, polar: 1.20, distance: 3.45, target: [0, 1.02, -0.06] };
      }
      return { azimuth: 0.70, polar: 1.18, distance: 3.45, target: [0, 1.08, -0.08] };
    case 'cable_fly':
    case 'seated_row':
      return { azimuth: 0.78, polar: 1.14, distance: 3.38, target: [0, 0.90, -0.08] };
    case 'leg_press':
    case 'leg_extension':
    case 'leg_curl':
    case 'calf_raise_seated':
      if (spec.standing) {
        return { azimuth: 0.74, polar: 1.22, distance: 3.25, target: [0, 0.92, 0] };
      }
      if (!spec.seated && !spec.propMode.startsWith('bench') && spec.archetype === 'leg_curl') {
        return { azimuth: 0.94, polar: 1.12, distance: 3.08, target: [0, 0.30, 0.02] };
      }
      return { azimuth: 0.90, polar: 1.14, distance: 3.05, target: [0, 0.62, 0.06] };
    case 'overhead_press':
    case 'tricep_overhead':
    case 'jumping_jack':
      return { azimuth: 0.56, polar: 1.22, distance: 3.48, target: [0, 1.04, 0] };
    case 'bicep_curl':
    case 'preacher_curl':
    case 'lateral_raise':
    case 'front_raise':
    case 'rear_delt_fly':
    case 'upright_row':
    case 'shrug':
    case 'wrist_curl':
    case 'neck_stretch':
      return { azimuth: 0.56, polar: 1.22, distance: 3.22, target: [0, 0.96, 0] };
    case 'downward_dog':
      return { azimuth: 1.04, polar: 1.12, distance: 3.12, target: [0, 0.42, 0.0] };
    case 'cat_cow':
    case 'thread_needle':
      return { azimuth: 0.96, polar: 1.08, distance: 2.98, target: [0, 0.38, -0.04] };
    case 'childs_pose':
    case 'pigeon_pose':
      return { azimuth: 0.98, polar: 1.06, distance: 2.92, target: [0, 0.30, 0.04] };
    case 'seated_meditation':
    case 'seated_twist':
    case 'butterfly_stretch':
    case 'vajrasana':
    case 'garland_squat':
      return { azimuth: 0.48, polar: 1.14, distance: 2.62, target: [0, 0.46, 0.06] };
    case 'legs_up_wall':
    case 'knee_to_chest':
      return { azimuth: 1.04, polar: 1.12, distance: 3.10, target: [0, 0.44, 0.06] };
    case 'forward_fold':
      return spec.seated
        ? { azimuth: 1.04, polar: 1.12, distance: 2.86, target: [0, 0.36, 0.16] }
        : { azimuth: 0.96, polar: 1.18, distance: 3.18, target: [0, 0.68, 0.05] };
    case 'warrior_pose':
      return spec.variant === 'warrior_2'
        ? { azimuth: 0.22, polar: 1.18, distance: 3.35, target: [0, 0.88, 0] }
        : { azimuth: 0.92, polar: 1.18, distance: 3.35, target: [0, 0.92, 0] };
    case 'crescent_lunge':
      return { azimuth: 0.96, polar: 1.16, distance: 3.52, target: [0, 0.80, 0.0] };
    case 'worlds_greatest_stretch':
      return { azimuth: 0.96, polar: 1.14, distance: 3.28, target: [0, 0.64, 0.02] };
    case 'tree_pose':
      return { azimuth: 0.24, polar: 1.18, distance: 3.50, target: [0, 0.96, 0] };
    case 'triangle_pose':
      return { azimuth: 0.24, polar: 1.18, distance: 3.64, target: [0.04, 1.00, 0] };
    case 'chest_opener':
      return { azimuth: 2.42, polar: 1.18, distance: 3.15, target: [0, 0.96, -0.04] };
    case 'quad_stretch':
    case 'balance_reach':
      return { azimuth: 1.12, polar: 1.18, distance: 3.22, target: [0, 0.90, 0] };
    case 'athletic_drill':
      return { azimuth: 0.66, polar: 1.20, distance: 3.32, target: [0, 0.92, 0] };
    default:
      if (spec.variant === 'overhead') {
        return { azimuth: 0.68, polar: 1.20, distance: 3.48, target: [0, 1.04, 0] };
      }
      return { azimuth: 0.72, polar: 1.20, distance: 3.28, target: [0, 0.92, 0] };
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

  // === PUSH-UPS (Standard / Wide / Close / Diamond / Kneeling / Archer / Clock / Pike Shoulder / Scapula / Plus / Hindu) ===
  if (a === 'pushup') {
    const isScap = spec.variant === 'scapula';
    const isPlus = spec.variant === 'plus';
    const isHindu = spec.variant === 'hindu';
    const isArcher = spec.variant === 'archer';
    const isClock = spec.variant === 'clock';
    const isTap = spec.variant === 'tap';
    const isForearm = spec.variant === 'forearm';
    const pNorm = (((activeTime % spec.tempoSec) + spec.tempoSec) % spec.tempoSec) / spec.tempoSec;

    if (isClock) {
      rig.props.clockMarkers.visible = true;
      // Realistic 16-step clockwise Clock Push-Up (full 360 deg cycle, 1.5s per rep + shuffle step):
      // Small ~24cm clock step keeps arms comfortably within anatomical reach during each single-hand shuffle.
      // Phase A (0.00..0.60): Body & hands HOLD COMPLETELY STATIONARY -> execute full crisp push-up
      // Phase B (0.60..0.78): Lead (Right) hand lifts & steps clockwise ~24cm while Left hand stays planted
      // Phase C (0.78..0.96): Trail (Left) hand lifts & catches up clockwise while Right hand stays planted
      const numStations = 16;
      const stationFloat = pNorm * numStations;
      const stationIdx = Math.floor(stationFloat);
      const localP = stationFloat - stationIdx;

      const uR = smoothstep(0.60, 0.78, localP);
      const uL = smoothstep(0.78, 0.96, localP);
      const yaw0 = -(stationIdx * ((Math.PI * 2) / numStations));
      const yaw1 = -((stationIdx + 1) * ((Math.PI * 2) / numStations));
      const clockYaw = yaw0 + (yaw1 - yaw0) * (0.5 * uR + 0.5 * uL);

      const quadDip =
        localP >= 0.06 && localP <= 0.56
          ? smoothstep(0.06, 0.30, localP) - smoothstep(0.32, 0.56, localP)
          : 0;
      const liftR = uR > 0.001 && uR < 0.999 ? Math.sin(uR * Math.PI) * 0.08 : 0;
      const liftL = uL > 0.001 && uL < 0.999 ? Math.sin(uL * Math.PI) * 0.08 : 0;
      const pitch = 0.22 - 0.14 * quadDip;
      const rx = Math.PI / 2 - pitch;

      rig.pelvis.position.set(0, 0.198 + Math.sin(pitch) * 0.84, 0.05);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(rx, clockYaw, 0, 'YXZ'));
      rotateFromBind(rig, rig.spine, -0.04 * quadDip, 0, 0);
      rotateFromBind(rig, rig.chest, 0.03 * quadDip, 0, 0);
      rotateFromBind(rig, rig.neck, -0.32, 0, 0);
      rotateFromBind(rig, rig.head, -0.14, 0, 0);
      for (const side of [rig.left, rig.right]) {
        rotateFromBind(rig, side.ankle, pitch - 0.12, 0, 0);
      }
      anchorPlankToMat(rig, [0, 0.198, 0]);

      // Exact planted world coordinates for left & right hand at station k (yaw0) and k+1 (yaw1)
      const handRRadius = 1.24;
      const latHW = 0.26;
      const hxL0 = Math.sin(yaw0) * handRRadius + Math.cos(yaw0) * latHW;
      const hzL0 = Math.cos(yaw0) * handRRadius - Math.sin(yaw0) * latHW;
      const hxL1 = Math.sin(yaw1) * handRRadius + Math.cos(yaw1) * latHW;
      const hzL1 = Math.cos(yaw1) * handRRadius - Math.sin(yaw1) * latHW;

      const hxR0 = Math.sin(yaw0) * handRRadius - Math.cos(yaw0) * latHW;
      const hzR0 = Math.cos(yaw0) * handRRadius + Math.sin(yaw0) * latHW;
      const hxR1 = Math.sin(yaw1) * handRRadius - Math.cos(yaw1) * latHW;
      const hzR1 = Math.cos(yaw1) * handRRadius + Math.sin(yaw1) * latHW;

      vWTargetL.set(hxL0 + (hxL1 - hxL0) * uL, 0.044 + liftL, hzL0 + (hzL1 - hzL0) * uL);
      vWTargetR.set(hxR0 + (hxR1 - hxR0) * uR, 0.044 + liftR, hzR0 + (hzR1 - hzR0) * uR);
      anchorPlankToMat(rig, [0, 0.198, 0], 0.498, vWTargetL, vWTargetR);

      const fwdX = Math.sin(clockYaw);
      const fwdZ = Math.cos(clockYaw);
      const latX = Math.cos(clockYaw);
      const latZ = -Math.sin(clockYaw);
      vFingerL.set(fwdX, 0, fwdZ).normalize();
      vPoleL.set(latX * 0.65 - fwdX * 0.55, 0.65, latZ * 0.65 - fwdZ * 0.55);
      vPoleR.set(-latX * 0.65 - fwdX * 0.55, 0.65, -latZ * 0.65 - fwdZ * 0.55);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vFingerL, vPushDown);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vFingerL, vPushDown);
      applyHandGrip(rig, rig.left, 0);
      applyHandGrip(rig, rig.right, 0);
      return;
    }

    if (isTap) {
      // Pike Shoulder Push-Up: inverted-V pike with hips high, crisp shoulder press stroke while neck/head stay comfortably clear of floor
      const pelvisPitch = Math.PI / 2 + 0.38 + 0.34 * d;
      const hipFlex = -1.24 - 0.20 * d;
      rig.pelvis.position.set(0, 0.80 - 0.14 * d, -0.02);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(pelvisPitch, 0, 0));
      rotateFromBind(rig, rig.spine, 0.04, 0, 0);
      rotateFromBind(rig, rig.chest, 0.05, 0, 0);
      rotateFromBind(rig, rig.neck, -0.38 - 0.18 * d, 0, 0);
      rotateFromBind(rig, rig.head, -0.16, 0, 0);
      for (const [side, s] of [
        [rig.left, 1],
        [rig.right, -1],
      ] as const) {
        rotateFromBind(rig, side.hip, hipFlex, s * 0.06, 0);
        rotateFromBind(rig, side.knee, 0.06 + 0.14 * d, 0, 0);
        rotateFromBind(rig, side.ankle, 0.02, 0, 0);
      }
      // Anchor feet/ankles at true toe-balance height (0.218m) so toes stay flush on top of mat
      rig.pelvis.updateMatrixWorld(true);
      rig.left.ankle.getWorldPosition(vDir1);
      rig.right.ankle.getWorldPosition(vDir2);
      vPalmMid.addVectors(vDir1, vDir2).multiplyScalar(0.5);
      rig.pelvis.position.y += 0.218 - vPalmMid.y;
      rig.pelvis.position.z += -0.58 - vPalmMid.z;
      rig.pelvis.updateMatrixWorld(true);
      rig.left.shoulder.getWorldPosition(vShLWorld);
      vWTargetL.set(0.24, 0.044, 0.30);
      vWTargetR.set(-0.24, 0.044, 0.30);
      const overPike = vShLWorld.distanceTo(vWTargetL) - 0.496;
      if (overPike > 0) {
        const dTheta = Math.min(0.18, overPike / 0.85);
        rig.pelvis.quaternion.premultiply(qTargetWorld.setFromAxisAngle(vUnitX, dTheta));
        rig.pelvis.updateMatrixWorld(true);
        rig.left.ankle.getWorldPosition(vDir1);
        rig.right.ankle.getWorldPosition(vDir2);
        vPalmMid.addVectors(vDir1, vDir2).multiplyScalar(0.5);
        rig.pelvis.position.y += 0.218 - vPalmMid.y;
        rig.pelvis.position.z += -0.58 - vPalmMid.z;
      }
      vPoleL.set(0.52, 0.45, -0.68);
      vPoleR.set(-0.52, 0.45, -0.68);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vPushFwd, vPushDown);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vPushFwd, vPushDown);
      applyHandGrip(rig, rig.left, 0);
      applyHandGrip(rig, rig.right, 0);
      return;
    }

    if (isHindu) {
      // Authentic 4-phase Dand (Downward-Dog Pike -> Deep Bent-Arm Chest Swoop -> Strong Hand Press to Upward Dog -> Return to Pike)
      let hipHigh: number;
      let pelPitch: number;
      let chestArch: number;
      let spineArch: number;
      let hipFlex: number;
      const legKnee = 0.04;
      if (pNorm < 0.25) {
        // Phase 1: Lower hips smoothly & bend elbows to dive chin/chest right down over floor between hands
        const t = smoothstep(0, 0.25, pNorm);
        hipHigh = 0.78 - 0.46 * t;
        pelPitch = Math.PI / 2 + 0.48 - 0.42 * t;
        chestArch = 0.06 * (1 - t) - 0.08 * t;
        spineArch = 0.05 * (1 - t) - 0.06 * t;
        hipFlex = -1.52 * (1 - t) - 0.16 * t;
      } else if (pNorm < 0.46) {
        // Phase 2: Deep low chest swoop inches above floor (elbows bent deeply ~60-70 deg)
        const t = smoothstep(0.25, 0.46, pNorm);
        hipHigh = 0.32 - 0.05 * t;
        pelPitch = Math.PI / 2 + 0.06 - 0.14 * t;
        chestArch = -0.08 - 0.16 * t;
        spineArch = -0.06 - 0.14 * t;
        hipFlex = -0.16 * (1 - t) + 0.08 * t;
      } else if (pNorm < 0.74) {
        // Phase 3: Press hard through both hands extending elbows straight up into arched Upward Dog
        const t = smoothstep(0.46, 0.74, pNorm);
        hipHigh = 0.27 + 0.22 * t;
        pelPitch = Math.PI / 2 - 0.08 - 0.20 * (1 - Math.abs(t - 0.5) * 1.4) + 0.34 * t;
        chestArch = -0.24 - 0.18 * (1 - t) + 0.20 * t;
        spineArch = -0.20 - 0.14 * (1 - t) + 0.16 * t;
        hipFlex = 0.08 * (1 - t) - 0.68 * t;
      } else {
        // Phase 4: Press hips straight back & up into inverted-V Pike
        const t = smoothstep(0.74, 1.0, pNorm);
        hipHigh = 0.49 + 0.29 * t;
        pelPitch = Math.PI / 2 + 0.22 + 0.26 * t;
        chestArch = -0.04 * (1 - t) + 0.06 * t;
        spineArch = -0.04 * (1 - t) + 0.05 * t;
        hipFlex = -0.68 * (1 - t) - 1.52 * t;
      }

      rig.pelvis.position.set(0, hipHigh, -0.08);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(pelPitch, 0, 0));
      rotateFromBind(rig, rig.spine, spineArch, 0, 0);
      rotateFromBind(rig, rig.chest, chestArch, 0, 0);
      rotateFromBind(rig, rig.neck, -0.30, 0, 0);
      rotateFromBind(rig, rig.head, -0.12, 0, 0);
      for (const side of [rig.left, rig.right]) {
        rotateFromBind(rig, side.hip, hipFlex, 0, 0);
        rotateFromBind(rig, side.knee, legKnee, 0, 0);
        rotateFromBind(rig, side.ankle, 0.14, 0, 0);
      }

      rig.pelvis.updateMatrixWorld(true);
      rig.left.ankle.getWorldPosition(vDir1);
      rig.right.ankle.getWorldPosition(vDir2);
      vPalmMid.addVectors(vDir1, vDir2).multiplyScalar(0.5);
      rig.pelvis.position.y += 0.232 - vPalmMid.y;
      rig.pelvis.position.z += -0.68 - vPalmMid.z;
      rig.pelvis.updateMatrixWorld(true);
      rig.left.shoulder.getWorldPosition(vShLWorld);
      vWTargetL.set(0.28, 0.060, 0.36);
      vWTargetR.set(-0.28, 0.060, 0.36);
      const overHindu = vShLWorld.distanceTo(vWTargetL) - 0.498;
      if (overHindu > 0) {
        const dTheta = Math.min(0.24, overHindu / 1.0);
        rig.pelvis.quaternion.premultiply(qTargetWorld.setFromAxisAngle(vUnitX, dTheta));
        rig.pelvis.updateMatrixWorld(true);
        rig.left.ankle.getWorldPosition(vDir1);
        rig.right.ankle.getWorldPosition(vDir2);
        vPalmMid.addVectors(vDir1, vDir2).multiplyScalar(0.5);
        rig.pelvis.position.y += 0.232 - vPalmMid.y;
        rig.pelvis.position.z += -0.68 - vPalmMid.z;
      }
      vPoleL.set(0.45, 0.55, -0.70);
      vPoleR.set(-0.45, 0.55, -0.70);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vPushFwd, vPushDown);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vPushFwd, vPushDown);
      applyHandGrip(rig, rig.left, 0);
      applyHandGrip(rig, rig.right, 0);
      return;
    }

    if (isArcher) {
      // Toes/feet stay 100% frozen above mat (ankleY=0.198m -> footVertMinY>=0.002m); chest shifts deep across so active elbow folds cleanly (~45 deg) while palms stay glued at (±0.42, 0.044, 0.36)
      const sideSign = pNorm < 0.5 ? 1 : -1;
      const halfP = pNorm < 0.5 ? pNorm * 2 : (pNorm - 0.5) * 2;
      const arcDepth = halfP < 0.45 ? smoothstep(0.05, 0.45, halfP) : 1 - smoothstep(0.55, 0.95, halfP);
      const latShift = sideSign * 0.19 * arcDepth;
      const torsoYaw = sideSign * 0.12 * arcDepth;
      const pitch = 0.22 - 0.16 * arcDepth;
      const rx = Math.PI / 2 - pitch;

      rig.pelvis.position.set(latShift, 0.198 + Math.sin(pitch) * 0.84, -0.82 + Math.cos(pitch) * 0.84);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(rx, torsoYaw, 0, 'YXZ'));
      rotateFromBind(rig, rig.spine, -0.05 * arcDepth, sideSign * 0.05 * arcDepth, 0);
      rotateFromBind(rig, rig.chest, 0.04 * arcDepth, sideSign * 0.05 * arcDepth, 0);
      rotateFromBind(rig, rig.neck, -0.32, 0, 0);
      rotateFromBind(rig, rig.head, -0.14, 0, 0);
      const legCompYaw = -latShift * 0.24;
      for (const side of [rig.left, rig.right]) {
        rotateFromBind(rig, side.hip, 0, 0, legCompYaw);
        rotateFromBind(rig, side.ankle, pitch - 0.12, 0, 0);
      }

      vWTargetL.set(0.42, 0.044, 0.36);
      vWTargetR.set(-0.42, 0.044, 0.36);
      anchorPlankToMat(rig, [0, 0.198, -0.82], 0.498, vWTargetL, vWTargetR);
      vPoleL.set(0.68, 0.55, -0.58);
      vPoleR.set(-0.68, 0.55, -0.58);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vPushFwd, vPushDown);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vPushFwd, vPushDown);
      applyHandGrip(rig, rig.left, 0);
      applyHandGrip(rig, rig.right, 0);
      return;
    }

    if (isScap) {
      // Toes & palms stay locked flush above mat (ankleY=0.222m -> zero underground toes); visible scapular protraction/retraction glide
      const osc = Math.sin(pNorm * Math.PI * 2); // +1 protraction (upper back dome up), -1 retraction (chest/scapulae sink)
      const pitch = 0.275 + 0.030 * osc;
      const rx = Math.PI / 2 - pitch;
      rig.pelvis.position.set(0, 0.222 + Math.sin(pitch) * 0.84, -0.82 + Math.cos(pitch) * 0.84);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(rx, 0, 0));
      rotateFromBind(rig, rig.spine, 0.11 * osc, 0, 0);
      rotateFromBind(rig, rig.chest, 0.09 * osc, 0, 0);
      rotateFromBind(rig, rig.neck, -0.32, 0, 0);
      rotateFromBind(rig, rig.head, -0.14, 0, 0);
      for (const side of [rig.left, rig.right]) {
        rotateFromBind(rig, side.hip, -0.06 * osc, 0, 0);
        rotateFromBind(rig, side.ankle, pitch - 0.02 + 0.06 * osc, 0, 0);
      }

      anchorPlankToMat(rig, [0, 0.222, -0.82]);
      rig.pelvis.updateMatrixWorld(true);
      rig.left.shoulder.getWorldPosition(vShLWorld);
      vWTargetL.set(0.24, 0.060, vShLWorld.z + 0.01);
      vWTargetR.set(-0.24, 0.060, vShLWorld.z + 0.01);
      anchorPlankToMat(rig, [0, 0.222, -0.82], 0.502, vWTargetL, vWTargetR);
      vPoleL.set(0.55, 0.65, -0.65);
      vPoleR.set(-0.55, 0.65, -0.65);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vPushFwd, vPushDown);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vPushFwd, vPushDown);
      applyHandGrip(rig, rig.left, 0);
      applyHandGrip(rig, rig.right, 0);
      return;
    }

    // Standard / Wide / Close / Kneeling / Forearm / Push-up Plus
    const downAmount = isPlus
      ? pNorm < 0.56
        ? smoothstep(0.04, 0.28, pNorm) - smoothstep(0.30, 0.54, pNorm)
        : 0
      : d;
    const plusProtract = isPlus && pNorm >= 0.56
      ? smoothstep(0.56, 0.74, pNorm) * (1 - smoothstep(0.76, 0.96, pNorm))
      : 0;

    const isWidePush = spec.variant === 'wide';
    const minPitch = spec.kneeling ? 0.22 : isWidePush ? 0.08 : isPlus ? 0.08 : isForearm ? 0.09 : 0.09;
    const maxPitch = spec.kneeling ? 0.44 : isWidePush ? 0.24 : isPlus ? 0.26 : 0.27;
    const pitch = maxPitch - (maxPitch - minPitch) * downAmount + 0.02 * plusProtract;
    const rx = Math.PI / 2 - pitch;
    const span = spec.kneeling ? 0.60 : 0.84;
    const hipY = 0.222 + Math.sin(pitch) * span;
    const hipZ = -0.82 + Math.cos(pitch) * span;

    rig.pelvis.position.set(0, hipY, hipZ);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(rx, 0, 0));
    rotateFromBind(rig, rig.spine, -0.04 * downAmount - 0.10 * plusProtract, 0, 0);
    rotateFromBind(rig, rig.chest, 0.03 * downAmount + 0.14 * plusProtract, 0, 0);
    rotateFromBind(rig, rig.neck, -0.32, 0, 0);
    rotateFromBind(rig, rig.head, -0.14, 0, 0);
    for (const side of [rig.left, rig.right]) {
      if (spec.kneeling) rotateFromBind(rig, side.knee, 1.38, 0, 0);
      rotateFromBind(rig, side.ankle, pitch - 0.02, 0, 0);
    }

    const baseHandX =
      spec.variant === 'close' ? 0.072 : isWidePush ? 0.50 : 0.27;
    const handYFloor = 0.060;
    vWTargetL.set(baseHandX, handYFloor, isForearm ? 0.42 + 0.12 * d : 0.40);
    vWTargetR.set(-baseHandX, handYFloor, isForearm ? 0.42 + 0.12 * d : 0.40);

    if (spec.kneeling) {
      // Anchor BOTH knees solidly atop the floor mat (y=0.095m) so shins/feet stay above y=0
      rig.pelvis.updateMatrixWorld(true);
      rig.left.knee.getWorldPosition(vDir1);
      rig.right.knee.getWorldPosition(vDir2);
      vPalmMid.addVectors(vDir1, vDir2).multiplyScalar(0.5);
      rig.pelvis.position.y += 0.095 - vPalmMid.y;
      rig.pelvis.position.z += -0.34 - vPalmMid.z;
      rig.pelvis.updateMatrixWorld(true);
      rig.left.shoulder.getWorldPosition(vShLWorld);
      const over = vShLWorld.distanceTo(vWTargetL) - 0.498;
      if (over > 0) rig.pelvis.position.y -= over + 0.004;
    } else {
      anchorPlankToMat(rig, [0, 0.222, -0.82], 0.498, vWTargetL, vWTargetR);
    }

    const poleX = spec.variant === 'close' ? 0.24 : isWidePush ? 0.85 : isForearm ? 0.28 : 0.68;
    vPoleL.set(poleX, isForearm ? 0.15 : 0.6, -0.78);
    vPoleR.set(-poleX, isForearm ? 0.15 : 0.6, -0.78);
    solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vPushFwd, vPushDown);
    solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vPushFwd, vPushDown);
    applyHandGrip(rig, rig.left, 0);
    applyHandGrip(rig, rig.right, 0);
    return;
  }

  // === BENCH PRESS (BARBELL / SMITH / EZ) & SKULL CRUSHER ===
  if (a === 'bench_press_bar' || a === 'skull_crusher') {
    const tilt = spec.benchTiltRad;
    const isSkull = a === 'skull_crusher';
    poseSeatedOrRecliningBench(rig, tilt, 1.48, 0.14, !isSkull);
    const gripX = isSkull ? (spec.propMode === 'bench_dumbbells' ? 0.17 : 0.14) : clamp(spec.gripHalfWidth, 0.16, 0.37);

    const isSmith = spec.propMode === 'smith_bench';
    const isInclineBench = tilt > 0.3 && tilt <= 0.7;
    const startY = tilt > 0.7 ? 1.56 : isInclineBench ? 1.38 : 1.14 + tilt * 0.24;
    const startZ = tilt > 0.7 ? 0.08 : isInclineBench ? -0.14 : -0.34 + tilt * 0.20;
    const endY = isSkull ? 0.76 : startY - (isInclineBench ? 0.32 : 0.34);
    const endZ = isSmith ? startZ : isSkull ? -0.58 : startZ + 0.05;

    const barY = startY + (endY - startY) * d;
    const barZ = startZ + (endZ - startZ) * d;

    if (isSmith) {
      rig.props.smithMachine.root.position.set(0, 0, startZ + 0.26);
      rig.props.smithMachine.barCarriage.position.set(0, barY, -0.26);
    }

    vFingerL.set(0, 0.92, -0.38);
    vPalmDirL.set(0, 0.38, 0.92);
    vWTargetL.set(gripX, barY, barZ);
    vWTargetR.set(-gripX, barY, barZ);
    vPoleL.set(isSkull ? 0.22 : 0.56, -0.78, 0.44);
    vPoleR.set(isSkull ? -0.22 : -0.56, -0.78, 0.44);

    solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
    solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerL, vPalmDirL, 1.0);
    if (!isSmith) {
      snapActiveBarOrDumbbell(rig, spec.propMode);
    }
    return;
  }

  // === DUMBBELL / MACHINE CHEST PRESS, FLYES, PEC-DECK & SINGLE-DUMBBELL PULLOVER ===
  if (a === 'bench_press_db' || a === 'bench_fly' || a === 'pullover') {
    const tilt = spec.benchTiltRad;
    poseSeatedOrRecliningBench(rig, tilt);

    if (a === 'pullover') {
      // Authentic lengthwise Dumbbell Pullover:
      // Supine on flat bench with head resting right near rear edge (z=-0.78m) and feet firmly planted on mat straddling front of bench via solveLegIK;
      // Both palms form a natural diamond/cup grip underneath the top plate of ONE dumbbell, sweeping in a controlled arc with locked soft-bent elbows (~150 deg).
      rig.pelvis.position.set(0, 0.568, -0.10);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(-Math.PI / 2, 0, 0));
      rotateFromBind(rig, rig.spine, -0.04 - 0.05 * d, 0, 0);
      rotateFromBind(rig, rig.chest, -0.03 - 0.05 * d, 0, 0);
      rotateFromBind(rig, rig.neck, 0.14, 0, 0);
      vWTargetL.set(0.24, 0.080, 0.34);
      vWTargetR.set(-0.24, 0.080, 0.34);
      vPoleL.set(0.26, 0.65, 0.72);
      vPoleR.set(-0.26, 0.65, 0.72);
      vFingerL.set(0, 1, 0);
      vPalmDirL.set(0, 0, 1);
      solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL, vFingerL, vPalmDirL);
      solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR, vFingerL, vPalmDirL);

      rig.pelvis.updateMatrixWorld(true);
      rig.left.shoulder.getWorldPosition(vShLWorld);
      rig.right.shoulder.getWorldPosition(vShRWorld);
      const shMidY = (vShLWorld.y + vShRWorld.y) * 0.5;
      const shMidZ = (vShLWorld.z + vShRWorld.z) * 0.5;

      // Sweeps from right above upper sternum/chest (alpha=+0.22 rad) back past ears to bench-level overhead stretch (alpha=-1.52 rad)
      const alpha = 0.22 - 1.74 * d;
      const isBarPullover = spec.propMode === 'bench_barbell' || spec.propMode === 'barbell';
      const arcR = 0.548; // Places wrists ~0.485m from shoulders for authentic constant ~150 deg soft-bent pullover elbows
      const radY = Math.cos(alpha);
      const radZ = Math.sin(alpha);
      const hx = isBarPullover ? 0.23 : 0.034;
      const hy = shMidY + radY * arcR;
      const hz = shMidZ + radZ * arcR;
      if (isBarPullover) {
        // Pronated shoulder-width barbell grip overhand across bar
        vFingerL.set(0, radY * 0.72 - radZ * 0.69, radZ * 0.72 + radY * 0.69).normalize();
        vFingerR.copy(vFingerL);
        vPalmDirL.set(0, radY * 0.69 + radZ * 0.72, radZ * 0.69 - radY * 0.72).normalize();
        vPalmDirR.copy(vPalmDirL);
      } else {
        // Natural cupped diamond grip under top dumbbell plate
        vFingerL.set(-0.32, radY * 0.85 - radZ * 0.42, radZ * 0.85 + radY * 0.42).normalize();
        vFingerR.set(0.32, radY * 0.85 - radZ * 0.42, radZ * 0.85 + radY * 0.42).normalize();
        vPalmDirL.set(-0.56, radY * 0.83, radZ * 0.83).normalize();
        vPalmDirR.set(0.56, radY * 0.83, radZ * 0.83).normalize();
      }
      vWTargetL.set(hx, hy, hz);
      vWTargetR.set(-hx, hy, hz);
      vPoleL.set(isBarPullover ? 0.42 : 0.30, 0.28, 0.90);
      vPoleR.set(isBarPullover ? -0.42 : -0.30, 0.28, 0.90);
      solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, isBarPullover ? 1.0 : 0.35);
      solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerR, vPalmDirR, isBarPullover ? 1.0 : 0.35);
      snapActiveBarOrDumbbell(rig, spec.propMode);
      return;
    }

    // Leverage Chest Press / Incline Machine (hands locked strictly onto machine lever handles)
    if (spec.propMode === 'lever_chest') {
      const isInclineLever = tilt < 0.85;
      rig.pelvis.position.set(0, isInclineLever ? 0.53 : 0.55, isInclineLever ? 0.14 : 0.04);
      const armRotX = isInclineLever ? 0.08 - 0.54 * d : 0.06 - 0.48 * d;
      rig.props.leverChestMachine.armPivot.rotation.set(armRotX, 0, 0);
      rig.props.leverChestMachine.root.updateMatrixWorld(true);
      rig.props.leverChestMachine.handleL.getWorldPosition(vWTargetL);
      rig.props.leverChestMachine.handleR.getWorldPosition(vWTargetR);

      vPoleL.set(0.65, -0.25, -0.68);
      vPoleR.set(-0.65, -0.25, -0.68);
      vFingerL.set(0, 0.35, 0.92);
      vPalmDirL.set(0, -0.92, 0.35);
      solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
      solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerL, vPalmDirL, 1.0);
      return;
    }

    // Pec-Deck / Lever Seated Fly Machine (upright seated posture flush in front of backrest, ZERO mesh overlap)
    if (spec.propMode === 'lever_fly') {
      rig.pelvis.position.set(0, 0.555, 0.14);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(-0.04, 0, 0));
      rotateFromBind(rig, rig.spine, 0.02, 0, 0);
      rotateFromBind(rig, rig.chest, 0.02, 0, 0);
      rotateFromBind(rig, rig.neck, 0.04, 0, 0);
      for (const [side, s] of [
        [rig.left, 1],
        [rig.right, -1],
      ] as const) {
        rotateFromBind(rig, side.hip, -1.52, -s * 0.10, s * 0.14);
        rotateFromBind(rig, side.knee, 1.54, 0, 0);
        rotateFromBind(rig, side.ankle, -0.02, 0, 0);
      }

      const swingYaw = 0.64 - 0.90 * d;
      rig.props.pecDeckMachine.armL.rotation.set(0, swingYaw, 0);
      rig.props.pecDeckMachine.armR.rotation.set(0, -swingYaw, 0);
      rig.props.pecDeckMachine.root.updateMatrixWorld(true);
      rig.props.pecDeckMachine.handleL.getWorldPosition(vWTargetL);
      rig.props.pecDeckMachine.handleR.getWorldPosition(vWTargetR);

      vPoleL.set(0.68, -0.15, -0.68);
      vPoleR.set(-0.68, -0.15, -0.68);
      const inwardL = 0.32 + 0.58 * d;
      vFingerL.set(-inwardL, 0, 0.95 * (1 - 0.5 * d));
      vFingerR.set(inwardL, 0, 0.95 * (1 - 0.5 * d));
      vPalmDirL.set(-0.92, 0, 0.36 * (1 - d));
      vPalmDirR.set(0.92, 0, 0.36 * (1 - d));
      solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
      solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerR, vPalmDirR, 1.0);
      return;
    }

    const isFly = a === 'bench_fly';
    const isSeatedChest = tilt > 0.85;
    const isInclineDb = !isSeatedChest && tilt > 0.3;
    const isSymmetricFly = isFly && !spec.alternating;
    const topY = isSeatedChest ? 1.03 : isInclineDb ? 1.36 : 1.12 + tilt * 0.24;
    const topZ = isSeatedChest ? 0.18 : isInclineDb ? -0.12 : -0.28 + tilt * 0.20;

    for (const [side, s, diRaw] of [
      [rig.left, 1, dL],
      [rig.right, -1, dR],
    ] as const) {
      const di = isSymmetricFly ? d : diRaw;
      let handX: number;
      let handY: number;
      let handZ: number;
      if (isSeatedChest) {
        handX = s * (isFly ? 0.16 + 0.36 * (1 - di) : 0.26 - 0.08 * di);
        handY = topY;
        handZ = isFly ? 0.34 - 0.20 * (1 - di) : 0.16 + 0.34 * di;
        const pole = s > 0 ? vPoleL : vPoleR;
        pole.set(s * 0.65, -0.15, -0.72);
      } else {
        handX = s * (isFly ? 0.12 + 0.44 * di : 0.24 + 0.12 * di);
        handY = topY - (isFly ? 0.36 : 0.30) * di;
        handZ = topZ + (isFly ? 0.02 : 0.07) * di;
        const pole = s > 0 ? vPoleL : vPoleR;
        pole.set(s * 0.62, -0.75, 0.45);
      }
      const targ = s > 0 ? vWTargetL : vWTargetR;
      const pole = s > 0 ? vPoleL : vPoleR;
      targ.set(handX, handY, handZ);
      if (isFly) {
        // Untwisted neutral hammer grip: palms face each other at top and follow natural fly arc outward
        const arc = 1.05 * di;
        vFingerL.set(-s * Math.sin(arc), Math.cos(arc), 0);
        vPalmDirL.set(-s * Math.cos(arc), -Math.sin(arc), 0);
      } else {
        vFingerL.set(0, isSeatedChest ? 0.3 : 0.92, isSeatedChest ? 0.94 : -0.38);
        vPalmDirL.set(0, isSeatedChest ? -0.94 : 0.38, isSeatedChest ? 0.3 : 0.92);
      }
      solveArmIKForPalm(rig, side, targ, pole, vFingerL, vPalmDirL, 1.0);
    }
    if (spec.propMode.startsWith('cable_')) {
      rig.props.cableRig.tower.position.set(0, 0, 0.35);
      snapCablesToHands(rig, false);
    }
    snapActiveBarOrDumbbell(rig, spec.propMode);
    return;
  }

  // === CHEST DIPS ===
  if (a === 'chest_dip') {
    const isWideDip = spec.variant === 'wide';
    const dipDrop = (isWideDip ? 0.26 : 0.17) * d;
    const torsoPitch = spec.variant === 'close' ? 0.10 : isWideDip ? 0.32 : 0.20;
    const baseHipY = isWideDip ? 1.02 : 1.05;
    rig.pelvis.position.set(0, baseHipY - dipDrop, 0.04);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(torsoPitch, 0, 0));
    rotateFromBind(rig, rig.chest, 0.10, 0, 0);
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
      // Bar above chest while torso leans back underneath with knees bent & feet solidly planted flat on floor, head cleanly between front bar & rear uprights
      rig.props.pullupBar.position.set(0, -1.24, -0.02);
      rig.pelvis.position.set(0, 0.38 + 0.24 * d, 0.44);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(-Math.PI / 2 + 0.22 + 0.14 * d, 0, 0));
      rotateFromBind(rig, rig.spine, 0.04, 0, 0);
      rotateFromBind(rig, rig.chest, 0.06, 0, 0);
      vWTargetL.set(0.14, 0.084, 0.92);
      vWTargetR.set(-0.14, 0.084, 0.92);
      vPoleL.set(0.12, 1.0, 0.44);
      vPoleR.set(-0.12, 1.0, 0.44);
      vFingerL.set(0, 1, 0);
      vPalmDirL.set(0, 0, 1);
      solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL, vFingerL, vPalmDirL);
      solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR, vFingerL, vPalmDirL);
      vWTargetL.set(0.29, 1.00, 0.08);
      vWTargetR.set(-0.29, 1.00, 0.08);
      vPoleL.set(0.55, -0.35, -0.75);
      vPoleR.set(-0.55, -0.35, -0.75);
      vFingerL.set(0, 0.9, -0.35);
      vPalmDirL.set(0, 0.35, 0.92);
      solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
      solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerL, vPalmDirL, 1.0);
      return;
    }

    rig.props.pullupBar.position.set(0, 0, 0);
    const pullLift = a === 'hanging_leg_raise' ? 0 : spec.variant === 'scapula' ? 0.08 * d : 0.30 * d;
    rig.pelvis.position.set(0, 1.28 + pullLift, -0.045 - 0.02 * d);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(-0.04 - 0.06 * d, 0, 0));
    rotateFromBind(rig, rig.spine, -0.03 * d, 0, 0);
    rotateFromBind(rig, rig.chest, -0.04 * d, 0, 0);
    rotateFromBind(rig, rig.neck, spec.reverseGrip ? -0.26 - 0.12 * d : -0.14 - 0.08 * d, 0, 0);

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

    const hw = clamp(spec.gripHalfWidth, 0.13, 0.42);
    const isCloseChin = hw < 0.18;
    vWTargetL.set(hw, 2.24, 0.10);
    vWTargetR.set(-hw, 2.24, 0.10);
    vPoleL.set(isCloseChin ? 0.24 : 0.62, -0.25, isCloseChin ? 0.88 : 0.72);
    vPoleR.set(isCloseChin ? -0.24 : -0.62, -0.25, isCloseChin ? 0.88 : 0.72);
    vFingerL.set(0, 0.32, spec.reverseGrip ? 0.94 : -0.94);
    vPalmDirL.set(0, -0.94, spec.reverseGrip ? 0.32 : -0.32);
    solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
    solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerL, vPalmDirL, 1.0);
    return;
  }

  // === LAT PULLDOWN (HIGH CABLE / STANDING STRAIGHT ARM PULLDOWN / V-BAR / UNDERHAND) ===
  if (a === 'lat_pulldown') {
    if (spec.standing || spec.variant === 'front') {
      // Standing Straight-Arm Lat Pulldown: feet planted cleanly via solveLegIK, soft-hinged torso (0.38 rad), straight locked arms (elb ~158 deg) sweeping high-to-thighs
      rig.props.cableRig.tower.position.set(0, 0, 0.56);
      rig.pelvis.position.set(0, 0.89, -0.06);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.38, 0, 0));
      rotateFromBind(rig, rig.spine, -0.04, 0, 0);
      rotateFromBind(rig, rig.chest, -0.04, 0, 0);
      rotateFromBind(rig, rig.neck, -0.18, 0, 0);
      vWTargetL.set(0.145, 0.080, 0.02);
      vWTargetR.set(-0.145, 0.080, 0.02);
      vPoleL.set(0.15, 0.35, 0.92);
      vPoleR.set(-0.15, 0.35, 0.92);
      vFingerL.set(0, 1, 0);
      vPalmDirL.set(0, 0, 1);
      solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL, vFingerL, vPalmDirL);
      solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR, vFingerL, vPalmDirL);

      rig.pelvis.updateMatrixWorld(true);
      rig.left.shoulder.getWorldPosition(vShLWorld);
      rig.right.shoulder.getWorldPosition(vShRWorld);
      // Circular straight-arm arc around shoulder (r=0.54m -> wrist at ~0.49m -> ~156 deg locked elbow)
      const alpha = 1.48 - 1.56 * d; // +1.48 high forward reach -> -0.08 down near thighs
      const arcR = 0.545;
      const pullY = vShLWorld.y + Math.sin(alpha) * arcR;
      const pullZ = vShLWorld.z + Math.cos(alpha) * arcR;
      vWTargetL.set(0.20, pullY, pullZ);
      vWTargetR.set(-0.20, pullY, pullZ);
      vPoleL.set(0.26, 0.2, -0.92);
      vPoleR.set(-0.26, 0.2, -0.92);
      vFingerL.set(0, Math.sin(alpha), Math.cos(alpha)).normalize();
      vPalmDirL.set(0, -Math.cos(alpha), Math.sin(alpha)).normalize();
      solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
      solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerL, vPalmDirL, 1.0);
      snapCablesToHands(rig, true);
      return;
    }

    rig.props.cableRig.tower.position.set(0, 0, 0.50);
    rig.pelvis.position.set(0, 0.68, 0.02);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(-0.12 - 0.10 * d, 0, 0));
    vWTargetL.set(0.18, 0.080, 0.34);
    vWTargetR.set(-0.18, 0.080, 0.34);
    vPoleL.set(0.18, 0.45, 0.90);
    vPoleR.set(-0.18, 0.45, 0.90);
    vFingerL.set(0, 1, 0);
    vPalmDirL.set(0, 0, 1);
    solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL, vFingerL, vPalmDirL);
    solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR, vFingerL, vPalmDirL);
    const isVBar = spec.variant === 'close';
    const barW = isVBar ? 0.08 : spec.variant === 'wide' ? 0.38 : 0.28;
    const pullY = 1.88 - 0.50 * d;
    const pullZ = -0.14 + 0.10 * d;
    vWTargetL.set(barW, pullY, pullZ);
    vWTargetR.set(-barW, pullY, pullZ);
    if (isVBar) {
      vPoleL.set(0.22, -0.25, 0.90);
      vPoleR.set(-0.22, -0.25, 0.90);
      vFingerL.set(-0.85, 0.35, -0.38);
      vFingerR.set(0.85, 0.35, -0.38);
      vPalmDirL.set(-0.92, -0.35, 0);
      vPalmDirR.set(0.92, -0.35, 0);
      solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
      solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerR, vPalmDirR, 1.0);
    } else {
      vPoleL.set(spec.reverseGrip ? 0.26 : 0.65, -0.25, spec.reverseGrip ? 0.88 : 0.65);
      vPoleR.set(spec.reverseGrip ? -0.26 : -0.65, -0.25, spec.reverseGrip ? 0.88 : 0.65);
      vFingerL.set(0, 0.35, spec.reverseGrip ? 0.93 : -0.93);
      vPalmDirL.set(0, -0.93, spec.reverseGrip ? 0.35 : -0.35);
      solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
      solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerL, vPalmDirL, 1.0);
    }
    snapCablesToHands(rig, true);
    return;
  }

  // === CABLE FLY / LOW-TO-HIGH FLY / MIDDLE FLY / CABLE CHEST PRESS ===
  if (a === 'cable_fly') {
    rig.props.cableRig.tower.position.set(0, 0, 0.25);
    const isLow = spec.propMode === 'cable_low' || spec.variant === 'low';
    const isMid = spec.variant === 'mid';
    const isPress = spec.variant === 'press';

    rig.pelvis.position.set(0, 0.90, 0.02 + 0.03 * d);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.14 + 0.10 * d, 0, 0));
    rotateFromBind(rig, rig.spine, -0.05 * (1 - d) + 0.04 * d, 0, 0);
    rotateFromBind(rig, rig.chest, -0.08 * (1 - d) + 0.09 * d, 0, 0);
    rotateFromBind(rig, rig.left.hip, -0.16 - 0.06 * d, 0.06, 0);
    rotateFromBind(rig, rig.right.hip, 0.18 + 0.04 * d, -0.06, 0);
    rotateFromBind(rig, rig.left.knee, 0.22 + 0.04 * d, 0, 0);
    rotateFromBind(rig, rig.right.knee, 0.15, 0, 0);

    rig.pelvis.updateMatrixWorld(true);
    rig.left.shoulder.getWorldPosition(vShLWorld);
    const shY = vShLWorld.y;
    const shZ = vShLWorld.z;

    let spread: number;
    let fwdZ: number;
    let midY: number;
    if (isLow) {
      // Spherical arc around shoulder keeping soft-locked straight arms (~145-165 deg) throughout entire low-to-high sweep
      const elev = -0.76 + 0.98 * d;
      const azim = 1.06 - 1.35 * d;
      const rArm = 0.492;
      spread = 0.205 + Math.sin(azim) * Math.cos(elev) * rArm;
      midY = shY + Math.sin(elev) * rArm;
      fwdZ = shZ + Math.cos(azim) * Math.cos(elev) * rArm + 0.068;
    } else if (isPress) {
      // Cable bench press finishes with straight extended arms in front of chest (~160 deg)
      spread = 0.26 - 0.12 * d;
      fwdZ = shZ + 0.20 + 0.37 * d;
      midY = shY - 0.08 + 0.02 * d;
    } else if (isMid) {
      // Circular horizontal chest-fly arc with soft athletic elbow bend (~135-162 deg)
      const azim = 1.15 - 1.44 * d;
      const rArm = 0.475;
      spread = 0.205 + Math.sin(azim) * rArm;
      fwdZ = shZ + Math.cos(azim) * rArm + 0.068;
      midY = shY - 0.06;
    } else {
      // Standing front cable fly along curved horizontal-downward arc
      const azim = 1.10 - 1.39 * d;
      const rArm = 0.475;
      spread = 0.205 + Math.sin(azim) * rArm;
      fwdZ = shZ + Math.cos(azim) * rArm + 0.068;
      midY = shY - 0.04 - 0.08 * d;
    }

    vWTargetL.set(spread, midY, fwdZ);
    vWTargetR.set(-spread, midY, fwdZ);
    vPoleL.set(isPress ? 0.55 : 0.72, -0.35, -0.58);
    vPoleR.set(isPress ? -0.55 : -0.72, -0.35, -0.58);
    vFingerL.set(isPress ? 0 : -0.25, isLow ? 0.35 : 0, 0.92);
    vFingerR.set(isPress ? 0 : 0.25, isLow ? 0.35 : 0, 0.92);
    vPalmDirL.set(isPress ? 0 : -0.92, isPress ? -0.92 : 0, 0.35);
    vPalmDirR.set(isPress ? 0 : 0.92, isPress ? -0.92 : 0, 0.35);
    solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
    solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerR, vPalmDirR, 1.0);
    snapCablesToHands(rig, !isLow);
    return;
  }

  // === SEATED CABLE ROW / WIDE-GRIP ROW / LEVER T-BAR / LEVER HIGH ROW ===
  if (a === 'seated_row') {
    if (spec.variant === 'tbar') {
      // Standing hinged T-Bar Row: grounded feet straddling neutral close handle, 45-deg hip hinge, pulling bar up to lower chest
      rig.props.cableRig.tower.position.set(0, 0, 0.28);
      rig.props.cableRig.tower.rotation.set(0, Math.PI, 0);
      rig.pelvis.position.set(0, 0.84, -0.16);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.76, 0, 0));
      rotateFromBind(rig, rig.spine, -0.04, 0, 0);
      rotateFromBind(rig, rig.chest, -0.05, 0, 0);
      rotateFromBind(rig, rig.neck, -0.24, 0, 0);
      vWTargetL.set(0.155, 0.080, 0.06);
      vWTargetR.set(-0.155, 0.080, 0.06);
      vPoleL.set(0.18, 0.35, 0.90);
      vPoleR.set(-0.18, 0.35, 0.90);
      vFingerL.set(0, 1, 0);
      vPalmDirL.set(0, 0, 1);
      solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL, vFingerL, vPalmDirL);
      solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR, vFingerL, vPalmDirL);
      rig.pelvis.updateMatrixWorld(true);
      rig.left.shoulder.getWorldPosition(vShLWorld);
      rig.right.shoulder.getWorldPosition(vShRWorld);
      const hy = vShLWorld.y - 0.54 + 0.32 * d;
      const hz = vShLWorld.z + 0.14 - 0.16 * d;
      vWTargetL.set(0.10, hy, hz);
      vWTargetR.set(-0.10, hy, hz);
      vPoleL.set(0.30, 0.72, -0.62);
      vPoleR.set(-0.30, 0.72, -0.62);
      vFingerL.set(-0.45, -0.88, -0.10);
      vFingerR.set(0.45, -0.88, -0.10);
      vPalmDirL.set(-0.92, 0.35, 0);
      vPalmDirR.set(0.92, 0.35, 0);
      solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
      solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerR, vPalmDirR, 1.0);
      snapCablesToHands(rig, false);
      return;
    }

    if (spec.variant === 'high_row') {
      // Lever High Row: upright braced posture with feet on mat pulling downward-and-back from high start (y=1.48) to lower chest (y=1.02)
      rig.props.cableRig.tower.position.set(0, 0, 0.28);
      rig.props.cableRig.tower.rotation.set(0, Math.PI, 0);
      rig.pelvis.position.set(0, 0.56, -0.12);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(-0.08 - 0.08 * d, 0, 0));
      rotateFromBind(rig, rig.chest, 0.04 * (1 - d) - 0.06 * d, 0, 0);
      vWTargetL.set(0.15, 0.080, 0.26);
      vWTargetR.set(-0.15, 0.080, 0.26);
      vPoleL.set(0.16, 0.45, 0.88);
      vPoleR.set(-0.16, 0.45, 0.88);
      vFingerL.set(0, 1, 0);
      vPalmDirL.set(0, 0, 1);
      solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL, vFingerL, vPalmDirL);
      solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR, vFingerL, vPalmDirL);
      const hy = 1.48 - 0.44 * d;
      const hz = 0.36 - 0.26 * d;
      vWTargetL.set(0.24, hy, hz);
      vWTargetR.set(-0.24, hy, hz);
      vPoleL.set(0.45, -0.35, -0.82);
      vPoleR.set(-0.45, -0.35, -0.82);
      vFingerL.set(-0.75, 0.45, 0.48);
      vFingerR.set(0.75, 0.45, 0.48);
      vPalmDirL.set(-0.88, -0.35, 0.32);
      vPalmDirR.set(0.88, -0.35, 0.32);
      solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
      solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerR, vPalmDirR, 1.0);
      snapCablesToHands(rig, true);
      return;
    }

    // Standard Narrow V-Handle Seated Row vs Wide-Grip Seated Row (feet firmly planted forward via solveLegIK, zero <0 sinking)
    const isWideRow = spec.variant === 'wide';
    rig.props.cableRig.tower.position.set(0, 0, 0.28);
    rig.props.cableRig.tower.rotation.set(0, Math.PI, 0);
    rig.pelvis.position.set(0, 0.27, -0.18);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(-0.08 - 0.12 * d, 0, 0));
    rotateFromBind(rig, rig.chest, 0.08 * (1 - d) - 0.10 * d, 0, 0);
    vWTargetL.set(0.145, 0.14, 0.56);
    vWTargetR.set(-0.145, 0.14, 0.56);
    vPoleL.set(0.15, 0.45, 0.88);
    vPoleR.set(-0.15, 0.45, 0.88);
    vFingerL.set(0, 0.92, 0.38);
    vPalmDirL.set(0, -0.38, 0.92);
    solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL, vFingerL, vPalmDirL);
    solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR, vFingerL, vPalmDirL);
    const pullZ = 0.38 - 0.34 * d;
    const rowHW = isWideRow ? 0.33 : 0.12;
    vWTargetL.set(rowHW, 0.50, pullZ);
    vWTargetR.set(-rowHW, 0.50, pullZ);
    if (isWideRow) {
      vPoleL.set(0.75, 0.10, -0.65);
      vPoleR.set(-0.75, 0.10, -0.65);
      vFingerL.set(0, -0.35, 0.94);
      vFingerR.set(0, -0.35, 0.94);
      vPalmDirL.set(0, -0.94, -0.35);
      vPalmDirR.set(0, -0.94, -0.35);
    } else {
      vPoleL.set(0.38, -0.35, -0.85);
      vPoleR.set(-0.38, -0.35, -0.85);
      vFingerL.set(-0.85, 0, 0.5);
      vFingerR.set(0.85, 0, 0.5);
      vPalmDirL.set(-0.95, 0, 0.25);
      vPalmDirR.set(0.95, 0, 0.25);
    }
    solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
    solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerR, vPalmDirR, 1.0);
    snapCablesToHands(rig, false);
    return;
  }

  // === BENT-OVER ROWS / BODYWEIGHT POLE ROW ===
  if (a === 'bent_row_bar' || a === 'bent_row_db') {
    if (spec.propMode === 'row_pole') {
      // Standing pole row: feet planted cleanly at z=+0.20m well behind z=+0.48m pole; straight-arm lean back (elb ~145 deg) without ever detaching hands or clipping pole
      const backLean = -0.22 * (1 - d) - 0.02 * d;
      rig.pelvis.position.set(0, 0.90, 0.20);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(backLean, 0, 0));
      rotateFromBind(rig, rig.spine, 0.03 * (1 - d) - 0.03 * d, 0, 0);
      rotateFromBind(rig, rig.chest, 0.03 * (1 - d) - 0.04 * d, 0, 0);
      rotateFromBind(rig, rig.neck, 0.12, 0, 0);
      for (const [side, s] of [
        [rig.left, 1],
        [rig.right, -1],
      ] as const) {
        rotateFromBind(rig, side.hip, 0.02, s * 0.08, s * 0.06);
        rotateFromBind(rig, side.knee, 0.04, 0, 0);
        rotateFromBind(rig, side.ankle, -backLean, 0, 0);
      }
      // Pin feet firmly behind pole at (0, 0.087, 0.20) so footVert >= +0.002m and torso/knees stay clear behind pole
      rig.pelvis.updateMatrixWorld(true);
      rig.left.ankle.getWorldPosition(vDir1);
      rig.right.ankle.getWorldPosition(vDir2);
      vPalmMid.addVectors(vDir1, vDir2).multiplyScalar(0.5);
      rig.pelvis.position.y += 0.087 - vPalmMid.y;
      rig.pelvis.position.z += 0.20 - vPalmMid.z;

      const isCloseRow = spec.gripHalfWidth < 0.12;
      const gripHalfW = isCloseRow ? 0.042 : 0.25;
      vWTargetL.set(gripHalfW, 1.18, isCloseRow ? 0.465 : 0.475);
      vWTargetR.set(-gripHalfW, 1.18, isCloseRow ? 0.465 : 0.475);
      // Only pivot forward if palm-to-shoulder exceeds straight-arm reach (~0.535m)
      rig.pelvis.updateMatrixWorld(true);
      rig.left.shoulder.getWorldPosition(vShLWorld);
      const overPole = vShLWorld.distanceTo(vWTargetL) - 0.535;
      if (overPole > 0) {
        const tilt = Math.min(0.14, overPole / 0.80);
        rig.pelvis.quaternion.premultiply(qTargetWorld.setFromAxisAngle(vUnitX, tilt));
        rig.pelvis.updateMatrixWorld(true);
        rig.left.ankle.getWorldPosition(vDir1);
        rig.right.ankle.getWorldPosition(vDir2);
        vPalmMid.addVectors(vDir1, vDir2).multiplyScalar(0.5);
        rig.pelvis.position.y += 0.087 - vPalmMid.y;
        rig.pelvis.position.z += 0.20 - vPalmMid.z;
      }
      if (isCloseRow) {
        // Close-grip center sleeve: palms hug inward on vertical sleeve, elbows tucked tight
        vPoleL.set(0.28, -0.35, -0.88);
        vPoleR.set(-0.28, -0.35, -0.88);
        vFingerL.set(-0.90, 0, 0.42);
        vFingerR.set(0.90, 0, 0.42);
        vPalmDirL.set(-0.95, 0, -0.25);
        vPalmDirR.set(0.95, 0, -0.25);
      } else {
        // Standard bodyweight row: wide pronated overhand grip on T-bar crossbar, flared elbows
        vPoleL.set(0.72, -0.15, -0.68);
        vPoleR.set(-0.72, -0.15, -0.68);
        vFingerL.set(0, 0.35, 0.94);
        vFingerR.set(0, 0.35, 0.94);
        vPalmDirL.set(0, -0.94, 0.35);
        vPalmDirR.set(0, -0.94, 0.35);
      }
      solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
      solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerR, vPalmDirR, 1.0);
      return;
    }

    if (spec.propMode.startsWith('bench')) {
      // Chest-supported incline bench row: facing -Z resting chest flush atop 0.58-rad incline pad, hips aligned untwisted with legs extending back & straddling bench seat
      const benchAng = 0.58;
      vY.set(0, Math.sin(benchAng), -Math.cos(benchAng)); // spine up along backrest (-Z & +Y)
      vZ.set(0, -Math.cos(benchAng), -Math.sin(benchAng)); // chest DOWN onto pad surface
      vX.crossVectors(vY, vZ).normalize(); // (-1, 0, 0) since facing -Z
      mW.makeBasis(vX, vY, vZ);
      rig.pelvis.position.set(0, 0.585, -0.02);
      rig.pelvis.quaternion.setFromRotationMatrix(mW);
      rotateFromBind(rig, rig.spine, -0.04, 0, 0);
      rotateFromBind(rig, rig.chest, -0.05, 0, 0);
      rotateFromBind(rig, rig.neck, -0.24, 0, 0);
      for (const [side, s] of [
        [rig.left, 1],
        [rig.right, -1],
      ] as const) {
        rotateFromBind(rig, side.hip, -0.40, s * -0.10, s * 0.24);
        rotateFromBind(rig, side.knee, 0.34, 0, 0);
        rotateFromBind(rig, side.ankle, -0.92, 0, 0);
      }
      rig.pelvis.updateMatrixWorld(true);
      rig.left.ankle.getWorldPosition(vDir1);
      rig.right.ankle.getWorldPosition(vDir2);
      const minAnkY = Math.min(vDir1.y, vDir2.y);
      if (minAnkY < 0.112) rig.pelvis.position.y += 0.112 - minAnkY;

      rig.pelvis.updateMatrixWorld(true);
      rig.left.shoulder.getWorldPosition(vShLWorld);
      rig.right.shoulder.getWorldPosition(vShRWorld);
      for (const [side, isL, di] of [
        [rig.left, 1, dL],
        [rig.right, -1, dR],
      ] as const) {
        // Facing -Z: left.shoulder is on -X (isL=+1 -> x negative), right.shoulder is on +X
        const shW = isL > 0 ? vShLWorld : vShRWorld;
        const sideSign = isL > 0 ? -1 : 1;
        const targ = isL > 0 ? vWTargetL : vWTargetR;
        const pole = isL > 0 ? vPoleL : vPoleR;
        targ.set(
          shW.x + sideSign * (0.04 + 0.03 * di),
          shW.y - 0.548 + 0.305 * di,
          shW.z + 0.16 * di
        );
        pole.set(sideSign * 0.38, 0.78, 0.48);
        vFingerL.set(0, -0.95, 0.30);
        vPalmDirL.set(-sideSign * 0.92, 0.28, 0.26).normalize();
        solveArmIKForPalm(rig, side, targ, pole, vFingerL, vPalmDirL, 1.0);
      }
      snapActiveBarOrDumbbell(rig, spec.propMode);
      return;
    }

    if (a === 'bent_row_db' && spec.variant === 'single') {
      // Staggered-stance one-arm dumbbell bent-over row: left hand braced on front left quad, right arm rows DB smoothly to right hip
      rig.pelvis.position.set(0, 0.78, -0.02);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.90, -0.07 * (1 - d), 0));
      rotateFromBind(rig, rig.spine, -0.04, 0, 0);
      rotateFromBind(rig, rig.chest, -0.05, 0, 0);
      rotateFromBind(rig, rig.neck, -0.32, 0, 0);
      vWTargetL.set(0.145, 0.080, 0.28);
      vWTargetR.set(-0.145, 0.080, -0.26);
      vPoleL.set(0.16, 0.45, 0.88);
      vPoleR.set(-0.16, 0.45, 0.88);
      vFingerL.set(0, 1, 0);
      vPalmDirL.set(0, 0, 1);
      solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL, vFingerL, vPalmDirL);
      solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR, vFingerL, vPalmDirL);

      const bpShR = rig.bindPoses[rig.right.shoulder.name];
      if (bpShR) {
        // Subtle lat protraction stretch at bottom, scapular retraction up/back at top
        rig.right.shoulder.position.set(
          bpShR.pos.x,
          bpShR.pos.y - 0.016 * (1 - d) + 0.016 * d,
          bpShR.pos.z + 0.012 * (1 - d) - 0.016 * d
        );
      }
      rig.pelvis.updateMatrixWorld(true);
      rig.left.hip.getWorldPosition(vDir1);
      rig.left.knee.getWorldPosition(vDir2);
      rig.left.shoulder.getWorldPosition(vShLWorld);
      rig.right.shoulder.getWorldPosition(vShRWorld);

      // Left bracing palm planted cleanly above front left knee on distal quad (never inside hip)
      vWTargetL.set(
        vDir1.x * 0.22 + vDir2.x * 0.78 + 0.03,
        vDir1.y * 0.22 + vDir2.y * 0.78 + 0.072,
        vDir1.z * 0.22 + vDir2.z * 0.78 + 0.04
      );
      vPoleL.set(0.55, 0.45, -0.70);
      vFingerL.set(0, -0.25, 0.97);
      vPalmDirL.set(0, -0.97, -0.25);
      solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 0.15);

      // Right working arm: hang below right shoulder at d=0, row up & back clearly LATERAL OUTSIDE right hip/glute at d=1
      vWTargetR.set(
        Math.min(-0.29, vShRWorld.x - 0.07 - 0.04 * d),
        vShRWorld.y - 0.556 + 0.310 * d,
        vShRWorld.z + 0.02 - 0.17 * d
      );
      vPoleR.set(-0.28, 0.72, -0.62);
      vFingerR.set(0, -0.94, -0.34);
      vPalmDirR.set(0.95, 0.22, -0.22);
      solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerR, vPalmDirR, 1.0);
      snapActiveBarOrDumbbell(rig, spec.propMode);
      rig.props.dumbbellL.visible = false;
      return;
    }

    const isBodyweightRow = spec.propMode === 'none';
    const isRotational = spec.variant === 'twist';
    const isPendlay = a === 'bent_row_bar' && spec.variant === 'low';
    const lean = isPendlay ? 1.44 : isBodyweightRow ? 0.92 : 0.96;
    rig.pelvis.position.set(0, isPendlay ? 0.78 : 0.80, -0.18);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(lean, 0, 0));
    rotateFromBind(rig, rig.spine, -0.04, 0, 0);
    rotateFromBind(rig, rig.chest, -0.05, 0, 0);
    rotateFromBind(rig, rig.neck, isPendlay ? -0.42 : -0.34, 0, 0);
    vWTargetL.set(0.145, 0.080, 0.04);
    vWTargetR.set(-0.145, 0.080, 0.04);
    vPoleL.set(0.15, 0.35, 0.92);
    vPoleR.set(-0.15, 0.35, 0.92);
    vFingerL.set(0, 1, 0);
    vPalmDirL.set(0, 0, 1);
    solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL, vFingerL, vPalmDirL);
    solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR, vFingerL, vPalmDirL);

    for (const [side, di] of [
      [rig.left, dL],
      [rig.right, dR],
    ] as const) {
      const bpSh = rig.bindPoses[side.shoulder.name];
      if (bpSh) {
        side.shoulder.position.set(
          bpSh.pos.x,
          bpSh.pos.y - 0.012 * (1 - di) + 0.014 * di,
          bpSh.pos.z + 0.010 * (1 - di) - 0.016 * di
        );
      }
    }
    rig.pelvis.updateMatrixWorld(true);
    rig.left.shoulder.getWorldPosition(vShLWorld);
    rig.right.shoulder.getWorldPosition(vShRWorld);

    const gripX = a === 'bent_row_bar' ? (spec.reverseGrip ? 0.24 : 0.28) : 0.23;
    for (const [side, s, di] of [
      [rig.left, 1, dL],
      [rig.right, -1, dR],
    ] as const) {
      const shW = s > 0 ? vShLWorld : vShRWorld;
      const hx = s * (gripX + (isRotational ? 0.02 * (1 - di) : a === 'bent_row_bar' ? 0 : 0.03 * di));
      // Pendlay row pulls vertically from low floor pause up to lower chest; standard barbell stays forward of waist; dumbbells sweep along outer hips
      const hy = isPendlay
        ? shW.y - 0.56 + 0.34 * di
        : shW.y - 0.556 + (a === 'bent_row_bar' ? 0.295 : isBodyweightRow ? 0.35 : 0.315) * di;
      const hz = isPendlay
        ? shW.z + 0.03 - 0.04 * di
        : a === 'bent_row_bar'
        ? shW.z + 0.065 - 0.075 * di
        : shW.z + 0.025 - (isBodyweightRow ? 0.24 : 0.225) * di;
      const targ = s > 0 ? vWTargetL : vWTargetR;
      const pole = s > 0 ? vPoleL : vPoleR;
      targ.set(hx, hy, hz);
      pole.set(s * (a === 'bent_row_bar' ? (spec.reverseGrip ? 0.26 : 0.40) : 0.34), 0.72, -0.58);
      if (isRotational) {
        // Pronated overhand (-Z) at hang -> neutral inward at mid-rep -> supinated underhand (+Z) at peak squeeze
        const rot = di * Math.PI * 0.92;
        vFingerL.set(0, -0.92, -0.39);
        vPalmDirL.set(-s * Math.sin(rot), 0.22 + 0.20 * di, -Math.cos(rot)).normalize();
      } else if (a === 'bent_row_db') {
        vFingerL.set(0, -0.94, -0.34);
        vPalmDirL.set(-s * 0.90, 0.24, -0.36).normalize();
      } else if (spec.reverseGrip) {
        vFingerL.set(0, -0.55, 0.83);
        vPalmDirL.set(0, 0.83, 0.55);
      } else {
        vFingerL.set(0, -0.78, -0.62);
        vPalmDirL.set(0, 0.62, -0.78);
      }
      solveArmIKForPalm(rig, side, targ, pole, vFingerL, vPalmDirL, 1.0);
    }
    if (spec.propMode.startsWith('cable_')) {
      rig.props.cableRig.tower.position.set(0, 0, 0.35);
      snapCablesToHands(rig, false);
    }
    snapActiveBarOrDumbbell(rig, spec.propMode);
    return;
  }

  // === SQUATS / SPLIT SQUATS / LUNGES ===
  if (a === 'squat' || a === 'split_squat' || a === 'lunge') {
    if (a === 'lunge' || a === 'split_squat') {
      const dip = d;
      const isPistol = spec.variant === 'pistol';
      const isCurtsey = spec.variant === 'curtsey';
      const isJump = spec.variant === 'jump';
      const jumpLift = isJump ? 0.10 * (1 - dip) : 0;

      if (isPistol) {
        const thighT = 0.35 + 1.18 * dip;
        const shinT = 0.10 + 0.35 * dip;
        const hipY = ANKLE_HEIGHT + SHIN_LEN * Math.cos(shinT) + THIGH_LEN * Math.cos(thighT);
        rig.pelvis.position.set(0, hipY, -0.05 * dip);
        rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.22 * dip, 0, 0));
        rotateFromBind(rig, rig.left.hip, -(0.22 * dip + thighT), 0.05, 0);
        rotateFromBind(rig, rig.left.knee, thighT + shinT, 0, 0);
        rotateFromBind(rig, rig.left.ankle, -shinT, 0, 0);

        // Non-working leg extended cleanly straight forward above mat
        rotateFromBind(rig, rig.right.hip, -(0.65 + 0.92 * dip), -0.06, 0);
        rotateFromBind(rig, rig.right.knee, 0.08, 0, 0);
        rotateFromBind(rig, rig.right.ankle, 0.14, 0, 0);
      } else if (isCurtsey) {
        const thighT = 0.45 + 0.95 * dip;
        const shinT = 0.12 + 0.20 * dip;
        const hipY = ANKLE_HEIGHT + SHIN_LEN * Math.cos(shinT) + THIGH_LEN * Math.cos(thighT);
        rig.pelvis.position.set(0, hipY, -0.04 * dip);
        rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.14 * dip, 0, 0));
        rotateFromBind(rig, rig.left.hip, -(0.14 * dip + thighT), 0.06, 0);
        rotateFromBind(rig, rig.left.knee, thighT + shinT, 0, 0);
        rotateFromBind(rig, rig.left.ankle, -shinT, 0, 0);

        // Back right leg crosses diagonally behind supporting left ankle
        rotateFromBind(rig, rig.right.hip, 0.36 + 0.22 * dip, 0.56 * dip, 0.36 * dip);
        rotateFromBind(rig, rig.right.knee, 0.28 + 0.72 * dip, 0, 0);
        rotateFromBind(rig, rig.right.ankle, -0.32 * dip, 0, 0);
      } else {
        const thighT = 0.46 + 0.98 * dip;
        const shinT = 0.12 + 0.22 * dip;
        const hipY = ANKLE_HEIGHT + SHIN_LEN * Math.cos(shinT) + THIGH_LEN * Math.cos(thighT);
        rig.pelvis.position.set(0, hipY + jumpLift, -0.04 * dip);
        rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.14 * dip, 0, 0));
        rotateFromBind(rig, rig.left.hip, -(0.14 * dip + thighT), 0.06, 0);
        rotateFromBind(rig, rig.left.knee, thighT + shinT, 0, 0);
        rotateFromBind(rig, rig.left.ankle, -shinT, 0, 0);

        // Ground back knee toward floor keeping back toes low near mat (never floating behind glute)
        rotateFromBind(rig, rig.right.hip, 0.28 + 0.08 * dip, -0.06, 0);
        rotateFromBind(rig, rig.right.knee, 0.24 + 0.74 * dip, 0, 0);
        rotateFromBind(rig, rig.right.ankle, -0.35 * dip, 0, 0);
      }

      // Ground lowest ankle cleanly at floor level (+0.084m + jumpLift -> footVertMinY >= +0.002m)
      rig.pelvis.updateMatrixWorld(true);
      rig.left.ankle.getWorldPosition(vDir1);
      rig.right.ankle.getWorldPosition(vDir2);
      const minAnkY = isPistol ? vDir1.y : Math.min(vDir1.y, vDir2.y);
      rig.pelvis.position.y += 0.095 + jumpLift - minAnkY;
      rig.pelvis.updateMatrixWorld(true);
      rig.left.shoulder.getWorldPosition(vShLWorld);

      if (spec.propMode === 'barbell') {
        vWTargetL.set(0.32, vShLWorld.y + 0.04, vShLWorld.z - 0.06);
        vWTargetR.set(-0.32, vShLWorld.y + 0.04, vShLWorld.z - 0.06);
        vPoleL.set(0.45, -0.65, -0.58);
        vPoleR.set(-0.45, -0.65, -0.58);
        vFingerL.set(0, 0.94, 0.34);
        vPalmDirL.set(0, -0.34, 0.94);
        solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
        solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerL, vPalmDirL, 1.0);
        snapActiveBarOrDumbbell(rig, spec.propMode);
      } else if (spec.propMode === 'dumbbells') {
        vWTargetL.set(0.26, rig.pelvis.position.y - 0.04, vShLWorld.z + 0.02);
        vWTargetR.set(-0.26, rig.pelvis.position.y - 0.04, vShLWorld.z + 0.02);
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
        vWTargetL.set(0.24, 1.15 - 0.30 * dip + jumpLift, 0.36 * dip + 0.14);
        vWTargetR.set(-0.24, 1.15 - 0.30 * dip + jumpLift, 0.36 * dip + 0.14);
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
      rotateFromBind(rig, rig.left.ankle, -(0.05 - 0.34 * walk + 0.44 * Math.max(0, walk)) * 0.85, 0, 0);
      rotateFromBind(rig, rig.right.hip, 0.34 * walk, 0, 0);
      rotateFromBind(rig, rig.right.knee, 0.44 * Math.max(0, -walk), 0, 0);
      rotateFromBind(rig, rig.right.ankle, -(0.05 + 0.34 * walk + 0.44 * Math.max(0, -walk)) * 0.85, 0, 0);
      rig.pelvis.updateMatrixWorld(true);
      rig.left.ankle.getWorldPosition(vDir1);
      rig.right.ankle.getWorldPosition(vDir2);
      rig.pelvis.position.y += 0.105 - Math.min(vDir1.y, vDir2.y);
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
    rig.pelvis.updateMatrixWorld(true);
    rig.left.shoulder.getWorldPosition(vShLWorld);
    if (spec.variant === 'goblet') {
      // Cupped single vertical goblet dumbbell held high against sternum (zero bench)
      vWTargetL.set(0.055, vShLWorld.y - 0.08, vShLWorld.z + 0.24);
      vWTargetR.set(-0.055, vShLWorld.y - 0.08, vShLWorld.z + 0.24);
      vPoleL.set(0.32, -0.55, -0.78);
      vPoleR.set(-0.32, -0.55, -0.78);
      vFingerL.set(-0.35, 0.35, 0.86);
      vFingerR.set(0.35, 0.35, 0.86);
      vPalmDirL.set(0, 0.92, -0.38);
      solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 0.45);
      solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerR, vPalmDirL, 0.45);
      snapActiveBarOrDumbbell(rig, 'bench_dumbbell_single');
      rig.props.dumbbellR.visible = false;
    } else if (spec.propMode === 'barbell') {
      const isFront = spec.variant === 'front';
      const isOverhead = spec.variant === 'overhead';
      const barOffZ = isFront ? 0.22 : isOverhead ? -0.02 : -0.10;
      const barOffY = isOverhead ? 0.54 : isFront ? 0.06 : 0.03;
      vWTargetL.set(isFront ? 0.25 : 0.32, vShLWorld.y + barOffY, vShLWorld.z + barOffZ);
      vWTargetR.set(isFront ? -0.25 : -0.32, vShLWorld.y + barOffY, vShLWorld.z + barOffZ);
      vPoleL.set(isFront ? 0.28 : 0.48, isFront ? 0.15 : -0.65, isFront ? 0.92 : -0.55);
      vPoleR.set(isFront ? -0.28 : -0.48, isFront ? 0.15 : -0.65, isFront ? 0.92 : -0.55);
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

  // === DEADLIFT / ROMANIAN DEADLIFT / SINGLE-LEG RDL / GOOD MORNING ===
  if (a === 'deadlift') {
    if (spec.variant === 'single_leg') {
      const hinge = 1.05 * d;
      const thighT = 0.04 + 0.12 * d;
      const shinT = 0.04 + 0.12 * d;
      const hipY = ANKLE_HEIGHT + SHIN_LEN * Math.cos(shinT) + THIGH_LEN * Math.cos(thighT);
      rig.pelvis.position.set(0, hipY, -0.04 * d);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(hinge, 0, 0));
      rotateFromBind(rig, rig.left.hip, -(hinge + thighT), 0.04, 0);
      rotateFromBind(rig, rig.left.knee, thighT + shinT, 0, 0);
      rotateFromBind(rig, rig.left.ankle, -shinT, 0, 0);
      // Trail free leg straight behind in horizontal T-balance & anchor supporting left foot on floor
      rotateFromBind(rig, rig.right.hip, 0.14 * d, -0.04, 0);
      rotateFromBind(rig, rig.right.knee, 0.08, 0, 0);
      rig.pelvis.updateMatrixWorld(true);
      rig.left.ankle.getWorldPosition(vDir1);
      rig.pelvis.position.y += 0.092 - vDir1.y;
      const hy = 0.86 - 0.44 * d;
      vWTargetL.set(0.24, hy, 0.24 + 0.08 * d);
      vWTargetR.set(-0.24, hy, 0.24 + 0.08 * d);
      vPoleL.set(0.28, 0.15, -0.95);
      vPoleR.set(-0.28, 0.15, -0.95);
      vFingerL.set(0, -0.94, 0.34);
      vPalmDirL.set(0, -0.34, -0.94);
      solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
      solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerL, vPalmDirL, 1.0);
      snapActiveBarOrDumbbell(rig, spec.propMode);
      return;
    }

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
    if (spec.propMode.startsWith('cable_')) {
      rig.props.cableRig.tower.position.set(0, 0, 0.35);
      snapCablesToHands(rig, false);
    }
    snapActiveBarOrDumbbell(rig, spec.propMode);
    return;
  }

    // Glute Bridge / Pelvic Tilt / Single-Leg March (ankles & scapula cleanly supported on mat >= +0.002m)
    if (a === 'glute_bridge') {
      const lift = d;
      rig.pelvis.position.set(0, 0.21 + 0.20 * lift, 0.16);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(-Math.PI / 2 - 0.34 * lift, 0, 0));
      rotateFromBind(rig, rig.spine, 0.06 * lift, 0, 0);
      rotateFromBind(rig, rig.chest, 0.04 * (1 - lift) + 0.06 * lift, 0, 0);
      const alt = Math.sin(activeTime * 2.8);
      const marchL = spec.variant === 'march' ? Math.max(0, alt) : 0;
      const marchR = spec.variant === 'march' ? Math.max(0, -alt) : 0;
      vWTargetL.set(0.16, 0.088 + 0.22 * marchL, 0.62 + 0.10 * marchL);
      vWTargetR.set(-0.16, 0.088 + 0.22 * marchR, 0.62 + 0.10 * marchR);
      vPoleL.set(0.16, 0.90, 0.25);
      vPoleR.set(-0.16, 0.90, 0.25);
      vFingerL.set(0, 1, 0);
      vPalmDirL.set(0, 0, 1);
      solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL, vFingerL, vPalmDirL);
      solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR, vFingerL, vPalmDirL);
      if (spec.propMode === 'barbell') {
        vWTargetL.set(0.28, 0.28 + 0.20 * lift, 0.20);
        vWTargetR.set(-0.28, 0.28 + 0.20 * lift, 0.20);
        vPoleL.set(0.45, -0.35, -0.75);
        vPoleR.set(-0.45, -0.35, -0.75);
        vFingerL.set(0, 0.94, 0.34);
        vPalmDirL.set(0, -0.34, 0.94);
        solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 1.0);
        solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerL, vPalmDirL, 1.0);
        snapBarToPalms(rig, rig.props.barbell);
      } else {
        vWTargetL.set(0.28, 0.072, 0.08);
        vWTargetR.set(-0.28, 0.072, 0.08);
        vPoleL.set(0.45, 0.3, -0.8);
        vPoleR.set(-0.45, 0.3, -0.8);
        solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vPushFwd, vPushDown);
        solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vPushFwd, vPushDown);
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
      rig.pelvis.updateMatrixWorld(true);
      rig.right.ankle.getWorldPosition(vDir2);
      rig.pelvis.position.y += 0.095 - vDir2.y;
      vWTargetL.set(0.28, 0.94, 0.06);
      vWTargetR.set(-0.28, 0.94, 0.06);
      vPoleL.set(0.32, 0, -0.94);
      vPoleR.set(-0.32, 0, -0.94);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
      return;
    }
    if (a === 'leg_curl' && spec.variant === 'ghr') {
      // Kneeling Nordic / Glute-Ham Raise pitching torso cleanly forward from grounded knees (y >= 0.095m)
      const pitch = 0.08 + 0.56 * d;
      rig.pelvis.position.set(0, 0.54 - 0.08 * d, -0.16 + 0.30 * d);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(pitch, 0, 0));
      rotateFromBind(rig, rig.spine, -0.06, 0, 0);
      for (const [side, s] of [
        [rig.left, 1],
        [rig.right, -1],
      ] as const) {
        rotateFromBind(rig, side.hip, -0.10, s * 0.06, 0);
        rotateFromBind(rig, side.knee, 1.54 - pitch, 0, 0);
        rotateFromBind(rig, side.ankle, -1.16, 0, 0);
      }
      rig.pelvis.updateMatrixWorld(true);
      rig.left.knee.getWorldPosition(vDir1);
      rig.left.ankle.getWorldPosition(vDir2);
      rig.pelvis.position.y += 0.120 - Math.min(vDir1.y, vDir2.y);
      vWTargetL.set(0.24, rig.pelvis.position.y + 0.24, rig.pelvis.position.z + 0.36);
      vWTargetR.set(-0.24, rig.pelvis.position.y + 0.24, rig.pelvis.position.z + 0.36);
      vPoleL.set(0.38, -0.3, -0.86);
      vPoleR.set(-0.38, -0.3, -0.86);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
      return;
    }
    if (a === 'leg_curl' && !spec.propMode.includes('bench')) {
      // Prone lying leg curl (pelvis & insteps clear atop mat so shins/toes never sink < 0)
      rig.pelvis.position.set(0, 0.20, 0.10);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(Math.PI / 2 - 0.04, 0, 0));
      rotateFromBind(rig, rig.spine, -0.14, 0, 0);
      rotateFromBind(rig, rig.chest, -0.14, 0, 0);
      rotateFromBind(rig, rig.left.knee, 0.15 + 1.48 * d, 0, 0);
      rotateFromBind(rig, rig.right.knee, 0.15 + 1.48 * d, 0, 0);
      rotateFromBind(rig, rig.left.ankle, -1.16, 0, 0);
      rotateFromBind(rig, rig.right.ankle, -1.16, 0, 0);
      vWTargetL.set(0.24, 0.060, 0.45);
      vWTargetR.set(-0.24, 0.060, 0.45);
      vPoleL.set(0.4, 0.6, -0.6);
      vPoleR.set(-0.4, 0.6, -0.6);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vPushFwd, vPushDown);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vPushFwd, vPushDown);
      return;
    }
    if (a === 'hip_abduction' && spec.sideLying) {
      // Side-lying along -X torso axis: bottom right side grounded atop floor while top left (or bottom right behind top) moves cleanly above y=0
      const isAdduction = spec.variant === 'adduction';
      rig.pelvis.position.set(0, 0.32, 0.04);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0, 0, Math.PI / 2 - 0.14));
      rotateFromBind(rig, rig.spine, 0, 0, -0.14);
      rotateFromBind(rig, rig.chest, 0, 0, -0.12);
      if (isAdduction) {
        rotateFromBind(rig, rig.left.hip, -0.82, 0.18, 0.18);
        rotateFromBind(rig, rig.left.knee, 1.32, 0, 0);
        rotateFromBind(rig, rig.right.hip, 0.06, 0, 0.06 + 0.36 * d);
      } else {
        rotateFromBind(rig, rig.left.hip, 0, 0, 0.68 * d);
        rotateFromBind(rig, rig.right.hip, 0, 0, 0.08);
      }
      rig.pelvis.updateMatrixWorld(true);
      rig.left.ankle.getWorldPosition(vDir1);
      rig.right.ankle.getWorldPosition(vDir2);
      rig.left.shoulder.getWorldPosition(vShLWorld);
      rig.right.shoulder.getWorldPosition(vShRWorld);
      const minSideY = Math.min(vDir1.y, vDir2.y, vShLWorld.y, vShRWorld.y);
      if (minSideY < 0.10) rig.pelvis.position.y += 0.10 - minSideY;
      rig.pelvis.updateMatrixWorld(true);
      rig.right.shoulder.getWorldPosition(vShRWorld);
      vWTargetL.set(-0.22, rig.pelvis.position.y + 0.16, 0.18);
      vWTargetR.set(vShRWorld.x - 0.12, 0.085, 0.22);
      vPoleL.set(-0.1, 0.65, -0.5);
      vPoleR.set(-0.7, 0.4, -0.5);
      vFingerL.set(0, 0.2, 0.98);
      vPalmDirL.set(0, -0.98, 0.2);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vFingerL, vPalmDirL);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vPushFwd, vPushDown);
      return;
    }
    if (a === 'hip_abduction' && !spec.propMode.startsWith('bench')) {
      rig.pelvis.position.set(0, 0.915, 0);
      if (spec.variant === 'extension') {
        rig.props.cableRig.tower.position.set(0, 0, 0.55);
        rotateFromBind(rig, rig.left.hip, 0.12 + 0.52 * d, 0, 0);
        rotateFromBind(rig, rig.left.knee, 0.14, 0, 0);
        rig.pelvis.updateMatrixWorld(true);
        rig.right.ankle.getWorldPosition(vDir2);
        rig.pelvis.position.y += 0.092 - vDir2.y;
        vWTargetL.set(0.20, 1.12, 0.34);
        vWTargetR.set(-0.20, 1.12, 0.34);
        vPoleL.set(0.32, -0.2, -0.92);
        vPoleR.set(-0.32, -0.2, -0.92);
        solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
        solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
        if (spec.propMode.startsWith('cable_')) snapCableToAnkle(rig, rig.left.ankle);
        return;
      }
      if (spec.variant === 'adduction' && spec.propMode.startsWith('cable_')) {
        rig.props.cableRig.tower.position.set(0.65, 0, 0);
        rotateFromBind(rig, rig.left.hip, -0.14, 0.12, -0.34 * d);
        rig.pelvis.updateMatrixWorld(true);
        rig.right.ankle.getWorldPosition(vDir2);
        rig.pelvis.position.y += 0.092 - vDir2.y;
        vWTargetL.set(0.30, 0.94, 0.05);
        vWTargetR.set(-0.26, 0.94, 0.05);
        vPoleL.set(0.35, 0, -0.92);
        vPoleR.set(-0.35, 0, -0.92);
        solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
        solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
        snapCableToAnkle(rig, rig.left.ankle);
        return;
      }
      rotateFromBind(rig, rig.left.hip, 0, 0, 0.70 * d);
      vWTargetL.set(0.30, 0.96, 0.06);
      vWTargetR.set(-0.30, 0.96, 0.06);
      vPoleL.set(0.38, 0, -0.9);
      vPoleR.set(-0.38, 0, -0.9);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
      return;
    }

    const seatTilt = a === 'leg_press' ? 0.82 : spec.benchTiltRad || 1.48;
    poseSeatedOrRecliningBench(rig, seatTilt);
    if (a === 'calf_raise_seated') {
      // Balls/toes remain grounded on floor while heels & knees drive +0.062m upward via solveLegIK
      const calfLift = 0.062 * d;
      vWTargetL.set(0.18, 0.088 + calfLift, 0.36);
      vWTargetR.set(-0.18, 0.088 + calfLift, 0.36);
      vPoleL.set(0.18, 0.48 + calfLift * 1.4, 0.92);
      vPoleR.set(-0.18, 0.48 + calfLift * 1.4, 0.92);
      vFingerL.set(0, 0.94, 0.34 * d).normalize();
      vPalmDirL.set(0, -0.22 * d, 0.97).normalize();
      solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL, vFingerL, vPalmDirL);
      solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR, vFingerL, vPalmDirL);
    } else {
      for (const [side, s] of [
        [rig.left, 1],
        [rig.right, -1],
      ] as const) {
        if (a === 'leg_press') {
          rotateFromBind(rig, side.hip, -1.78 + 0.56 * d, s * 0.10, 0);
          rotateFromBind(rig, side.knee, 1.68 - 1.38 * d, 0, 0);
        } else if (a === 'leg_extension') {
          rotateFromBind(rig, side.hip, -1.52, s * 0.06, 0);
          rotateFromBind(rig, side.knee, 1.52 * (1 - d) + 0.10 * d, 0, 0);
        } else if (a === 'leg_curl') {
          rotateFromBind(rig, side.hip, -1.52, s * 0.06, 0);
          rotateFromBind(rig, side.knee, 0.25 + 1.45 * d, 0, 0);
        } else if (a === 'hip_abduction') {
          const isAdd = spec.variant === 'adduction';
          const openAmt = isAdd ? 0.48 * (1 - d) : 0.06 + 0.54 * d;
          rotateFromBind(rig, side.hip, -1.52, s * openAmt, s * openAmt * 0.65);
          rotateFromBind(rig, side.knee, 1.48, 0, 0);
        }
      }
    }
    const seatedCalfLift = a === 'calf_raise_seated' ? 0.065 * d : 0;
    vWTargetL.set(0.24, 0.60 + seatedCalfLift, 0.18);
    vWTargetR.set(-0.24, 0.60 + seatedCalfLift, 0.18);
    vPoleL.set(0.35, -0.35, -0.85);
    vPoleR.set(-0.35, -0.35, -0.85);
    solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
    solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
    if (spec.propMode.startsWith('cable_')) {
      rig.props.cableRig.tower.position.set(0, 0, 0.35);
      snapCablesToHands(rig, false);
    }
    snapActiveBarOrDumbbell(rig, spec.propMode);
    return;
  }

  // === STANDING / DONKEY CALF RAISE ===
  if (a === 'calf_raise_standing') {
    const raise = d;
    if (spec.variant === 'donkey') {
      rig.pelvis.position.set(0, 0.915 + 0.095 * raise, -0.06);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.84, 0, 0));
      rotateFromBind(rig, rig.left.hip, -0.84, 0, 0);
      rotateFromBind(rig, rig.left.ankle, 0.58 * raise, 0, 0);
      // Tuck right foot loosely behind working ankle for one-leg donkey calf raise
      rotateFromBind(rig, rig.right.hip, -0.78, 0, 0);
      rotateFromBind(rig, rig.right.knee, 1.05, 0, 0);
      // Brace palms naturally on upper thighs/hips for donkey balance
      vWTargetL.set(0.18, 0.72 + 0.05 * raise, 0.24);
      vWTargetR.set(-0.18, 0.72 + 0.05 * raise, 0.24);
      vPoleL.set(0.42, -0.15, -0.88);
      vPoleR.set(-0.42, -0.15, -0.88);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
      return;
    }
    rig.pelvis.position.set(0, 0.915 + 0.085 * raise, 0);
    rotateFromBind(rig, rig.left.ankle, 0.52 * raise, 0, -0.02);
    if (spec.variant === 'single') {
      rotateFromBind(rig, rig.right.hip, 0.08, 0, 0);
      rotateFromBind(rig, rig.right.knee, 1.18, 0, 0);
    } else {
      rotateFromBind(rig, rig.right.ankle, 0.52 * raise, 0, 0.02);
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
    if (spec.propMode.startsWith('cable_')) {
      rig.props.cableRig.tower.position.set(0, 0, 0.35);
      snapCablesToHands(rig, false);
    }
    snapActiveBarOrDumbbell(rig, spec.propMode);
    return;
  }

  // === STANDING / SEATED OVERHEAD PRESS / ARNOLD PRESS / CUBAN PRESS / ONE-ARM PRESS ===
  if (a === 'overhead_press') {
    if (spec.variant === 'cuban') {
      // Authentic 3-Phase Dumbbell Cuban Press:
      // 0.00..0.28: Upright Row up to high elbows -> 0.28..0.52: Scarecrow External Rotation -> 0.52..0.76: Overhead Press -> reverse down
      const pN = (((activeTime % spec.tempoSec) + spec.tempoSec) % spec.tempoSec) / spec.tempoSec;
      rig.pelvis.updateMatrixWorld(true);
      rig.left.shoulder.getWorldPosition(vShLWorld);
      rig.right.shoulder.getWorldPosition(vShRWorld);
      const shY = vShLWorld.y;
      for (const [side, s] of [
        [rig.left, 1],
        [rig.right, -1],
      ] as const) {
        const shW = s > 0 ? vShLWorld : vShRWorld;
        const targ = s > 0 ? vWTargetL : vWTargetR;
        const pole = s > 0 ? vPoleL : vPoleR;
        let hx = s * 0.24;
        let hy = shY - 0.44;
        let hz = 0.14;
        if (pN < 0.22) {
          const t = smoothstep(0.02, 0.22, pN);
          hx = s * (0.20 + 0.09 * t);
          hy = shY - 0.44 + 0.26 * t;
          hz = 0.14 + 0.04 * t;
          pole.set(s * 0.55, 0.72, -0.42);
          vFingerL.set(0, -0.82, -0.56);
          vPalmDirL.set(0, -0.56, 0.82);
        } else if (pN < 0.46) {
          // Scarecrow external rotation: elbows pinned at shoulder height, forearms arc backward-and-up to vertical
          const t = smoothstep(0.22, 0.46, pN);
          const rotAng = -Math.PI / 2 + Math.PI * 0.95 * t;
          hx = s * 0.30;
          hy = shY + 0.02 + Math.sin(rotAng) * 0.23;
          hz = 0.05 + Math.cos(rotAng) * 0.14;
          pole.set(s * 0.85, 0.10, -0.48);
          vFingerL.set(0, Math.sin(rotAng), Math.cos(rotAng)).normalize();
          vPalmDirL.set(0, -Math.cos(rotAng), Math.sin(rotAng)).normalize();
        } else if (pN < 0.72) {
          const t = smoothstep(0.46, 0.72, pN);
          const pr = t < 0.65 ? t / 0.65 : 1 - (t - 0.65) / 0.35;
          hx = s * (0.30 - 0.08 * pr);
          hy = shY + 0.25 + 0.28 * pr;
          hz = 0.05;
          pole.set(s * 0.65, -0.40, 0.62);
          vFingerL.set(0, 0.94, 0.34);
          vPalmDirL.set(0, -0.34, 0.94);
        } else if (pN < 0.88) {
          const t = smoothstep(0.72, 0.88, pN);
          const rotAng = Math.PI * 0.45 - Math.PI * 0.95 * t;
          hx = s * 0.30;
          hy = shY + 0.02 + Math.sin(rotAng) * 0.23;
          hz = 0.05 + Math.cos(rotAng) * 0.14;
          pole.set(s * 0.85, 0.10, -0.48);
          vFingerL.set(0, Math.sin(rotAng), Math.cos(rotAng)).normalize();
          vPalmDirL.set(0, -Math.cos(rotAng), Math.sin(rotAng)).normalize();
        } else {
          const t = smoothstep(0.88, 1.0, pN);
          hx = s * (0.29 - 0.09 * t);
          hy = shY - 0.18 - 0.26 * t;
          hz = 0.18 - 0.04 * t;
          pole.set(s * 0.55, 0.72, -0.42);
          vFingerL.set(0, -0.82, -0.56);
          vPalmDirL.set(0, -0.56, 0.82);
        }
        targ.set(clamp(hx, -0.34, 0.34), Math.max(shW.y - 0.48, hy), hz);
        solveArmIKForPalm(rig, side, targ, pole, vFingerL, vPalmDirL, 1.0);
      }
      snapActiveBarOrDumbbell(rig, spec.propMode);
      return;
    }

    const isSeated = spec.seated || spec.propMode.startsWith('bench');
    const isArnold = spec.variant === 'arnold';
    const isSingle = spec.variant === 'single';
    const isWidePress = spec.variant === 'wide';
    if (isSeated) {
      poseSeatedOrRecliningBench(rig, 1.24);
    }
    rig.pelvis.updateMatrixWorld(true);
    rig.left.shoulder.getWorldPosition(vShLWorld);
    rig.right.shoulder.getWorldPosition(vShRWorld);
    const shY = vShLWorld.y;

    for (const [side, s, di] of [
      [rig.left, 1, dL],
      [rig.right, -1, dR],
    ] as const) {
      const targ = s > 0 ? vWTargetL : vWTargetR;
      const pole = s > 0 ? vPoleL : vPoleR;
      if (isSingle && s > 0) {
        // Non-working left arm rests calmly at hip/waist
        targ.set(0.25, shY - 0.46, 0.08);
        pole.set(0.32, 0.15, -0.92);
        vFingerL.set(-0.22, -0.97, 0.08);
        vPalmDirL.set(-0.97, 0.22, 0);
        solveArmIKForPalm(rig, side, targ, pole, vFingerL, vPalmDirL, 0.1);
        continue;
      }
      if (isArnold) {
        // Arnold Press: supinated narrow in front of chest at d=0 -> rotates outward while pressing overhead to pronated lockout
        const rotT = smoothstep(0.05, 0.65, di);
        const hx = s * (0.14 + 0.14 * Math.sin(rotT * Math.PI * 0.65));
        const hy = shY + 0.02 + 0.51 * di;
        const hz = 0.25 * (1 - rotT) + 0.03 * rotT;
        targ.set(hx, hy, hz);
        pole.set(s * (0.18 + 0.42 * rotT), -0.45, 0.85 * (1 - rotT) + 0.52 * rotT);
        vFingerL.set(0, 0.94, 0.34);
        vPalmDirL.set(-s * Math.sin(rotT * Math.PI * 0.5) * 0.4, -0.34, -Math.cos(rotT * Math.PI)).normalize();
        solveArmIKForPalm(rig, side, targ, pole, vFingerL, vPalmDirL, 1.0);
        continue;
      }
      const startW = isWidePress ? 0.38 : 0.28;
      const hx = s * (startW - 0.06 * di);
      const hy = shY + 0.03 + 0.51 * di; // +0.54m overhead lockout (~160 deg elbow)
      const hz = (isSeated ? 0.06 : 0.12) - 0.08 * di;
      targ.set(hx, hy, hz);
      pole.set(s * 0.55, -0.5, 0.65);
      vFingerL.set(0, 0.94, 0.34);
      vPalmDirL.set(0, -0.34, 0.94);
      solveArmIKForPalm(rig, side, targ, pole, vFingerL, vPalmDirL, 1.0);
    }
    snapActiveBarOrDumbbell(rig, spec.propMode);
    if (isSingle) rig.props.dumbbellL.visible = false;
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
    if (a === 'shrug') {
      // Smooth trapezius/clavicle shrug without sharp shoulder-socket mesh cutting: split lift gently across chest + shoulder + straight-arm reach
      const liftD = d;
      const bpChest = rig.bindPoses[rig.chest.name];
      if (bpChest) {
        rig.chest.position.set(bpChest.pos.x, bpChest.pos.y + 0.014 * liftD, bpChest.pos.z - 0.005 * liftD);
      }
      rotateFromBind(rig, rig.chest, -0.04 * liftD, 0, 0);
      rotateFromBind(rig, rig.neck, -0.05 * liftD, 0, 0);
      for (const [side, s] of [
        [rig.left, 1],
        [rig.right, -1],
      ] as const) {
        const bpSh = rig.bindPoses[side.shoulder.name];
        if (bpSh) {
          side.shoulder.position.set(bpSh.pos.x, bpSh.pos.y + 0.026 * liftD, bpSh.pos.z - 0.008 * liftD);
        }
        rotateFromBind(rig, side.shoulder, 0, 0, s * -0.04 * liftD);
      }
      rig.pelvis.updateMatrixWorld(true);
      rig.left.shoulder.getWorldPosition(vShLWorld);
      rig.right.shoulder.getWorldPosition(vShRWorld);
      for (const [side, s] of [
        [rig.left, 1],
        [rig.right, -1],
      ] as const) {
        const shW = s > 0 ? vShLWorld : vShRWorld;
        const targ = s > 0 ? vWTargetL : vWTargetR;
        const pole = s > 0 ? vPoleL : vPoleR;
        targ.set(
          shW.x + s * 0.048,
          shW.y - 0.576,
          spec.propMode === 'barbell' ? 0.16 : shW.z + 0.025
        );
        pole.set(s * 0.30, 0.15, -0.95);
        vFingerL.set(s * -0.22, -0.97, 0.08);
        vPalmDirL.set(s * -0.97, 0.22, 0);
        solveArmIKForPalm(rig, side, targ, pole, vFingerL, vPalmDirL, 1.0);
      }
      snapActiveBarOrDumbbell(rig, spec.propMode);
      if (spec.propMode.startsWith('cable_')) snapCablesToHands(rig, false);
      return;
    }

    const isRear = a === 'rear_delt_fly';
    const isRearSeatedOrCable = isRear && (spec.seated || spec.standing || spec.propMode === 'cable_mid');
    const isSeated = (spec.seated || spec.propMode.startsWith('bench')) && !(isRear && !spec.seated);
    if (isSeated) {
      poseSeatedOrRecliningBench(rig, 1.16);
    } else if (isRear && spec.standing) {
      // Standing cable cross-over reverse fly facing cable tower
      rig.props.cableRig.tower.position.set(0, 0, 0.62);
      rig.pelvis.position.set(0, 0.915, 0);
    } else if (isRear) {
      // Bent-over rear delt fly / barbell rear delt row: flat parallel hinge & grounded feet via solveLegIK
      const isBarRear = spec.propMode === 'barbell';
      rig.pelvis.position.set(0, 0.78, -0.16);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(isBarRear ? 1.32 : 1.06, 0, 0));
      rotateFromBind(rig, rig.spine, -0.04, 0, 0);
      rotateFromBind(rig, rig.chest, -0.04, 0, 0);
      rotateFromBind(rig, rig.neck, -0.32, 0, 0);
      vWTargetL.set(0.145, 0.080, 0.04);
      vWTargetR.set(-0.145, 0.080, 0.04);
      vPoleL.set(0.15, 0.35, 0.92);
      vPoleR.set(-0.15, 0.35, 0.92);
      vFingerL.set(0, 1, 0);
      vPalmDirL.set(0, 0, 1);
      solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL, vFingerL, vPalmDirL);
      solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR, vFingerL, vPalmDirL);
    }

    rig.pelvis.updateMatrixWorld(true);
    rig.left.shoulder.getWorldPosition(vShLWorld);
    rig.right.shoulder.getWorldPosition(vShRWorld);
    const shoulderY = vShLWorld.y;
    const armLen = 0.50;
    for (const [side, s, di] of [
      [rig.left, 1, dL],
      [rig.right, -1, dR],
    ] as const) {
      const shW = s > 0 ? vShLWorld : vShRWorld;
      let hx = s * 0.24;
      let hy = shoulderY - 0.44;
      let hz = 0.08;
      const pole = s > 0 ? vPoleL : vPoleR;
      if (a === 'lateral_raise') {
        const th = 0.14 + 1.38 * di;
        hx = shW.x + s * (0.04 + armLen * Math.sin(th));
        hy = shW.y - armLen * Math.cos(th);
        hz = shW.z + 0.08 + 0.05 * di;
        pole.set(s * 0.32, -0.15, -0.92);
        // Pronated palms face INWARD at hang -> DOWNWARD at top lateral T
        vFingerL.set(s * Math.sin(th), -Math.cos(th), 0.12).normalize();
        vPalmDirL.set(-s * Math.cos(th), -Math.sin(th), 0).normalize();
      } else if (a === 'front_raise') {
        const th = 0.44 + 1.12 * di;
        hx = isSeated ? s * 0.27 : s * (spec.propMode === 'barbell' ? 0.24 : 0.19);
        hy = shW.y - armLen * Math.cos(th);
        hz = shW.z + armLen * Math.sin(th) + (isSeated ? 0.06 * (1 - di) : 0.02);
        pole.set(s * 0.42, -0.25, -0.86);
        // Pronated palms clear in front of thighs (never clipping inside quads) -> overhead shoulder level
        vFingerL.set(0, -Math.cos(th), Math.sin(th)).normalize();
        vPalmDirL.set(0, -Math.sin(th), -Math.cos(th)).normalize();
      } else if (isRearSeatedOrCable) {
        // Standing cable cross-over reverse fly / seated lever reverse fly: sweep horizontally from in-front-of-chest wide back into a reverse T
        const th = -0.32 + 1.72 * di;
        hx = s * (0.14 + 0.44 * Math.sin(Math.max(0, th)));
        hy = shoulderY - 0.04;
        hz = shW.z + 0.46 * Math.cos(th);
        pole.set(s * 0.48, 0.25, -0.84);
        vFingerL.set(s * Math.sin(Math.max(0, th)), -0.15, Math.cos(th)).normalize();
        vPalmDirL.set(-s * Math.cos(th), -0.15, Math.sin(Math.max(0, th))).normalize();
      } else if (a === 'rear_delt_fly') {
        if (spec.propMode === 'barbell') {
          // Barbell rear delt row: wide grip, flared perpendicular elbows pulling barbell toward upper chest
          hx = s * 0.36;
          hy = shW.y - 0.54 + 0.34 * di;
          hz = shW.z + 0.03;
          pole.set(s * 0.85, 0.52, 0.05);
          vFingerL.set(0, -0.78, -0.62);
          vPalmDirL.set(0, 0.62, -0.78);
        } else {
          const th = 0.14 + 1.36 * di;
          hx = s * (0.18 + 0.46 * Math.sin(th));
          hy = shW.y - 0.48 * Math.cos(th);
          hz = shW.z + 0.04;
          pole.set(s * 0.55, 0.45, -0.68);
          vFingerL.set(s * Math.sin(th), -Math.cos(th), 0).normalize();
          vPalmDirL.set(-s * Math.cos(th), -Math.sin(th), 0).normalize();
        }
      } else if (a === 'upright_row') {
        hx = s * (0.14 + 0.05 * di);
        hy = shW.y - 0.48 + 0.40 * di;
        hz = 0.16;
        pole.set(s * 0.72, 0.68, -0.18);
        vFingerL.set(0, -0.75, 0.65);
        vPalmDirL.set(0, -0.65, -0.75);
      }
      const targ = s > 0 ? vWTargetL : vWTargetR;
      targ.set(hx, hy, hz);
      solveArmIKForPalm(rig, side, targ, pole, vFingerL, vPalmDirL, 1.0);
    }
    snapActiveBarOrDumbbell(rig, spec.propMode);
    if (spec.propMode.startsWith('cable_')) snapCablesToHands(rig, false);
    return;
  }

  // === BICEP CURL / PREACHER CURL / SPIDER CURL / ZOTTMAN / DRAG / WRIST CURL / GRIPPER ===
  if (a === 'bicep_curl' || a === 'preacher_curl' || a === 'wrist_curl') {
    const isWrist = a === 'wrist_curl';
    const isGrip = spec.variant === 'grip';
    const isPreacher = a === 'preacher_curl';
    const isSpider = spec.variant === 'spider';
    const isSingleCurl = spec.variant === 'single' || spec.variant === 'concentration';
    const isZottman = spec.variant === 'twist';
    const isDrag = spec.variant === 'reverse';
    const isInclineCurl = !isPreacher && !isWrist && !isSpider && spec.benchTiltRad > 0.3 && spec.benchTiltRad < 0.85;
    const isSeated = spec.seated || (spec.propMode.startsWith('bench') && !isSpider);

    if (isWrist && isGrip) {
      // Rhythmic gripper squeeze with forearm pump & finger wrap closure
      for (const [side, s, di] of [
        [rig.left, 1, dL],
        [rig.right, -1, dR],
      ] as const) {
        const targ = s > 0 ? vWTargetL : vWTargetR;
        const pole = s > 0 ? vPoleL : vPoleR;
        targ.set(s * 0.22, 1.06 + 0.08 * di, 0.34 + 0.03 * di);
        pole.set(s * 0.28, -0.35, -0.88);
        vFingerL.set(0, 0.20 + 0.28 * di, 0.96);
        vPalmDirL.set(-s * 0.92, 0.38, 0);
        solveArmIKForPalm(rig, side, targ, pole, vFingerL, vPalmDirL, 0.05 + 0.95 * di);
      }
      return;
    }

    if (isWrist && spec.propMode === 'none') {
      // Wrist Circles: arms comfortably bent forward at waist height, hands circling continuously 360 deg
      const theta = activeTime * 4.2;
      for (const [side, s] of [
        [rig.left, 1],
        [rig.right, -1],
      ] as const) {
        const targ = s > 0 ? vWTargetL : vWTargetR;
        const pole = s > 0 ? vPoleL : vPoleR;
        targ.set(s * (0.21 + 0.04 * Math.cos(theta)), 1.06 + 0.04 * Math.sin(theta), 0.34);
        pole.set(s * 0.26, -0.35, -0.88);
        vFingerL.set(s * 0.35 * Math.cos(theta), 0.35 * Math.sin(theta), 0.90).normalize();
        vPalmDirL.set(-s * 0.35 * Math.sin(theta), 0.90, -0.25 * Math.cos(theta)).normalize();
        solveArmIKForPalm(rig, side, targ, pole, vFingerL, vPalmDirL, 0.55);
      }
      return;
    }

    if (isSpider) {
      // EZ-Bar Spider Curl: chest face-down atop 0.58-rad incline backrest, legs straddling bench naturally untwisted behind
      const benchAng = 0.58;
      vY.set(0, Math.sin(benchAng), -Math.cos(benchAng));
      vZ.set(0, -Math.cos(benchAng), -Math.sin(benchAng));
      vX.crossVectors(vY, vZ).normalize();
      mW.makeBasis(vX, vY, vZ);
      rig.pelvis.position.set(0, 0.585, -0.02);
      rig.pelvis.quaternion.setFromRotationMatrix(mW);
      rotateFromBind(rig, rig.spine, -0.04, 0, 0);
      rotateFromBind(rig, rig.chest, -0.05, 0, 0);
      rotateFromBind(rig, rig.neck, -0.22, 0, 0);
      for (const [side, s] of [
        [rig.left, 1],
        [rig.right, -1],
      ] as const) {
        rotateFromBind(rig, side.hip, -0.40, s * -0.10, s * 0.24);
        rotateFromBind(rig, side.knee, 0.34, 0, 0);
        rotateFromBind(rig, side.ankle, -0.92, 0, 0);
      }
      rig.pelvis.updateMatrixWorld(true);
      rig.left.ankle.getWorldPosition(vDir1);
      rig.right.ankle.getWorldPosition(vDir2);
      const minAnkY = Math.min(vDir1.y, vDir2.y);
      if (minAnkY < 0.112) rig.pelvis.position.y += 0.112 - minAnkY;
    } else if (isSeated) {
      const tilt = isWrist ? 1.48 : isPreacher ? 1.38 : isInclineCurl ? 0.65 : 1.24;
      poseSeatedOrRecliningBench(rig, tilt);
      if (isPreacher || isWrist) {
        rotateFromBind(rig, rig.spine, 0.24, 0, 0);
        rotateFromBind(rig, rig.chest, 0.16, 0, 0);
      }
    } else if (isWrist && spec.propMode === 'cable_low') {
      // Cable Wrist Curl: seated/squat with feet firmly grounded via solveLegIK (zero <0 dipping!)
      rig.props.cableRig.tower.position.set(0, 0, 0.62);
      rig.pelvis.position.set(0, 0.62, -0.14);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.32, 0, 0));
      vWTargetL.set(0.16, 0.080, 0.10);
      vWTargetR.set(-0.16, 0.080, 0.10);
      vPoleL.set(0.16, 0.45, 0.88);
      vPoleR.set(-0.16, 0.45, 0.88);
      vFingerL.set(0, 1, 0);
      vPalmDirL.set(0, 0, 1);
      solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL, vFingerL, vPalmDirL);
      solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR, vFingerL, vPalmDirL);
    } else if (spec.variant === 'concentration' && !isSeated) {
      // Standing Dumbbell Concentration Curl: slight athletic forward hinge
      rig.pelvis.position.set(0, 0.86, -0.06);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.36, 0, 0));
      vWTargetL.set(0.15, 0.080, 0.06);
      vWTargetR.set(-0.15, 0.080, 0.06);
      vPoleL.set(0.15, 0.45, 0.88);
      vPoleR.set(-0.15, 0.45, 0.88);
      vFingerL.set(0, 1, 0);
      vPalmDirL.set(0, 0, 1);
      solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL, vFingerL, vPalmDirL);
      solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR, vFingerL, vPalmDirL);
    }

    rig.pelvis.updateMatrixWorld(true);
    rig.left.shoulder.getWorldPosition(vShLWorld);
    rig.right.shoulder.getWorldPosition(vShRWorld);
    const pN = (((activeTime % spec.tempoSec) + spec.tempoSec) % spec.tempoSec) / spec.tempoSec;
    const zottPronated = isZottman && pN > 0.46 && pN < 0.94;

    for (const [side, s, di] of [
      [rig.left, 1, dL],
      [rig.right, -1, dR],
    ] as const) {
      const shW = s > 0 ? vShLWorld : vShRWorld;
      const targ = s > 0 ? vWTargetL : vWTargetR;
      const pole = s > 0 ? vPoleL : vPoleR;

      if (isWrist) {
        // Wrists forward past knees, wide visible wrist flexion/extension
        const wristY = isSeated ? 0.62 + 0.10 * di : 0.72 + 0.10 * di;
        const wristZ = isSeated ? 0.47 : 0.36;
        targ.set(s * 0.22, wristY, wristZ);
        pole.set(s * 0.26, -0.35, -0.90);
        const tiltW = spec.reverseGrip ? -0.42 + 0.84 * di : 0.42 - 0.84 * di;
        vFingerL.set(0, tiltW, 0.92).normalize();
        vPalmDirL.set(0, spec.reverseGrip ? -0.95 : 0.95, spec.reverseGrip ? -tiltW : tiltW).normalize();
        solveArmIKForPalm(rig, side, targ, pole, vFingerL, vPalmDirL, 1.0);
        continue;
      }

      if (isSingleCurl && (isSpider ? s < 0 : s > 0)) {
        // Resting support hand on thigh/hip during one-arm & concentration curls
        targ.set(0.24, shW.y - 0.44, shW.z + 0.14);
        pole.set(0.32, 0.15, -0.92);
        vFingerL.set(-0.2, -0.94, 0.25);
        vPalmDirL.set(-0.92, 0.25, 0);
        solveArmIKForPalm(rig, side, targ, pole, vFingerL, vPalmDirL, 0.1);
        continue;
      }

      if (isSpider) {
        // Align directly beneath flipped prone shoulder shW.x so arms hang vertical (150+ deg) & curl cleanly up to chin
        targ.set(shW.x, shW.y - 0.54 + 0.34 * di, shW.z - 0.02 - 0.22 * di);
        pole.set(shW.x, -0.82, 0.50);
        const curlAng = 0.12 + 1.95 * di;
        vFingerL.set(0, -Math.cos(curlAng), -Math.sin(curlAng)).normalize();
        vPalmDirL.set(0, Math.sin(curlAng), -Math.cos(curlAng)).normalize();
        solveArmIKForPalm(rig, side, targ, pole, vFingerL, vPalmDirL, 1.0);
        continue;
      }

      if (isDrag) {
        // Barbell Drag Curl: elbows pull BACK behind torso while bar glides tightly vertical up torso
        targ.set(s * 0.23, shW.y - 0.54 + 0.30 * di, shW.z + 0.06);
        pole.set(s * 0.26, 0.45, -0.85);
        vFingerL.set(0, 0.15, 0.98);
        vPalmDirL.set(0, 0.98, -0.15);
        solveArmIKForPalm(rig, side, targ, pole, vFingerL, vPalmDirL, 1.0);
        continue;
      }

      // Dynamic elbow-pinned arc around true measured shoulder shW (ensures 50..162 deg full curl ROM on standing, incline, preacher, concentration!)
      const elOffY = isPreacher ? -0.16 : isInclineCurl ? -0.25 : -0.26;
      const elOffZ = isPreacher ? 0.19 : isInclineCurl ? -0.02 : 0.03;
      const curlAng = 0.16 + 2.02 * di;
      const r = 0.248;
      const hx = isSingleCurl && !isSeated ? -0.10 : s * (spec.propMode.includes('bar') || spec.propMode.includes('ez') ? 0.22 : 0.25);
      const hy = shW.y + elOffY - r * Math.cos(curlAng);
      const hz = shW.z + elOffZ + r * Math.sin(curlAng);
      targ.set(hx, hy, hz);
      pole.set(s * 0.28, -0.35, -0.90);
      if (spec.reverseGrip || zottPronated) {
        // Pronated overhand grip (Reverse Curl / Zottman lowering phase)
        vFingerL.set(0, -Math.cos(curlAng), Math.sin(curlAng)).normalize();
        vPalmDirL.set(0, -Math.sin(curlAng), -Math.cos(curlAng)).normalize();
      } else {
        vFingerL.set(0, 0.15, 0.98);
        vPalmDirL.set(0, 0.98, -0.15);
      }
      solveArmIKForPalm(rig, side, targ, pole, vFingerL, vPalmDirL, spec.propMode === 'none' ? 0.35 : 1.0);
    }
    snapActiveBarOrDumbbell(rig, spec.propMode);
    if (isSingleCurl && (spec.propMode === 'dumbbells' || spec.propMode === 'bench_dumbbells')) {
      rig.props.dumbbellL.visible = false;
    }
    if (spec.propMode.startsWith('cable_')) snapCablesToHands(rig, false);
    return;
  }

  // === TRICEPS PUSHDOWN / OVERHEAD EXTENSION / KICKBACK ===
  if (a === 'tricep_pushdown' || a === 'tricep_overhead' || a === 'tricep_kickback') {
    if (a === 'tricep_kickback') {
      // Grounded athletic hinge with pinned high elbows driving forearm cleanly from 86 deg down -> 166 deg horizontal lockout behind
      rig.pelvis.position.set(0, 0.80, -0.16);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(1.04, 0, 0));
      rotateFromBind(rig, rig.spine, -0.04, 0, 0);
      rotateFromBind(rig, rig.chest, -0.04, 0, 0);
      rotateFromBind(rig, rig.neck, -0.32, 0, 0);
      vWTargetL.set(0.145, 0.080, 0.04);
      vWTargetR.set(-0.145, 0.080, 0.04);
      vPoleL.set(0.15, 0.35, 0.92);
      vPoleR.set(-0.15, 0.35, 0.92);
      vFingerL.set(0, 1, 0);
      vPalmDirL.set(0, 0, 1);
      solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL, vFingerL, vPalmDirL);
      solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR, vFingerL, vPalmDirL);
      rig.pelvis.updateMatrixWorld(true);
      rig.left.shoulder.getWorldPosition(vShLWorld);
      rig.right.shoulder.getWorldPosition(vShRWorld);
      for (const [side, s, di] of [
        [rig.left, 1, dL],
        [rig.right, -1, dR],
      ] as const) {
        const shW = s > 0 ? vShLWorld : vShRWorld;
        const targ = s > 0 ? vWTargetL : vWTargetR;
        const pole = s > 0 ? vPoleL : vPoleR;
        const elY = shW.y - 0.04;
        const elZ = shW.z - 0.25;
        const kickAng = 1.48 * di; // 0 = vertical forearm down -> 1.48 rad = full backward horizontal lockout
        targ.set(s * 0.23, elY - 0.25 * Math.cos(kickAng), elZ - 0.25 * Math.sin(kickAng));
        pole.set(s * 0.24, 0.72, -0.65);
        vFingerL.set(0, -Math.cos(kickAng), -Math.sin(kickAng)).normalize();
        vPalmDirL.set(-s * 0.92, 0.35, 0);
        solveArmIKForPalm(rig, side, targ, pole, vFingerL, vPalmDirL, 1.0);
      }
      snapActiveBarOrDumbbell(rig, spec.propMode);
      if (spec.propMode.startsWith('cable_')) snapCablesToHands(rig, false);
      return;
    }

    if (a === 'tricep_pushdown') {
      // Full-ROM Cable Triceps Pushdown: grounded stance + level ankles + full elbow extension lockout (~155+ deg)
      rig.props.cableRig.tower.position.set(0, 0, 0.48);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.14, 0, 0));
      rotateFromBind(rig, rig.left.ankle, -0.14, 0, 0);
      rotateFromBind(rig, rig.right.ankle, -0.14, 0, 0);
      rig.pelvis.updateMatrixWorld(true);
      rig.left.ankle.getWorldPosition(vDir1);
      rig.right.ankle.getWorldPosition(vDir2);
      rig.pelvis.position.y += 0.102 - Math.min(vDir1.y, vDir2.y);
      rig.pelvis.updateMatrixWorld(true);
      rig.left.shoulder.getWorldPosition(vShLWorld);
      const elY = vShLWorld.y - 0.282;
      const elZ = vShLWorld.z + 0.025;
      const isVBarPush = spec.variant === 'close';
      const wX = isVBarPush ? 0.09 : 0.17;
      for (const [side, s, di] of [
        [rig.left, 1, dL],
        [rig.right, -1, dR],
      ] as const) {
        const arc = -0.52 + 2.09 * di; // flexed chest-height -> full vertical downward lockout
        const r = 0.275;
        const targ = s > 0 ? vWTargetL : vWTargetR;
        const pole = s > 0 ? vPoleL : vPoleR;
        targ.set(s * wX, elY - r * Math.sin(arc), elZ + r * Math.cos(arc));
        pole.set(s * 0.24, 0.26, -0.94);
        if (spec.reverseGrip) {
          vFingerL.set(0, -Math.sin(arc), Math.cos(arc)).normalize();
          vPalmDirL.set(0, Math.cos(arc), Math.sin(arc)).normalize();
        } else {
          vFingerL.set(0, -Math.sin(arc), Math.cos(arc)).normalize();
          vPalmDirL.set(0, -Math.cos(arc), -Math.sin(arc)).normalize();
        }
        solveArmIKForPalm(rig, side, targ, pole, vFingerL, vPalmDirL, 1.0);
      }
      snapCablesToHands(rig, true);
      return;
    }

    // Kneeling bodyweight triceps extension on mat: extended kneeling plank hinging at elbows (~70..160 deg)
    if (spec.kneeling) {
      const dip = d;
      const trunkPitch = 1.24 + 0.38 * dip;
      rig.pelvis.position.set(0, 0.34 - 0.14 * dip, -0.22);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(trunkPitch, 0, 0));
      rotateFromBind(rig, rig.neck, -0.28, 0, 0);
      for (const [side, s] of [
        [rig.left, 1],
        [rig.right, -1],
      ] as const) {
        // Extended thighs sloping back to grounded knees & shins so shoulders drop cleanly from 0.52m to 0.21m
        rotateFromBind(rig, side.hip, -(0.10 + 0.42 * dip), s * 0.06, 0);
        rotateFromBind(rig, side.knee, 1.38 - 0.10 * dip, 0, 0);
        rotateFromBind(rig, side.ankle, -1.16, 0, 0);
      }
      rig.pelvis.updateMatrixWorld(true);
      rig.left.ankle.getWorldPosition(vDir1);
      rig.left.knee.getWorldPosition(vDir2);
      rig.pelvis.position.y += 0.138 - Math.min(vDir1.y, vDir2.y);
      rig.pelvis.updateMatrixWorld(true);
      rig.left.shoulder.getWorldPosition(vShLWorld);
      const handZ = vShLWorld.z + 0.25 - 0.04 * dip;
      vWTargetL.set(0.18, 0.068, handZ);
      vWTargetR.set(-0.18, 0.068, handZ);
      vPoleL.set(0.20, -0.22, -0.94);
      vPoleR.set(-0.20, -0.22, -0.94);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vPushFwd, vPushDown);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vPushFwd, vPushDown);
      return;
    }

    const isSeated = spec.seated || spec.propMode.startsWith('bench');
    if (isSeated) poseSeatedOrRecliningBench(rig, spec.benchTiltRad || 1.32);
    rig.pelvis.updateMatrixWorld(true);
    rig.left.shoulder.getWorldPosition(vShLWorld);
    const shY = vShLWorld.y;
    const widthX = spec.propMode === 'cable_high' || spec.propMode === 'none' ? 0.16 : 0.14;
    for (const [side, s, di] of [
      [rig.left, 1, dL],
      [rig.right, -1, dR],
    ] as const) {
      const targ = s > 0 ? vWTargetL : vWTargetR;
      const pole = s > 0 ? vPoleL : vPoleR;
      // Full overhead triceps stretch behind head (shY+0.02, -0.12) up to full overhead lockout (shY+0.54, +0.04)
      targ.set(s * widthX, shY + 0.02 + 0.52 * di, -0.12 + 0.16 * di);
      pole.set(s * 0.28, 0.22, 0.92);
      vFingerL.set(0, 0.85, -0.5 + 0.7 * di);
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
      rig.pelvis.position.set(0, 0.915, 0);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0, 0, lean * 0.25));
      rotateFromBind(rig, rig.spine, 0, 0, lean);
      rotateFromBind(rig, rig.chest, 0, 0, lean * 0.9);
      rig.pelvis.updateMatrixWorld(true);
      rig.left.ankle.getWorldPosition(vDir1);
      rig.right.ankle.getWorldPosition(vDir2);
      rig.pelvis.position.y += 0.091 - Math.min(vDir1.y, vDir2.y);
      vWTargetL.set(0.26, 0.94 - lean * 0.18, 0.04);
      vWTargetR.set(-0.26, 0.94 + lean * 0.18, 0.04);
      vPoleL.set(0.35, 0, -0.9);
      vPoleR.set(-0.35, 0, -0.9);
      solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vPushDown, vPushFwd, 0);
      solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vPushDown, vPushFwd, spec.propMode === 'none' ? 0 : 1);
      snapActiveBarOrDumbbell(rig, spec.propMode);
      if (spec.propMode === 'dumbbells') rig.props.dumbbellL.visible = false;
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
        rotateFromBind(rig, rig.left.ankle, -(0.08 + 0.14 * d), 0, 0);
        rotateFromBind(rig, rig.right.ankle, -(0.08 + 0.14 * d), 0, 0);
        rig.pelvis.updateMatrixWorld(true);
        rig.left.ankle.getWorldPosition(vDir1);
        rig.right.ankle.getWorldPosition(vDir2);
        rig.pelvis.position.y += 0.102 - Math.min(vDir1.y, vDir2.y);
        vWTargetL.set(0.16, 1.54 - 0.32 * d, 0.14 + 0.18 * d);
        vWTargetR.set(-0.16, 1.54 - 0.32 * d, 0.14 + 0.18 * d);
      } else if (spec.seated || spec.propMode === 'bench') {
        poseSeatedOrRecliningBench(rig, 1.15);
        rotateFromBind(rig, rig.spine, 0.26 * d, 0, 0);
        rotateFromBind(rig, rig.chest, 0.32 * d, 0, 0);
        vWTargetL.set(0.20, 1.18 - 0.26 * d, 0.24 + 0.14 * d);
        vWTargetR.set(-0.20, 1.18 - 0.26 * d, 0.24 + 0.14 * d);
      } else {
        rig.pelvis.position.set(0, 0.56, 0.06);
        rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.10 + 0.18 * d, 0, 0));
        rotateFromBind(rig, rig.spine, 0.24 * d, 0, 0);
        rotateFromBind(rig, rig.chest, 0.32 * d, 0, 0);
        for (const side of [rig.left, rig.right]) {
          rotateFromBind(rig, side.hip, -0.08, 0, 0);
          rotateFromBind(rig, side.knee, 1.48, 0, 0);
          rotateFromBind(rig, side.ankle, -1.16, 0, 0);
        }
        rig.pelvis.updateMatrixWorld(true);
        rig.left.knee.getWorldPosition(vDir1);
        rig.left.ankle.getWorldPosition(vDir2);
        rig.pelvis.position.y += 0.132 - Math.min(vDir1.y, vDir2.y);
        vWTargetL.set(0.16, rig.pelvis.position.y + 0.68 - 0.30 * d, 0.18 + 0.22 * d);
        vWTargetR.set(-0.16, rig.pelvis.position.y + 0.68 - 0.30 * d, 0.18 + 0.22 * d);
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

      // Floor Russian Twist (feet elevated cleanly off floor with pronounced torso twist)
      rig.pelvis.position.set(0, 0.22, 0.06);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(-0.66, 0, 0));
      rotateFromBind(rig, rig.spine, 0.14, tw * 0.55, 0);
      rotateFromBind(rig, rig.chest, 0.16, tw * 1.15, 0);
      for (const side of [rig.left, rig.right]) {
        rotateFromBind(rig, side.hip, -1.42, 0, 0);
        rotateFromBind(rig, side.knee, 1.08, 0, 0);
      }
      const handX = Math.sin(tw) * 0.44;
      vWTargetL.set(handX + 0.05, 0.50, 0.38);
      vWTargetR.set(handX - 0.05, 0.50, 0.38);
      vPoleL.set(0.45, -0.4, -0.75);
      vPoleR.set(-0.45, -0.4, -0.75);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
      return;
    }

    // L-Sit On Floor: arms pressing vertically lifting pelvis cleanly while straight legs hover horizontally above floor
    if (spec.variant === 'lsit') {
      const pulse = d * 0.05;
      rig.pelvis.position.set(0, 0.20 + pulse, -0.02);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.08, 0, 0));
      rotateFromBind(rig, rig.spine, 0.08 + 0.06 * d, 0, 0);
      rotateFromBind(rig, rig.chest, 0.08 + 0.06 * d, 0, 0);
      rotateFromBind(rig, rig.neck, -0.10, 0, 0);
      for (const [side, s] of [
        [rig.left, 1],
        [rig.right, -1],
      ] as const) {
        rotateFromBind(rig, side.hip, -1.72 + 0.14 * d, s * 0.05, 0);
        rotateFromBind(rig, side.knee, 0.04, 0, 0);
      }
      vWTargetL.set(0.27, 0.04, 0.06);
      vWTargetR.set(-0.27, 0.04, 0.06);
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
      const extL = smoothstep(0.05, 0.80, cyc);
      const extR = smoothstep(0.05, 0.80, -cyc);
      rig.pelvis.position.set(0, 0.14, 0.08);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(-Math.PI / 2, 0, 0));
      rotateFromBind(rig, rig.spine, 0.04, 0, 0);
      rotateFromBind(rig, rig.chest, 0.06, 0, 0);
      rotateFromBind(rig, rig.left.hip, -1.52 + 1.32 * extL, 0.06, 0);
      rotateFromBind(rig, rig.left.knee, 1.52 - 1.44 * extL, 0, 0);
      rotateFromBind(rig, rig.right.hip, -1.52 + 1.32 * extR, -0.06, 0);
      rotateFromBind(rig, rig.right.knee, 1.52 - 1.44 * extR, 0, 0);

      vWTargetL.set(0.22, 0.62 - 0.32 * extR, -0.18 - 0.44 * extR);
      vWTargetR.set(-0.22, 0.62 - 0.32 * extL, -0.18 - 0.44 * extL);
      vPoleL.set(0.45, -0.3, 0.8);
      vPoleR.set(-0.45, -0.3, 0.8);
      vFingerL.set(0, 0.25, -0.96);
      vPalmDirL.set(0, 0.96, 0.25);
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
      rig.pelvis.position.set(0, spec.variant === 'oblique' ? 0.195 : 0.16, 0.12);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(-Math.PI / 2, 0, 0));

      if (a === 'reverse_crunch' && spec.variant === 'flutter') {
        // Straight-leg Flutter Kicks hovering clear above mat, alternating rapid vertical kicks
        const kick = Math.sin(activeTime * 6.5);
        rotateFromBind(rig, rig.spine, 0.14, 0, 0);
        rotateFromBind(rig, rig.chest, 0.14, 0, 0);
        rotateFromBind(rig, rig.left.hip, -0.52 - 0.34 * kick, 0.05, 0);
        rotateFromBind(rig, rig.right.hip, -0.52 + 0.34 * kick, -0.05, 0);
        rotateFromBind(rig, rig.left.knee, 0.06, 0, 0);
        rotateFromBind(rig, rig.right.knee, 0.06, 0, 0);
        vWTargetL.set(0.26, 0.060, 0.12);
        vWTargetR.set(-0.26, 0.060, 0.12);
        vPoleL.set(0.45, 0.3, -0.8);
        vPoleR.set(-0.45, 0.3, -0.8);
        solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vPushFwd, vPushDown);
        solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vPushFwd, vPushDown);
        return;
      }

      if (a === 'reverse_crunch') {
        rig.pelvis.position.y = 0.16 + 0.06 * curl;
        rotateFromBind(rig, rig.spine, 0.20 * curl, 0, 0);
        rotateFromBind(rig, rig.chest, 0.14 * curl, 0, 0);
        for (const [side, s] of [
          [rig.left, 1],
          [rig.right, -1],
        ] as const) {
          rotateFromBind(rig, side.hip, -1.06 - 0.85 * curl, s * 0.05, 0);
          rotateFromBind(rig, side.knee, 1.38 - 0.35 * curl, 0, 0);
        }
        vWTargetL.set(0.26, 0.060, 0.12);
        vWTargetR.set(-0.26, 0.060, 0.12);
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
        const isOblique = spec.variant === 'oblique';
        const isTuck = spec.variant === 'tuck';
        const isSitup = spec.variant === 'situp' || spec.variant === 'arms_chest';
        const sideSway = spec.variant === 'heel_touch' ? Math.sin(activeTime * 3.0) * 0.36 : 0;
        const twistYaw = isOblique ? Math.sin(activeTime * 3.0) * 0.55 : 0;
        const crunchDepth = isSitup ? 0.54 * curl : 0.34 * curl;
        rotateFromBind(rig, rig.spine, crunchDepth, twistYaw * 0.5, sideSway * 0.5);
        rotateFromBind(rig, rig.chest, (isSitup ? 0.46 : 0.40) * curl, twistYaw * 0.85, sideSway);
        rotateFromBind(rig, rig.neck, 0.18 * curl, 0, 0);
        for (const [side, s] of [
          [rig.left, 1],
          [rig.right, -1],
        ] as const) {
          const tuckShift = isTuck
            ? -0.78 * curl
            : isOblique && s * twistYaw < 0
            ? -0.58 * curl
            : 0;
          rotateFromBind(rig, side.hip, -1.24 + tuckShift, s * 0.09, 0);
          rotateFromBind(rig, side.knee, 1.72 - (isTuck ? 0.32 * curl : 0), 0, 0);
        }
      }
    }

    // Track skull/temples/chest dynamically in world space
    rig.head.updateMatrixWorld(true);
    rig.head.getWorldPosition(vHeadWorld);
    rig.chest.updateMatrixWorld(true);
    rig.chest.getWorldPosition(vShLWorld);
    if (spec.variant === 'heel_touch') {
      vWTargetL.set(0.28, 0.18, 0.28);
      vWTargetR.set(-0.28, 0.18, 0.28);
      vFingerL.set(0, 0.2, 0.98);
      vPalmDirL.set(-0.98, 0.2, 0);
    } else if (spec.variant === 'overhead') {
      vWTargetL.set(0.15, Math.max(0.28, vHeadWorld.y + 0.12), vHeadWorld.z - 0.34);
      vWTargetR.set(-0.15, Math.max(0.28, vHeadWorld.y + 0.12), vHeadWorld.z - 0.34);
      vFingerL.set(0, 0.72, -0.69);
      vPalmDirL.set(0, -0.69, -0.72);
    } else if (spec.variant === 'arms_chest') {
      vWTargetL.set(-0.04, vShLWorld.y + 0.16, vShLWorld.z + 0.15);
      vWTargetR.set(0.04, vShLWorld.y + 0.16, vShLWorld.z + 0.15);
      vFingerL.set(-0.85, 0.25, 0.45);
      vPalmDirL.set(0, -0.8, 0.5);
    } else {
      vWTargetL.set(vHeadWorld.x + 0.19, Math.max(0.26, vHeadWorld.y + 0.10), vHeadWorld.z - 0.02);
      vWTargetR.set(vHeadWorld.x - 0.19, Math.max(0.26, vHeadWorld.y + 0.10), vHeadWorld.z - 0.02);
      vFingerL.set(0, 0.92, -0.38);
      vPalmDirL.set(0, -0.38, -0.92);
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
      if (spec.variant === 'reverse_pushup') {
        // Elbow Lift - Reverse Push-up: lying flat SUPINE with legs straight touching floor, driving elbows into mat to lift upper back
        rig.pelvis.position.set(0, 0.13 + 0.025 * d, 0.10);
        rig.pelvis.quaternion.setFromEuler(eulerTmp.set(-Math.PI / 2, 0, 0));
        rotateFromBind(rig, rig.spine, 0.24 * d, 0, 0);
        rotateFromBind(rig, rig.chest, 0.32 * d, 0, 0);
        rotateFromBind(rig, rig.neck, 0.18, 0, 0);
        for (const [side, s] of [
          [rig.left, 1],
          [rig.right, -1],
        ] as const) {
          rotateFromBind(rig, side.hip, -0.02, s * 0.05, s * 0.04);
          rotateFromBind(rig, side.knee, 0.04, 0, 0);
          rotateFromBind(rig, side.ankle, -0.32, 0, 0);
        }
        // Elbows planted cleanly above mat (elY ~ 0.03..0.05m), forearms vertical pointing up
        vWTargetL.set(0.28, 0.33, -0.22);
        vWTargetR.set(-0.28, 0.33, -0.22);
        vPoleL.set(0.32, -0.94, -0.05);
        vPoleR.set(-0.32, -0.94, -0.05);
        vFingerL.set(0, 1, 0);
        vPalmDirL.set(-1, 0, 0);
        vPalmDirR.set(1, 0, 0);
        solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 0.9);
        solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerL, vPalmDirR, 0.9);
        return;
      }
      if (spec.seated || spec.propMode === 'bench') {
        // Seated Lever Back Extension: feet planted firmly on floor via solveLegIK (zero floating), torso flexes forward then presses back cleanly to upright
        poseSeatedOrRecliningBench(rig, 1.15);
        rotateFromBind(rig, rig.spine, 0.38 * (1 - d) - 0.12 * d, 0, 0);
        rotateFromBind(rig, rig.chest, 0.34 * (1 - d) - 0.10 * d, 0, 0);
        vWTargetL.set(0.155, 0.080, 0.36);
        vWTargetR.set(-0.155, 0.080, 0.36);
        vPoleL.set(0.16, 0.45, 0.88);
        vPoleR.set(-0.16, 0.45, 0.88);
        vFingerL.set(0, 1, 0);
        vPalmDirL.set(0, 0, 1);
        solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL, vFingerL, vPalmDirL);
        solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR, vFingerL, vPalmDirL);
        vWTargetL.set(-0.08, 0.96 + 0.08 * d, 0.28 - 0.16 * d);
        vWTargetR.set(0.08, 0.96 + 0.08 * d, 0.28 - 0.16 * d);
        vPoleL.set(0.42, -0.35, -0.82);
        vPoleR.set(-0.42, -0.35, -0.82);
        solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
        solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
        return;
      }
      if (spec.variant === 'sphinx') {
        // Sphinx Pose: hips & straight legs flat on mat; FOREARMS & PALMS resting in forearm-plank position on mat while chest arches up/down smoothly
        const up = 0.12 + 0.09 * d;
        rig.pelvis.position.set(0, 0.135, -0.02);
        rig.pelvis.quaternion.setFromEuler(eulerTmp.set(Math.PI / 2 - 0.04, 0, 0));
        rotateFromBind(rig, rig.spine, -up * 1.4, 0, 0);
        rotateFromBind(rig, rig.chest, -up * 1.5, 0, 0);
        rotateFromBind(rig, rig.neck, -0.16, 0, 0);
        for (const [side, s] of [
          [rig.left, 1],
          [rig.right, -1],
        ] as const) {
          rotateFromBind(rig, side.hip, -0.02, s * 0.04, 0);
          rotateFromBind(rig, side.knee, 0.03, 0, 0);
          rotateFromBind(rig, side.ankle, -1.18, 0, 0);
        }
        vWTargetL.set(0.22, 0.044, 0.56);
        vWTargetR.set(-0.22, 0.044, 0.56);
        vPoleL.set(0.22, -0.92, -0.35);
        vPoleR.set(-0.22, -0.92, -0.35);
        solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vPushFwd, vPushDown);
        solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vPushFwd, vPushDown);
        applyHandGrip(rig, rig.left, 0);
        applyHandGrip(rig, rig.right, 0);
        return;
      }
      if (spec.variant === 'updog') {
        // Upward-Facing Dog / High Cobra: waist & thighs stay touching/skimming top of bottom panel cleanly (minY >= +0.002m),
        // straight legs & tops of feet grounded behind, palms planted motionless, and elbows STAY STRAIGHT (~156 deg) as chest/spine arch upward!
        rig.pelvis.position.set(0, 0.144, -0.32 + 0.10 * d);
        rig.pelvis.quaternion.setFromEuler(eulerTmp.set(Math.PI / 2 - 0.02, 0, 0));
        rotateFromBind(rig, rig.spine, -(0.24 + 0.20 * d), 0, 0);
        rotateFromBind(rig, rig.chest, -(0.28 + 0.22 * d), 0, 0);
        rotateFromBind(rig, rig.neck, -(0.14 + 0.18 * d), 0, 0);
        for (const [side, s] of [
          [rig.left, 1],
          [rig.right, -1],
        ] as const) {
          rotateFromBind(rig, side.hip, -0.02, s * 0.04, 0);
          rotateFromBind(rig, side.knee, 0.02, 0, 0);
          rotateFromBind(rig, side.ankle, -1.16, 0, 0);
        }
        rig.pelvis.updateMatrixWorld(true);
        rig.left.ankle.getWorldPosition(vDir1);
        rig.right.ankle.getWorldPosition(vDir2);
        vPalmMid.addVectors(vDir1, vDir2).multiplyScalar(0.5);
        if (vPalmMid.y < 0.155) {
          const lift = 0.155 - vPalmMid.y;
          rig.pelvis.position.y += lift * 0.65;
          for (const side of [rig.left, rig.right]) {
            rotateFromBind(rig, side.hip, -(0.02 + lift * 0.65), 0, 0);
          }
        }

        rig.pelvis.updateMatrixWorld(true);
        rig.left.shoulder.getWorldPosition(vShLWorld);
        vWTargetL.set(0.22, 0.066, 0.54);
        vWTargetR.set(-0.22, 0.066, 0.54);
        // Keep shoulder-to-palm reach at 0.490..0.498m so elbows remain straight (~156-164 deg) on every frame while waist touches mat
        const dySh = vShLWorld.y - vWTargetL.y;
        const dxSh = vShLWorld.x - vWTargetL.x;
        const reqDz = Math.sqrt(Math.max(0.01, 0.502 * 0.502 - dySh * dySh - dxSh * dxSh));
        rig.pelvis.position.z += (vWTargetL.z - reqDz) - vShLWorld.z;
        vPoleL.set(0.42, 0.45, -0.75);
        vPoleR.set(-0.42, 0.45, -0.75);
        solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vPushFwd, vPushDown);
        solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vPushFwd, vPushDown);
        applyHandGrip(rig, rig.left, 0);
        applyHandGrip(rig, rig.right, 0);
        return;
      }
      // Prone Floor Lower Back Curl (erector spinae curl up & controlled return, hands resting calmly along hips)
      rig.pelvis.position.set(0, 0.115, 0.06);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(Math.PI / 2 - 0.02, 0, 0));
      rotateFromBind(rig, rig.spine, -0.26 * d, 0, 0);
      rotateFromBind(rig, rig.chest, -0.28 * d, 0, 0);
      rotateFromBind(rig, rig.neck, 0.08, 0, 0);
      for (const [side, s] of [
        [rig.left, 1],
        [rig.right, -1],
      ] as const) {
        rotateFromBind(rig, side.hip, -0.02, s * 0.04, 0);
        rotateFromBind(rig, side.knee, 0.03, 0, 0);
        rotateFromBind(rig, side.ankle, -1.18, 0, 0);
      }
      vWTargetL.set(0.24, 0.065, -0.04);
      vWTargetR.set(-0.24, 0.065, -0.04);
      vPoleL.set(0.32, 0.45, -0.75);
      vPoleR.set(-0.32, 0.45, -0.75);
      vFingerL.set(0, 0, -1);
      vPalmDirL.set(-1, 0, 0);
      vPalmDirR.set(1, 0, 0);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vFingerL, vPalmDirL);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vFingerL, vPalmDirR);
      return;
    }

    // Reverse plank with alternating straight leg lift (supporting heel dorsiflexed & grounded >= +0.002m)
    if (a === 'plank' && spec.variant === 'reverse') {
      const alt = Math.sin(activeTime * 2.6);
      rig.pelvis.position.set(0, 0.46, 0.04);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(-Math.PI / 2 + 0.22, 0, 0));
      rotateFromBind(rig, rig.neck, 0.22, 0, 0);
      rotateFromBind(rig, rig.left.hip, 0.04 - 0.68 * Math.max(0, alt), 0.06, 0);
      rotateFromBind(rig, rig.right.hip, 0.04 - 0.68 * Math.max(0, -alt), -0.06, 0);
      rotateFromBind(rig, rig.left.ankle, 0.15, 0, 0);
      rotateFromBind(rig, rig.right.ankle, 0.15, 0, 0);
      rig.pelvis.updateMatrixWorld(true);
      rig.left.ankle.getWorldPosition(vDir1);
      rig.right.ankle.getWorldPosition(vDir2);
      rig.pelvis.position.y += Math.max(0, 0.165 - Math.min(vDir1.y, vDir2.y));
      vWTargetL.set(0.24, 0.072, -0.34);
      vWTargetR.set(-0.24, 0.072, -0.34);
      vPoleL.set(0.32, 0.2, -0.9);
      vPoleR.set(-0.32, 0.2, -0.9);
      vFingerL.set(0, 0, -1);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vFingerL, vPushDown);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vFingerL, vPushDown);
      return;
    }

    // Side plank with dynamic oblique hip dip, or top-leg abduction raise (left side bottom grounded atop floor, right leg top)
    if (a === 'side_plank') {
      const wave = 0.5 - 0.5 * Math.cos(activeTime * 2.8);
      const isAbd = spec.variant === 'abduction';
      const dip = isAbd ? 0 : 0.10 * wave;
      rig.pelvis.position.set(0, 0.42 - dip, -0.02);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(Math.PI / 2 - 0.20, 0, -1.24 - dip * 0.9));
      rotateFromBind(rig, rig.neck, -0.22, 0, 0);
      rotateFromBind(rig, rig.spine, 0, 0, dip * 0.9);
      rotateFromBind(rig, rig.right.hip, 0, 0, isAbd ? -0.58 * wave : -0.14 * (1 - wave));
      rig.pelvis.updateMatrixWorld(true);
      rig.left.ankle.getWorldPosition(vDir1);
      rig.right.ankle.getWorldPosition(vDir2);
      rig.pelvis.position.y += 0.205 - Math.min(vDir1.y, vDir2.y);
      vWTargetL.set(0.20, 0.064, 0.42);
      vWTargetR.set(-0.08 + 0.14 * wave, 0.90 - dip * 0.8, 0.34);
      vPoleL.set(0.55, 0.3, -0.78);
      vPoleR.set(-0.45, 0.3, -0.78);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vPushFwd, vPushDown);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
      return;
    }

    if (a === 'bear_crawl') {
      const cyc = Math.sin(activeTime * 4.2);
      const lStep = smoothstep(0.05, 0.85, cyc);
      const rStep = smoothstep(0.05, 0.85, -cyc);
      rig.pelvis.position.set(0, 0.58, -0.10);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(Math.PI / 2 - 0.04, 0, 0));
      rotateFromBind(rig, rig.neck, -0.34, 0, 0);
      rotateFromBind(rig, rig.left.hip, -1.36 - 0.24 * lStep, 0.08, 0);
      rotateFromBind(rig, rig.left.knee, 1.38 + 0.18 * lStep, 0, 0);
      rotateFromBind(rig, rig.left.ankle, -0.25, 0, 0);
      rotateFromBind(rig, rig.right.hip, -1.36 - 0.24 * rStep, -0.08, 0);
      rotateFromBind(rig, rig.right.knee, 1.38 + 0.18 * rStep, 0, 0);
      rotateFromBind(rig, rig.right.ankle, -0.25, 0, 0);
      rig.pelvis.updateMatrixWorld(true);
      rig.left.ankle.getWorldPosition(vDir1);
      rig.right.ankle.getWorldPosition(vDir2);
      rig.pelvis.position.y += 0.22 - Math.min(vDir1.y, vDir2.y);
      vWTargetL.set(0.24, 0.060 + 0.06 * rStep, 0.36 + 0.12 * rStep);
      vWTargetR.set(-0.24, 0.060 + 0.06 * lStep, 0.36 + 0.12 * lStep);
      vPoleL.set(0.38, 0.4, -0.82);
      vPoleR.set(-0.38, 0.4, -0.82);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vPushFwd, vPushDown);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vPushFwd, vPushDown);
      return;
    }

    const climb = a === 'mountain_climber' ? Math.sin(activeTime * 4.5) : 0;
    const isTap = a === 'plank' && spec.variant === 'tap';
    const isTwist = a === 'plank' && spec.variant === 'twist';
    const tapWave = Math.sin(activeTime * 2.8);
    const lTapLift = isTap ? smoothstep(0.1, 0.85, tapWave) : 0;
    const rTapLift = isTap ? smoothstep(0.1, 0.85, -tapWave) : 0;
    const hipTwistRoll = isTwist ? Math.sin(activeTime * 2.8) * 0.46 : !climb && !isTap ? Math.sin(activeTime * 2.2) * 0.14 : 0;

    const pitch = a === 'mountain_climber' ? 0.30 : 0.28;
    rig.pelvis.position.set(0, a === 'mountain_climber' ? 0.48 : 0.44, -0.02);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(Math.PI / 2 - pitch, 0, hipTwistRoll));
    rotateFromBind(rig, rig.neck, -0.28, 0, 0);
    rotateFromBind(rig, rig.spine, 0, -hipTwistRoll * 0.45, -hipTwistRoll * 0.35);
    if (a === 'mountain_climber') {
      const kneeDriveL = Math.max(0.10, Math.max(0, -climb) * 1.0);
      const kneeDriveR = Math.max(0.10, Math.max(0, climb) * 1.0);
      rotateFromBind(rig, rig.left.hip, -0.95 * kneeDriveL, 0.04, 0);
      rotateFromBind(rig, rig.left.knee, 1.85 * kneeDriveL, 0, 0);
      rotateFromBind(rig, rig.left.ankle, 0.25, 0, 0);
      rotateFromBind(rig, rig.right.hip, -0.95 * kneeDriveR, -0.04, 0);
      rotateFromBind(rig, rig.right.knee, 1.85 * kneeDriveR, 0, 0);
      rotateFromBind(rig, rig.right.ankle, 0.25, 0, 0);
      rig.pelvis.updateMatrixWorld(true);
      rig.left.ankle.getWorldPosition(vDir1);
      rig.right.ankle.getWorldPosition(vDir2);
      rig.pelvis.position.y += 0.242 - Math.min(vDir1.y, vDir2.y);
    } else {
      rotateFromBind(rig, rig.left.ankle, pitch - 0.02, 0, 0);
      rotateFromBind(rig, rig.right.ankle, pitch - 0.02, 0, 0);
      anchorPlankToMat(rig, [0, 0.222, -0.80]);
    }

    // Resolve actual moving deltoid world positions BEFORE solving tap arm IK so hand never clips chest
    rig.chest.updateMatrixWorld(true);
    rig.left.shoulder.getWorldPosition(vShLWorld);
    rig.right.shoulder.getWorldPosition(vShRWorld);

    vWTargetL.set(0.25, 0.060, 0.44);
    vWTargetR.set(-0.25, 0.060, 0.44);
    if (lTapLift > 0.01) {
      vWTargetL.lerp(
        vDir1.set(vShRWorld.x - 0.02, vShRWorld.y - 0.075, vShRWorld.z + 0.035),
        lTapLift
      );
    }
    if (rTapLift > 0.01) {
      vWTargetR.lerp(
        vDir2.set(vShLWorld.x + 0.02, vShLWorld.y - 0.075, vShLWorld.z + 0.035),
        rTapLift
      );
    }
    vPoleL.set(lTapLift > 0.3 ? 0.22 : 0.55, lTapLift > 0.3 ? -0.35 : 0.3, -0.78);
    vPoleR.set(rTapLift > 0.3 ? -0.22 : -0.55, rTapLift > 0.3 ? -0.35 : 0.3, -0.78);
    if (lTapLift > 0.35) {
      vFingerL.set(-0.68, 0.72, 0.14);
      vPalmDirL.set(0.25, 0.85, -0.45);
      solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 0.25);
    } else {
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vPushFwd, vPushDown);
      applyHandGrip(rig, rig.left, 0);
    }
    if (rTapLift > 0.35) {
      vFingerR.set(0.68, 0.72, 0.14);
      vPalmDirR.set(-0.25, 0.85, -0.45);
      solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerR, vPalmDirR, 0.25);
    } else {
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vPushFwd, vPushDown);
      applyHandGrip(rig, rig.right, 0);
    }
    return;
  }

  // === CARDIO & NECK MOBILITY ===
  if (a === 'neck_stretch') {
    const tilt = Math.sin(activeTime * 2.4) * 0.42 || 0.36;
    const tiltSide = tilt >= 0 ? 1 : -1;
    rotateFromBind(rig, rig.neck, 0, 0, tilt);
    rotateFromBind(rig, rig.head, 0, 0, tilt * 0.65);
    rig.head.updateMatrixWorld(true);
    rig.head.getWorldPosition(vHeadWorld);
    if (spec.variant === 'side_push') {
      // Opposite palm presses gently against temple to resist lateral tilt
      vWTargetL.set(tiltSide > 0 ? 0.30 : vHeadWorld.x + 0.14, tiltSide > 0 ? 0.94 : vHeadWorld.y + 0.06, 0.06);
      vWTargetR.set(tiltSide < 0 ? -0.30 : vHeadWorld.x - 0.14, tiltSide < 0 ? 0.94 : vHeadWorld.y + 0.06, 0.06);
    } else {
      // Hand gently cradles over crown assisting lateral stretch
      vWTargetL.set(tiltSide > 0 ? vHeadWorld.x + 0.10 : 0.30, tiltSide > 0 ? vHeadWorld.y + 0.16 : 0.94, 0.05);
      vWTargetR.set(tiltSide < 0 ? vHeadWorld.x - 0.10 : -0.30, tiltSide < 0 ? vHeadWorld.y + 0.16 : 0.94, 0.05);
    }
    vPoleL.set(0.45, 0.1, -0.82);
    vPoleR.set(-0.45, 0.1, -0.82);
    solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
    solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
    return;
  }

  // === YOGA, MEDITATION, STRETCHING & ATHLETIC DRILLS ===
  if (a === 'downward_dog') {
    const pedal = Math.sin(activeTime * 2.2) * 0.035;
    rig.pelvis.position.set(0, 0.84, -0.10);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(2.08, 0, 0));
    rotateFromBind(rig, rig.spine, 0.03, 0, 0);
    rotateFromBind(rig, rig.chest, 0.03, 0, 0);
    rotateFromBind(rig, rig.neck, 0.14, 0, 0);
    vWTargetL.set(0.14, 0.094 + Math.max(0, pedal), -0.58);
    vWTargetR.set(-0.14, 0.094 + Math.max(0, -pedal), -0.58);
    vPoleL.set(0.08, 0.25, 0.96);
    vPoleR.set(-0.08, 0.25, 0.96);
    solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL, vFootUpWorld, vToeFwdWorld);
    solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR, vFootUpWorld, vToeFwdWorld);
    vWTargetL.set(0.22, 0.062, 0.56);
    vWTargetR.set(-0.22, 0.062, 0.56);
    vPoleL.set(0.35, 0.45, -0.78);
    vPoleR.set(-0.35, 0.45, -0.78);
    solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vPushFwd, vPushDown);
    solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vPushFwd, vPushDown);
    return;
  }

  if (a === 'cat_cow') {
    const wave = Math.sin(activeTime * 2.0);
    rig.pelvis.position.set(0, 0.515, -0.32);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(Math.PI / 2 + 0.16 * wave, 0, 0));
    rotateFromBind(rig, rig.spine, 0.26 * wave, 0, 0);
    rotateFromBind(rig, rig.chest, 0.28 * wave, 0, 0);
    rotateFromBind(rig, rig.neck, 0.24 * wave - 0.12, 0, 0);
    vWTargetL.set(0.13, 0.088, -0.73);
    vWTargetR.set(-0.13, 0.088, -0.73);
    vPoleL.set(0.05, -0.58, 0.81);
    vPoleR.set(-0.05, -0.58, 0.81);
    solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL);
    solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR);
    rotateFromBind(rig, rig.left.ankle, -1.22, 0, 0);
    rotateFromBind(rig, rig.right.ankle, -1.22, 0, 0);
    vWTargetL.set(0.21, 0.060, 0.26);
    vWTargetR.set(-0.21, 0.060, 0.26);
    vPoleL.set(0.28, 0.20, -0.94);
    vPoleR.set(-0.28, 0.20, -0.94);
    solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vPushFwd, vPushDown);
    solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vPushFwd, vPushDown);
    return;
  }

  if (a === 'childs_pose') {
    const breath = 0.5 - 0.5 * Math.cos(activeTime * 1.6);
    rig.pelvis.position.set(0, 0.305 + 0.015 * breath, -0.34);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(1.50, 0, 0));
    rotateFromBind(rig, rig.spine, 0.14, 0, 0);
    rotateFromBind(rig, rig.chest, 0.14 - 0.04 * breath, 0, 0);
    rotateFromBind(rig, rig.neck, 0.12, 0, 0);
    vWTargetL.set(0.09, 0.094, -0.52);
    vWTargetR.set(-0.09, 0.094, -0.52);
    vPoleL.set(0.62, 0.04, 0.78);
    vPoleR.set(-0.62, 0.04, 0.78);
    solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL);
    solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR);
    rotateFromBind(rig, rig.left.ankle, -1.18, 0, 0);
    rotateFromBind(rig, rig.right.ankle, -1.18, 0, 0);
    vWTargetL.set(0.19, 0.062, 0.58);
    vWTargetR.set(-0.19, 0.062, 0.58);
    vPoleL.set(0.35, 0.35, -0.85);
    vPoleR.set(-0.35, 0.35, -0.85);
    solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vPushFwd, vPushDown);
    solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vPushFwd, vPushDown);
    return;
  }

  if (a === 'warrior_pose') {
    const breath = 0.5 - 0.5 * Math.cos(activeTime * 1.8);
    if (spec.variant === 'warrior_2') {
      rig.pelvis.position.set(0.02, 0.68 - 0.03 * breath, 0);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.04, 0, 0));
      rotateFromBind(rig, rig.neck, 0, 0.68, 0);
      rotateFromBind(rig, rig.head, 0, 0.45, 0);
      vWTargetL.set(0.46, 0.094, 0.04);
      vWTargetR.set(-0.52, 0.094, 0.0);
      vPoleL.set(0.42, 0.25, 0.86);
      vPoleR.set(-0.35, 0.15, 0.92);
      solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL, vFootUpWorld, vDir1.set(1, 0, 0.15));
      solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR, vFootUpWorld, vToeFwdWorld);
      vWTargetL.set(0.70, 1.16 + 0.02 * breath, 0.02);
      vWTargetR.set(-0.70, 1.16 + 0.02 * breath, 0.02);
      vPoleL.set(0, 0.15, -0.98);
      vPoleR.set(0, 0.15, -0.98);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vDir1.set(1, 0, 0), vPushDown);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vDir2.set(-1, 0, 0), vPushDown);
      return;
    }
    rig.pelvis.position.set(0, 0.72 - 0.03 * breath, 0.02);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.04, 0, 0));
    rotateFromBind(rig, rig.spine, -0.06 - 0.04 * breath, 0, 0);
    rotateFromBind(rig, rig.chest, -0.06 - 0.04 * breath, 0, 0);
    vWTargetL.set(0.14, 0.094, 0.36);
    vWTargetR.set(-0.14, 0.094, -0.48);
    vPoleL.set(0.12, 0.25, 0.96);
    vPoleR.set(-0.12, 0.25, 0.96);
    solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL, vFootUpWorld, vToeFwdWorld);
    solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR, vFootUpWorld, vDir1.set(-0.42, 0, 0.91));
    vWTargetL.set(0.14, 1.72 + 0.05 * breath, 0.04);
    vWTargetR.set(-0.14, 1.72 + 0.05 * breath, 0.04);
    vPoleL.set(0.28, -0.15, 0.94);
    vPoleR.set(-0.28, -0.15, 0.94);
    vFingerL.set(0, 1, 0);
    vPalmDirL.set(-1, 0, 0);
    vPalmDirR.set(1, 0, 0);
    solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vFingerL, vPalmDirL);
    solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vFingerL, vPalmDirR);
    return;
  }

  if (a === 'tree_pose') {
    const breath = 0.5 - 0.5 * Math.cos(activeTime * 1.7);
    rig.pelvis.position.set(-0.04, 0.915, 0);
    vWTargetR.set(-0.06, 0.092, 0.02);
    vPoleR.set(-0.04, 0.1, 0.99);
    solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR, vFootUpWorld, vToeFwdWorld);
    vWTargetL.set(0.01, 0.43, 0.025);
    vPoleL.set(0.92, 0.05, 0.38);
    solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL);
    const prayerY = 1.28 + 0.50 * breath;
    const prayerZ = 0.19 - 0.16 * breath;
    vWTargetL.set(0.022 + 0.06 * breath, prayerY, prayerZ);
    vWTargetR.set(-0.022 - 0.06 * breath, prayerY, prayerZ);
    vPoleL.set(0.75, -0.25, 0.55);
    vPoleR.set(-0.75, -0.25, 0.55);
    vFingerL.set(0, 1, 0);
    vPalmDirL.set(-1, 0, 0);
    vPalmDirR.set(1, 0, 0);
    solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vFingerL, vPalmDirL);
    solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vFingerL, vPalmDirR);
    return;
  }

  if (a === 'triangle_pose') {
    const fold = 0.45 + 0.55 * d;
    rig.pelvis.position.set(0.06, 0.80, 0);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.05, 0, -0.38 * fold));
    rotateFromBind(rig, rig.spine, 0, 0, -0.26 * fold);
    rotateFromBind(rig, rig.chest, 0, 0, -0.24 * fold);
    rotateFromBind(rig, rig.neck, 0, -0.38 * fold, 0.12 * fold);
    vWTargetL.set(0.44, 0.092, 0.02);
    vWTargetR.set(-0.44, 0.092, 0.02);
    vPoleL.set(0.2, 0.15, 0.96);
    vPoleR.set(-0.2, 0.15, 0.96);
    solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL, vFootUpWorld, vDir1.set(0.85, 0, 0.52));
    solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR, vFootUpWorld, vToeFwdWorld);
    vWTargetL.set(0.42, 0.46 + 0.16 * (1 - fold), 0.04);
    vWTargetR.set(0.08 * fold, 1.76 + 0.06 * fold, 0.02);
    vPoleL.set(0.15, 0.2, -0.95);
    vPoleR.set(-0.08, 0.05, -0.99);
    solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vPushDown, vPushFwd);
    solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vDir1.set(0, 1, 0), vPushFwd);
    return;
  }

  if (a === 'crescent_lunge') {
    const breath = 0.5 - 0.5 * Math.cos(activeTime * 1.8);
    rig.pelvis.position.set(0, 0.44, 0.04);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.02, 0, 0));
    rotateFromBind(rig, rig.spine, -0.10 - 0.08 * breath, 0, 0);
    rotateFromBind(rig, rig.chest, -0.12 - 0.08 * breath, 0, 0);
    vWTargetL.set(0.14, 0.092, 0.44);
    vPoleL.set(0.14, 0.25, 0.95);
    vWTargetR.set(-0.14, 0.088, -0.62);
    vPoleR.set(-0.14, -0.88, 0.46);
    solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL, vFootUpWorld, vToeFwdWorld);
    solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR);
    rotateFromBind(rig, rig.right.ankle, -1.18, 0, 0);
    vWTargetL.set(0.17, 1.46 + 0.08 * breath, 0.02 - 0.06 * breath);
    vWTargetR.set(-0.17, 1.46 + 0.08 * breath, 0.02 - 0.06 * breath);
    vPoleL.set(0.30, -0.15, 0.94);
    vPoleR.set(-0.30, -0.15, 0.94);
    vFingerL.set(0, 1, 0);
    vPalmDirL.set(-1, 0, 0);
    vPalmDirR.set(1, 0, 0);
    solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vFingerL, vPalmDirL);
    solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vFingerL, vPalmDirR);
    return;
  }

  if (a === 'seated_twist') {
    const tw = 0.45 + 0.55 * d;
    rig.pelvis.position.set(0, 0.154, -0.04);
    rotateFromBind(rig, rig.spine, -0.02, -0.35 * tw, 0);
    rotateFromBind(rig, rig.chest, -0.03, -0.45 * tw, 0);
    rotateFromBind(rig, rig.neck, 0, -0.25 * tw, 0);
    vWTargetL.set(-0.18, 0.092, 0.16);
    vPoleL.set(0.86, 0.06, 0.50);
    vWTargetR.set(0.15, 0.092, 0.28);
    vPoleR.set(0.06, 0.88, 0.47);
    solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL);
    solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR, vFootUpWorld, vToeFwdWorld);
    rig.pelvis.updateMatrixWorld(true);
    rig.right.knee.getWorldPosition(vKneeRWorld);
    vWTargetL.set(vKneeRWorld.x - 0.05, Math.max(0.28, vKneeRWorld.y - 0.04), vKneeRWorld.z + 0.06);
    vWTargetR.set(-0.20, 0.062, -0.24);
    vPoleL.set(0.45, -0.20, 0.86);
    vPoleR.set(-0.45, 0.20, -0.86);
    solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
    solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vDir1.set(0, 0, -1), vPushDown);
    return;
  }

  if (a === 'pigeon_pose') {
    const fold = d;
    rig.pelvis.position.set(0, 0.215, -0.02);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.10 + 0.22 * fold, 0, 0));
    rotateFromBind(rig, rig.spine, -0.08 * (1 - fold) + 0.16 * fold, 0, 0);
    rotateFromBind(rig, rig.chest, -0.08 * (1 - fold) + 0.18 * fold, 0, 0);
    vWTargetL.set(-0.08, 0.095, 0.28);
    vPoleL.set(0.78, 0.10, 0.62);
    vWTargetR.set(-0.12, 0.096, -0.78);
    vPoleR.set(-0.12, 0.14, 0.98);
    solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL);
    solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR);
    rotateFromBind(rig, rig.right.ankle, -1.16, 0, 0);
    vWTargetL.set(0.20, 0.062, 0.42 + 0.12 * fold);
    vWTargetR.set(-0.20, 0.062, 0.42 + 0.12 * fold);
    vPoleL.set(0.42, 0.35, -0.82);
    vPoleR.set(-0.42, 0.35, -0.82);
    solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vPushFwd, vPushDown);
    solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vPushFwd, vPushDown);
    return;
  }

  if (a === 'garland_squat') {
    const sink = 0.04 * d;
    rig.pelvis.position.set(0, 0.28 - sink, -0.08);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.22, 0, 0));
    rotateFromBind(rig, rig.spine, -0.06, 0, 0);
    rotateFromBind(rig, rig.chest, -0.06, 0, 0);
    rotateFromBind(rig, rig.neck, -0.14, 0, 0);
    vWTargetL.set(0.24, 0.092, 0.16);
    vWTargetR.set(-0.24, 0.092, 0.16);
    vPoleL.set(0.72, 0.28, 0.64);
    vPoleR.set(-0.72, 0.28, 0.64);
    solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL, vFootUpWorld, vDir1.set(0.42, 0, 0.91));
    solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR, vFootUpWorld, vDir2.set(-0.42, 0, 0.91));
    vWTargetL.set(0.018, 0.59 - sink, 0.26);
    vWTargetR.set(-0.018, 0.59 - sink, 0.26);
    vPoleL.set(0.68, -0.45, -0.45);
    vPoleR.set(-0.68, -0.45, -0.45);
    vFingerL.set(0, 1, 0);
    vPalmDirL.set(-1, 0, 0);
    vPalmDirR.set(1, 0, 0);
    solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vFingerL, vPalmDirL);
    solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vFingerL, vPalmDirR);
    return;
  }

  if (a === 'vajrasana') {
    const breath = 0.5 - 0.5 * Math.cos(activeTime * 1.6);
    rig.pelvis.position.set(0, 0.375, -0.10);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.04, 0, 0));
    rotateFromBind(rig, rig.spine, -0.04 * breath, 0, 0);
    rotateFromBind(rig, rig.chest, -0.06 * breath, 0, 0);
    vWTargetL.set(0.10, 0.096, -0.22);
    vWTargetR.set(-0.10, 0.096, -0.22);
    vPoleL.set(0.12, -0.18, 0.97);
    vPoleR.set(-0.12, -0.18, 0.97);
    solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL);
    solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR);
    rotateFromBind(rig, rig.left.ankle, -1.25, 0, 0);
    rotateFromBind(rig, rig.right.ankle, -1.25, 0, 0);
    rig.pelvis.updateMatrixWorld(true);
    rig.left.knee.getWorldPosition(vKneeLWorld);
    rig.right.knee.getWorldPosition(vKneeRWorld);
    vWTargetL.set(vKneeLWorld.x, vKneeLWorld.y + 0.14, vKneeLWorld.z - 0.12);
    vWTargetR.set(vKneeRWorld.x, vKneeRWorld.y + 0.14, vKneeRWorld.z - 0.12);
    vPoleL.set(0.35, -0.25, -0.90);
    vPoleR.set(-0.35, -0.25, -0.90);
    solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vPushFwd, vPushDown);
    solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vPushFwd, vPushDown);
    return;
  }

  if (a === 'seated_meditation') {
    const breath = 0.5 - 0.5 * Math.cos(activeTime * 1.5);
    poseSeatedCrossLegged(rig, spec.variant === 'padmasana', breath);
    rig.left.knee.getWorldPosition(vKneeLWorld);
    rig.right.knee.getWorldPosition(vKneeRWorld);
    rig.chest.getWorldPosition(vShLWorld);
    rig.spine.getWorldPosition(vShRWorld);
    rig.head.getWorldPosition(vHeadWorld);

    if (spec.variant === 'anulom_vilom') {
      vWTargetL.set(vKneeLWorld.x * 0.92, vKneeLWorld.y + 0.055, vKneeLWorld.z - 0.03);
      const nostrilSide = Math.sin(activeTime * 1.4) >= 0 ? -0.015 : 0.015;
      vWTargetR.set(vHeadWorld.x + nostrilSide, vHeadWorld.y - 0.015, vHeadWorld.z + 0.135);
      vPoleL.set(0.42, -0.25, -0.86);
      vPoleR.set(-0.36, -0.55, 0.72);
      vFingerL.set(0.15, -0.42, 0.89);
      vPalmDirL.set(0, 0.89, 0.42);
      vFingerR.set(0, 0.92, -0.38);
      vPalmDirR.set(0, -0.38, -0.92);
      solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 0.35);
      solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerR, vPalmDirR, 0.45);
      return;
    }

    if (spec.variant === 'box_breathing') {
      vWTargetL.set(0.03, vShLWorld.y + 0.08 + 0.015 * breath, vShLWorld.z + 0.152 + 0.015 * breath);
      vWTargetR.set(-0.02, vShRWorld.y + 0.01, vShRWorld.z + 0.160 + 0.02 * breath);
      vPoleL.set(0.45, -0.25, -0.85);
      vPoleR.set(-0.45, -0.25, -0.85);
      vFingerL.set(-0.85, 0.35, -0.38);
      vPalmDirL.set(0.25, 0.15, -0.95);
      vFingerR.set(0.88, -0.22, -0.40);
      vPalmDirR.set(-0.20, 0.15, -0.96);
      solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 0.15);
      solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerR, vPalmDirR, 0.15);
      return;
    }

    if (spec.variant === 'anjali_mudra') {
      vWTargetL.set(0.022, vShLWorld.y + 0.06 + 0.015 * breath, vShLWorld.z + 0.185);
      vWTargetR.set(-0.022, vShLWorld.y + 0.06 + 0.015 * breath, vShLWorld.z + 0.185);
      vPoleL.set(0.65, -0.45, 0.55);
      vPoleR.set(-0.65, -0.45, 0.55);
      vFingerL.set(0, 1, 0);
      vPalmDirL.set(-1, 0, 0);
      vPalmDirR.set(1, 0, 0);
      solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 0.05);
      solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerL, vPalmDirR, 0.05);
      return;
    }

    vWTargetL.set(vKneeLWorld.x * 0.92, vKneeLWorld.y + 0.055, vKneeLWorld.z - 0.03);
    vWTargetR.set(vKneeRWorld.x * 0.92, vKneeRWorld.y + 0.055, vKneeRWorld.z - 0.03);
    vPoleL.set(0.42, -0.25, -0.86);
    vPoleR.set(-0.42, -0.25, -0.86);
    vFingerL.set(0.18, -0.42, 0.89);
    vFingerR.set(-0.18, -0.42, 0.89);
    vPalmDirL.set(0, 0.89, 0.42);
    vPalmDirR.set(0, 0.89, 0.42);
    solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vFingerL, vPalmDirL, 0.30);
    solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vFingerR, vPalmDirR, 0.30);
    return;
  }

  if (a === 'legs_up_wall') {
    const breath = 0.5 - 0.5 * Math.cos(activeTime * 1.5);
    rig.pelvis.position.set(0, 0.155, 0.24);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(-Math.PI / 2, 0, 0));
    rotateFromBind(rig, rig.chest, -0.04 * breath, 0, 0);
    vWTargetL.set(0.11, 0.95, 0.18);
    vWTargetR.set(-0.11, 0.95, 0.18);
    vPoleL.set(0.05, 0.2, 0.98);
    vPoleR.set(-0.05, 0.2, 0.98);
    solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL);
    solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR);
    vWTargetL.set(0.42, 0.068, 0.08);
    vWTargetR.set(-0.42, 0.068, 0.08);
    vPoleL.set(0.35, -0.35, -0.85);
    vPoleR.set(-0.35, -0.35, -0.85);
    solveArmIKForPalm(rig, rig.left, vWTargetL, vPoleL, vDir1.set(0.45, 0, -0.89), vFootUpWorld, 0.15);
    solveArmIKForPalm(rig, rig.right, vWTargetR, vPoleR, vDir2.set(-0.45, 0, -0.89), vFootUpWorld, 0.15);
    return;
  }

  if (a === 'forward_fold') {
    const fold = 0.30 + 0.70 * d;
    if (spec.seated) {
      rig.pelvis.position.set(0, 0.148, -0.22);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.55 * fold, 0, 0));
      rotateFromBind(rig, rig.spine, 0.32 * fold, 0, 0);
      rotateFromBind(rig, rig.chest, 0.30 * fold, 0, 0);
      rotateFromBind(rig, rig.neck, 0.15 * fold, 0, 0);
      vWTargetL.set(0.11, 0.094, 0.60);
      vWTargetR.set(-0.11, 0.094, 0.60);
      vPoleL.set(0.05, 0.4, 0.91);
      vPoleR.set(-0.05, 0.4, 0.91);
      solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL);
      solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR);
      vWTargetL.set(0.13, 0.19, 0.38 + 0.22 * fold);
      vWTargetR.set(-0.13, 0.19, 0.38 + 0.22 * fold);
      vPoleL.set(0.35, -0.15, 0.92);
      vPoleR.set(-0.35, -0.15, 0.92);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
      return;
    }
    rig.pelvis.position.set(0, 0.90, -0.02);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(1.42 * fold, 0, 0));
    rotateFromBind(rig, rig.spine, 0.34 * fold, 0, 0);
    rotateFromBind(rig, rig.chest, 0.28 * fold, 0, 0);
    rotateFromBind(rig, rig.neck, 0.14 * fold, 0, 0);
    vWTargetL.set(0.12, 0.092, 0.02);
    vWTargetR.set(-0.12, 0.092, 0.02);
    vPoleL.set(0.05, 0.08, 0.99);
    vPoleR.set(-0.05, 0.08, 0.99);
    solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL, vFootUpWorld, vToeFwdWorld);
    solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR, vFootUpWorld, vToeFwdWorld);
    vWTargetL.set(0.14, 0.16 + 0.32 * (1 - fold), 0.14);
    vWTargetR.set(-0.14, 0.16 + 0.32 * (1 - fold), 0.14);
    vPoleL.set(0.32, 0.10, -0.92);
    vPoleR.set(-0.32, 0.10, -0.92);
    solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
    solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
    return;
  }

  if (a === 'butterfly_stretch') {
    const flutter = 0.5 - 0.5 * Math.cos(activeTime * 3.0);
    rig.pelvis.position.set(0, 0.152, -0.16);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.08, 0, 0));
    vWTargetL.set(0.095, 0.096, 0.25);
    vWTargetR.set(-0.095, 0.096, 0.25);
    vPoleL.set(0.95, 0.04 + 0.18 * flutter, 0.26);
    vPoleR.set(-0.95, 0.04 + 0.18 * flutter, 0.26);
    solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL);
    solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR);
    rotateFromBind(rig, rig.left.ankle, -0.45, 0, -0.45);
    rotateFromBind(rig, rig.right.ankle, -0.45, 0, 0.45);
    vWTargetL.set(0.11, 0.18, 0.22);
    vWTargetR.set(-0.11, 0.18, 0.22);
    vPoleL.set(0.45, -0.25, -0.85);
    vPoleR.set(-0.45, -0.25, -0.85);
    solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
    solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
    return;
  }

  if (a === 'knee_to_chest') {
    const hugL = dL;
    const hugR = dR;
    rig.pelvis.position.set(0, 0.145, 0.12);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(-Math.PI / 2, 0, 0));
    rotateFromBind(rig, rig.left.hip, -0.05 - 1.85 * hugL, 0.05, 0);
    rotateFromBind(rig, rig.left.knee, 0.05 + 1.90 * hugL, 0, 0);
    rotateFromBind(rig, rig.right.hip, -0.05 - 1.85 * hugR, -0.05, 0);
    rotateFromBind(rig, rig.right.knee, 0.05 + 1.90 * hugR, 0, 0);
    rig.pelvis.updateMatrixWorld(true);
    if (hugL >= hugR) {
      rig.left.knee.getWorldPosition(vKneeLWorld);
      vWTargetL.set(vKneeLWorld.x + 0.065, vKneeLWorld.y - 0.05, vKneeLWorld.z + 0.04);
      vWTargetR.set(vKneeLWorld.x - 0.065, vKneeLWorld.y - 0.05, vKneeLWorld.z + 0.04);
    } else {
      rig.right.knee.getWorldPosition(vKneeRWorld);
      vWTargetL.set(vKneeRWorld.x + 0.065, vKneeRWorld.y - 0.05, vKneeRWorld.z + 0.04);
      vWTargetR.set(vKneeRWorld.x - 0.065, vKneeRWorld.y - 0.05, vKneeRWorld.z + 0.04);
    }
    vPoleL.set(0.55, -0.30, 0.78);
    vPoleR.set(-0.55, -0.30, 0.78);
    solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
    solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
    return;
  }

  if (a === 'chest_opener') {
    const open = 0.45 + 0.55 * d;
    rig.pelvis.position.set(0, 0.915, 0);
    rotateFromBind(rig, rig.spine, -0.08 * open, 0, 0);
    rotateFromBind(rig, rig.chest, -0.16 * open, 0, 0);
    rotateFromBind(rig, rig.neck, -0.06 * open, 0, 0);
    vWTargetL.set(0.035, 0.80 - 0.05 * open, -0.22 - 0.14 * open);
    vWTargetR.set(-0.035, 0.80 - 0.05 * open, -0.22 - 0.14 * open);
    vPoleL.set(0.28, -0.10, -0.95);
    vPoleR.set(-0.28, -0.10, -0.95);
    solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
    solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
    return;
  }

  if (a === 'thread_needle') {
    const rot = 0.35 + 0.65 * d;
    rig.pelvis.position.set(0, 0.52 - 0.02 * rot, -0.32);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(Math.PI / 2 + 0.22 * rot, 0, 0));
    rotateFromBind(rig, rig.spine, 0.14 * rot, 0.44 * rot, 0);
    rotateFromBind(rig, rig.chest, 0.16 * rot, 0.58 * rot, 0);
    rotateFromBind(rig, rig.neck, -0.10, 0.26 * rot, 0);
    vWTargetL.set(0.14, 0.094, -0.72);
    vWTargetR.set(-0.14, 0.094, -0.72);
    vPoleL.set(0.05, -0.24, 0.96);
    vPoleR.set(-0.05, -0.24, 0.96);
    solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL);
    solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR);
    rotateFromBind(rig, rig.left.ankle, -1.24, 0, 0);
    rotateFromBind(rig, rig.right.ankle, -1.24, 0, 0);
    vWTargetL.set(0.22, 0.062, 0.44);
    vWTargetR.set(0.14 + 0.44 * rot, 0.075, 0.14);
    vPoleL.set(0.45, 0.35, -0.80);
    vPoleR.set(-0.15, 0.22, -0.96);
    solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL, vPushFwd, vPushDown);
    solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
    return;
  }

  if (a === 'quad_stretch') {
    const pull = 0.55 + 0.45 * d;
    rig.pelvis.position.set(0.04, 0.915, 0);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.08 * pull, 0, 0));
    vWTargetL.set(0.07, 0.092, 0.02);
    vPoleL.set(0.04, 0.1, 0.99);
    solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL, vFootUpWorld, vToeFwdWorld);
    rotateFromBind(rig, rig.spine, 0.05 * pull, -0.14 * pull, 0);
    rotateFromBind(rig, rig.chest, 0.04 * pull, -0.14 * pull, 0);
    rotateFromBind(rig, rig.right.hip, 0.42 * pull, 0, 0);
    rotateFromBind(rig, rig.right.knee, 2.34 * pull, 0, 0);
    rotateFromBind(rig, rig.right.ankle, -0.45 * pull, 0, 0);
    rig.pelvis.updateMatrixWorld(true);
    rig.right.ankle.getWorldPosition(vDir2);
    vWTargetR.set(vDir2.x, vDir2.y, vDir2.z);
    vWTargetL.set(0.28, 1.24, 0.30);
    vPoleL.set(0.45, -0.25, -0.85);
    vPoleR.set(-0.22, -0.22, -0.94);
    solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
    solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
    return;
  }

  if (a === 'athletic_drill') {
    if (spec.variant === 'lateral_shuffle') {
      const cyc = Math.sin(activeTime * 3.8);
      const stepW = Math.abs(cyc);
      rig.pelvis.position.set(cyc * 0.24, 0.72 - 0.04 * stepW, -0.02);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.20, 0, -cyc * 0.08));
      vWTargetL.set(cyc * 0.24 + 0.28 + 0.16 * stepW, 0.092 + 0.04 * Math.max(0, cyc), 0.02);
      vWTargetR.set(cyc * 0.24 - 0.28 - 0.16 * stepW, 0.092 + 0.04 * Math.max(0, -cyc), 0.02);
      vPoleL.set(0.35, 0.25, 0.90);
      vPoleR.set(-0.35, 0.25, 0.90);
      solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL, vFootUpWorld, vToeFwdWorld);
      solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR, vFootUpWorld, vToeFwdWorld);
      vWTargetL.set(cyc * 0.24 + 0.20, 1.06, 0.28);
      vWTargetR.set(cyc * 0.24 - 0.20, 1.06, 0.28);
      vPoleL.set(0.45, -0.25, -0.85);
      vPoleR.set(-0.45, -0.25, -0.85);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
      return;
    }

    if (spec.variant === 'butt_kicks') {
      const cyc = Math.sin(activeTime * 5.2);
      const kickL = Math.max(0, cyc);
      const kickR = Math.max(0, -cyc);
      rig.pelvis.position.set(0, 0.915 + 0.05 * Math.abs(cyc), 0);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.10, 0, 0));
      rotateFromBind(rig, rig.left.hip, -0.28 * kickR + 0.34 * kickL, 0, 0);
      rotateFromBind(rig, rig.left.knee, 2.15 * kickL + 0.16 * kickR, 0, 0);
      rotateFromBind(rig, rig.right.hip, -0.28 * kickL + 0.34 * kickR, 0, 0);
      rotateFromBind(rig, rig.right.knee, 2.15 * kickR + 0.16 * kickL, 0, 0);
      rig.pelvis.updateMatrixWorld(true);
      rig.left.ankle.getWorldPosition(vDir1);
      rig.right.ankle.getWorldPosition(vDir2);
      rig.pelvis.position.y += 0.094 - Math.min(vDir1.y, vDir2.y);
      vWTargetL.set(0.24, 1.12 + 0.14 * kickL, 0.14 + 0.22 * cyc);
      vWTargetR.set(-0.24, 1.12 + 0.14 * kickR, 0.14 - 0.22 * cyc);
      vPoleL.set(0.35, -0.15, -0.92);
      vPoleR.set(-0.35, -0.15, -0.92);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
      return;
    }

    const cyc = Math.sin(activeTime * 4.4);
    const lDrive = Math.max(0, cyc);
    const rDrive = Math.max(0, -cyc);
    rig.pelvis.position.set(0, 0.915 + 0.08 * Math.abs(cyc), 0);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.06, 0, 0));
    rotateFromBind(rig, rig.left.hip, -1.52 * lDrive + 0.15 * rDrive, 0, 0);
    rotateFromBind(rig, rig.left.knee, 1.62 * lDrive + 0.10 * rDrive, 0, 0);
    rotateFromBind(rig, rig.left.ankle, -0.24 * lDrive, 0, 0);
    rotateFromBind(rig, rig.right.hip, -1.52 * rDrive + 0.15 * lDrive, 0, 0);
    rotateFromBind(rig, rig.right.knee, 1.62 * rDrive + 0.10 * lDrive, 0, 0);
    rotateFromBind(rig, rig.right.ankle, -0.24 * rDrive, 0, 0);
    rig.pelvis.updateMatrixWorld(true);
    rig.left.ankle.getWorldPosition(vDir1);
    rig.right.ankle.getWorldPosition(vDir2);
    rig.pelvis.position.y += 0.094 - Math.min(vDir1.y, vDir2.y);
    vWTargetL.set(0.24, 1.12 + 0.18 * rDrive, 0.12 + 0.24 * rDrive - 0.16 * lDrive);
    vWTargetR.set(-0.24, 1.12 + 0.18 * lDrive, 0.12 + 0.24 * lDrive - 0.16 * rDrive);
    vPoleL.set(0.35, -0.15, -0.92);
    vPoleR.set(-0.35, -0.15, -0.92);
    solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
    solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
    return;
  }

  if (a === 'balance_reach') {
    const hinge = 0.25 + 0.75 * d;
    rig.pelvis.position.set(0.04, 0.90, 0);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(1.28 * hinge, 0, 0));
    rotateFromBind(rig, rig.spine, -0.05, 0, 0);
    rotateFromBind(rig, rig.chest, -0.05, 0, 0);
    rotateFromBind(rig, rig.neck, -0.22 * hinge, 0, 0);
    vWTargetL.set(0.07, 0.092, 0.02);
    vPoleL.set(0.04, 0.1, 0.99);
    solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL, vFootUpWorld, vToeFwdWorld);
    rotateFromBind(rig, rig.right.hip, 0.18 * hinge, 0, 0);
    rotateFromBind(rig, rig.right.knee, 0.06, 0, 0);
    vWTargetL.set(0.56, 0.88 + 0.10 * hinge, 0.20 * hinge);
    vWTargetR.set(-0.56, 0.88 + 0.10 * hinge, 0.20 * hinge);
    vPoleL.set(0.15, 0.3, -0.92);
    vPoleR.set(-0.15, 0.3, -0.92);
    solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
    solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
    return;
  }

  if (a === 'worlds_greatest_stretch') {
    const reach = 0.25 + 0.75 * d;
    rig.pelvis.position.set(0, 0.36, 0.04);
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.92, 0, 0));
    rotateFromBind(rig, rig.spine, 0.06, 0.36 * reach, 0);
    rotateFromBind(rig, rig.chest, 0.06, 0.44 * reach, 0);
    rotateFromBind(rig, rig.neck, -0.15, 0.22 * reach, 0);
    vWTargetL.set(0.18, 0.092, 0.44);
    vPoleL.set(0.18, 0.25, 0.95);
    vWTargetR.set(-0.16, 0.094, -0.58);
    vPoleR.set(-0.16, 0.22, 0.95);
    solveLegIK(rig.left.hip, rig.left.knee, rig.left.ankle, vWTargetL, vPoleL, vFootUpWorld, vToeFwdWorld);
    solveLegIK(rig.right.hip, rig.right.knee, rig.right.ankle, vWTargetR, vPoleR, vFootUpWorld, vToeFwdWorld);
    vWTargetR.set(-0.04, 0.062, 0.36);
    vPoleR.set(-0.35, 0.35, -0.85);
    solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR, vPushFwd, vPushDown);
    vWTargetL.set(0.32 * reach + 0.14 * (1 - reach), 0.72 + 0.42 * reach, 0.24);
    vPoleL.set(0.35, 0.10, -0.92);
    solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
    return;
  }

  // Cardio athletic locomotion: jumping jack, star jump, scissor jump, burpee, skater hop, high knees, treadmill, elliptical
  const stride = Math.sin(activeTime * 4.2);
  if (a === 'burpee') {
    const inPlank = d > 0.45;
    if (inPlank) {
      const plankDepth = smoothstep(0.45, 0.85, d);
      const sqBend = Math.sin(plankDepth * Math.PI) * 0.95; // intermediate squat tuck before thrusting legs back
      rig.pelvis.position.set(0, 0.90 - 0.44 * plankDepth, 0);
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set((Math.PI / 2 - 0.28) * plankDepth, 0, 0));
      for (const [side, s] of [
        [rig.left, 1],
        [rig.right, -1],
      ] as const) {
        rotateFromBind(rig, side.hip, -sqBend * 0.85, s * 0.06, 0);
        rotateFromBind(rig, side.knee, sqBend * 1.45, 0, 0);
        rotateFromBind(rig, side.ankle, -sqBend * 0.35, 0, 0);
      }
      rig.pelvis.updateMatrixWorld(true);
      rig.left.ankle.getWorldPosition(vDir1);
      rig.right.ankle.getWorldPosition(vDir2);
      const minAnkY = Math.min(vDir1.y, vDir2.y);
      const targetAnk = 0.105 + 0.125 * plankDepth;
      if (minAnkY < targetAnk) rig.pelvis.position.y += targetAnk - minAnkY;
      vWTargetL.set(0.26, 0.064 + 0.90 * (1 - plankDepth), 0.44 * plankDepth);
      vWTargetR.set(-0.26, 0.064 + 0.90 * (1 - plankDepth), 0.44 * plankDepth);
      vPoleL.set(0.45, -0.25, -0.82);
      vPoleR.set(-0.45, -0.25, -0.82);
      vFingerL.copy(vPushFwd);
      vFingerR.copy(vPushFwd);
      vPalmDirL.copy(vPushDown);
      vPalmDirR.copy(vPushDown);
    } else {
      const jumpUp = smoothstep(0.0, 0.40, d);
      const dipSq = Math.sin(jumpUp * Math.PI) * 0.65;
      rig.pelvis.position.set(0, 0.915 - 0.16 * dipSq + 0.18 * jumpUp, 0);
      for (const side of [rig.left, rig.right]) {
        rotateFromBind(rig, side.hip, -dipSq - 0.08 * jumpUp, 0, 0);
        rotateFromBind(rig, side.knee, 1.55 * dipSq + 0.14 * jumpUp, 0, 0);
        rotateFromBind(rig, side.ankle, -0.55 * dipSq + 0.10 * jumpUp, 0, 0);
      }
      rig.pelvis.updateMatrixWorld(true);
      rig.left.ankle.getWorldPosition(vDir1);
      rig.right.ankle.getWorldPosition(vDir2);
      rig.pelvis.position.y += 0.102 + 0.16 * jumpUp - Math.min(vDir1.y, vDir2.y);
      vWTargetL.set(0.24, 1.48 + 0.40 * jumpUp, 0.06);
      vWTargetR.set(-0.24, 1.48 + 0.40 * jumpUp, 0.06);
      vPoleL.set(0.35, -0.15, 0.85);
      vPoleR.set(-0.35, -0.15, 0.85);
      vFingerL.set(0, 1, 0);
      vFingerR.set(0, 1, 0);
      vPalmDirL.set(-1, 0, 0);
      vPalmDirR.set(1, 0, 0);
    }
    solveArmIKForPalm(
      rig,
      rig.left,
      vWTargetL,
      vPoleL,
      vFingerL,
      vPalmDirL,
      spec.propMode === 'none' ? 0 : 1
    );
    solveArmIKForPalm(
      rig,
      rig.right,
      vWTargetR,
      vPoleR,
      vFingerR,
      vPalmDirR,
      spec.propMode === 'none' ? 0 : 1
    );
    if (spec.propMode.startsWith('cable_')) {
      rig.props.cableRig.tower.position.set(0, 0, 0.35);
      snapCablesToHands(rig, false);
    }
    snapActiveBarOrDumbbell(rig, spec.propMode);
    return;
  }

  const jumpPhase = a === 'jumping_jack' ? d : 0.5 - 0.5 * Math.cos(activeTime * 4.5);
  const jumpLift = a === 'jumping_jack' ? 0.14 * jumpPhase : 0.08 * Math.abs(stride);
  rig.pelvis.position.set(
    a === 'skater_hop' && spec.variant !== 'high_knee' ? stride * 0.22 : 0,
    0.915 + jumpLift,
    0
  );
  if (a === 'jumping_jack') {
    if (spec.variant === 'scissor') {
      // Split front/back jump with opposing long-arm overhead & hip swing
      const sw = stride >= 0 ? jumpPhase : -jumpPhase;
      rotateFromBind(rig, rig.left.hip, -0.52 * jumpPhase, 0, 0);
      rotateFromBind(rig, rig.left.knee, 0.25 * jumpPhase, 0, 0);
      rotateFromBind(rig, rig.right.hip, 0.52 * jumpPhase, 0, 0);
      rotateFromBind(rig, rig.right.knee, 0.25 * jumpPhase, 0, 0);
      const angL = -1.25 + 2.55 * (sw > 0 ? jumpPhase : 0.05);
      const angR = -1.25 + 2.55 * (sw <= 0 ? jumpPhase : 0.05);
      vWTargetL.set(0.24, 1.40 + 0.50 * Math.sin(angL), 0.46 * Math.cos(angL));
      vWTargetR.set(-0.24, 1.40 + 0.50 * Math.sin(angR), 0.46 * Math.cos(angR));
    } else if (spec.variant === 'star') {
      // Wide explosive X-shape star jump
      rotateFromBind(rig, rig.left.hip, -0.10 * jumpPhase, 0, 0.56 * jumpPhase);
      rotateFromBind(rig, rig.right.hip, -0.10 * jumpPhase, 0, -0.56 * jumpPhase);
      vWTargetL.set(0.28 + 0.44 * jumpPhase, 1.15 + 0.56 * jumpPhase, 0.08);
      vWTargetR.set(-(0.28 + 0.44 * jumpPhase), 1.15 + 0.56 * jumpPhase, 0.08);
    } else {
      // Full wide-arc overhead jumping jack (145..165 deg lateral sweep)
      rotateFromBind(rig, rig.left.hip, 0, 0, 0.42 * jumpPhase);
      rotateFromBind(rig, rig.right.hip, 0, 0, -0.42 * jumpPhase);
      const arc = -1.42 + 2.75 * jumpPhase; // straight beside hips -> wide lateral arc -> overhead clap
      vWTargetL.set(0.20 + 0.49 * Math.cos(arc), 1.42 + 0.50 * Math.sin(arc), 0.04);
      vWTargetR.set(-(0.20 + 0.49 * Math.cos(arc)), 1.42 + 0.50 * Math.sin(arc), 0.04);
      vPoleL.set(0.55, 0.15, -0.65);
      vPoleR.set(-0.55, 0.15, -0.65);
      solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
      solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
      return;
    }
  } else if (a === 'skater_hop' && spec.variant === 'high_knee') {
    const drive = Math.abs(stride);
    rotateFromBind(rig, rig.left.hip, -1.48 * drive, 0, 0);
    rotateFromBind(rig, rig.left.knee, 1.55 * drive, 0, 0);
    rotateFromBind(rig, rig.right.hip, 0.24 * drive, 0, 0);
    rotateFromBind(rig, rig.right.knee, 0.18 * drive, 0, 0);
    vWTargetL.set(0.24, 1.05 - 0.10 * drive, 0.14 - 0.18 * drive);
    vWTargetR.set(-0.24, 1.12 + 0.22 * drive, 0.14 + 0.24 * drive);
  } else if (a === 'skater_hop') {
    rig.pelvis.quaternion.setFromEuler(eulerTmp.set(0.22, 0, -stride * 0.12));
    rotateFromBind(rig, rig.left.hip, stride > 0 ? -0.68 : 0.45, 0, stride * -0.25);
    rotateFromBind(rig, rig.left.knee, 0.75 * Math.max(0, stride), 0, 0);
    rotateFromBind(rig, rig.right.hip, stride > 0 ? 0.45 : -0.68, 0, stride * -0.25);
    rotateFromBind(rig, rig.right.knee, 0.75 * Math.max(0, -stride), 0, 0);
    vWTargetL.set(0.20 - 0.14 * stride, 1.04 + 0.08 * stride, 0.28 + 0.10 * stride);
    vWTargetR.set(-0.20 - 0.14 * stride, 1.04 - 0.08 * stride, 0.28 - 0.10 * stride);
  } else {
    const stridePitch = a === 'treadmill_walk' ? 0.18 : 0;
    if (a === 'treadmill_walk') {
      rig.pelvis.quaternion.setFromEuler(eulerTmp.set(stridePitch, 0, 0));
    }
    const legAmp = a === 'elliptical' ? 0.72 : 0.58;
    const lHip = -legAmp * stride;
    const lKnee = 0.76 * Math.max(0, stride);
    const rHip = legAmp * stride;
    const rKnee = 0.76 * Math.max(0, -stride);
    rotateFromBind(rig, rig.left.hip, lHip, 0, 0);
    rotateFromBind(rig, rig.left.knee, lKnee, 0, 0);
    rotateFromBind(rig, rig.left.ankle, -(stridePitch + lHip + lKnee) * 0.85, 0, 0);
    rotateFromBind(rig, rig.right.hip, rHip, 0, 0);
    rotateFromBind(rig, rig.right.knee, rKnee, 0, 0);
    rotateFromBind(rig, rig.right.ankle, -(stridePitch + rHip + rKnee) * 0.85, 0, 0);
    rig.pelvis.updateMatrixWorld(true);
    rig.left.ankle.getWorldPosition(vDir1);
    rig.right.ankle.getWorldPosition(vDir2);
    rig.pelvis.position.y += 0.105 - Math.min(vDir1.y, vDir2.y);
    vWTargetL.set(0.24, a === 'elliptical' ? 1.24 : 1.10, (a === 'elliptical' ? 0.26 : 0.12) - 0.20 * stride);
    vWTargetR.set(-0.24, a === 'elliptical' ? 1.24 : 1.10, (a === 'elliptical' ? 0.26 : 0.12) + 0.20 * stride);
  }
  vPoleL.set(0.35, -0.15, -0.90);
  vPoleR.set(-0.35, -0.15, -0.90);
  solveArmIK(rig.left.shoulder, rig.left.elbow, rig.left.wrist, vWTargetL, vPoleL);
  solveArmIK(rig.right.shoulder, rig.right.elbow, rig.right.wrist, vWTargetR, vPoleR);
}
