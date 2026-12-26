'use strict';

const {
  EPS,
  clamp,
  isFiniteNum,
  isFiniteVec3,
  roundFixed,
  v3Lerp,
  quatIdentity,
  quatNormalize,
  quatConj,
  quatMul,
  quatFromEulerXYZ,
  quatToEulerXYZ,
  quatToMat3,
  quatSlerp,
  quatFromMat3,
  cframe,
  cframeToComponents,
  evalEasing,
  unwrapEulerSequence,
  computeMonotoneTangents,
  evaluateFloatCurve,
  rdpReduceFloatCurve,
} = require('./math-kernel');
const { normalizeRigSpec } = require('./rigging-engine');

function roundArr(arr, digits = 6) {
  return arr.map((v) => roundFixed(v, digits));
}

function makePose(pos = [0, 0, 0], eulerXYZ = [0, 0, 0], easingStyle = 'Cubic', easingDirection = 'Out', weight = 1) {
  const q = quatFromEulerXYZ(eulerXYZ[0], eulerXYZ[1], eulerXYZ[2]);
  const cf = cframe(pos, quatToMat3(q));
  return {
    position: roundArr(pos, 6),
    eulerXYZ: roundArr(eulerXYZ, 6),
    quaternion: roundArr(q, 8),
    cframe12: cframeToComponents(cf).map((v) => roundFixed(v, 8)),
    weight,
    easingStyle,
    easingDirection,
  };
}

function poseFromQuat(pos, q, easingStyle = 'Cubic', easingDirection = 'Out', weight = 1) {
  const uq = quatNormalize(q);
  const euler = quatToEulerXYZ(uq);
  const cf = cframe(pos, quatToMat3(uq));
  return {
    position: roundArr(pos, 6),
    eulerXYZ: roundArr(euler, 6),
    quaternion: roundArr(uq, 8),
    cframe12: cframeToComponents(cf).map((v) => roundFixed(v, 8)),
    weight,
    easingStyle,
    easingDirection,
  };
}

// Smooth envelope peaking at 1.0 in [t0, t1]
function pulseEnvelope(u, t0, t1) {
  if (u <= t0 || u >= t1) return 0;
  const x = (u - t0) / (t1 - t0);
  return Math.sin(x * Math.PI);
}

// --- Biomechanical Procedural Animation Presets (R15 canonical joints) ---

