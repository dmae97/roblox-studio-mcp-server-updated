'use strict';

const {
  isFiniteNum,
  isFiniteVec3,
  roundFixed,
  v3Add,
  v3Sub,
  v3Scale,
  v3Dist,
  quatFromMat3,
  quatToEulerXYZ,
  quatToMat3,
  quatFromEulerXYZ,
  quatConj,
  quatMul,
  quatNormalize,
  quatRotateVec3,
  quatFromTwoUnitVecs,
  v3Normalize,
  cframe,
  cframeIdentity,
  cframeFromComponents,
  cframeToComponents,
  cframeFromEulerXYZ,
  cframeMul,
  cframeInv,
  cframeResidual,
  solveTwoBoneIK,
  solveFabrik,
  solveCcdIK,
  solveDlsIK,
  analyzeKinematicTree,
} = require('./math-kernel');

function roundArr(arr, digits = 6) {
  return arr.map((v) => roundFixed(v, digits));
}

function makeTransformObj(cf) {
  const q = quatFromMat3(cf.rot);
  const euler = quatToEulerXYZ(q);
  return {
    position: roundArr(cf.pos, 6),
    eulerXYZ: roundArr(euler, 6),
    cframe12: cframeToComponents(cf).map((v) => roundFixed(v, 8)),
  };
}

const JOINT_LIMIT_PROFILES = {
  root: { upperAngle: 20, twistLower: -15, twistUpper: 15 },
  spine: { upperAngle: 35, twistLower: -35, twistUpper: 35 },
  neck: { upperAngle: 45, twistLower: -60, twistUpper: 60 },
  shoulder: { upperAngle: 110, twistLower: -70, twistUpper: 70 },
  elbow: { upperAngle: 75, twistLower: -20, twistUpper: 20 },
  wrist: { upperAngle: 45, twistLower: -35, twistUpper: 35 },
  hip: { upperAngle: 85, twistLower: -45, twistUpper: 45 },
  knee: { upperAngle: 75, twistLower: -10, twistUpper: 10 },
  ankle: { upperAngle: 40, twistLower: -25, twistUpper: 25 },
  wing: { upperAngle: 95, twistLower: -40, twistUpper: 40 },
  tail: { upperAngle: 45, twistLower: -30, twistUpper: 30 },
  jaw: { upperAngle: 35, twistLower: -5, twistUpper: 5 },
};

function inferLimitProfile(jointName) {
  const n = jointName.toLowerCase();
  if (n.includes('root')) return JOINT_LIMIT_PROFILES.root;
  if (n.includes('neck') || n.includes('head')) return JOINT_LIMIT_PROFILES.neck;
  if (n.includes('jaw')) return JOINT_LIMIT_PROFILES.jaw;
  if (n.includes('waist') || n.includes('spine') || n.includes('chest') || n.includes('torso')) return JOINT_LIMIT_PROFILES.spine;
  if (n.includes('shoulder') || n.includes('weapon')) return JOINT_LIMIT_PROFILES.shoulder;
  if (n.includes('elbow')) return JOINT_LIMIT_PROFILES.elbow;
  if (n.includes('wrist') || n.includes('hand')) return JOINT_LIMIT_PROFILES.wrist;
  if (n.includes('hip')) return JOINT_LIMIT_PROFILES.hip;
  if (n.includes('knee') || n.includes('lower')) return JOINT_LIMIT_PROFILES.knee;
  if (n.includes('ankle') || n.includes('foot') || n.includes('paw')) return JOINT_LIMIT_PROFILES.ankle;
  if (n.includes('wing')) return JOINT_LIMIT_PROFILES.wing;
  if (n.includes('tail')) return JOINT_LIMIT_PROFILES.tail;
  return JOINT_LIMIT_PROFILES.spine;
}

const R15_DEF = {
  preset: 'r15',
  rigType: 'R15',
  kind: 'motor6d',
  rootPart: 'HumanoidRootPart',
  baseHipHeight: 2.0,
  parts: [
    { name: 'HumanoidRootPart', size: [2, 2, 1], offset: [0, 0, 0], transparency: 1, canCollide: false },
    { name: 'LowerTorso', size: [2, 0.4, 1], offset: [0, -0.8, 0] },
    { name: 'UpperTorso', size: [2, 1.6, 1], offset: [0, 0.2, 0] },
    { name: 'Head', size: [1.2, 1.2, 1.2], offset: [0, 1.6, 0] },
    { name: 'LeftUpperArm', size: [1, 1.2, 1], offset: [-1.5, 0.4, 0] },
    { name: 'LeftLowerArm', size: [1, 1.1, 1], offset: [-1.5, -0.55, 0] },
    { name: 'LeftHand', size: [1, 0.3, 1], offset: [-1.5, -1.15, 0] },
    { name: 'RightUpperArm', size: [1, 1.2, 1], offset: [1.5, 0.4, 0] },
    { name: 'RightLowerArm', size: [1, 1.1, 1], offset: [1.5, -0.55, 0] },
    { name: 'RightHand', size: [1, 0.3, 1], offset: [1.5, -1.15, 0] },
    { name: 'LeftUpperLeg', size: [1, 1.5, 1], offset: [-0.5, -1.65, 0] },
    { name: 'LeftLowerLeg', size: [1, 1.5, 1], offset: [-0.5, -2.55, 0] },
    { name: 'LeftFoot', size: [1, 0.3, 1], offset: [-0.5, -3.15, 0] },
    { name: 'RightUpperLeg', size: [1, 1.5, 1], offset: [0.5, -1.65, 0] },
    { name: 'RightLowerLeg', size: [1, 1.5, 1], offset: [0.5, -2.55, 0] },
    { name: 'RightFoot', size: [1, 0.3, 1], offset: [0.5, -3.15, 0] },
  ],
  joints: [
    { name: 'Root', part0: 'HumanoidRootPart', part1: 'LowerTorso', pivot: [0, -0.8, 0] },
    { name: 'Waist', part0: 'LowerTorso', part1: 'UpperTorso', pivot: [0, -0.6, 0] },
    { name: 'Neck', part0: 'UpperTorso', part1: 'Head', pivot: [0, 1.0, 0] },
    { name: 'LeftShoulder', part0: 'UpperTorso', part1: 'LeftUpperArm', pivot: [-1.0, 0.7, 0] },
    { name: 'LeftElbow', part0: 'LeftUpperArm', part1: 'LeftLowerArm', pivot: [-1.5, -0.1, 0] },
    { name: 'LeftWrist', part0: 'LeftLowerArm', part1: 'LeftHand', pivot: [-1.5, -1.0, 0] },
    { name: 'RightShoulder', part0: 'UpperTorso', part1: 'RightUpperArm', pivot: [1.0, 0.7, 0] },
    { name: 'RightElbow', part0: 'RightUpperArm', part1: 'RightLowerArm', pivot: [1.5, -0.1, 0] },
    { name: 'RightWrist', part0: 'RightLowerArm', part1: 'RightHand', pivot: [1.5, -1.0, 0] },
    { name: 'LeftHip', part0: 'LowerTorso', part1: 'LeftUpperLeg', pivot: [-0.5, -1.0, 0] },
    { name: 'LeftKnee', part0: 'LeftUpperLeg', part1: 'LeftLowerLeg', pivot: [-0.5, -2.2, 0] },
    { name: 'LeftAnkle', part0: 'LeftLowerLeg', part1: 'LeftFoot', pivot: [-0.5, -3.0, 0] },
    { name: 'RightHip', part0: 'LowerTorso', part1: 'RightUpperLeg', pivot: [0.5, -1.0, 0] },
    { name: 'RightKnee', part0: 'RightUpperLeg', part1: 'RightLowerLeg', pivot: [0.5, -2.2, 0] },
    { name: 'RightAnkle', part0: 'RightLowerLeg', part1: 'RightFoot', pivot: [0.5, -3.0, 0] },
  ],
  limbs: {
    left_arm: ['LeftUpperArm', 'LeftLowerArm', 'LeftHand'],
    right_arm: ['RightUpperArm', 'RightLowerArm', 'RightHand'],
    left_leg: ['LeftUpperLeg', 'LeftLowerLeg', 'LeftFoot'],
    right_leg: ['RightUpperLeg', 'RightLowerLeg', 'RightFoot'],
    spine: ['LowerTorso', 'UpperTorso', 'Head'],
    head: ['UpperTorso', 'Head'],
  },
  ikSpecs: [
    { name: 'LeftArmIK', type: 'Transform', chainRoot: 'LeftUpperArm', endEffector: 'LeftHand', smoothTime: 0.05 },
    { name: 'RightArmIK', type: 'Transform', chainRoot: 'RightUpperArm', endEffector: 'RightHand', smoothTime: 0.05 },
    { name: 'LeftFootIK', type: 'Position', chainRoot: 'LeftUpperLeg', endEffector: 'LeftFoot', smoothTime: 0.05 },
    { name: 'RightFootIK', type: 'Position', chainRoot: 'RightUpperLeg', endEffector: 'RightFoot', smoothTime: 0.05 },
    { name: 'HeadLookIK', type: 'LookAt', chainRoot: 'UpperTorso', endEffector: 'Head', smoothTime: 0.08 },
  ],
};

const RIG_PRESETS = {
  r15: R15_DEF,

  r6: {
    preset: 'r6',
    rigType: 'R6',
    kind: 'motor6d',
    rootPart: 'HumanoidRootPart',
    baseHipHeight: 0.0,
    parts: [
      { name: 'HumanoidRootPart', size: [2, 2, 1], offset: [0, 0, 0], transparency: 1, canCollide: false },
      { name: 'Torso', size: [2, 2, 1], offset: [0, 0, 0] },
      { name: 'Head', size: [2, 1, 1], offset: [0, 1.5, 0] },
      { name: 'Left Arm', size: [1, 2, 1], offset: [-1.5, 0, 0] },
      { name: 'Right Arm', size: [1, 2, 1], offset: [1.5, 0, 0] },
      { name: 'Left Leg', size: [1, 2, 1], offset: [-0.5, -2, 0] },
      { name: 'Right Leg', size: [1, 2, 1], offset: [0.5, -2, 0] },
    ],
    joints: [
      { name: 'RootJoint', part0: 'HumanoidRootPart', part1: 'Torso', pivot: [0, 0, 0] },
      { name: 'Neck', part0: 'Torso', part1: 'Head', pivot: [0, 1, 0] },
      { name: 'Left Shoulder', part0: 'Torso', part1: 'Left Arm', pivot: [-1.0, 0.5, 0] },
      { name: 'Right Shoulder', part0: 'Torso', part1: 'Right Arm', pivot: [1.0, 0.5, 0] },
      { name: 'Left Hip', part0: 'Torso', part1: 'Left Leg', pivot: [-0.5, -1, 0] },
      { name: 'Right Hip', part0: 'Torso', part1: 'Right Leg', pivot: [0.5, -1, 0] },
    ],
    limbs: {
      left_arm: ['Torso', 'Left Arm'],
      right_arm: ['Torso', 'Right Arm'],
      left_leg: ['Torso', 'Left Leg'],
      right_leg: ['Torso', 'Right Leg'],
      head: ['Torso', 'Head'],
    },
    ikSpecs: [
      { name: 'LeftArmIK', type: 'Position', chainRoot: 'Torso', endEffector: 'Left Arm', smoothTime: 0.05 },
      { name: 'RightArmIK', type: 'Position', chainRoot: 'Torso', endEffector: 'Right Arm', smoothTime: 0.05 },
      { name: 'HeadLookIK', type: 'LookAt', chainRoot: 'Torso', endEffector: 'Head', smoothTime: 0.08 },
    ],
  },

  quadruped: {
    preset: 'quadruped',
    rigType: 'Quadruped',
    kind: 'motor6d',
    rootPart: 'HumanoidRootPart',
    baseHipHeight: 2.0,
    parts: [
      { name: 'HumanoidRootPart', size: [2, 2, 4], offset: [0, 0, 0], transparency: 1, canCollide: false },
      { name: 'Pelvis', size: [1.6, 1.0, 1.2], offset: [0, 0, 1.2] },
      { name: 'Spine', size: [1.5, 1.0, 1.4], offset: [0, 0.05, 0] },
      { name: 'Chest', size: [1.8, 1.2, 1.3], offset: [0, 0.1, -1.2] },
      { name: 'Neck', size: [0.9, 1.0, 1.0], offset: [0, 0.8, -2.0] },
      { name: 'Head', size: [1.1, 1.0, 1.4], offset: [0, 1.2, -2.8] },
      { name: 'Tail1', size: [0.5, 0.5, 1.2], offset: [0, 0.2, 2.2] },
      { name: 'Tail2', size: [0.35, 0.35, 1.2], offset: [0, 0.3, 3.2] },
      { name: 'FrontLeftUpper', size: [0.55, 1.1, 0.55], offset: [-0.75, -0.7, -1.2] },
      { name: 'FrontLeftLower', size: [0.45, 1.1, 0.45], offset: [-0.75, -1.6, -1.2] },
      { name: 'FrontLeftPaw', size: [0.55, 0.3, 0.7], offset: [-0.75, -2.2, -1.35] },
      { name: 'FrontRightUpper', size: [0.55, 1.1, 0.55], offset: [0.75, -0.7, -1.2] },
      { name: 'FrontRightLower', size: [0.45, 1.1, 0.45], offset: [0.75, -1.6, -1.2] },
      { name: 'FrontRightPaw', size: [0.55, 0.3, 0.7], offset: [0.75, -2.2, -1.35] },
      { name: 'BackLeftUpper', size: [0.6, 1.1, 0.65], offset: [-0.7, -0.7, 1.2] },
      { name: 'BackLeftLower', size: [0.45, 1.1, 0.45], offset: [-0.7, -1.6, 1.25] },
      { name: 'BackLeftPaw', size: [0.55, 0.3, 0.7], offset: [-0.7, -2.2, 1.1] },
      { name: 'BackRightUpper', size: [0.6, 1.1, 0.65], offset: [0.7, -0.7, 1.2] },
      { name: 'BackRightLower', size: [0.45, 1.1, 0.45], offset: [0.7, -1.6, 1.25] },
      { name: 'BackRightPaw', size: [0.55, 0.3, 0.7], offset: [0.7, -2.2, 1.1] },
    ],
    joints: [
      { name: 'Root', part0: 'HumanoidRootPart', part1: 'Pelvis', pivot: [0, 0, 1.2] },
      { name: 'SpineJoint', part0: 'Pelvis', part1: 'Spine', pivot: [0, 0.02, 0.6] },
      { name: 'ChestJoint', part0: 'Spine', part1: 'Chest', pivot: [0, 0.08, -0.6] },
      { name: 'Neck', part0: 'Chest', part1: 'Neck', pivot: [0, 0.5, -1.7] },
      { name: 'HeadJoint', part0: 'Neck', part1: 'Head', pivot: [0, 1.1, -2.3] },
      { name: 'TailJoint1', part0: 'Pelvis', part1: 'Tail1', pivot: [0, 0.15, 1.7] },
      { name: 'TailJoint2', part0: 'Tail1', part1: 'Tail2', pivot: [0, 0.25, 2.7] },
      { name: 'FrontLeftHip', part0: 'Chest', part1: 'FrontLeftUpper', pivot: [-0.75, -0.25, -1.2] },
      { name: 'FrontLeftKnee', part0: 'FrontLeftUpper', part1: 'FrontLeftLower', pivot: [-0.75, -1.15, -1.2] },
      { name: 'FrontLeftAnkle', part0: 'FrontLeftLower', part1: 'FrontLeftPaw', pivot: [-0.75, -2.05, -1.2] },
      { name: 'FrontRightHip', part0: 'Chest', part1: 'FrontRightUpper', pivot: [0.75, -0.25, -1.2] },
      { name: 'FrontRightKnee', part0: 'FrontRightUpper', part1: 'FrontRightLower', pivot: [0.75, -1.15, -1.2] },
      { name: 'FrontRightAnkle', part0: 'FrontRightLower', part1: 'FrontRightPaw', pivot: [0.75, -2.05, -1.2] },
      { name: 'BackLeftHip', part0: 'Pelvis', part1: 'BackLeftUpper', pivot: [-0.7, -0.25, 1.2] },
      { name: 'BackLeftKnee', part0: 'BackLeftUpper', part1: 'BackLeftLower', pivot: [-0.7, -1.15, 1.2] },
      { name: 'BackLeftAnkle', part0: 'BackLeftLower', part1: 'BackLeftPaw', pivot: [-0.7, -2.05, 1.2] },
      { name: 'BackRightHip', part0: 'Pelvis', part1: 'BackRightUpper', pivot: [0.7, -0.25, 1.2] },
      { name: 'BackRightKnee', part0: 'BackRightUpper', part1: 'BackRightLower', pivot: [0.7, -1.15, 1.2] },
      { name: 'BackRightAnkle', part0: 'BackRightLower', part1: 'BackRightPaw', pivot: [0.7, -2.05, 1.2] },
    ],
    limbs: {
      front_left: ['FrontLeftUpper', 'FrontLeftLower', 'FrontLeftPaw'],
      front_right: ['FrontRightUpper', 'FrontRightLower', 'FrontRightPaw'],
      back_left: ['BackLeftUpper', 'BackLeftLower', 'BackLeftPaw'],
      back_right: ['BackRightUpper', 'BackRightLower', 'BackRightPaw'],
      left_arm: ['FrontLeftUpper', 'FrontLeftLower', 'FrontLeftPaw'],
      right_arm: ['FrontRightUpper', 'FrontRightLower', 'FrontRightPaw'],
      left_leg: ['BackLeftUpper', 'BackLeftLower', 'BackLeftPaw'],
      right_leg: ['BackRightUpper', 'BackRightLower', 'BackRightPaw'],
      spine: ['Pelvis', 'Spine', 'Chest'],
      head: ['Neck', 'Head'],
    },
    ikSpecs: [
      { name: 'FrontLeftPawIK', type: 'Position', chainRoot: 'FrontLeftUpper', endEffector: 'FrontLeftPaw', smoothTime: 0.05 },
      { name: 'FrontRightPawIK', type: 'Position', chainRoot: 'FrontRightUpper', endEffector: 'FrontRightPaw', smoothTime: 0.05 },
      { name: 'BackLeftPawIK', type: 'Position', chainRoot: 'BackLeftUpper', endEffector: 'BackLeftPaw', smoothTime: 0.05 },
      { name: 'BackRightPawIK', type: 'Position', chainRoot: 'BackRightUpper', endEffector: 'BackRightPaw', smoothTime: 0.05 },
      { name: 'HeadLookIK', type: 'LookAt', chainRoot: 'Neck', endEffector: 'Head', smoothTime: 0.08 },
    ],
  },

  winged_creature: {
    preset: 'winged_creature',
    rigType: 'WingedCreature',
    kind: 'motor6d',
    rootPart: 'HumanoidRootPart',
    baseHipHeight: 3.0,
    parts: [
      { name: 'HumanoidRootPart', size: [3, 3, 5], offset: [0, 0, 0], transparency: 1, canCollide: false },
      { name: 'Spine', size: [2.4, 2.0, 3.6], offset: [0, 0, 0] },
      { name: 'Neck', size: [1.2, 1.4, 2.2], offset: [0, 0.9, -2.5] },
      { name: 'Head', size: [1.5, 1.2, 2.0], offset: [0, 1.3, -4.0] },
      { name: 'Jaw', size: [1.2, 0.4, 1.6], offset: [0, 0.7, -4.2] },
      { name: 'LeftWingInner', size: [2.6, 0.35, 2.0], offset: [-2.4, 0.9, -0.4] },
      { name: 'LeftWingMid', size: [3.0, 0.25, 1.8], offset: [-5.1, 1.2, -0.1] },
      { name: 'LeftWingTip', size: [2.8, 0.18, 1.4], offset: [-7.8, 1.1, 0.3] },
      { name: 'RightWingInner', size: [2.6, 0.35, 2.0], offset: [2.4, 0.9, -0.4] },
      { name: 'RightWingMid', size: [3.0, 0.25, 1.8], offset: [5.1, 1.2, -0.1] },
      { name: 'RightWingTip', size: [2.8, 0.18, 1.4], offset: [7.8, 1.1, 0.3] },
      { name: 'LeftUpperLeg', size: [0.9, 1.6, 0.9], offset: [-1.0, -1.2, 1.0] },
      { name: 'LeftLowerLeg', size: [0.7, 1.6, 0.7], offset: [-1.0, -2.5, 1.0] },
      { name: 'RightUpperLeg', size: [0.9, 1.6, 0.9], offset: [1.0, -1.2, 1.0] },
      { name: 'RightLowerLeg', size: [0.7, 1.6, 0.7], offset: [1.0, -2.5, 1.0] },
      { name: 'Tail1', size: [1.0, 0.9, 2.0], offset: [0, -0.1, 2.6] },
      { name: 'Tail2', size: [0.7, 0.6, 2.0], offset: [0, -0.1, 4.5] },
      { name: 'Tail3', size: [0.4, 0.4, 1.8], offset: [0, 0.0, 6.2] },
    ],
    joints: [
      { name: 'Root', part0: 'HumanoidRootPart', part1: 'Spine', pivot: [0, 0, 0] },
      { name: 'Neck', part0: 'Spine', part1: 'Neck', pivot: [0, 0.5, -1.6] },
      { name: 'HeadJoint', part0: 'Neck', part1: 'Head', pivot: [0, 1.2, -3.2] },
      { name: 'JawJoint', part0: 'Head', part1: 'Jaw', pivot: [0, 0.9, -3.5] },
      { name: 'LeftWingRoot', part0: 'Spine', part1: 'LeftWingInner', pivot: [-1.2, 0.8, -0.4] },
      { name: 'LeftWingElbow', part0: 'LeftWingInner', part1: 'LeftWingMid', pivot: [-3.7, 1.0, -0.25] },
      { name: 'LeftWingWrist', part0: 'LeftWingMid', part1: 'LeftWingTip', pivot: [-6.5, 1.2, 0.1] },
      { name: 'RightWingRoot', part0: 'Spine', part1: 'RightWingInner', pivot: [1.2, 0.8, -0.4] },
      { name: 'RightWingElbow', part0: 'RightWingInner', part1: 'RightWingMid', pivot: [3.7, 1.0, -0.25] },
      { name: 'RightWingWrist', part0: 'RightWingMid', part1: 'RightWingTip', pivot: [6.5, 1.2, 0.1] },
      { name: 'LeftHip', part0: 'Spine', part1: 'LeftUpperLeg', pivot: [-1.0, -0.6, 1.0] },
      { name: 'LeftKnee', part0: 'LeftUpperLeg', part1: 'LeftLowerLeg', pivot: [-1.0, -1.85, 1.0] },
      { name: 'RightHip', part0: 'Spine', part1: 'RightUpperLeg', pivot: [1.0, -0.6, 1.0] },
      { name: 'RightKnee', part0: 'RightUpperLeg', part1: 'RightLowerLeg', pivot: [1.0, -1.85, 1.0] },
      { name: 'TailJoint1', part0: 'Spine', part1: 'Tail1', pivot: [0, -0.1, 1.7] },
      { name: 'TailJoint2', part0: 'Tail1', part1: 'Tail2', pivot: [0, -0.1, 3.6] },
      { name: 'TailJoint3', part0: 'Tail2', part1: 'Tail3', pivot: [0, -0.05, 5.4] },
    ],
    limbs: {
      left_wing: ['LeftWingInner', 'LeftWingMid', 'LeftWingTip'],
      right_wing: ['RightWingInner', 'RightWingMid', 'RightWingTip'],
      left_leg: ['Spine', 'LeftUpperLeg', 'LeftLowerLeg'],
      right_leg: ['Spine', 'RightUpperLeg', 'RightLowerLeg'],
      head: ['Neck', 'Head'],
      tail: ['Tail1', 'Tail2', 'Tail3'],
    },
    ikSpecs: [
      { name: 'LeftWingIK', type: 'Position', chainRoot: 'LeftWingInner', endEffector: 'LeftWingTip', smoothTime: 0.08 },
      { name: 'RightWingIK', type: 'Position', chainRoot: 'RightWingInner', endEffector: 'RightWingTip', smoothTime: 0.08 },
      { name: 'HeadLookIK', type: 'LookAt', chainRoot: 'Neck', endEffector: 'Head', smoothTime: 0.1 },
    ],
  },

  mecha: {
    preset: 'mecha',
    rigType: 'Mecha',
    kind: 'motor6d',
    rootPart: 'HumanoidRootPart',
    baseHipHeight: 4.5,
    parts: [
      { name: 'HumanoidRootPart', size: [4, 4, 3], offset: [0, 0, 0], transparency: 1, canCollide: false },
      { name: 'Pelvis', size: [3.2, 1.2, 2.2], offset: [0, -0.6, 0] },
      { name: 'CockpitTorso', size: [4.2, 3.2, 3.0], offset: [0, 1.5, 0] },
      { name: 'Head', size: [1.6, 1.2, 1.6], offset: [0, 3.6, -0.2] },
      { name: 'LeftWeaponMount', size: [1.4, 1.2, 2.4], offset: [-2.4, 3.2, -0.4] },
      { name: 'RightWeaponMount', size: [1.4, 1.2, 2.4], offset: [2.4, 3.2, -0.4] },
      { name: 'LeftUpperArm', size: [1.5, 2.4, 1.5], offset: [-3.0, 1.4, 0] },
      { name: 'LeftLowerArm', size: [1.4, 2.4, 1.4], offset: [-3.0, -0.8, 0] },
      { name: 'RightUpperArm', size: [1.5, 2.4, 1.5], offset: [3.0, 1.4, 0] },
      { name: 'RightLowerArm', size: [1.4, 2.4, 1.4], offset: [3.0, -0.8, 0] },
      { name: 'LeftUpperLeg', size: [1.6, 2.6, 1.8], offset: [-1.4, -2.0, -0.2] },
      { name: 'LeftKneeJoint', size: [1.4, 2.4, 1.4], offset: [-1.4, -3.7, 0.7] },
      { name: 'LeftFoot', size: [1.8, 0.7, 2.6], offset: [-1.4, -4.9, -0.1] },
      { name: 'RightUpperLeg', size: [1.6, 2.6, 1.8], offset: [1.4, -2.0, -0.2] },
      { name: 'RightKneeJoint', size: [1.4, 2.4, 1.4], offset: [1.4, -3.7, 0.7] },
      { name: 'RightFoot', size: [1.8, 0.7, 2.6], offset: [1.4, -4.9, -0.1] },
    ],
    joints: [
      { name: 'Root', part0: 'HumanoidRootPart', part1: 'Pelvis', pivot: [0, -0.6, 0] },
      { name: 'Waist', part0: 'Pelvis', part1: 'CockpitTorso', pivot: [0, 0.0, 0] },
      { name: 'Neck', part0: 'CockpitTorso', part1: 'Head', pivot: [0, 3.0, -0.1] },
      { name: 'LeftWeaponJoint', part0: 'CockpitTorso', part1: 'LeftWeaponMount', pivot: [-2.0, 2.8, -0.2] },
      { name: 'RightWeaponJoint', part0: 'CockpitTorso', part1: 'RightWeaponMount', pivot: [2.0, 2.8, -0.2] },
      { name: 'LeftShoulder', part0: 'CockpitTorso', part1: 'LeftUpperArm', pivot: [-2.2, 2.2, 0] },
      { name: 'LeftElbow', part0: 'LeftUpperArm', part1: 'LeftLowerArm', pivot: [-3.0, 0.3, 0] },
      { name: 'RightShoulder', part0: 'CockpitTorso', part1: 'RightUpperArm', pivot: [2.2, 2.2, 0] },
      { name: 'RightElbow', part0: 'RightUpperArm', part1: 'RightLowerArm', pivot: [3.0, 0.3, 0] },
      { name: 'LeftHip', part0: 'Pelvis', part1: 'LeftUpperLeg', pivot: [-1.4, -1.0, 0] },
      { name: 'LeftKnee', part0: 'LeftUpperLeg', part1: 'LeftKneeJoint', pivot: [-1.4, -3.0, 0.25] },
      { name: 'LeftAnkle', part0: 'LeftKneeJoint', part1: 'LeftFoot', pivot: [-1.4, -4.6, 0.1] },
      { name: 'RightHip', part0: 'Pelvis', part1: 'RightUpperLeg', pivot: [1.4, -1.0, 0] },
      { name: 'RightKnee', part0: 'RightUpperLeg', part1: 'RightKneeJoint', pivot: [1.4, -3.0, 0.25] },
      { name: 'RightAnkle', part0: 'RightKneeJoint', part1: 'RightFoot', pivot: [1.4, -4.6, 0.1] },
    ],
    limbs: {
      left_arm: ['CockpitTorso', 'LeftUpperArm', 'LeftLowerArm'],
      right_arm: ['CockpitTorso', 'RightUpperArm', 'RightLowerArm'],
      left_leg: ['LeftUpperLeg', 'LeftKneeJoint', 'LeftFoot'],
      right_leg: ['RightUpperLeg', 'RightKneeJoint', 'RightFoot'],
      head: ['CockpitTorso', 'Head'],
    },
    ikSpecs: [
      { name: 'LeftArmIK', type: 'Transform', chainRoot: 'CockpitTorso', endEffector: 'LeftLowerArm', smoothTime: 0.06 },
      { name: 'RightArmIK', type: 'Transform', chainRoot: 'CockpitTorso', endEffector: 'RightLowerArm', smoothTime: 0.06 },
      { name: 'LeftFootIK', type: 'Position', chainRoot: 'LeftUpperLeg', endEffector: 'LeftFoot', smoothTime: 0.05 },
      { name: 'RightFootIK', type: 'Position', chainRoot: 'RightUpperLeg', endEffector: 'RightFoot', smoothTime: 0.05 },
      { name: 'HeadLookIK', type: 'LookAt', chainRoot: 'CockpitTorso', endEffector: 'Head', smoothTime: 0.08 },
    ],
  },

  skinned_bone: {
    preset: 'skinned_bone',
    rigType: 'SkinnedBone',
    kind: 'skinned_bone',
    rootPart: 'Body',
    baseHipHeight: 2.0,
    parts: [
      { name: 'Body', className: 'MeshPart', size: [4, 5.2, 1.5], offset: [0, 0, 0] },
    ],
    bones: [
      { name: 'Root', parent: null, offset: [0, -0.8, 0] },
      { name: 'LowerTorso', parent: 'Root', offset: [0, -0.6, 0] },
      { name: 'UpperTorso', parent: 'LowerTorso', offset: [0, 0.2, 0] },
      { name: 'Head', parent: 'UpperTorso', offset: [0, 1.6, 0] },
      { name: 'LeftUpperArm', parent: 'UpperTorso', offset: [-1.2, 0.6, 0] },
      { name: 'LeftLowerArm', parent: 'LeftUpperArm', offset: [-1.5, -0.4, 0] },
      { name: 'LeftHand', parent: 'LeftLowerArm', offset: [-1.5, -1.1, 0] },
      { name: 'RightUpperArm', parent: 'UpperTorso', offset: [1.2, 0.6, 0] },
      { name: 'RightLowerArm', parent: 'RightUpperArm', offset: [1.5, -0.4, 0] },
      { name: 'RightHand', parent: 'RightLowerArm', offset: [1.5, -1.1, 0] },
      { name: 'LeftUpperLeg', parent: 'LowerTorso', offset: [-0.5, -1.5, 0] },
      { name: 'LeftLowerLeg', parent: 'LeftUpperLeg', offset: [-0.5, -2.5, 0] },
      { name: 'LeftFoot', parent: 'LeftLowerLeg', offset: [-0.5, -3.15, 0] },
      { name: 'RightUpperLeg', parent: 'LowerTorso', offset: [0.5, -1.5, 0] },
      { name: 'RightLowerLeg', parent: 'RightUpperLeg', offset: [0.5, -2.5, 0] },
      { name: 'RightFoot', parent: 'RightLowerLeg', offset: [0.5, -3.15, 0] },
    ],
    limbs: {
      left_arm: ['LeftUpperArm', 'LeftLowerArm', 'LeftHand'],
      right_arm: ['RightUpperArm', 'RightLowerArm', 'RightHand'],
      left_leg: ['LeftUpperLeg', 'LeftLowerLeg', 'LeftFoot'],
      right_leg: ['RightUpperLeg', 'RightLowerLeg', 'RightFoot'],
      spine: ['LowerTorso', 'UpperTorso', 'Head'],
      head: ['UpperTorso', 'Head'],
    },
    ikSpecs: [
      { name: 'LeftArmIK', type: 'Transform', chainRoot: 'LeftUpperArm', endEffector: 'LeftHand', smoothTime: 0.05 },
      { name: 'RightArmIK', type: 'Transform', chainRoot: 'RightUpperArm', endEffector: 'RightHand', smoothTime: 0.05 },
      { name: 'LeftFootIK', type: 'Position', chainRoot: 'LeftUpperLeg', endEffector: 'LeftFoot', smoothTime: 0.05 },
      { name: 'RightFootIK', type: 'Position', chainRoot: 'RightUpperLeg', endEffector: 'RightFoot', smoothTime: 0.05 },
      { name: 'HeadLookIK', type: 'LookAt', chainRoot: 'UpperTorso', endEffector: 'Head', smoothTime: 0.08 },
    ],
  },
};