const ANIMATION_PRESETS = {
  idle: {
    duration: 2.4,
    loop: true,
    priority: 'Idle',
    fps: 12,
    markers: [],
    sample: (u, a) => {
      const s = Math.sin(u * 2 * Math.PI);
      const c = Math.cos(u * 2 * Math.PI);
      return {
        LowerTorso: { p: [0, 0.04 * s * a, 0], r: [0.02 * s * a, 0, 0] },
        UpperTorso: { p: [0, 0, 0], r: [0.04 * s * a, 0.03 * c * a, 0] },
        Head: { p: [0, 0, 0], r: [-0.03 * s * a, -0.02 * c * a, 0] },
        LeftUpperArm: { p: [0, 0, 0], r: [0.04 * s * a, 0, -0.08 - 0.03 * s * a] },
        RightUpperArm: { p: [0, 0, 0], r: [-0.04 * s * a, 0, 0.08 + 0.03 * s * a] },
        LeftLowerArm: { p: [0, 0, 0], r: [0.12 + 0.03 * c * a, 0, 0] },
        RightLowerArm: { p: [0, 0, 0], r: [0.12 - 0.03 * c * a, 0, 0] },
      };
    },
  },

  walk: {
    duration: 1.0,
    loop: true,
    priority: 'Movement',
    fps: 16,
    markers: [
      { time: 0.25, name: 'FootstepL', value: 'left' },
      { time: 0.75, name: 'FootstepR', value: 'right' },
    ],
    sample: (u, a) => {
      const ph = u * 2 * Math.PI;
      const s = Math.sin(ph);
      const s2 = Math.sin(2 * ph);
      const lKnee = Math.max(0, -Math.cos(ph)) * 0.65 * a;
      const rKnee = Math.max(0, Math.cos(ph)) * 0.65 * a;
      return {
        LowerTorso: { p: [0, 0.08 * Math.abs(s) * a, 0], r: [0.05 * a, 0.09 * s * a, 0.04 * s * a] },
        UpperTorso: { p: [0, 0, 0], r: [0.04 * a, -0.14 * s * a, -0.03 * s * a] },
        Head: { p: [0, 0, 0], r: [-0.04 * a, 0.05 * s * a, 0] },
        LeftUpperLeg: { p: [0, 0, 0], r: [0.52 * s * a, 0, 0] },
        LeftLowerLeg: { p: [0, 0, 0], r: [-lKnee, 0, 0] },
        LeftFoot: { p: [0, 0, 0], r: [0.15 * Math.sin(ph + 0.6) * a, 0, 0] },
        RightUpperLeg: { p: [0, 0, 0], r: [-0.52 * s * a, 0, 0] },
        RightLowerLeg: { p: [0, 0, 0], r: [-rKnee, 0, 0] },
        RightFoot: { p: [0, 0, 0], r: [-0.15 * Math.sin(ph + 0.6) * a, 0, 0] },
        LeftUpperArm: { p: [0, 0, 0], r: [-0.42 * s * a, 0, -0.06] },
        LeftLowerArm: { p: [0, 0, 0], r: [0.28 + 0.1 * s2 * a, 0, 0] },
        RightUpperArm: { p: [0, 0, 0], r: [0.42 * s * a, 0, 0.06] },
        RightLowerArm: { p: [0, 0, 0], r: [0.28 - 0.1 * s2 * a, 0, 0] },
      };
    },
  },

  run: {
    duration: 0.72,
    loop: true,
    priority: 'Movement',
    fps: 18,
    markers: [
      { time: 0.18, name: 'FootstepL', value: 'left' },
      { time: 0.54, name: 'FootstepR', value: 'right' },
    ],
    sample: (u, a) => {
      const ph = u * 2 * Math.PI;
      const s = Math.sin(ph);
      const lKnee = Math.max(0, -Math.cos(ph)) * 1.15 * a;
      const rKnee = Math.max(0, Math.cos(ph)) * 1.15 * a;
      return {
        LowerTorso: { p: [0, 0.16 * Math.abs(s) * a, 0], r: [-0.18 * a, 0.15 * s * a, 0.06 * s * a] },
        UpperTorso: { p: [0, 0, 0], r: [-0.12 * a, -0.22 * s * a, -0.05 * s * a] },
        Head: { p: [0, 0, 0], r: [0.2 * a, 0.06 * s * a, 0] },
        LeftUpperLeg: { p: [0, 0, 0], r: [0.95 * s * a, 0, 0] },
        LeftLowerLeg: { p: [0, 0, 0], r: [-lKnee, 0, 0] },
        LeftFoot: { p: [0, 0, 0], r: [0.25 * s * a, 0, 0] },
        RightUpperLeg: { p: [0, 0, 0], r: [-0.95 * s * a, 0, 0] },
        RightLowerLeg: { p: [0, 0, 0], r: [-rKnee, 0, 0] },
        RightFoot: { p: [0, 0, 0], r: [-0.25 * s * a, 0, 0] },
        LeftUpperArm: { p: [0, 0, 0], r: [-0.88 * s * a, 0, -0.1] },
        LeftLowerArm: { p: [0, 0, 0], r: [0.85 * a, 0, 0] },
        RightUpperArm: { p: [0, 0, 0], r: [0.88 * s * a, 0, 0.1] },
        RightLowerArm: { p: [0, 0, 0], r: [0.85 * a, 0, 0] },
      };
    },
  },

  jump: {
    duration: 0.65,
    loop: false,
    priority: 'Movement',
    fps: 16,
    markers: [
      { time: 0.12, name: 'JumpLaunch', value: 'takeoff' },
    ],
    sample: (u, a) => {
      const crouch = pulseEnvelope(u, 0, 0.25);
      const lift = pulseEnvelope(u, 0.15, 0.95);
      return {
        LowerTorso: { p: [0, (-0.28 * crouch + 0.22 * lift) * a, 0], r: [-0.22 * crouch * a + 0.1 * lift * a, 0, 0] },
        UpperTorso: { p: [0, 0, 0], r: [-0.15 * crouch * a + 0.12 * lift * a, 0, 0] },
        LeftUpperArm: { p: [0, 0, 0], r: [1.3 * lift * a - 0.3 * crouch * a, 0, -0.25 * lift * a] },
        RightUpperArm: { p: [0, 0, 0], r: [1.3 * lift * a - 0.3 * crouch * a, 0, 0.25 * lift * a] },
        LeftUpperLeg: { p: [0, 0, 0], r: [0.55 * crouch * a + 0.45 * lift * a, 0, 0] },
        LeftLowerLeg: { p: [0, 0, 0], r: [(-0.85 * crouch - 0.65 * lift) * a, 0, 0] },
        RightUpperLeg: { p: [0, 0, 0], r: [0.55 * crouch * a + 0.2 * lift * a, 0, 0] },
        RightLowerLeg: { p: [0, 0, 0], r: [(-0.85 * crouch - 0.4 * lift) * a, 0, 0] },
      };
    },
  },

  fall: {
    duration: 1.0,
    loop: true,
    priority: 'Movement',
    fps: 12,
    markers: [],
    sample: (u, a) => {
      const s = Math.sin(u * 2 * Math.PI);
      return {
        LowerTorso: { p: [0, 0, 0], r: [0.14 * a, 0, 0.04 * s * a] },
        LeftUpperArm: { p: [0, 0, 0], r: [0.9 * a + 0.15 * s * a, 0, -0.55 * a] },
        RightUpperArm: { p: [0, 0, 0], r: [0.9 * a - 0.15 * s * a, 0, 0.55 * a] },
        LeftUpperLeg: { p: [0, 0, 0], r: [0.28 * a, 0, -0.1 * a] },
        LeftLowerLeg: { p: [0, 0, 0], r: [-0.45 * a + 0.1 * s * a, 0, 0] },
        RightUpperLeg: { p: [0, 0, 0], r: [0.18 * a, 0, 0.1 * a] },
        RightLowerLeg: { p: [0, 0, 0], r: [-0.35 * a - 0.1 * s * a, 0, 0] },
      };
    },
  },

  land: {
    duration: 0.45,
    loop: false,
    priority: 'Action',
    fps: 16,
    markers: [
      { time: 0.05, name: 'LandImpact', value: 'impact' },
    ],
    sample: (u, a) => {
      const dip = pulseEnvelope(u, 0, 0.85);
      return {
        LowerTorso: { p: [0, -0.55 * dip * a, 0], r: [-0.28 * dip * a, 0, 0] },
        UpperTorso: { p: [0, 0, 0], r: [-0.25 * dip * a, 0, 0] },
        LeftUpperArm: { p: [0, 0, 0], r: [0.35 * dip * a, 0, -0.35 * dip * a] },
        RightUpperArm: { p: [0, 0, 0], r: [0.35 * dip * a, 0, 0.35 * dip * a] },
        LeftUpperLeg: { p: [0, 0, 0], r: [0.85 * dip * a, 0, 0] },
        LeftLowerLeg: { p: [0, 0, 0], r: [-1.15 * dip * a, 0, 0] },
        RightUpperLeg: { p: [0, 0, 0], r: [0.85 * dip * a, 0, 0] },
        RightLowerLeg: { p: [0, 0, 0], r: [-1.15 * dip * a, 0, 0] },
      };
    },
  },

  attack_slash: {
    duration: 0.65,
    loop: false,
    priority: 'Action',
    fps: 20,
    markers: [
      { time: 0.16, name: 'SwingStart', value: 'slash_1' },
      { time: 0.24, name: 'HitboxOn', value: 'slash_1' },
      { time: 0.42, name: 'HitboxOff', value: 'slash_1' },
    ],
    sample: (u, a) => {
      const windup = pulseEnvelope(u, 0.0, 0.32);
      const slash = pulseEnvelope(u, 0.2, 0.68);
      const yaw = (-0.55 * windup + 0.72 * slash) * a;
      return {
        LowerTorso: { p: [0, -0.08 * slash * a, -0.1 * slash * a], r: [0, yaw * 0.5, 0] },
        UpperTorso: { p: [0, 0, 0], r: [-0.15 * slash * a, yaw, 0] },
        RightUpperArm: {
          p: [0, 0, 0],
          r: [(1.45 * windup - 0.55 * slash) * a, -0.4 * windup * a + 0.6 * slash * a, 0.35 * windup * a - 0.2 * slash * a],
        },
        RightLowerArm: { p: [0, 0, 0], r: [(0.45 * windup + 0.25 * slash) * a, 0, 0] },
        LeftUpperArm: { p: [0, 0, 0], r: [0.25 * slash * a, 0, -0.22 * a] },
      };
    },
  },

  combo_3hit: {
    duration: 1.5,
    loop: false,
    priority: 'Action2',
    fps: 24,
    markers: [
      { time: 0.12, name: 'SwingStart', value: 'hit_1' },
      { time: 0.18, name: 'HitboxOn', value: 'hit_1' },
      { time: 0.34, name: 'HitboxOff', value: 'hit_1' },
      { time: 0.44, name: 'ComboWindow', value: 'hit_2' },
      { time: 0.60, name: 'HitboxOn', value: 'hit_2' },
      { time: 0.78, name: 'HitboxOff', value: 'hit_2' },
      { time: 0.90, name: 'ComboWindow', value: 'hit_3' },
      { time: 1.08, name: 'HitboxOn', value: 'hit_3' },
      { time: 1.30, name: 'HitboxOff', value: 'hit_3' },
    ],
    sample: (u, a) => {
      const h1 = pulseEnvelope(u, 0.05, 0.35);
      const h2 = pulseEnvelope(u, 0.36, 0.68);
      const h3 = pulseEnvelope(u, 0.70, 0.98);
      const yaw = (0.55 * h1 - 0.65 * h2 + 0.95 * h3) * a;
      return {
        LowerTorso: { p: [0, -0.1 * (h1 + h2 + h3) * 0.5 * a, -0.12 * h3 * a], r: [0, yaw * 0.45, 0] },
        UpperTorso: { p: [0, 0, 0], r: [-0.14 * (h1 + h3) * a, yaw, 0] },
        RightUpperArm: { p: [0, 0, 0], r: [(1.15 * h1 - 0.55 * h2 + 1.5 * h3) * a, yaw * 0.5, 0.25 * (h1 - h2) * a] },
        RightLowerArm: { p: [0, 0, 0], r: [0.35 * (h1 + h2 + h3) * a, 0, 0] },
        LeftUpperArm: { p: [0, 0, 0], r: [(-0.4 * h1 + 0.9 * h2 - 0.25 * h3) * a, 0, -0.22 * a] },
      };
    },
  },

  dash: {
    duration: 0.45,
    loop: false,
    priority: 'Action',
    fps: 18,
    markers: [
      { time: 0.04, name: 'VFX', value: 'dash_burst' },
    ],
    sample: (u, a) => {
      const burst = pulseEnvelope(u, 0, 0.95);
      return {
        LowerTorso: { p: [0, -0.15 * burst * a, -0.35 * burst * a], r: [-0.55 * burst * a, 0, 0] },
        UpperTorso: { p: [0, 0, 0], r: [-0.25 * burst * a, 0, 0] },
        Head: { p: [0, 0, 0], r: [0.45 * burst * a, 0, 0] },
        LeftUpperArm: { p: [0, 0, 0], r: [-1.1 * burst * a, 0, -0.15 * burst * a] },
        RightUpperArm: { p: [0, 0, 0], r: [-1.1 * burst * a, 0, 0.15 * burst * a] },
        LeftUpperLeg: { p: [0, 0, 0], r: [0.55 * burst * a, 0, 0] },
        RightUpperLeg: { p: [0, 0, 0], r: [-0.7 * burst * a, 0, 0] },
      };
    },
  },

  sit: {
    duration: 1.6,
    loop: true,
    priority: 'Idle',
    fps: 8,
    markers: [],
    sample: (u, a) => {
      const s = Math.sin(u * 2 * Math.PI);
      return {
        LowerTorso: { p: [0, -0.7 * a, 0], r: [0, 0, 0] },
        UpperTorso: { p: [0, 0, 0], r: [0.04 * s * a, 0, 0] },
        LeftUpperLeg: { p: [0, 0, 0], r: [1.45 * a, 0, -0.05] },
        LeftLowerLeg: { p: [0, 0, 0], r: [-1.35 * a, 0, 0] },
        RightUpperLeg: { p: [0, 0, 0], r: [1.45 * a, 0, 0.05] },
        RightLowerLeg: { p: [0, 0, 0], r: [-1.35 * a, 0, 0] },
        LeftUpperArm: { p: [0, 0, 0], r: [0.45 * a, 0, -0.08] },
        RightUpperArm: { p: [0, 0, 0], r: [0.45 * a, 0, 0.08] },
      };
    },
  },

  wave: {
    duration: 1.6,
    loop: true,
    priority: 'Action',
    fps: 16,
    markers: [],
    sample: (u, a) => {
      const s = Math.sin(u * 4 * Math.PI);
      return {
        UpperTorso: { p: [0, 0, 0], r: [0, 0.08 * a, -0.06 * s * a] },
        Head: { p: [0, 0, 0], r: [0, -0.05 * a, 0.06 * s * a] },
        RightUpperArm: { p: [0, 0, 0], r: [0.1, 0, 2.35 * a] },
        RightLowerArm: { p: [0, 0, 0], r: [0, 0, 0.48 * s * a] },
        RightHand: { p: [0, 0, 0], r: [0, 0, 0.25 * s * a] },
      };
    },
  },

  swim: {
    duration: 1.2,
    loop: true,
    priority: 'Movement',
    fps: 16,
    markers: [],
    sample: (u, a) => {
      const ph = u * 2 * Math.PI;
      const s = Math.sin(ph);
      const c = Math.cos(ph);
      return {
        LowerTorso: { p: [0, 0.1 * s * a, 0], r: [-1.25 * a, 0.1 * s * a, 0] },
        Head: { p: [0, 0, 0], r: [0.9 * a, 0, 0] },
        LeftUpperArm: { p: [0, 0, 0], r: [0.9 * s * a, 0, -0.35 * (1 + c) * a] },
        RightUpperArm: { p: [0, 0, 0], r: [-0.9 * s * a, 0, 0.35 * (1 - c) * a] },
        LeftUpperLeg: { p: [0, 0, 0], r: [0.4 * s * a, 0, 0] },
        RightUpperLeg: { p: [0, 0, 0], r: [-0.4 * s * a, 0, 0] },
      };
    },
  },

  climb: {
    duration: 1.0,
    loop: true,
    priority: 'Movement',
    fps: 16,
    markers: [
      { time: 0.25, name: 'ClimbGripL', value: 'left' },
      { time: 0.75, name: 'ClimbGripR', value: 'right' },
    ],
    sample: (u, a) => {
      const ph = u * 2 * Math.PI;
      const s = Math.sin(ph);
      return {
        LowerTorso: { p: [0, 0, -0.05], r: [0.08 * a, 0.08 * s * a, 0] },
        LeftUpperArm: { p: [0, 0, 0], r: [(1.65 + 0.5 * s) * a, 0, -0.15] },
        RightUpperArm: { p: [0, 0, 0], r: [(1.65 - 0.5 * s) * a, 0, 0.15] },
        LeftUpperLeg: { p: [0, 0, 0], r: [(0.45 - 0.45 * s) * a, 0, 0] },
        RightUpperLeg: { p: [0, 0, 0], r: [(0.45 + 0.45 * s) * a, 0, 0] },
        LeftLowerLeg: { p: [0, 0, 0], r: [-0.5 * a, 0, 0] },
        RightLowerLeg: { p: [0, 0, 0], r: [-0.5 * a, 0, 0] },
      };
    },
  },
};