const RIG_PRESET_NAMES = Object.freeze(Object.keys(RIG_PRESETS));

function hydrateTransformObj(cfObj) {
  if (!cfObj || typeof cfObj !== 'object') return null;
  if (Array.isArray(cfObj.cframe12) && cfObj.cframe12.length === 12) {
    const cf = cframeFromComponents(cfObj.cframe12);
    return {
      ...cfObj,
      position: isFiniteVec3(cfObj.position) ? cfObj.position.slice() : roundArr(cf.pos, 6),
      eulerXYZ: isFiniteVec3(cfObj.eulerXYZ) ? cfObj.eulerXYZ.slice() : roundArr(quatToEulerXYZ(quatFromMat3(cf.rot)), 6),
      cframe12: cfObj.cframe12.slice(),
    };
  }
  if (isFiniteVec3(cfObj.position)) {
    const euler = isFiniteVec3(cfObj.eulerXYZ) ? cfObj.eulerXYZ : [0, 0, 0];
    const cf = cframeFromEulerXYZ(cfObj.position, euler[0], euler[1], euler[2]);
    return makeTransformObj(cf);
  }
  return null;
}

function normalizeRigSpec(rawRig) {
  if (!rawRig || typeof rawRig !== 'object') return null;
  const parts = Array.isArray(rawRig.parts) ? rawRig.parts.map((p) => {
    const wcf = hydrateTransformObj(p.worldCFrame) || makeTransformObj(cframeIdentity());
    return {
      ...p,
      size: Array.isArray(p.size) && p.size.length === 3 ? p.size.slice() : [1, 1, 1],
      worldCFrame: wcf,
    };
  }) : [];
  const partMap = new Map(parts.map((p) => [p.name, p]));

  const joints = Array.isArray(rawRig.joints) ? rawRig.joints.map((j) => {
    const c0 = hydrateTransformObj(j.c0) || makeTransformObj(cframeIdentity());
    const c1 = hydrateTransformObj(j.c1) || makeTransformObj(cframeIdentity());
    let pivot = hydrateTransformObj(j.pivot);
    if (!pivot && partMap.has(j.part0)) {
      const p0Cf = cframeFromComponents(partMap.get(j.part0).worldCFrame.cframe12);
      pivot = makeTransformObj(cframeMul(p0Cf, cframeFromComponents(c0.cframe12)));
    }
    return {
      ...j,
      type: j.type || 'Motor6D',
      c0,
      c1,
      pivot: pivot || makeTransformObj(cframeIdentity()),
    };
  }) : [];

  const bones = Array.isArray(rawRig.bones) ? rawRig.bones.map((b) => ({
    ...b,
    worldCFrame: hydrateTransformObj(b.worldCFrame) || makeTransformObj(cframeIdentity()),
    localCFrame: hydrateTransformObj(b.localCFrame) || makeTransformObj(cframeIdentity()),
  })) : [];

  const attachments = Array.isArray(rawRig.attachments) ? rawRig.attachments.map((a) => ({
    ...a,
    cframe: hydrateTransformObj(a.cframe) || makeTransformObj(cframeIdentity()),
  })) : [];

  const rigType = rawRig.rigType || (rawRig.humanoid && rawRig.humanoid.rigType) || null;
  const hipHeight = isFiniteNum(rawRig.hipHeight)
    ? rawRig.hipHeight
    : (rawRig.humanoid && isFiniteNum(rawRig.humanoid.hipHeight) ? rawRig.humanoid.hipHeight : 0);
  const kind = rawRig.kind || (bones.length > 0 ? 'skinned_bone' : 'motor6d');

  let limbs = rawRig.limbs && typeof rawRig.limbs === 'object' ? { ...rawRig.limbs } : {};
  if (Object.keys(limbs).length === 0) {
    const presetCandidate = rigType === 'R15' ? RIG_PRESETS.r15 : (rigType === 'R6' ? RIG_PRESETS.r6 : null);
    if (presetCandidate) {
      const avail = new Set([...parts.map((p) => p.name), ...bones.map((b) => b.name)]);
      for (const [k, chain] of Object.entries(presetCandidate.limbs)) {
        if (chain.every((name) => avail.has(name))) limbs[k] = chain.slice();
      }
    }
  }

  const ikControls = Array.isArray(rawRig.ikControls) ? rawRig.ikControls.map((ik) => ({
    ...ik,
    type: typeof ik.type === 'string' ? ik.type.replace(/^Enum\.IKControlType\./, '') : 'Position',
  })) : [];

  const preset = rawRig.preset || (rigType ? rigType.toLowerCase() : 'custom');
  const rootPart = rawRig.rootPart || (partMap.has('HumanoidRootPart') ? 'HumanoidRootPart' : (parts[0] ? parts[0].name : null));

  return {
    ...rawRig,
    preset,
    rigType,
    kind,
    rootPart,
    hipHeight,
    parts,
    joints,
    bones,
    attachments,
    limbs,
    ikControls,
    ragdollConstraints: Array.isArray(rawRig.ragdollConstraints) ? rawRig.ragdollConstraints : [],
  };
}

function sanitizeLuaName(str, fallback = 'GeneratedRig') {
  const cleaned = String(str || '').replace(/[^A-Za-z0-9_]/g, '');
  if (!cleaned) return fallback;
  return /^[0-9]/.test(cleaned) ? `_${cleaned}` : cleaned;
}

function fmtVec3(v) {
  return `Vector3.new(${v[0]}, ${v[1]}, ${v[2]})`;
}

function fmtCFrame12(c12) {
  return `CFrame.new(${c12.join(', ')})`;
}

function generateRigLuauBuilder(rigSpec) {
  const lines = [
    '--!strict',
    `-- Auto-generated ${rigSpec.preset} rig builder for "${rigSpec.name}"`,
    `local model = Instance.new("Model")`,
    `model.Name = ${JSON.stringify(rigSpec.name)}`,
    '',
    'local partsByName: { [string]: BasePart } = {}',
  ];

  for (const p of rigSpec.parts) {
    const varName = `part_${sanitizeLuaName(p.name, 'Part')}`;
    const cls = p.className || 'Part';
    lines.push(`local ${varName} = Instance.new("${cls}")`);
    lines.push(`${varName}.Name = ${JSON.stringify(p.name)}`);
    lines.push(`${varName}.Size = ${fmtVec3(p.size)}`);
    lines.push(`${varName}.CFrame = ${fmtCFrame12(p.worldCFrame.cframe12)}`);
    lines.push(`${varName}.Anchored = false`);
    lines.push(`${varName}.CanCollide = ${p.canCollide ? 'true' : 'false'}`);
    lines.push(`${varName}.Transparency = ${p.transparency ?? 0}`);
    lines.push(`${varName}.Parent = model`);
    lines.push(`partsByName[${JSON.stringify(p.name)}] = ${varName}`);
    lines.push('');
  }

  lines.push(`model.PrimaryPart = partsByName[${JSON.stringify(rigSpec.rootPart)}]`);

  if (Array.isArray(rigSpec.attachments) && rigSpec.attachments.length > 0) {
    lines.push('');
    for (let i = 0; i < rigSpec.attachments.length; i++) {
      const att = rigSpec.attachments[i];
      const aVar = `rigAtt_${sanitizeLuaName(att.name, 'Att')}_${i}`;
      lines.push(`local ${aVar} = Instance.new("Attachment")`);
      lines.push(`${aVar}.Name = ${JSON.stringify(att.name)}`);
      lines.push(`${aVar}.CFrame = ${fmtCFrame12(att.cframe.cframe12)}`);
      lines.push(`${aVar}.Parent = partsByName[${JSON.stringify(att.parent)}]`);
    }
    lines.push('');
  }

  let animParentVar = 'humanoid';
  if (rigSpec.kind === 'skinned_bone') {
    lines.push('local bonesByName: { [string]: Bone } = {}');
    for (const b of rigSpec.bones) {
      const bVar = `bone_${sanitizeLuaName(b.name, 'Bone')}`;
      lines.push(`local ${bVar} = Instance.new("Bone")`);
      lines.push(`${bVar}.Name = ${JSON.stringify(b.name)}`);
      lines.push(`${bVar}.CFrame = ${fmtCFrame12(b.localCFrame.cframe12)}`);
      if (b.parent) {
        lines.push(`${bVar}.Parent = bonesByName[${JSON.stringify(b.parent)}]`);
      } else {
        lines.push(`${bVar}.Parent = partsByName[${JSON.stringify(rigSpec.rootPart)}]`);
      }
      lines.push(`bonesByName[${JSON.stringify(b.name)}] = ${bVar}`);
    }
    lines.push('');
    lines.push('local controller = Instance.new("AnimationController")');
    lines.push('local animator = Instance.new("Animator")');
    lines.push('animator.Parent = controller');
    lines.push('controller.Parent = model');
    animParentVar = 'controller';
  } else {
    for (const j of rigSpec.joints) {
      const jVar = `joint_${sanitizeLuaName(j.name, 'Joint')}`;
      lines.push(`local ${jVar} = Instance.new("Motor6D")`);
      lines.push(`${jVar}.Name = ${JSON.stringify(j.name)}`);
      lines.push(`${jVar}.Part0 = partsByName[${JSON.stringify(j.part0)}]`);
      lines.push(`${jVar}.Part1 = partsByName[${JSON.stringify(j.part1)}]`);
      lines.push(`${jVar}.C0 = ${fmtCFrame12(j.c0.cframe12)}`);
      lines.push(`${jVar}.C1 = ${fmtCFrame12(j.c1.cframe12)}`);
      lines.push(`${jVar}.Parent = partsByName[${JSON.stringify(j.part0)}]`);
    }
    lines.push('');
    lines.push('local humanoid = Instance.new("Humanoid")');
    if (rigSpec.rigType === 'R15' || rigSpec.rigType === 'R6') {
      lines.push(`humanoid.RigType = Enum.HumanoidRigType.${rigSpec.rigType}`);
    }
    lines.push(`humanoid.HipHeight = ${roundFixed(rigSpec.hipHeight, 4)}`);
    lines.push('local animator = Instance.new("Animator")');
    lines.push('animator.Parent = humanoid');
    lines.push('humanoid.Parent = model');
    animParentVar = 'humanoid';
  }

  if (Array.isArray(rigSpec.ikControls) && rigSpec.ikControls.length > 0) {
    lines.push('');
    const nodeLookup = rigSpec.kind === 'skinned_bone' ? 'bonesByName' : 'partsByName';
    for (const ik of rigSpec.ikControls) {
      const ikVar = `ik_${sanitizeLuaName(ik.name, 'IK')}`;
      const ikType = String(ik.type || 'Position').replace(/^Enum\.IKControlType\./, '');
      lines.push(`local ${ikVar} = Instance.new("IKControl")`);
      lines.push(`${ikVar}.Name = ${JSON.stringify(ik.name)}`);
      lines.push(`${ikVar}.Type = Enum.IKControlType.${ikType}`);
      lines.push(`${ikVar}.ChainRoot = ${nodeLookup}[${JSON.stringify(ik.chainRoot)}]`);
      lines.push(`${ikVar}.EndEffector = ${nodeLookup}[${JSON.stringify(ik.endEffector)}]`);
      lines.push(`${ikVar}.SmoothTime = ${isFiniteNum(ik.smoothTime) ? ik.smoothTime : 0.05}`);
      lines.push(`${ikVar}.Weight = ${isFiniteNum(ik.weight) ? ik.weight : 1}`);
      lines.push(`${ikVar}.Enabled = false`);
      lines.push(`${ikVar}.Parent = ${animParentVar}`);
    }
  }

  if (Array.isArray(rigSpec.ragdollConstraints) && rigSpec.ragdollConstraints.length > 0) {
    lines.push('');
    for (const rc of rigSpec.ragdollConstraints) {
      const idxName = sanitizeLuaName(rc.jointName, 'RC');
      lines.push(`do`);
      lines.push(`\tlocal a0 = Instance.new("Attachment")`);
      lines.push(`\ta0.Name = ${JSON.stringify(rc.jointName + '_RagdollA0')}`);
      lines.push(`\ta0.CFrame = ${fmtCFrame12(rc.attachment0.cframe12)}`);
      lines.push(`\ta0.Parent = partsByName[${JSON.stringify(rc.part0)}]`);
      lines.push(`\tlocal a1 = Instance.new("Attachment")`);
      lines.push(`\ta1.Name = ${JSON.stringify(rc.jointName + '_RagdollA1')}`);
      lines.push(`\ta1.CFrame = ${fmtCFrame12(rc.attachment1.cframe12)}`);
      lines.push(`\ta1.Parent = partsByName[${JSON.stringify(rc.part1)}]`);
      lines.push(`\tlocal bsc = Instance.new("BallSocketConstraint")`);
      lines.push(`\tbsc.Name = ${JSON.stringify('Ragdoll_' + idxName)}`);
      lines.push(`\tbsc.Attachment0 = a0`);
      lines.push(`\tbsc.Attachment1 = a1`);
      lines.push(`\tbsc.LimitsEnabled = true`);
      lines.push(`\tbsc.UpperAngle = ${rc.upperAngle}`);
      lines.push(`\tbsc.TwistLimitsEnabled = true`);
      lines.push(`\tbsc.TwistLowerAngle = ${rc.twistLowerAngle}`);
      lines.push(`\tbsc.TwistUpperAngle = ${rc.twistUpperAngle}`);
      lines.push(`\tbsc.Enabled = false`);
      lines.push(`\tbsc.Parent = partsByName[${JSON.stringify(rc.part0)}]`);
      lines.push(`\tlocal ncc = Instance.new("NoCollisionConstraint")`);
      lines.push(`\tncc.Name = ${JSON.stringify('NoCol_' + idxName)}`);
      lines.push(`\tncc.Part0 = partsByName[${JSON.stringify(rc.part0)}]`);
      lines.push(`\tncc.Part1 = partsByName[${JSON.stringify(rc.part1)}]`);
      lines.push(`\tncc.Parent = partsByName[${JSON.stringify(rc.part0)}]`);
      lines.push(`end`);
    }
  }

  lines.push('');
  lines.push('model.Parent = workspace');
  lines.push('return model');
  lines.push('');
  return lines.join('\n');
}