const ANIMATION_PRESET_NAMES = Object.freeze(Object.keys(ANIMATION_PRESETS));

// Canonical parent tables mirroring RIG_PRESETS hierarchies for CurveAnimation folders
const R15_JOINT_PARENTS = {
  LowerTorso: null,
  UpperTorso: 'LowerTorso',
  Head: 'UpperTorso',
  LeftUpperArm: 'UpperTorso',
  LeftLowerArm: 'LeftUpperArm',
  LeftHand: 'LeftLowerArm',
  RightUpperArm: 'UpperTorso',
  RightLowerArm: 'RightUpperArm',
  RightHand: 'RightLowerArm',
  LeftUpperLeg: 'LowerTorso',
  LeftLowerLeg: 'LeftUpperLeg',
  LeftFoot: 'LeftLowerLeg',
  RightUpperLeg: 'LowerTorso',
  RightLowerLeg: 'RightUpperLeg',
  RightFoot: 'RightLowerLeg',
};

const R6_JOINT_PARENTS = {
  RootJoint: null,
  Torso: null,
  Neck: 'RootJoint',
  Head: 'Torso',
  'Left Shoulder': 'RootJoint',
  'Left Arm': 'Torso',
  'Right Shoulder': 'RootJoint',
  'Right Arm': 'Torso',
  'Left Hip': 'RootJoint',
  'Left Leg': 'Torso',
  'Right Hip': 'RootJoint',
  'Right Leg': 'Torso',
};

const SKINNED_JOINT_PARENTS = { ...R15_JOINT_PARENTS, Root: null, LowerTorso: 'Root' };

// Deterministic parent-then-child composition order independent of input object key order
const R15_TO_R6_GROUPS = {
  RootJoint: [
    { src: 'LowerTorso', weight: 1.0 },
    { src: 'UpperTorso', weight: 0.5 },
  ],
  Neck: [{ src: 'Head', weight: 1.0 }],
  'Left Shoulder': [
    { src: 'LeftUpperArm', weight: 1.0 },
    { src: 'LeftLowerArm', weight: 0.5 },
  ],
  'Right Shoulder': [
    { src: 'RightUpperArm', weight: 1.0 },
    { src: 'RightLowerArm', weight: 0.5 },
  ],
  'Left Hip': [
    { src: 'LeftUpperLeg', weight: 1.0 },
    { src: 'LeftLowerLeg', weight: 0.5 },
  ],
  'Right Hip': [
    { src: 'RightUpperLeg', weight: 1.0 },
    { src: 'RightLowerLeg', weight: 0.5 },
  ],
};

const R6_TO_R15_MAP = {
  RootJoint: [
    { target: 'LowerTorso', weight: 0.6 },
    { target: 'UpperTorso', weight: 0.4 },
  ],
  Neck: [{ target: 'Head', weight: 1.0 }],
  'Left Shoulder': [
    { target: 'LeftUpperArm', weight: 0.7 },
    { target: 'LeftLowerArm', weight: 0.3 },
  ],
  'Right Shoulder': [
    { target: 'RightUpperArm', weight: 0.7 },
    { target: 'RightLowerArm', weight: 0.3 },
  ],
  'Left Hip': [
    { target: 'LeftUpperLeg', weight: 0.7 },
    { target: 'LeftLowerLeg', weight: 0.3 },
  ],
  'Right Hip': [
    { target: 'RightUpperLeg', weight: 0.7 },
    { target: 'RightLowerLeg', weight: 0.3 },
  ],
};

function buildParentLookup(rigType, rigSpec) {
  const map = {};
  if (rigSpec) {
    const norm = normalizeRigSpec(rigSpec);
    if (norm) {
      for (const b of norm.bones || []) map[b.name] = b.parent || null;
      for (const j of norm.joints || []) {
        map[j.name] = j.part0 === norm.rootPart ? null : j.part0;
        map[j.part1] = j.part0 === norm.rootPart ? null : j.part0;
      }
      return map;
    }
  }
  if (rigType === 'R6') return R6_JOINT_PARENTS;
  if (rigType === 'SkinnedBone') return SKINNED_JOINT_PARENTS;
  return R15_JOINT_PARENTS;
}

function buildFloatChannelKeys(times, values, interps, { loop = false, optimizeTolerance = 0 } = {}) {
  const { leftTangents, rightTangents } = computeMonotoneTangents(times, values, { loop });
  const keys = [];
  for (let i = 0; i < times.length; i++) {
    const interp = interps[i];
    const entry = {
      time: roundFixed(times[i], 6),
      value: roundFixed(values[i], 6),
      interpolation: interp,
      leftTangent: roundFixed(leftTangents[i], 6),
    };
    if (interp === 'Cubic') {
      entry.rightTangent = roundFixed(rightTangents[i], 6);
    }
    keys.push(entry);
  }
  if (optimizeTolerance > 0) {
    const reduced = rdpReduceFloatCurve(keys, optimizeTolerance);
    if (reduced.length < keys.length && reduced.length >= 2) {
      const rTimes = reduced.map((k) => k.time);
      const rValues = reduced.map((k) => k.value);
      const rInterps = reduced.map((k) => k.interpolation);
      const rTangents = computeMonotoneTangents(rTimes, rValues, { loop });
      const recomputed = [];
      for (let i = 0; i < reduced.length; i++) {
        const entry = {
          time: roundFixed(rTimes[i], 6),
          value: roundFixed(rValues[i], 6),
          interpolation: rInterps[i],
          leftTangent: roundFixed(rTangents.leftTangents[i], 6),
        };
        if (rInterps[i] === 'Cubic') {
          entry.rightTangent = roundFixed(rTangents.rightTangents[i], 6);
        }
        recomputed.push(entry);
      }
      let maxErr = 0;
      for (let i = 0; i < times.length; i++) {
        const err = Math.abs(evaluateFloatCurve(recomputed, times[i]) - values[i]);
        if (err > maxErr) maxErr = err;
      }
      if (maxErr <= optimizeTolerance * 1.05) return recomputed;
    }
    return reduced;
  }
  return keys;
}