function buildRigBlueprint({
  preset = 'r15',
  name = null,
  scale = 1,
  origin = [0, 5, 0],
  includeRagdoll = false,
  includeIK = false,
  customParts = null,
  customJoints = null,
} = {}) {
  if (!isFiniteNum(scale) || scale <= 0) {
    return { ok: false, error: 'scale must be a finite positive number.' };
  }
  if (!isFiniteVec3(origin)) {
    return { ok: false, error: 'origin must be a finite 3-element array [x, y, z].' };
  }

  const isCustom = Array.isArray(customParts) && customParts.length > 0;
  const def = isCustom ? null : RIG_PRESETS[String(preset || 'r15').toLowerCase()];
  if (!isCustom && !def) {
    return {
      ok: false,
      error: `Unknown rig preset "${preset}". Supported: ${Object.keys(RIG_PRESETS).join(', ')}`,
    };
  }

  const rigName = name || (isCustom ? 'CustomRig' : `Rig_${def.preset.toUpperCase()}`);
  const rawParts = isCustom ? customParts : def.parts;
  const rawJoints = isCustom ? (Array.isArray(customJoints) ? customJoints : []) : (def.joints || []);
  const kind = isCustom ? 'motor6d' : def.kind;
  const rootPart = isCustom ? rawParts[0].name : def.rootPart;

  const partMap = new Map();
  const parts = rawParts.map((p) => {
    const scaledSize = v3Scale(p.size || [1, 1, 1], scale);
    const offset = v3Scale(p.offset || p.position || [0, 0, 0], scale);
    const worldPos = v3Add(origin, offset);
    const cf = cframe(worldPos);
    const built = {
      name: p.name,
      className: p.className || 'Part',
      size: roundArr(scaledSize, 6),
      canCollide: p.canCollide !== undefined ? Boolean(p.canCollide) : p.name !== 'HumanoidRootPart',
      transparency: p.transparency ?? 0,
      worldCFrame: makeTransformObj(cf),
      _cf: cf,
    };
    partMap.set(p.name, built);
    return built;
  });

  const attachments = [];
  const joints = [];
  const bones = [];
  const ragdollConstraints = [];

  if (kind === 'skinned_bone') {
    const boneMap = new Map();
    for (const b of def.bones) {
      const worldPos = v3Add(origin, v3Scale(b.offset, scale));
      const wcf = cframe(worldPos);
      boneMap.set(b.name, wcf);
    }
    const rootPartCf = partMap.get(rootPart)._cf;
    for (const b of def.bones) {
      const wcf = boneMap.get(b.name);
      const parentCf = b.parent ? boneMap.get(b.parent) : rootPartCf;
      const localCf = cframeMul(cframeInv(parentCf), wcf);
      bones.push({
        name: b.name,
        parent: b.parent,
        worldCFrame: makeTransformObj(wcf),
        localCFrame: makeTransformObj(localCf),
      });
    }
  } else {
    for (const j of rawJoints) {
      const p0 = partMap.get(j.part0);
      const p1 = partMap.get(j.part1);
      if (!p0 || !p1) {
        return { ok: false, error: `Joint "${j.name}" references missing part (${j.part0} -> ${j.part1}).` };
      }
      const pivotPos = v3Add(origin, v3Scale(j.pivot || [0, 0, 0], scale));
      const pivotCf = Array.isArray(j.pivotEulerXYZ)
        ? cframeFromEulerXYZ(pivotPos, j.pivotEulerXYZ[0], j.pivotEulerXYZ[1], j.pivotEulerXYZ[2])
        : cframe(pivotPos);

      // Exact rest-pose closure: C0 = T_p0^-1 * T_J, C1 = T_p1^-1 * T_J
      const c0Cf = cframeMul(cframeInv(p0._cf), pivotCf);
      const c1Cf = cframeMul(cframeInv(p1._cf), pivotCf);
      const c0Obj = makeTransformObj(c0Cf);
      const c1Obj = makeTransformObj(c1Cf);

      attachments.push(
        { name: `${j.name}RigAttachment`, parent: j.part0, cframe: c0Obj },
        { name: `${j.name}RigAttachment`, parent: j.part1, cframe: c1Obj }
      );

      joints.push({
        name: j.name,
        type: 'Motor6D',
        part0: j.part0,
        part1: j.part1,
        pivot: makeTransformObj(pivotCf),
        c0: c0Obj,
        c1: c1Obj,
      });

      if (includeRagdoll) {
        const lim = inferLimitProfile(j.name);
        ragdollConstraints.push({
          jointName: j.name,
          type: 'BallSocketConstraint',
          part0: j.part0,
          part1: j.part1,
          attachment0: c0Obj,
          attachment1: c1Obj,
          limitsEnabled: true,
          upperAngle: lim.upperAngle,
          twistLimitsEnabled: true,
          twistLowerAngle: lim.twistLower,
          twistUpperAngle: lim.twistUpper,
          noCollision: true,
        });
      }
    }
  }

  const cleanParts = parts.map(({ _cf, ...rest }) => rest);
  const ikControls = includeIK && def && def.ikSpecs
    ? def.ikSpecs.map((s) => ({ ...s, enabled: true, weight: 1 }))
    : [];

  const rigSpec = {
    preset: isCustom ? 'custom' : def.preset,
    rigType: isCustom ? 'Custom' : def.rigType,
    kind,
    name: rigName,
    scale: roundFixed(scale, 6),
    origin: roundArr(origin, 6),
    rootPart,
    hipHeight: roundFixed((isCustom ? 2.0 : def.baseHipHeight) * scale, 6),
    parts: cleanParts,
    joints,
    bones,
    attachments,
    limbs: isCustom ? {} : { ...def.limbs },
    ragdollConstraints,
    ikControls,
    hasAnimator: true,
  };

  const luauBuilder = generateRigLuauBuilder(rigSpec);

  return {
    ok: true,
    rigSpec,
    luauBuilder,
    stats: {
      partCount: cleanParts.length,
      jointCount: joints.length,
      boneCount: bones.length,
      attachmentCount: attachments.length,
      ragdollConstraintCount: ragdollConstraints.length,
      ikControlCount: ikControls.length,
    },
  };
}