function buildCurveAnimationFromKeyframes({ name, rigType, duration, loop, priority, keyframes, rigSpec = null, optimizeTolerance = 0 }) {
  const tracks = {};
  const jointNames = new Set();
  for (const kf of keyframes) {
    for (const jn of Object.keys(kf.poses || {})) jointNames.add(jn);
  }
  const parentLookup = buildParentLookup(rigType, rigSpec);

  for (const jn of jointNames) {
    const times = [];
    const posX = [], posY = [], posZ = [];
    const eulers = [];
    const interps = [];
    for (const kf of keyframes) {
      const p = kf.poses[jn];
      if (!p) continue;
      const interp = p.easingStyle === 'Linear' ? 'Linear' : (p.easingStyle === 'Constant' ? 'Constant' : 'Cubic');
      times.push(kf.time);
      posX.push(p.position[0]);
      posY.push(p.position[1]);
      posZ.push(p.position[2]);
      eulers.push(p.eulerXYZ);
      interps.push(interp);
    }

    const unwrapped = unwrapEulerSequence(eulers);
    const rotX = unwrapped.map((e) => e[0]);
    const rotY = unwrapped.map((e) => e[1]);
    const rotZ = unwrapped.map((e) => e[2]);
    const opt = { loop: Boolean(loop), optimizeTolerance: isFiniteNum(optimizeTolerance) ? optimizeTolerance : 0 };

    const rawParent = parentLookup[jn] || null;
    tracks[jn] = {
      parent: rawParent && jointNames.has(rawParent) ? rawParent : null,
      position: {
        X: buildFloatChannelKeys(times, posX, interps, opt),
        Y: buildFloatChannelKeys(times, posY, interps, opt),
        Z: buildFloatChannelKeys(times, posZ, interps, opt),
      },
      rotation: {
        X: buildFloatChannelKeys(times, rotX, interps, opt),
        Y: buildFloatChannelKeys(times, rotY, interps, opt),
        Z: buildFloatChannelKeys(times, rotZ, interps, opt),
      },
    };
  }

  const markers = [];
  for (const kf of keyframes) {
    for (const mk of kf.markers || []) {
      markers.push({ time: roundFixed(kf.time, 6), name: mk.name, value: mk.value ?? '' });
    }
  }

  return {
    name,
    rigType,
    duration: roundFixed(duration, 6),
    loop: Boolean(loop),
    priority,
    rotationOrder: 'XYZ',
    tracks,
    markers,
  };
}

function orderTrackNamesByParent(tracks) {
  const names = Object.keys(tracks);
  const visited = new Set();
  const visiting = new Set();
  const ordered = [];
  const visit = (n) => {
    if (visited.has(n) || visiting.has(n)) return;
    visiting.add(n);
    const parent = tracks[n] && tracks[n].parent;
    if (parent && tracks[parent]) visit(parent);
    visiting.delete(n);
    visited.add(n);
    ordered.push(n);
  };
  for (const n of names) visit(n);
  return ordered;
}

function formatCurveKeyLiteral(k) {
  const parts = [
    `time = ${k.time}`,
    `value = ${k.value}`,
    `interp = Enum.KeyInterpolationMode.${k.interpolation}`,
  ];
  if (isFiniteNum(k.leftTangent)) parts.push(`leftTangent = ${k.leftTangent}`);
  if (k.interpolation === 'Cubic' && isFiniteNum(k.rightTangent)) parts.push(`rightTangent = ${k.rightTangent}`);
  return `{ ${parts.join(', ')} }`;
}

function generateAnimationLuauBuilder(keyframeSequence, curveAnimation, format = 'curve') {
  const useCurve = format === 'curve' && curveAnimation;
  const lines = ['--!strict'];

  if (useCurve) {
    lines.push(`-- Auto-generated CurveAnimation "${curveAnimation.name}" (${curveAnimation.rigType})`);
    lines.push('local anim = Instance.new("CurveAnimation")');
    lines.push(`anim.Name = ${JSON.stringify(curveAnimation.name)}`);
    lines.push(`anim.Loop = ${curveAnimation.loop ? 'true' : 'false'}`);
    lines.push(`anim.Priority = Enum.AnimationPriority.${curveAnimation.priority || 'Action'}`);
    lines.push('local foldersByName: { [string]: Folder } = {}');
    lines.push('');
    lines.push('local function buildFloatCurve(keys: { { time: number, value: number, interp: Enum.KeyInterpolationMode, leftTangent: number?, rightTangent: number? } }): FloatCurve');
    lines.push('\tlocal fc = Instance.new("FloatCurve")');
    lines.push('\tlocal fk: { FloatCurveKey } = {}');
    lines.push('\tfor _, item in ipairs(keys) do');
    lines.push('\t\tlocal key = FloatCurveKey.new(item.time, item.value, item.interp)');
    lines.push('\t\tif item.leftTangent ~= nil then');
    lines.push('\t\t\tkey.LeftTangent = item.leftTangent');
    lines.push('\t\tend');
    lines.push('\t\tif item.interp == Enum.KeyInterpolationMode.Cubic and item.rightTangent ~= nil then');
    lines.push('\t\t\tkey.RightTangent = item.rightTangent');
    lines.push('\t\tend');
    lines.push('\t\ttable.insert(fk, key)');
    lines.push('\tend');
    lines.push('\tfc:SetKeys(fk)');
    lines.push('\treturn fc');
    lines.push('end');
    lines.push('');

    const orderedJoints = orderTrackNamesByParent(curveAnimation.tracks);
    for (const jointName of orderedJoints) {
      const tr = curveAnimation.tracks[jointName];
      const folderVar = `f_${jointName.replace(/[^A-Za-z0-9_]/g, '_')}`;
      const parentExpr = tr.parent ? `foldersByName[${JSON.stringify(tr.parent)}] or anim` : 'anim';
      lines.push('do');
      lines.push(`\tlocal ${folderVar} = Instance.new("Folder")`);
      lines.push(`\t${folderVar}.Name = ${JSON.stringify(jointName)}`);
      lines.push(`\tlocal vCurve = Instance.new("Vector3Curve")`);
      lines.push(`\tvCurve.Name = "Position"`);
      for (const axis of ['X', 'Y', 'Z']) {
        const keyLiterals = tr.position[axis].map(formatCurveKeyLiteral).join(', ');
        lines.push(`\tlocal px_${axis} = buildFloatCurve({ ${keyLiterals} })`);
        lines.push(`\tpx_${axis}.Name = "${axis}"`);
        lines.push(`\tpx_${axis}.Parent = vCurve`);
      }
      lines.push(`\tvCurve.Parent = ${folderVar}`);

      lines.push(`\tlocal rCurve = Instance.new("EulerRotationCurve")`);
      lines.push(`\trCurve.Name = "Rotation"`);
      lines.push(`\trCurve.RotationOrder = Enum.RotationOrder.XYZ`);
      for (const axis of ['X', 'Y', 'Z']) {
        const keyLiterals = tr.rotation[axis].map(formatCurveKeyLiteral).join(', ');
        lines.push(`\tlocal rx_${axis} = buildFloatCurve({ ${keyLiterals} })`);
        lines.push(`\trx_${axis}.Name = "${axis}"`);
        lines.push(`\trx_${axis}.Parent = rCurve`);
      }
      lines.push(`\trCurve.Parent = ${folderVar}`);
      lines.push(`\t${folderVar}.Parent = ${parentExpr}`);
      lines.push(`\tfoldersByName[${JSON.stringify(jointName)}] = ${folderVar}`);
      lines.push('end');
    }

    if (Array.isArray(curveAnimation.markers) && curveAnimation.markers.length > 0) {
      lines.push('');
      lines.push('local markerCurve = Instance.new("MarkerCurve")');
      lines.push('markerCurve.Name = "Markers"');
      for (const mk of curveAnimation.markers) {
        const label = String(mk.value && String(mk.value).length > 0 ? mk.value : mk.name).slice(0, 64);
        lines.push(`markerCurve:InsertMarkerAtTime(${mk.time}, ${JSON.stringify(label)})`);
      }
      lines.push('markerCurve.Parent = anim');
    }

    lines.push('anim.Parent = game:GetService("ReplicatedStorage")');
    lines.push('return anim');
    lines.push('');
    return lines.join('\n');
  }

  lines.push(`-- Auto-generated KeyframeSequence "${keyframeSequence.name}" (${keyframeSequence.rigType})`);
  lines.push('local ks = Instance.new("KeyframeSequence")');
  lines.push(`ks.Name = ${JSON.stringify(keyframeSequence.name)}`);
  lines.push(`ks.Loop = ${keyframeSequence.loop ? 'true' : 'false'}`);
  lines.push(`ks.Priority = Enum.AnimationPriority.${keyframeSequence.priority || 'Action'}`);
  lines.push('');
  for (const kf of keyframeSequence.keyframes) {
    lines.push('do');
    lines.push('\tlocal frame = Instance.new("Keyframe")');
    lines.push(`\tframe.Time = ${kf.time}`);
    for (const mk of kf.markers || []) {
      lines.push('\tlocal marker = Instance.new("KeyframeMarker")');
      lines.push(`\tmarker.Name = ${JSON.stringify(mk.name)}`);
      lines.push(`\tmarker.Value = ${JSON.stringify(mk.value ?? '')}`);
      lines.push('\tmarker.Parent = frame');
    }
    for (const [jn, p] of Object.entries(kf.poses)) {
      lines.push('\tlocal pose = Instance.new("Pose")');
      lines.push(`\tpose.Name = ${JSON.stringify(jn)}`);
      lines.push(`\tpose.CFrame = CFrame.new(${p.cframe12.join(', ')})`);
      lines.push(`\tpose.Weight = ${p.weight ?? 1}`);
      lines.push(`\tpose.EasingStyle = Enum.PoseEasingStyle.${p.easingStyle || 'Cubic'}`);
      lines.push(`\tpose.EasingDirection = Enum.PoseEasingDirection.${p.easingDirection || 'Out'}`);
      lines.push('\tpose.Parent = frame');
    }
    lines.push('\tframe.Parent = ks');
    lines.push('end');
  }
  lines.push('ks.Parent = game:GetService("ReplicatedStorage")');
  lines.push('return ks');
  lines.push('');
  return lines.join('\n');
}