function parseAnimTransform(t) {
  if (!t) return cframeIdentity();
  if (Array.isArray(t.cframe12) && t.cframe12.length === 12) return cframeFromComponents(t.cframe12);
  const pos = isFiniteVec3(t.position) ? t.position : [0, 0, 0];
  if (Array.isArray(t.quaternion) && t.quaternion.length === 4) {
    return cframe(pos, quatToMat3(t.quaternion));
  }
  if (isFiniteVec3(t.eulerXYZ)) {
    return cframeFromEulerXYZ(pos, t.eulerXYZ[0], t.eulerXYZ[1], t.eulerXYZ[2]);
  }
  return cframe(pos);
}

function evaluateRigFK(rawRigSpec, jointTransforms = {}) {
  const rigSpec = normalizeRigSpec(rawRigSpec);
  if (!rigSpec || !Array.isArray(rigSpec.parts) || rigSpec.parts.length === 0) {
    return { ok: false, error: 'rigSpec with parts array is required.' };
  }

  const worldFrames = {};
  if (rigSpec.kind === 'skinned_bone') {
    const rootPart = rigSpec.parts.find((p) => p.name === rigSpec.rootPart) || rigSpec.parts[0];
    const rootCf = cframeFromComponents(rootPart.worldCFrame.cframe12);
    worldFrames[rootPart.name] = makeTransformObj(rootCf);

    const nodes = rigSpec.bones.map((b) => b.name);
    const edges = rigSpec.bones.filter((b) => b.parent).map((b) => ({ from: b.parent, to: b.name }));
    const rootBone = rigSpec.bones.find((b) => !b.parent);
    const tree = analyzeKinematicTree(nodes, edges, rootBone ? rootBone.name : '');
    if (!tree.ok) {
      return { ok: false, error: 'Invalid bone hierarchy.', tree };
    }
    const boneByName = new Map(rigSpec.bones.map((b) => [b.name, b]));
    const cfByBone = new Map();
    for (const bName of tree.topologicalOrder) {
      const b = boneByName.get(bName);
      const parentCf = b.parent ? cfByBone.get(b.parent) : rootCf;
      const localCf = cframeFromComponents(b.localCFrame.cframe12);
      const animCf = parseAnimTransform(jointTransforms[bName]);
      const worldCf = cframeMul(cframeMul(parentCf, localCf), animCf);
      cfByBone.set(bName, worldCf);
      worldFrames[bName] = makeTransformObj(worldCf);
    }
    return { ok: true, kind: 'skinned_bone', worldFrames };
  }

  const partByName = new Map(rigSpec.parts.map((p) => [p.name, p]));
  const nodeIds = rigSpec.parts.map((p) => p.name);
  const edges = rigSpec.joints.map((j) => ({ from: j.part0, to: j.part1 }));
  const tree = analyzeKinematicTree(nodeIds, edges, rigSpec.rootPart);
  if (!tree.ok) {
    return { ok: false, error: 'Invalid Motor6D kinematic tree.', tree };
  }

  const jointByChild = new Map(rigSpec.joints.map((j) => [j.part1, j]));
  const cfByPart = new Map();
  cfByPart.set(rigSpec.rootPart, cframeFromComponents(partByName.get(rigSpec.rootPart).worldCFrame.cframe12));

  for (const partName of tree.topologicalOrder) {
    if (partName === rigSpec.rootPart) {
      worldFrames[partName] = makeTransformObj(cfByPart.get(partName));
      continue;
    }
    const j = jointByChild.get(partName);
    const parentCf = cfByPart.get(j.part0);
    const c0Cf = cframeFromComponents(j.c0.cframe12);
    const c1Cf = cframeFromComponents(j.c1.cframe12);
    const animCf = parseAnimTransform(jointTransforms[j.name] || jointTransforms[partName]);
    // Exact Motor6D forward kinematics: T_P1 = T_P0 * C0 * T_anim * C1^-1
    const childCf = cframeMul(cframeMul(cframeMul(parentCf, c0Cf), animCf), cframeInv(c1Cf));
    cfByPart.set(partName, childCf);
    worldFrames[partName] = makeTransformObj(childCf);
  }

  return { ok: true, kind: 'motor6d', worldFrames };
}