function applyRestDelta(q, restDeltaMap, key) {
  if (!restDeltaMap || !restDeltaMap[key]) return q;
  const qd = restDeltaMap[key];
  return quatNormalize(quatMul(quatMul(qd, q), quatConj(qd)));
}

function retargetPoseDict(poses, sourceRigType, targetRigType, customMap, restDeltaMap = null, hipScale = 1) {
  const src = String(sourceRigType || 'R15');
  const dst = String(targetRigType || 'R15');
  if (src === dst && !customMap) {
    const copied = {};
    for (const [k, v] of Object.entries(poses)) {
      const q = applyRestDelta(v.quaternion, restDeltaMap, k);
      const scaledPos = [v.position[0] * hipScale, v.position[1] * hipScale, v.position[2] * hipScale];
      copied[k] = poseFromQuat(scaledPos, q, v.easingStyle, v.easingDirection, v.weight);
    }
    return copied;
  }

  const out = {};
  if (customMap && typeof customMap === 'object') {
    for (const [srcJoint, pose] of Object.entries(poses)) {
      const dstJoint = customMap[srcJoint];
      if (!dstJoint) continue;
      const q = applyRestDelta(pose.quaternion, restDeltaMap, dstJoint);
      const scaledPos = [pose.position[0] * hipScale, pose.position[1] * hipScale, pose.position[2] * hipScale];
      out[dstJoint] = poseFromQuat(scaledPos, q, pose.easingStyle, pose.easingDirection, pose.weight);
    }
    return out;
  }

  if (src === 'R15' && dst === 'R6') {
    for (const [dstJoint, members] of Object.entries(R15_TO_R6_GROUPS)) {
      let accQ = null;
      let accP = [0, 0, 0];
      let hasAny = false;
      for (const m of members) {
        const pose = poses[m.src];
        if (!pose) continue;
        hasAny = true;
        const wQ = quatSlerp(quatIdentity(), pose.quaternion, m.weight);
        accQ = accQ ? quatNormalize(quatMul(accQ, wQ)) : quatNormalize(wQ);
        accP = [
          accP[0] + pose.position[0] * hipScale,
          accP[1] + pose.position[1] * hipScale,
          accP[2] + pose.position[2] * hipScale,
        ];
      }
      if (hasAny && accQ) {
        const finalQ = applyRestDelta(accQ, restDeltaMap, dstJoint);
        out[dstJoint] = poseFromQuat(accP, finalQ);
      }
    }
    return out;
  }

  if (src === 'R6' && dst === 'R15') {
    for (const [srcJoint, pose] of Object.entries(poses)) {
      const rules = R6_TO_R15_MAP[srcJoint];
      if (!rules) continue;
      for (const r of rules) {
        const qSplit = applyRestDelta(quatSlerp(quatIdentity(), pose.quaternion, r.weight), restDeltaMap, r.target);
        const pSplit = r.target === 'LowerTorso'
          ? [pose.position[0] * hipScale, pose.position[1] * hipScale, pose.position[2] * hipScale]
          : [0, 0, 0];
        out[r.target] = poseFromQuat(pSplit, qSplit, pose.easingStyle, pose.easingDirection, pose.weight);
      }
    }
    return out;
  }

  // R15 <-> SkinnedBone share identical joint naming; scale root translation cleanly
  for (const [k, v] of Object.entries(poses)) {
    const q = applyRestDelta(v.quaternion, restDeltaMap, k);
    const scaledPos = [v.position[0] * hipScale, v.position[1] * hipScale, v.position[2] * hipScale];
    out[k] = poseFromQuat(scaledPos, q, v.easingStyle, v.easingDirection, v.weight);
  }
  return out;
}