function resolveChainDescriptor(normSpec, limb, chain) {
  let names = Array.isArray(chain) && chain.length >= 2 ? chain.slice() : null;
  if (!names && limb && normSpec.limbs && normSpec.limbs[limb]) {
    names = normSpec.limbs[limb].slice();
  }
  if (!names) return null;

  if (normSpec.kind === 'skinned_bone') {
    const boneMap = new Map((normSpec.bones || []).map((b) => [b.name, b]));
    const positions = [];
    const activeJoints = [];
    for (let i = 0; i < names.length; i++) {
      const b = boneMap.get(names[i]);
      if (!b) return null;
      positions.push(b.worldCFrame.position.slice());
      if (i < names.length - 1) {
        const bcf = cframeFromComponents(b.worldCFrame.cframe12);
        activeJoints.push({
          name: b.name,
          part1: b.name,
          restPivotQuat: quatFromMat3(bcf.rot),
        });
      }
    }
    return { names, positions, activeJoints, usesJointPivots: true };
  }

  const partMap = new Map((normSpec.parts || []).map((p) => [p.name, p]));
  const jointByChild = new Map((normSpec.joints || []).map((j) => [j.part1, j]));
  for (const n of names) {
    if (!partMap.has(n)) return null;
  }

  // Prefer true Motor6D pivot positions so computed local rotations match evaluateRigFK exactly
  if (names.length >= 3) {
    const chainJoints = [];
    let pivotsValid = true;
    for (let i = 0; i < names.length - 1; i++) {
      const j = jointByChild.get(names[i]);
      if (!j || !j.pivot) {
        pivotsValid = false;
        break;
      }
      chainJoints.push(j);
    }
    if (pivotsValid) {
      const endPart = partMap.get(names[names.length - 1]);
      const positions = [
        ...chainJoints.map((j) => j.pivot.position.slice()),
        endPart.worldCFrame.position.slice(),
      ];
      const activeJoints = chainJoints.map((j) => ({
        name: j.name,
        part1: j.part1,
        restPivotQuat: quatFromMat3(cframeFromComponents(j.pivot.cframe12).rot),
      }));
      return { names, positions, activeJoints, usesJointPivots: true };
    }
  }

  if (names.length === 2) {
    const j = jointByChild.get(names[1]);
    if (j && j.pivot) {
      const endPart = partMap.get(names[1]);
      return {
        names,
        positions: [j.pivot.position.slice(), endPart.worldCFrame.position.slice()],
        activeJoints: [{
          name: j.name,
          part1: j.part1,
          restPivotQuat: quatFromMat3(cframeFromComponents(j.pivot.cframe12).rot),
        }],
        usesJointPivots: true,
      };
    }
  }

  const positions = names.map((n) => partMap.get(n).worldCFrame.position.slice());
  return { names, positions, activeJoints: [], usesJointPivots: false };
}