function generateAnimation({
  preset = 'walk',
  name = null,
  rigType = 'R15',
  duration = null,
  fps = null,
  loop = null,
  priority = null,
  intensity = 1,
  customKeyframes = null,
  format = 'both',
  includeLuau = true,
  optimizeTolerance = 0,
} = {}) {
  const isCustom = Array.isArray(customKeyframes) && customKeyframes.length > 0;
  const def = isCustom ? null : ANIMATION_PRESETS[String(preset || 'walk').toLowerCase()];
  if (!isCustom && !def) {
    return {
      ok: false,
      error: `Unknown animation preset "${preset}". Supported: ${Object.keys(ANIMATION_PRESETS).join(', ')}`,
    };
  }

  const animName = name || (isCustom ? 'CustomAnimation' : `Anim_${preset}`);
  const finalIntensity = isFiniteNum(intensity) ? clamp(intensity, 0.05, 3.0) : 1.0;
  const finalDuration = isCustom
    ? (isFiniteNum(duration) && duration > 0 ? duration : Math.max(0.1, customKeyframes[customKeyframes.length - 1].time))
    : (isFiniteNum(duration) && duration > 0 ? duration : def.duration);
  const finalLoop = isCustom ? Boolean(loop) : (typeof loop === 'boolean' ? loop : def.loop);
  const finalPriority = priority || (isCustom ? 'Action' : def.priority);
  const finalFps = isFiniteNum(fps) && fps >= 2 ? Math.min(60, Math.floor(fps)) : (isCustom ? 30 : def.fps);

  let r15Keyframes;
  if (isCustom) {
    r15Keyframes = customKeyframes
      .map((kf) => {
        const poses = {};
        for (const [jn, p] of Object.entries(kf.poses || {})) {
          const pos = isFiniteVec3(p.position) ? p.position : [0, 0, 0];
          const es = p.easingStyle || 'Cubic';
          const ed = p.easingDirection || 'Out';
          const w = isFiniteNum(p.weight) ? p.weight : 1;
          if (Array.isArray(p.quaternion) && p.quaternion.length === 4) {
            poses[jn] = poseFromQuat(pos, p.quaternion, es, ed, w);
          } else {
            const rot = isFiniteVec3(p.eulerXYZ) ? p.eulerXYZ : [0, 0, 0];
            poses[jn] = makePose(pos, rot, es, ed, w);
          }
        }
        return {
          time: roundFixed(kf.time, 6),
          markers: Array.isArray(kf.markers) ? kf.markers : [],
          poses,
        };
      })
      .sort((a, b) => a.time - b.time);
  } else {
    const sampleCount = Math.max(4, Math.round(finalDuration * finalFps));
    const markerByIdx = new Map();
    for (const mk of def.markers || []) {
      const scaledTime = (mk.time / def.duration) * finalDuration;
      const idx = clamp(Math.round((scaledTime / finalDuration) * sampleCount), 0, sampleCount);
      if (!markerByIdx.has(idx)) markerByIdx.set(idx, []);
      markerByIdx.get(idx).push({ name: mk.name, value: mk.value ?? '' });
    }

    r15Keyframes = [];
    for (let i = 0; i <= sampleCount; i++) {
      const u = i / sampleCount;
      const t = roundFixed(u * finalDuration, 6);
      const raw = def.sample(u, finalIntensity);
      const poses = {};
      for (const [jointName, tr] of Object.entries(raw)) {
        poses[jointName] = makePose(tr.p || [0, 0, 0], tr.r || [0, 0, 0], 'Cubic', 'InOut', 1);
      }
      r15Keyframes.push({
        time: t,
        markers: markerByIdx.get(i) || [],
        poses,
      });
    }

    // Exact loop closure: snap last keyframe pose values to initial keyframe
    if (finalLoop && r15Keyframes.length >= 2) {
      const firstPoses = r15Keyframes[0].poses;
      const last = r15Keyframes[r15Keyframes.length - 1];
      for (const [jn, firstPose] of Object.entries(firstPoses)) {
        last.poses[jn] = {
          position: firstPose.position.slice(),
          eulerXYZ: firstPose.eulerXYZ.slice(),
          quaternion: firstPose.quaternion.slice(),
          cframe12: firstPose.cframe12.slice(),
          weight: firstPose.weight,
          easingStyle: firstPose.easingStyle,
          easingDirection: firstPose.easingDirection,
        };
      }
    }
  }

  const finalKeyframes = rigType === 'R15' || isCustom
    ? r15Keyframes
    : r15Keyframes.map((kf) => ({
        time: kf.time,
        markers: kf.markers,
        poses: retargetPoseDict(kf.poses, 'R15', rigType, null, null, 1),
      }));

  const keyframeSequence = {
    name: animName,
    rigType,
    duration: roundFixed(finalDuration, 6),
    fps: finalFps,
    loop: finalLoop,
    priority: finalPriority,
    keyframes: finalKeyframes,
  };

  const curveAnimation = buildCurveAnimationFromKeyframes({ ...keyframeSequence, optimizeTolerance });
  const out = {
    ok: true,
    preset: isCustom ? 'custom' : preset,
    name: animName,
    rigType,
    duration: roundFixed(finalDuration, 6),
    loop: finalLoop,
    priority: finalPriority,
    keyframeCount: finalKeyframes.length,
    jointCount: Object.keys(curveAnimation.tracks).length,
    markerCount: curveAnimation.markers.length,
  };

  if (format === 'keyframe' || format === 'both') out.keyframeSequence = keyframeSequence;
  if (format === 'curve' || format === 'both') out.curveAnimation = curveAnimation;
  if (includeLuau) {
    out.luauBuilder = generateAnimationLuauBuilder(keyframeSequence, curveAnimation, format === 'keyframe' ? 'keyframe' : 'curve');
  }
  return out;
}