function buildMotorTransformsFromSolution(restPositions, solvedPositions, activeJoints, result) {
  if (!Array.isArray(activeJoints) || activeJoints.length === 0) return {};
  const motorTransforms = {};
  let qAcc = [1, 0, 0, 0];
  for (let i = 0; i < activeJoints.length; i++) {
    const restDir = v3Normalize(v3Sub(restPositions[i + 1], restPositions[i]), [0, -1, 0]);
    const goalDir = v3Normalize(v3Sub(solvedPositions[i + 1], solvedPositions[i]), [0, -1, 0]);
    const qWorldDelta = i === 0 && Array.isArray(result.upperQuat)
      ? quatNormalize(result.upperQuat)
      : quatFromTwoUnitVecs(quatRotateVec3(qAcc, restDir), goalDir);
    const qCurPivot = quatNormalize(quatMul(qAcc, activeJoints[i].restPivotQuat));
    const qLocal = quatNormalize(quatMul(quatMul(quatConj(qCurPivot), qWorldDelta), qCurPivot));
    qAcc = quatNormalize(quatMul(qWorldDelta, qAcc));
    motorTransforms[activeJoints[i].name] = {
      part1: activeJoints[i].part1,
      quaternion: roundArr(qLocal, 8),
      eulerXYZ: roundArr(quatToEulerXYZ(qLocal), 6),
      cframe12: cframeToComponents(cframe([0, 0, 0], quatToMat3(qLocal))).map((v) => roundFixed(v, 8)),
    };
  }
  return motorTransforms;
}

function solveRigIK({
  preset = 'r15',
  rigSpec = null,
  limb = null,
  chain = null,
  positions = null,
  target,
  pole = null,
  solver = 'auto',
  damping = 0.08,
  maxIterations = 32,
  tolerance = 1e-4,
  maxJointAngleRad = null,
} = {}) {
  if (!isFiniteVec3(target)) {
    return { ok: false, error: 'target must be a finite 3-element array [x, y, z].' };
  }

  let chainNames = null;
  let pts = null;
  let normSpec = null;
  let activeJoints = [];
  if (Array.isArray(positions) && positions.length >= 2) {
    pts = positions.map((p) => p.slice());
    chainNames = pts.map((_, idx) => `Joint${idx}`);
  } else {
    normSpec = normalizeRigSpec(rigSpec || buildRigBlueprint({ preset }).rigSpec);
    if (!normSpec) return { ok: false, error: 'Unable to resolve rigSpec.' };
    const resolved = resolveChainDescriptor(normSpec, limb || 'right_arm', chain);
    if (!resolved) {
      return {
        ok: false,
        error: `Could not resolve chain/limb "${limb || JSON.stringify(chain)}" on preset "${normSpec.preset}".`,
      };
    }
    chainNames = resolved.names;
    pts = resolved.positions;
    activeJoints = resolved.activeJoints;
  }

  const chosen = String(solver || 'auto').toLowerCase();
  let result;
  if ((chosen === 'auto' || chosen === 'analytical' || chosen === 'analytical_2bone') && pts.length === 3) {
    result = solveTwoBoneIK({
      root: pts[0],
      mid: pts[1],
      end: pts[2],
      target,
      pole,
    });
  } else if (chosen === 'ccd') {
    result = solveCcdIK({
      positions: pts,
      target,
      pole,
      maxJointAngleRad,
      maxIterations,
      tolerance,
    });
  } else if (chosen === 'dls') {
    result = solveDlsIK({
      positions: pts,
      target,
      pole,
      damping,
      maxIterations: Math.max(maxIterations, 60),
      tolerance,
      maxJointAngleRad,
    });
  } else {
    result = solveFabrik({
      positions: pts,
      target,
      pole,
      maxIterations,
      tolerance,
      maxJointAngleRad,
    });
  }

  if (!result.ok) return result;
  const solvedPoints = result.joints || result.positions;
  const out = {
    ...result,
    chainNames,
    solvedByName: Object.fromEntries(chainNames.map((n, i) => [n, roundArr(solvedPoints[i], 6)])),
    residualPos: roundFixed(result.residualPos, 8),
    maxLengthDrift: roundFixed(result.maxLengthDrift, 8),
  };

  if (normSpec && activeJoints.length > 0) {
    const motorTransforms = buildMotorTransformsFromSolution(pts, solvedPoints, activeJoints, result);
    out.motorTransforms = motorTransforms;
    const fkCheck = evaluateRigFK(normSpec, motorTransforms);
    if (fkCheck.ok) {
      const endName = chainNames[chainNames.length - 1];
      const endFrame = fkCheck.worldFrames[endName];
      if (endFrame) {
        const fkErrorPos = v3Dist(endFrame.position, target);
        out.fkVerification = {
          endEffector: endName,
          solvedWorldPos: roundArr(endFrame.position, 6),
          target: roundArr(target, 6),
          fkErrorPos: roundFixed(fkErrorPos, 8),
          exactMatch: fkErrorPos <= Math.max(tolerance * 2, 1e-4),
        };
      }
    }
  }

  return out;
}

function listRigPresets() {
  return Object.values(RIG_PRESETS).map((d) => ({
    preset: d.preset,
    rigType: d.rigType,
    kind: d.kind,
    partCount: d.parts.length,
    jointCount: (d.joints || []).length,
    boneCount: (d.bones || []).length,
    limbs: Object.keys(d.limbs || {}),
  }));
}

module.exports = {
  RIG_PRESETS,
  RIG_PRESET_NAMES,
  listRigPresets,
  normalizeRigSpec,
  buildRigBlueprint,
  evaluateRigFK,
  solveRigIK,
  generateRigLuauBuilder,
  cframeResidual,
  v3Dist,
  quatFromEulerXYZ,
};