function sampleAnimationAtTime(animation, time) {
  const ks = animation && (animation.keyframeSequence || (Array.isArray(animation.keyframes) ? animation : null));
  if (!ks || !Array.isArray(ks.keyframes) || ks.keyframes.length === 0) {
    const ca = animation && (animation.curveAnimation || (animation.tracks && typeof animation.tracks === 'object' ? animation : null));
    if (ca && ca.tracks && typeof ca.tracks === 'object') {
      const dur = isFiniteNum(ca.duration) && ca.duration > 0 ? ca.duration : 0;
      const t = ca.loop && dur > EPS ? ((time % dur) + dur) % dur : clamp(time, 0, dur);
      const poses = {};
      for (const [jn, tr] of Object.entries(ca.tracks)) {
        if (!tr || !tr.position || !tr.rotation) continue;
        const pos = [
          evaluateFloatCurve(tr.position.X, t),
          evaluateFloatCurve(tr.position.Y, t),
          evaluateFloatCurve(tr.position.Z, t),
        ];
        const euler = [
          evaluateFloatCurve(tr.rotation.X, t),
          evaluateFloatCurve(tr.rotation.Y, t),
          evaluateFloatCurve(tr.rotation.Z, t),
        ];
        poses[jn] = makePose(pos, euler);
      }
      return { ok: true, time: roundFixed(t, 6), source: 'curveAnimation', poses };
    }
    return { ok: false, error: 'animation with keyframes is required.' };
  }
  const frames = ks.keyframes;
  const dur = ks.duration || frames[frames.length - 1].time;
  const t = ks.loop && dur > EPS ? ((time % dur) + dur) % dur : clamp(time, 0, dur);

  const allJoints = new Set();
  for (const kf of frames) {
    for (const jn of Object.keys(kf.poses || {})) allJoints.add(jn);
  }

  const poses = {};
  for (const jn of allJoints) {
    const jFrames = [];
    for (const kf of frames) {
      if (kf.poses && kf.poses[jn]) {
        jFrames.push({ time: kf.time, pose: kf.poses[jn] });
      }
    }
    if (jFrames.length === 0) continue;
    if (jFrames.length === 1) {
      poses[jn] = jFrames[0].pose;
      continue;
    }

    const first = jFrames[0];
    const last = jFrames[jFrames.length - 1];
    let a = null;
    let b = null;
    let span = 0;
    let elapsed = 0;

    if (t <= first.time) {
      if (ks.loop && dur > EPS) {
        a = last;
        b = first;
        span = (dur - last.time) + first.time;
        elapsed = (dur - last.time) + t;
      } else {
        poses[jn] = first.pose;
        continue;
      }
    } else if (t >= last.time) {
      if (ks.loop && dur > EPS) {
        a = last;
        b = first;
        span = (dur - last.time) + first.time;
        elapsed = t - last.time;
      } else {
        poses[jn] = last.pose;
        continue;
      }
    } else {
      for (let i = 0; i < jFrames.length - 1; i++) {
        if (t >= jFrames[i].time && t <= jFrames[i + 1].time) {
          a = jFrames[i];
          b = jFrames[i + 1];
          span = b.time - a.time;
          elapsed = t - a.time;
          break;
        }
      }
    }

    if (!a || !b) {
      poses[jn] = last.pose;
      continue;
    }
    const rawU = span > EPS ? clamp(elapsed / span, 0, 1) : 0;
    const pa = a.pose;
    const pb = b.pose;
    const u = evalEasing(rawU, pa.easingStyle || 'Linear', pa.easingDirection || 'Out');
    const pos = v3Lerp(pa.position, pb.position, u);
    const q = quatSlerp(pa.quaternion, pb.quaternion, u);
    poses[jn] = poseFromQuat(pos, q, pa.easingStyle, pa.easingDirection, pa.weight + (pb.weight - pa.weight) * u);
  }
  return { ok: true, time: roundFixed(t, 6), poses };
}

function estimateEffectiveHipHeight(rigSpec) {
  const norm = normalizeRigSpec(rigSpec);
  if (!norm) return 0;
  if (isFiniteNum(norm.hipHeight) && norm.hipHeight > EPS) return norm.hipHeight;
  const rootPart = norm.parts.find((p) => p.name === norm.rootPart) || norm.parts[0];
  if (!rootPart) return 0;
  let minY = rootPart.worldCFrame.position[1];
  for (const p of norm.parts) {
    const bottom = p.worldCFrame.position[1] - (p.size ? p.size[1] * 0.5 : 0);
    if (bottom < minY) minY = bottom;
  }
  const height = rootPart.worldCFrame.position[1] - minY;
  return height > EPS ? height : 0;
}

function extractQuatFromCFrame12(arr) {
  return quatFromMat3([arr[3], arr[4], arr[5], arr[6], arr[7], arr[8], arr[9], arr[10], arr[11]]);
}

function buildRestDeltaMap(sourceRig, targetRig) {
  const srcNorm = normalizeRigSpec(sourceRig);
  const dstNorm = normalizeRigSpec(targetRig);
  if (!srcNorm || !dstNorm) return null;

  const srcQuats = new Map();
  for (const j of srcNorm.joints || []) {
    const q = extractQuatFromCFrame12(j.c0.cframe12);
    srcQuats.set(j.name, q);
    srcQuats.set(j.part1, q);
  }
  for (const b of srcNorm.bones || []) {
    srcQuats.set(b.name, extractQuatFromCFrame12(b.localCFrame.cframe12));
  }

  const map = {};
  for (const j of dstNorm.joints || []) {
    const qs = srcQuats.get(j.name) || srcQuats.get(j.part1);
    if (!qs) continue;
    const qt = extractQuatFromCFrame12(j.c0.cframe12);
    const delta = quatNormalize(quatMul(qt, quatConj(qs)));
    map[j.name] = delta;
    map[j.part1] = delta;
  }
  for (const b of dstNorm.bones || []) {
    const qs = srcQuats.get(b.name);
    if (!qs) continue;
    const qt = extractQuatFromCFrame12(b.localCFrame.cframe12);
    map[b.name] = quatNormalize(quatMul(qt, quatConj(qs)));
  }
  return map;
}

function retargetAnimation({
  animation,
  sourceRigType = null,
  targetRigType = 'R6',
  sourceRig = null,
  targetRig = null,
  jointMap = null,
  hipScale = null,
} = {}) {
  const ks = animation && (animation.keyframeSequence || animation);
  if (!ks || !Array.isArray(ks.keyframes) || ks.keyframes.length === 0) {
    return { ok: false, error: 'animation with keyframes is required.' };
  }
  const srcType = sourceRigType || ks.rigType || 'R15';
  const srcHip = sourceRig ? estimateEffectiveHipHeight(sourceRig) : 0;
  const dstHip = targetRig ? estimateEffectiveHipHeight(targetRig) : 0;
  const resolvedScale = isFiniteNum(hipScale) && hipScale > 0
    ? hipScale
    : (srcHip > EPS && dstHip > EPS ? dstHip / srcHip : 1.0);
  const restDeltaMap = buildRestDeltaMap(sourceRig, targetRig);

  const retargetedKeyframes = ks.keyframes.map((kf) => ({
    time: kf.time,
    markers: kf.markers ? kf.markers.map((m) => ({ ...m })) : [],
    poses: retargetPoseDict(kf.poses || {}, srcType, targetRigType, jointMap, restDeltaMap, resolvedScale),
  }));

  const keyframeSequence = {
    name: `${ks.name}_${targetRigType}`,
    rigType: targetRigType,
    duration: ks.duration,
    fps: ks.fps || 30,
    loop: Boolean(ks.loop),
    priority: ks.priority || 'Action',
    keyframes: retargetedKeyframes,
  };
  const curveAnimation = buildCurveAnimationFromKeyframes({ ...keyframeSequence, rigSpec: targetRig });

  return {
    ok: true,
    sourceRigType: srcType,
    targetRigType,
    hipScale: roundFixed(resolvedScale, 6),
    keyframeSequence,
    curveAnimation,
    luauBuilder: generateAnimationLuauBuilder(keyframeSequence, curveAnimation, 'curve'),
  };
}

function listAnimationPresets() {
  return Object.entries(ANIMATION_PRESETS).map(([preset, def]) => ({
    preset,
    duration: def.duration,
    loop: def.loop,
    priority: def.priority,
    fps: def.fps,
    markers: (def.markers || []).map((m) => m.name),
  }));
}

module.exports = {
  ANIMATION_PRESETS,
  ANIMATION_PRESET_NAMES,
  listAnimationPresets,
  generateAnimation,
  sampleAnimationAtTime,
  retargetAnimation,
  buildCurveAnimationFromKeyframes,
  generateAnimationLuauBuilder,
};
