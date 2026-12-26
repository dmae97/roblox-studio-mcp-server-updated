'use strict';

const crypto = require('crypto');
const http = require('http');
const {
  roundFixed,
  v3Add,
  v3Scale,
  quatFromMat3,
  quatToEulerXYZ,
  cframe,
  cframeFromEulerXYZ,
  cframeMul,
  cframeInv,
  cframeToComponents,
  mat3OrthoError,
  cframeResidual,
  analyzeKinematicTree,
} = require('./math-kernel');
const { analyzeLuau } = require('./luau-analyzer');
const {
  makeObligation,
  finalizeCertificate,
  sha256Hex,
} = require('./formal-verifier');
const { detectLuauAmbiguousParenSyntax } = require('./studio-autoconnect');
const {
  CANONICAL_R15_PARTS,
  CANONICAL_R15_JOINTS,
  cf12ToMat4,
  obbFromMat4AndSize,
  obbOverlapIndep,
  independentCheckNpcBundle,
} = require('./npc-independent-checker');

const NPC_CHALLENGE_SPEC = Object.freeze({
  schema: 'roblox-stylized-r15-npc-challenge/v1',
  robloxXmlVersion: '4',
  orthoTolerance: 1e-9,
  seamTolerance: 1e-9,
  groundTolerance: 1e-6,
  minAccessories: 38,
  minSwordLengthAtScale1: 4.0,
  minSwordFloorClearanceAtScale1: 0.15,
  requiredStates: Object.freeze(['Idle', 'Patrol', 'Greet', 'Celebrate']),
  obligations: Object.freeze([
    'O1_R15_TOPOLOGY_ACYCLIC',
    'O2_SO3_AND_MOTOR6D_CLOSURE',
    'O3_EXACT_GROUND_HIPHEIGHT_NONOVERLAP',
    'O4_ACCESSORY_PHYSICS_SAFETY',
    'O5_LUAU_BRAIN_SAFETY_AND_FSM',
    'O6_RBXMX_XML_AND_REF_INTEGRITY',
    'O7_DUAL_KERNEL_PARITY',
    'O8_SWORD_GRIP_AND_CLEARANCE',
  ]),
});

const NPC_STYLES = Object.freeze({
  cyber_guide: Object.freeze({
    id: 'cyber_guide',
    label: 'Cyber Arena Guide',
    displayName: 'NOVA // 아레나 가이드',
    roleTitle: '도파민 서지 NPC',
    skin: [242, 206, 180],
    hair: [34, 48, 86],
    hairAccent: [0, 229, 255],
    jacket: [26, 32, 54],
    tunic: [46, 56, 88],
    trousers: [22, 26, 42],
    gloves: [32, 38, 56],
    boots: [28, 34, 52],
    metal: [188, 204, 228],
    goldTrim: [255, 208, 64],
    visorGlass: [0, 198, 255],
    neonPrimary: [0, 229, 255],
    neonSecondary: [168, 85, 247],
    dialogueLines: Object.freeze([
      '오브를 연속 수집해 피버를 열어봐!',
      'E 키를 누르면 6초간 이동 가속 버프!',
      '중앙 스파이어의 잭팟을 노려봐!',
      '점프 패드로 아레나 외곽까지 순식간에 이동!',
    ]),
  }),
  arcane_guardian: Object.freeze({
    id: 'arcane_guardian',
    label: 'Arcane Sanctuary Guardian',
    displayName: 'LYRA // 아케인 수호자',
    roleTitle: '마법 아레나 NPC',
    skin: [236, 204, 184],
    hair: [224, 214, 244],
    hairAccent: [192, 118, 255],
    jacket: [52, 30, 88],
    tunic: [86, 48, 136],
    trousers: [36, 24, 62],
    gloves: [46, 32, 74],
    boots: [42, 28, 64],
    metal: [196, 190, 224],
    goldTrim: [248, 204, 88],
    visorGlass: [184, 108, 255],
    neonPrimary: [192, 118, 255],
    neonSecondary: [72, 232, 208],
    dialogueLines: Object.freeze([
      '보랏빛 마력 오브가 콤보 게이지를 채워준다.',
      'E 키로 수호자의 신속 축복을 받아라!',
      '피버 타이머가 유지될 때 점수가 폭발한다.',
      '사방의 룬 패드가 공중 기동을 도와줄 것이다.',
    ]),
  }),
  solar_knight: Object.freeze({
    id: 'solar_knight',
    label: 'Solar Vanguard Knight',
    displayName: 'SOLIS // 태양 기사',
    roleTitle: '선봉대 가이드 NPC',
    skin: [232, 188, 152],
    hair: [92, 48, 28],
    hairAccent: [255, 196, 64],
    jacket: [164, 42, 46],
    tunic: [216, 208, 192],
    trousers: [54, 44, 42],
    gloves: [120, 40, 38],
    boots: [74, 52, 42],
    metal: [218, 212, 198],
    goldTrim: [255, 198, 48],
    visorGlass: [255, 168, 42],
    neonPrimary: [255, 196, 48],
    neonSecondary: [255, 96, 64],
    dialogueLines: Object.freeze([
      '빛의 기사단이 너의 콤보를 응원한다!',
      'E 키를 누르면 태양의 질주 버프를 준다!',
      '연속 수집으로 최고 기록을 갱신해라!',
      '환생 보너스로 더 빠르게 성장할 수 있다.',
    ]),
  }),
});

const NPC_STYLE_NAMES = Object.freeze(Object.keys(NPC_STYLES));

// Roblox XML integer tokens for Enum properties (verified live against Studio 0.751.0)
const ROBLOX_ENUM_TOKENS = Object.freeze({
  Material: Object.freeze({
    Plastic: 256,
    SmoothPlastic: 272,
    Neon: 288,
    Wood: 512,
    WoodPlanks: 528,
    Marble: 784,
    Slate: 800,
    Concrete: 816,
    Granite: 832,
    Brick: 848,
    Pebble: 864,
    Cobblestone: 880,
    Rock: 896,
    Sandstone: 912,
    Basalt: 788,
    CorrodedMetal: 1040,
    DiamondPlate: 1056,
    Foil: 1072,
    Metal: 1088,
    Grass: 1280,
    LeafyGrass: 1284,
    Sand: 1296,
    Fabric: 1312,
    Snow: 1328,
    Ice: 1536,
    Glass: 1568,
    ForceField: 1584,
    CrackedLava: 804,
  }),
  PartType: Object.freeze({
    Ball: 0,
    Block: 1,
    Cylinder: 2,
    Wedge: 3,
    CornerWedge: 4,
  }),
  HumanoidRigType: Object.freeze({
    R6: 0,
    R15: 1,
  }),
  HumanoidDisplayDistanceType: Object.freeze({
    Viewer: 0,
    Subject: 1,
    None: 2,
  }),
  HighlightDepthMode: Object.freeze({
    AlwaysOnTop: 0,
    Occluded: 1,
  }),
  IKControlType: Object.freeze({
    Transform: 0,
    Position: 1,
    Rotation: 2,
    LookAt: 3,
  }),
  Font: Object.freeze({
    Legacy: 0,
    SourceSans: 3,
    SourceSansBold: 4,
    Gotham: 17,
    GothamMedium: 18,
    GothamBold: 19,
    GothamBlack: 20,
  }),
  TextXAlignment: Object.freeze({
    Left: 0,
    Right: 1,
    Center: 2,
  }),
  SurfaceType: Object.freeze({
    Smooth: 0,
  }),
  ActuatorType: Object.freeze({
    None: 0,
    Motor: 1,
    Servo: 2,
  }),
  KeyCode: Object.freeze({
    E: 101,
  }),
  ProximityPromptStyle: Object.freeze({
    Default: 0,
    Custom: 1,
  }),
  NormalId: Object.freeze({
    Right: 0,
    Top: 1,
    Back: 2,
    Left: 3,
    Bottom: 4,
    Front: 5,
  }),
  ModelStreamingMode: Object.freeze({
    Default: 0,
    Atomic: 1,
    Persistent: 2,
    PersistentPerPlayer: 3,
  }),
});

const R15_PROPORTION_PARTS = Object.freeze([
  { name: 'HumanoidRootPart', size: [2.0, 2.0, 1.0], offset: [0, 0, 0], transparency: 1, canCollide: false, role: 'root' },
  { name: 'LowerTorso', size: [1.85, 0.45, 0.96], offset: [0, -0.775, 0], transparency: 0, canCollide: true, role: 'trousers' },
  { name: 'UpperTorso', size: [1.96, 1.55, 1.02], offset: [0, 0.225, 0], transparency: 0, canCollide: true, role: 'tunic' },
  { name: 'Head', size: [1.26, 1.24, 1.24], offset: [0, 1.66, 0], transparency: 0, canCollide: true, role: 'skin' },
  { name: 'LeftUpperArm', size: [0.82, 1.06, 0.82], offset: [-1.44, 0.45, 0], transparency: 0, canCollide: true, role: 'jacket' },
  { name: 'LeftLowerArm', size: [0.76, 0.98, 0.76], offset: [-1.44, -0.57, 0], transparency: 0, canCollide: true, role: 'jacket' },
  { name: 'LeftHand', size: [0.72, 0.34, 0.72], offset: [-1.44, -1.23, 0], transparency: 0, canCollide: true, role: 'gloves' },
  { name: 'RightUpperArm', size: [0.82, 1.06, 0.82], offset: [1.44, 0.45, 0], transparency: 0, canCollide: true, role: 'jacket' },
  { name: 'RightLowerArm', size: [0.76, 0.98, 0.76], offset: [1.44, -0.57, 0], transparency: 0, canCollide: true, role: 'jacket' },
  { name: 'RightHand', size: [0.72, 0.34, 0.72], offset: [1.44, -1.23, 0], transparency: 0, canCollide: true, role: 'gloves' },
  // Exact zero-overlap leg segments:
  // UpperLeg [-2.15, -1.00], LowerLeg [-3.15, -2.15], Foot [-3.50, -3.15]
  { name: 'LeftUpperLeg', size: [0.88, 1.15, 0.88], offset: [-0.49, -1.575, 0], transparency: 0, canCollide: true, role: 'trousers' },
  { name: 'LeftLowerLeg', size: [0.8, 1.0, 0.8], offset: [-0.49, -2.65, 0], transparency: 0, canCollide: true, role: 'trousers' },
  { name: 'LeftFoot', size: [0.86, 0.35, 1.06], offset: [-0.49, -3.325, -0.08], transparency: 0, canCollide: true, role: 'boots' },
  { name: 'RightUpperLeg', size: [0.88, 1.15, 0.88], offset: [0.49, -1.575, 0], transparency: 0, canCollide: true, role: 'trousers' },
  { name: 'RightLowerLeg', size: [0.8, 1.0, 0.8], offset: [0.49, -2.65, 0], transparency: 0, canCollide: true, role: 'trousers' },
  { name: 'RightFoot', size: [0.86, 0.35, 1.06], offset: [0.49, -3.325, -0.08], transparency: 0, canCollide: true, role: 'boots' },
]);

const R15_PROPORTION_JOINTS = Object.freeze([
  { name: 'Root', part0: 'HumanoidRootPart', part1: 'LowerTorso', pivot: [0, -0.775, 0] },
  { name: 'Waist', part0: 'LowerTorso', part1: 'UpperTorso', pivot: [0, -0.55, 0] },
  { name: 'Neck', part0: 'UpperTorso', part1: 'Head', pivot: [0, 1.0, 0] },
  { name: 'LeftShoulder', part0: 'UpperTorso', part1: 'LeftUpperArm', pivot: [-1.0, 0.72, 0] },
  { name: 'LeftElbow', part0: 'LeftUpperArm', part1: 'LeftLowerArm', pivot: [-1.44, -0.08, 0] },
  { name: 'LeftWrist', part0: 'LeftLowerArm', part1: 'LeftHand', pivot: [-1.44, -1.06, 0] },
  { name: 'RightShoulder', part0: 'UpperTorso', part1: 'RightUpperArm', pivot: [1.0, 0.72, 0] },
  { name: 'RightElbow', part0: 'RightUpperArm', part1: 'RightLowerArm', pivot: [1.44, -0.08, 0] },
  { name: 'RightWrist', part0: 'RightLowerArm', part1: 'RightHand', pivot: [1.44, -1.06, 0] },
  { name: 'LeftHip', part0: 'LowerTorso', part1: 'LeftUpperLeg', pivot: [-0.49, -1.0, 0] },
  { name: 'LeftKnee', part0: 'LeftUpperLeg', part1: 'LeftLowerLeg', pivot: [-0.49, -2.15, 0] },
  { name: 'LeftAnkle', part0: 'LeftLowerLeg', part1: 'LeftFoot', pivot: [-0.49, -3.15, 0] },
  { name: 'RightHip', part0: 'LowerTorso', part1: 'RightUpperLeg', pivot: [0.49, -1.0, 0] },
  { name: 'RightKnee', part0: 'RightUpperLeg', part1: 'RightLowerLeg', pivot: [0.49, -2.15, 0] },
  { name: 'RightAnkle', part0: 'RightLowerLeg', part1: 'RightFoot', pivot: [0.49, -3.15, 0] },
]);

const R15_IK_SPECS = Object.freeze([
  { name: 'HeadLookIK', type: 'LookAt', chainRoot: 'UpperTorso', endEffector: 'Head', smoothTime: 0.08, weight: 1 },
  { name: 'LeftArmIK', type: 'Transform', chainRoot: 'LeftUpperArm', endEffector: 'LeftHand', smoothTime: 0.05, weight: 1 },
  { name: 'RightArmIK', type: 'Transform', chainRoot: 'RightUpperArm', endEffector: 'RightHand', smoothTime: 0.05, weight: 1 },
  { name: 'LeftFootIK', type: 'Position', chainRoot: 'LeftUpperLeg', endEffector: 'LeftFoot', smoothTime: 0.05, weight: 1 },
  { name: 'RightFootIK', type: 'Position', chainRoot: 'RightUpperLeg', endEffector: 'RightFoot', smoothTime: 0.05, weight: 1 },
]);

// 42 sculpted visual accessories attached cleanly via WeldConstraint (all Massless, CanCollide=false)
// Includes 32 character armor/cape/head/limb parts + 10 SE(3)-aligned Energy Cyber-Katana / Greatsword parts.
const SWORD_GRIP_OFFSET = [0, -0.06, -0.2];
const SWORD_GRIP_EULER = [-0.95, 0, -0.18];

function buildSwordLocalDefs(palette) {
  return [
    { name: 'SwordPommel', className: 'Part', shape: 'Ball', size: [0.28, 0.28, 0.28], localOffset: [0, -0.62, 0], localEuler: [0, 0, 0], material: 'Metal', color: palette.goldTrim, transparency: 0, reflectance: 0.25 },
    { name: 'SwordGripWrap', className: 'Part', shape: 'Cylinder', size: [0.96, 0.17, 0.17], localOffset: [0, -0.08, 0], localEuler: [0, 0, Math.PI / 2], material: 'Fabric', color: palette.jacket, transparency: 0, reflectance: 0 },
    { name: 'SwordGuardCenter', className: 'Part', shape: 'Block', size: [0.28, 0.2, 0.92], localOffset: [0, 0.44, 0], localEuler: [0, 0, 0], material: 'Metal', color: palette.goldTrim, transparency: 0, reflectance: 0.28 },
    { name: 'SwordGuardWingTop', className: 'Part', shape: 'Block', size: [0.2, 0.14, 0.56], localOffset: [0, 0.56, -0.34], localEuler: [0.35, 0, 0], material: 'Neon', color: palette.neonPrimary, transparency: 0, reflectance: 0 },
    { name: 'SwordGuardWingBot', className: 'Part', shape: 'Block', size: [0.2, 0.14, 0.56], localOffset: [0, 0.56, 0.34], localEuler: [-0.35, 0, 0], material: 'Neon', color: palette.neonSecondary, transparency: 0, reflectance: 0 },
    {
      name: 'SwordBladeCore', className: 'Part', shape: 'Block', size: [0.14, 3.3, 0.42], localOffset: [0, 2.19, 0], localEuler: [0, 0, 0], material: 'Metal', color: palette.metal, transparency: 0, reflectance: 0.28,
      attachments: [
        { name: 'SwordTrailBase', position: [0, -1.55, -0.18] },
        { name: 'SwordTrailTip', position: [0, 1.65, -0.18] },
      ],
      trail: {
        name: 'BladeSlashTrail',
        att0: 'SwordTrailBase',
        att1: 'SwordTrailTip',
        color0: palette.neonPrimary,
        color1: palette.neonSecondary,
        lifetime: 0.28,
        lightEmission: 1,
        enabled: false,
      },
    },
    {
      name: 'SwordBladeFuller', className: 'Part', shape: 'Block', size: [0.17, 2.95, 0.1], localOffset: [0, 2.12, 0.04], localEuler: [0, 0, 0], material: 'Neon', color: palette.neonPrimary, transparency: 0, reflectance: 0,
      light: { name: 'SwordGlow', color: palette.neonPrimary, brightness: 2.2, range: 11 },
    },
    { name: 'SwordBladeEdgeNeon', className: 'Part', shape: 'Block', size: [0.16, 3.28, 0.09], localOffset: [0, 2.18, -0.2], localEuler: [0, 0, 0], material: 'Neon', color: palette.neonSecondary, transparency: 0, reflectance: 0 },
    { name: 'SwordBladeSpine', className: 'Part', shape: 'Block', size: [0.16, 3.25, 0.09], localOffset: [0, 2.18, 0.2], localEuler: [0, 0, 0], material: 'Metal', color: palette.jacket, transparency: 0, reflectance: 0.18 },
    {
      name: 'SwordBladeTip', className: 'WedgePart', shape: 'Block', size: [0.14, 0.96, 0.42], localOffset: [0, 4.32, 0], localEuler: [0, 0, 0], material: 'Metal', color: palette.metal, transparency: 0, reflectance: 0.28,
      particles: { name: 'SwordSparks', color: palette.neonPrimary, rate: 12, minLife: 0.35, maxLife: 0.7, minSpeed: 0.9, maxSpeed: 2.6 },
    },
  ];
}

function buildAccessoryDefs(palette) {
  return [
    // Head (12)
    { name: 'CyberVisorFrame', parent: 'Head', shape: 'Block', size: [1.34, 0.36, 0.24], offset: [0, 0.08, -0.58], euler: [0, 0, 0], material: 'Metal', color: palette.metal, transparency: 0 },
    { name: 'CyberVisorGlass', parent: 'Head', shape: 'Block', size: [1.22, 0.24, 0.14], offset: [0, 0.08, -0.66], euler: [0, 0, 0], material: 'Glass', color: palette.visorGlass, transparency: 0.3 },
    { name: 'EyeLeft', parent: 'Head', shape: 'Ball', size: [0.16, 0.16, 0.12], offset: [-0.26, 0.08, -0.62], euler: [0, 0, 0], material: 'Neon', color: palette.neonPrimary, transparency: 0 },
    { name: 'EyeRight', parent: 'Head', shape: 'Ball', size: [0.16, 0.16, 0.12], offset: [0.26, 0.08, -0.62], euler: [0, 0, 0], material: 'Neon', color: palette.neonPrimary, transparency: 0 },
    { name: 'SmileAccent', parent: 'Head', shape: 'Block', size: [0.34, 0.07, 0.08], offset: [0, -0.26, -0.61], euler: [0, 0, 0], material: 'Neon', color: palette.neonPrimary, transparency: 0.1 },
    { name: 'HairBaseCap', parent: 'Head', shape: 'Block', size: [1.38, 0.44, 1.38], offset: [0, 0.56, 0.04], euler: [0, 0, 0], material: 'SmoothPlastic', color: palette.hair, transparency: 0 },
    { name: 'HairCrestMain', parent: 'Head', shape: 'Block', size: [0.56, 0.34, 1.24], offset: [0, 0.84, 0.06], euler: [-0.18, 0, 0], material: 'SmoothPlastic', color: palette.hairAccent, transparency: 0 },
    { name: 'HairCrestLeft', parent: 'Head', shape: 'Block', size: [0.34, 0.58, 0.48], offset: [-0.56, 0.44, -0.18], euler: [0.16, 0, 0.22], material: 'SmoothPlastic', color: palette.hair, transparency: 0 },
    { name: 'HairCrestRight', parent: 'Head', shape: 'Block', size: [0.34, 0.58, 0.48], offset: [0.56, 0.44, -0.18], euler: [0.16, 0, -0.22], material: 'SmoothPlastic', color: palette.hair, transparency: 0 },
    { name: 'HeadphoneArch', parent: 'Head', shape: 'Block', size: [1.56, 0.18, 0.28], offset: [0, 0.72, 0.02], euler: [0, 0, 0], material: 'Metal', color: palette.metal, transparency: 0 },
    { name: 'EarCupLeft', parent: 'Head', shape: 'Cylinder', size: [0.22, 0.54, 0.54], offset: [-0.72, 0.06, 0.02], euler: [0, 0, 0], material: 'Neon', color: palette.neonSecondary, transparency: 0 },
    { name: 'EarCupRight', parent: 'Head', shape: 'Cylinder', size: [0.22, 0.54, 0.54], offset: [0.72, 0.06, 0.02], euler: [0, 0, 0], material: 'Neon', color: palette.neonSecondary, transparency: 0 },

    // UpperTorso (10)
    { name: 'CollarTrim', parent: 'UpperTorso', shape: 'Block', size: [1.66, 0.24, 1.18], offset: [0, 0.78, 0], euler: [0, 0, 0], material: 'Metal', color: palette.goldTrim, transparency: 0 },
    { name: 'JacketLapelLeft', parent: 'UpperTorso', shape: 'Block', size: [0.58, 1.44, 0.2], offset: [-0.66, 0.0, -0.48], euler: [0, 0, 0.06], material: 'Fabric', color: palette.jacket, transparency: 0 },
    { name: 'JacketLapelRight', parent: 'UpperTorso', shape: 'Block', size: [0.58, 1.44, 0.2], offset: [0.66, 0.0, -0.48], euler: [0, 0, -0.06], material: 'Fabric', color: palette.jacket, transparency: 0 },
    { name: 'ChestCoreFrame', parent: 'UpperTorso', shape: 'Block', size: [0.62, 0.62, 0.16], offset: [0, 0.18, -0.54], euler: [0, 0, Math.PI / 4], material: 'Metal', color: palette.goldTrim, transparency: 0 },
    {
      name: 'ChestCoreGem', parent: 'UpperTorso', shape: 'Ball', size: [0.42, 0.42, 0.28], offset: [0, 0.18, -0.58], euler: [0, 0, 0], material: 'Neon', color: palette.neonPrimary, transparency: 0,
      light: { name: 'ChestGlow', color: palette.neonPrimary, brightness: 1.6, range: 7 },
    },
    { name: 'CapeClasp', parent: 'UpperTorso', shape: 'Block', size: [1.36, 0.2, 0.26], offset: [0, 0.72, 0.54], euler: [0, 0, 0], material: 'Metal', color: palette.goldTrim, transparency: 0 },
    { name: 'CapeMantleUpper', parent: 'UpperTorso', shape: 'Block', size: [1.68, 1.35, 0.14], offset: [0, -0.02, 0.72], euler: [0.22, 0, 0], material: 'Fabric', color: palette.jacket, transparency: 0 },
    { name: 'CapeMantleLower', parent: 'UpperTorso', shape: 'Block', size: [1.92, 1.25, 0.12], offset: [0, -1.16, 1.06], euler: [0.34, 0, 0], material: 'Fabric', color: palette.tunic, transparency: 0 },
    { name: 'BackpackShell', parent: 'UpperTorso', shape: 'Block', size: [1.06, 0.88, 0.34], offset: [0, 0.22, 0.82], euler: [0.16, 0, 0], material: 'Metal', color: palette.jacket, transparency: 0 },
    { name: 'BackpackThrusterGlow', parent: 'UpperTorso', shape: 'Block', size: [0.78, 0.2, 0.16], offset: [0, -0.18, 0.96], euler: [0.16, 0, 0], material: 'Neon', color: palette.neonSecondary, transparency: 0 },

    // LowerTorso (2)
    { name: 'TechBelt', parent: 'LowerTorso', shape: 'Block', size: [1.96, 0.2, 1.06], offset: [0, 0.08, 0], euler: [0, 0, 0], material: 'Metal', color: palette.boots, transparency: 0 },
    { name: 'BeltBuckle', parent: 'LowerTorso', shape: 'Block', size: [0.48, 0.26, 0.16], offset: [0, 0.08, -0.55], euler: [0, 0, 0], material: 'Neon', color: palette.goldTrim, transparency: 0 },

    // Arms (4)
    { name: 'ShoulderPauldronLeft', parent: 'LeftUpperArm', shape: 'Block', size: [1.06, 0.46, 1.06], offset: [-0.08, 0.4, 0], euler: [0, 0, 0.16], material: 'Metal', color: palette.metal, transparency: 0 },
    { name: 'ShoulderPauldronRight', parent: 'RightUpperArm', shape: 'Block', size: [1.06, 0.46, 1.06], offset: [0.08, 0.4, 0], euler: [0, 0, -0.16], material: 'Metal', color: palette.metal, transparency: 0 },
    { name: 'WristCuffLeft', parent: 'LeftLowerArm', shape: 'Block', size: [0.88, 0.22, 0.88], offset: [0, -0.34, 0], euler: [0, 0, 0], material: 'Neon', color: palette.neonPrimary, transparency: 0 },
    { name: 'WristCuffRight', parent: 'RightLowerArm', shape: 'Block', size: [0.88, 0.22, 0.88], offset: [0, -0.34, 0], euler: [0, 0, 0], material: 'Neon', color: palette.neonPrimary, transparency: 0 },

    // Legs (2)
    { name: 'KneeGuardLeft', parent: 'LeftLowerLeg', shape: 'Block', size: [0.92, 0.34, 0.3], offset: [0, 0.32, -0.42], euler: [0, 0, 0], material: 'Metal', color: palette.goldTrim, transparency: 0 },
    { name: 'KneeGuardRight', parent: 'RightLowerLeg', shape: 'Block', size: [0.92, 0.34, 0.3], offset: [0, 0.32, -0.42], euler: [0, 0, 0], material: 'Metal', color: palette.goldTrim, transparency: 0 },

    // Feet (2) - bottom at parent-local -0.175, flush with LeftFoot/RightFoot bottom (-0.35 / 2)
    { name: 'BootSoleLeft', parent: 'LeftFoot', shape: 'Block', size: [0.94, 0.16, 1.14], offset: [0, -0.095, -0.02], euler: [0, 0, 0], material: 'SmoothPlastic', color: palette.neonPrimary, transparency: 0 },
    { name: 'BootSoleRight', parent: 'RightFoot', shape: 'Block', size: [0.94, 0.16, 1.14], offset: [0, -0.095, -0.02], euler: [0, 0, 0], material: 'SmoothPlastic', color: palette.neonPrimary, transparency: 0 },
  ];
}

function roundArr(arr, digits = 8) {
  return arr.map((v) => roundFixed(v, digits));
}

function makeTransformObj(cf) {
  const q = quatFromMat3(cf.rot);
  const euler = quatToEulerXYZ(q);
  return {
    position: roundArr(cf.pos, 9),
    eulerXYZ: roundArr(euler, 9),
    cframe12: cframeToComponents(cf).map((v) => roundFixed(v, 12)),
  };
}

function computePartMaterial(role, palette) {
  switch (role) {
    case 'skin': return { material: 'SmoothPlastic', color: palette.skin };
    case 'jacket': return { material: 'Fabric', color: palette.jacket };
    case 'tunic': return { material: 'SmoothPlastic', color: palette.tunic };
    case 'trousers': return { material: 'SmoothPlastic', color: palette.trousers };
    case 'gloves': return { material: 'SmoothPlastic', color: palette.gloves };
    case 'boots': return { material: 'SmoothPlastic', color: palette.boots };
    default: return { material: 'SmoothPlastic', color: [163, 162, 165] };
  }
}

function buildNpcBlueprint({
  name = 'NovaGuide',
  displayName = null,
  roleTitle = null,
  style = 'cyber_guide',
  scale = 1,
  origin = [0, 0, 0],
  includeIK = true,
  includeRagdoll = false,
} = {}) {
  const styleKey = String(style || 'cyber_guide').toLowerCase();
  const palette = NPC_STYLES[styleKey];
  if (!palette) {
    return {
      ok: false,
      error: `Unknown NPC style "${style}". Supported: ${NPC_STYLE_NAMES.join(', ')}`,
    };
  }
  if (typeof scale !== 'number' || !Number.isFinite(scale) || scale <= 0) {
    return { ok: false, error: 'scale must be a finite positive number.' };
  }
  if (!Array.isArray(origin) || origin.length !== 3 || !origin.every((v) => typeof v === 'number' && Number.isFinite(v))) {
    return { ok: false, error: 'origin must be a finite [x, y, z] array.' };
  }

  const safeName = String(name || 'NovaGuide').trim() || 'NovaGuide';
  const finalDisplayName = displayName ? String(displayName) : palette.displayName;
  const finalRoleTitle = roleTitle ? String(roleTitle) : palette.roleTitle;

  const footBottomLocal = -3.5 * scale;
  const rootPos = [origin[0], origin[1] - footBottomLocal, origin[2]];
  const hrpSizeY = 2.0 * scale;
  const exactHipHeight = roundFixed(rootPos[1] - origin[1] - hrpSizeY * 0.5, 9);

  const partCfMap = new Map();
  const parts = R15_PROPORTION_PARTS.map((def) => {
    const size = roundArr(v3Scale(def.size, scale), 9);
    const pos = roundArr(v3Add(rootPos, v3Scale(def.offset, scale)), 9);
    const cf = cframe(pos);
    partCfMap.set(def.name, cf);
    const look = computePartMaterial(def.role, palette);
    return {
      name: def.name,
      className: 'Part',
      size,
      transparency: def.transparency,
      canCollide: def.canCollide,
      anchored: false,
      material: look.material,
      color: look.color.slice(),
      worldCFrame: makeTransformObj(cf),
    };
  });

  const attachments = [];
  const joints = R15_PROPORTION_JOINTS.map((j) => {
    const p0Cf = partCfMap.get(j.part0);
    const p1Cf = partCfMap.get(j.part1);
    const pivotCf = cframe(v3Add(rootPos, v3Scale(j.pivot, scale)));
    const c0Cf = cframeMul(cframeInv(p0Cf), pivotCf);
    const c1Cf = cframeMul(cframeInv(p1Cf), pivotCf);
    const c0Obj = makeTransformObj(c0Cf);
    const c1Obj = makeTransformObj(c1Cf);
    attachments.push(
      { name: `${j.name}RigAttachment`, parent: j.part0, cframe: c0Obj },
      { name: `${j.name}RigAttachment`, parent: j.part1, cframe: c1Obj }
    );
    return {
      name: j.name,
      type: 'Motor6D',
      part0: j.part0,
      part1: j.part1,
      pivot: makeTransformObj(pivotCf),
      c0: c0Obj,
      c1: c1Obj,
    };
  });

  const bodyAccessories = buildAccessoryDefs(palette).map((def) => {
    const parentCf = partCfMap.get(def.parent);
    const localCf = cframeFromEulerXYZ(v3Scale(def.offset, scale), def.euler[0], def.euler[1], def.euler[2]);
    const worldCf = cframeMul(parentCf, localCf);
    return {
      name: def.name,
      className: def.className || 'Part',
      parentPart: def.parent,
      shape: def.shape,
      size: roundArr(v3Scale(def.size, scale), 9),
      material: def.material,
      color: def.color.slice(),
      transparency: def.transparency,
      reflectance: def.reflectance || 0,
      massless: true,
      canCollide: false,
      anchored: false,
      worldCFrame: makeTransformObj(worldCf),
      light: def.light ? { ...def.light, color: def.light.color.slice() } : null,
      particles: def.particles ? { ...def.particles, color: def.particles.color.slice() } : null,
      attachments: [],
      trail: null,
    };
  });

  const rightHandCf = partCfMap.get('RightHand');
  const swordGripCf = cframeFromEulerXYZ(
    v3Scale(SWORD_GRIP_OFFSET, scale),
    SWORD_GRIP_EULER[0],
    SWORD_GRIP_EULER[1],
    SWORD_GRIP_EULER[2]
  );
  const swordWorldBaseCf = cframeMul(rightHandCf, swordGripCf);
  const swordAccessories = buildSwordLocalDefs(palette).map((def) => {
    const localCf = cframeFromEulerXYZ(v3Scale(def.localOffset, scale), def.localEuler[0], def.localEuler[1], def.localEuler[2]);
    const worldCf = cframeMul(swordWorldBaseCf, localCf);
    return {
      name: def.name,
      className: def.className || 'Part',
      parentPart: 'RightHand',
      shape: def.shape,
      size: roundArr(v3Scale(def.size, scale), 9),
      material: def.material,
      color: def.color.slice(),
      transparency: def.transparency,
      reflectance: def.reflectance || 0,
      massless: true,
      canCollide: false,
      anchored: false,
      worldCFrame: makeTransformObj(worldCf),
      light: def.light ? { ...def.light, color: def.light.color.slice() } : null,
      particles: def.particles ? { ...def.particles, color: def.particles.color.slice() } : null,
      attachments: Array.isArray(def.attachments)
        ? def.attachments.map((att) => ({ name: att.name, position: roundArr(v3Scale(att.position, scale), 9) }))
        : [],
      trail: def.trail
        ? {
            ...def.trail,
            color0: def.trail.color0.slice(),
            color1: def.trail.color1.slice(),
          }
        : null,
    };
  });

  const accessories = [...bodyAccessories, ...swordAccessories];

  const ikControls = includeIK ? R15_IK_SPECS.map((s) => ({ ...s, enabled: false })) : [];
  const ragdollConstraints = includeRagdoll
    ? joints.map((j) => ({
        jointName: j.name,
        part0: j.part0,
        part1: j.part1,
        attachment0: j.c0,
        attachment1: j.c1,
        upperAngle: 60,
        twistLowerAngle: -30,
        twistUpperAngle: 30,
      }))
    : [];

  return {
    ok: true,
    npcSpec: {
      schema: NPC_CHALLENGE_SPEC.schema,
      name: safeName,
      displayName: finalDisplayName,
      roleTitle: finalRoleTitle,
      style: styleKey,
      rigType: 'R15',
      scale: roundFixed(scale, 9),
      origin: roundArr(origin, 9),
      rootPart: 'HumanoidRootPart',
      hipHeight: exactHipHeight,
      palette: {
        neonPrimary: palette.neonPrimary.slice(),
        neonSecondary: palette.neonSecondary.slice(),
        goldTrim: palette.goldTrim.slice(),
        dialogueLines: palette.dialogueLines.slice(),
      },
      parts,
      joints,
      attachments,
      accessories,
      ikControls,
      ragdollConstraints,
      fsmStates: NPC_CHALLENGE_SPEC.requiredStates.slice(),
      hasAnimator: true,
    },
  };
}

function generateNpcBrainLuau(npcSpec) {
  const linesJson = npcSpec.palette.dialogueLines.map((l) => JSON.stringify(l)).join(',\n\t');
  const lines = [
    '--!strict',
    'local Players = game:GetService("Players")',
    'local RunService = game:GetService("RunService")',
    '',
    'type NpcState = "Idle" | "Patrol" | "Greet" | "Celebrate"',
    '',
    'local npc = script.Parent :: Model',
    'local hrp = npc:WaitForChild("HumanoidRootPart") :: BasePart',
    'local head = npc:WaitForChild("Head") :: BasePart',
    'local upperTorso = npc:WaitForChild("UpperTorso") :: BasePart',
    'local humanoid = npc:WaitForChild("Humanoid") :: Humanoid',
    '',
    'local prompt = upperTorso:FindFirstChild("InteractPrompt") :: ProximityPrompt?',
    'local nameplate = head:FindFirstChild("NameplateGui") :: BillboardGui?',
    'local speechLabel: TextLabel? = nil',
    'if nameplate then',
    '\tlocal card = nameplate:FindFirstChild("Card")',
    '\tif card then',
    '\t\tlocal lbl = card:FindFirstChild("SpeechLabel")',
    '\t\tif lbl and lbl:IsA("TextLabel") then',
    '\t\t\tspeechLabel = lbl',
    '\t\tend',
    '\tend',
    'end',
    '',
    'local accessories = npc:FindFirstChild("Accessories")',
    'local swordSparks: ParticleEmitter? = nil',
    'local swordTrail: Trail? = nil',
    'if accessories then',
    '\tlocal bladeTip = accessories:FindFirstChild("SwordBladeTip")',
    '\tif bladeTip then',
    '\t\tlocal em = bladeTip:FindFirstChildOfClass("ParticleEmitter")',
    '\t\tif em then',
    '\t\t\tswordSparks = em',
    '\t\tend',
    '\tend',
    '\tlocal bladeCore = accessories:FindFirstChild("SwordBladeCore")',
    '\tif bladeCore then',
    '\t\tlocal tr = bladeCore:FindFirstChildOfClass("Trail")',
    '\t\tif tr then',
    '\t\t\tswordTrail = tr',
    '\t\tend',
    '\tend',
    'end',
    '',
    'local DIALOGUE_LINES: { string } = {',
    `\t${linesJson},`,
    '}',
    '',
    'local restC0: { [string]: CFrame } = {}',
    'local motors: { [string]: Motor6D } = {}',
    'for _, desc in npc:GetDescendants() do',
    '\tif desc:IsA("Motor6D") then',
    '\t\tmotors[desc.Name] = desc',
    '\t\trestC0[desc.Name] = desc.C0',
    '\tend',
    'end',
    '',
    'local homePos = hrp.Position',
    'local patrolOffsets: { Vector3 } = {',
    '\tVector3.new(0, 0, 0),',
    '\tVector3.new(3.2, 0, -2.4),',
    '\tVector3.new(4.4, 0, 1.8),',
    '\tVector3.new(1.4, 0, 3.2),',
    '}',
    '',
    'local function buildSafeWaypoint(offset: Vector3): Vector3',
    '\tlocal candidate = homePos + offset',
    '\tlocal planar = Vector3.new(candidate.X, 0, candidate.Z)',
    '\tif planar.Magnitude < 10.5 then',
    '\t\tlocal dir = if planar.Magnitude > 0.05 then planar.Unit else Vector3.new(0, 0, 1)',
    '\t\treturn Vector3.new(dir.X * 10.5, homePos.Y, dir.Z * 10.5)',
    '\tend',
    '\treturn candidate',
    'end',
    '',
    'local state: NpcState = "Idle"',
    'local stateEnteredAt = os.clock()',
    'local patrolIndex = 1',
    'local dialogueIndex = 0',
    'local boostCooldowns: { [number]: number } = {}',
    'local currentYaw = 0',
    'local currentPitch = 0',
    '',
    'local function setState(nextState: NpcState, now: number)',
    '\tif state ~= nextState then',
    '\t\tstate = nextState',
    '\t\tstateEnteredAt = now',
    '\tend',
    'end',
    '',
    'local function setJointOffset(name: string, cfOffset: CFrame)',
    '\tlocal m = motors[name]',
    '\tlocal base = restC0[name]',
    '\tif m and base then',
    '\t\tm.C0 = base * cfOffset',
    '\tend',
    'end',
    '',
    'local function findNearestPlayer(maxDist: number): (Player?, BasePart?, number)',
    '\tlocal bestPlayer: Player? = nil',
    '\tlocal bestHrp: BasePart? = nil',
    '\tlocal bestDist = maxDist',
    '\tfor _, plr in Players:GetPlayers() do',
    '\t\tlocal char = plr.Character',
    '\t\tlocal pHrp = if char then char:FindFirstChild("HumanoidRootPart") else nil',
    '\t\tif pHrp and pHrp:IsA("BasePart") then',
    '\t\t\tlocal d = (pHrp.Position - hrp.Position).Magnitude',
    '\t\t\tif d < bestDist then',
    '\t\t\t\tbestDist = d',
    '\t\t\t\tbestPlayer = plr',
    '\t\t\t\tbestHrp = pHrp',
    '\t\t\tend',
    '\t\tend',
    '\tend',
    '\treturn bestPlayer, bestHrp, bestDist',
    'end',
    '',
    'if prompt then',
    '\tprompt.Triggered:Connect(function(player: Player)',
    '\t\tlocal now = os.clock()',
    '\t\tdialogueIndex = (dialogueIndex % #DIALOGUE_LINES) + 1',
    '\t\tif speechLabel then',
    '\t\t\tspeechLabel.Text = DIALOGUE_LINES[dialogueIndex]',
    '\t\tend',
    '\t\tsetState("Celebrate", now)',
    '\t\tif swordTrail then',
    '\t\t\tswordTrail.Enabled = true',
    '\t\tend',
    '\t\tif swordSparks then',
    '\t\t\tswordSparks:Emit(24)',
    '\t\tend',
    '\t\tlocal lastBoost = boostCooldowns[player.UserId] or -100',
    '\t\tif now - lastBoost >= 10.0 then',
    '\t\t\tboostCooldowns[player.UserId] = now',
    '\t\t\tlocal char = player.Character',
    '\t\t\tlocal pHum = if char then char:FindFirstChildOfClass("Humanoid") else nil',
    '\t\t\tif pHum then',
    '\t\t\t\tlocal prevSpeed = pHum.WalkSpeed',
    '\t\t\t\tlocal boosted = math.clamp(prevSpeed + 8, 16, 36)',
    '\t\t\t\tpHum.WalkSpeed = boosted',
    '\t\t\t\ttask.delay(6.0, function()',
    '\t\t\t\t\tif pHum.Parent and pHum.WalkSpeed == boosted then',
    '\t\t\t\t\t\tpHum.WalkSpeed = prevSpeed',
    '\t\t\t\t\tend',
    '\t\t\t\tend)',
    '\t\t\tend',
    '\t\tend',
    '\tend)',
    'end',
    '',
    'RunService.Heartbeat:Connect(function(dt: number)',
    '\tlocal now = os.clock()',
    '\tlocal elapsed = now - stateEnteredAt',
    '\tlocal _nearestPlr, nearestHrp, nearestDist = findNearestPlayer(18.0)',
    '',
    '\tif state == "Celebrate" then',
    '\t\tif elapsed >= 1.8 then',
    '\t\t\tif swordTrail then',
    '\t\t\t\tswordTrail.Enabled = false',
    '\t\t\tend',
    '\t\t\tsetState(if nearestDist <= 12.0 then "Greet" else "Idle", now)',
    '\t\tend',
    '\telseif state == "Greet" then',
    '\t\tif nearestDist > 13.5 then',
    '\t\t\tsetState("Idle", now)',
    '\t\tend',
    '\telseif state == "Idle" then',
    '\t\tif nearestDist <= 12.0 then',
    '\t\t\tsetState("Greet", now)',
    '\t\telseif elapsed >= 3.5 then',
    '\t\t\tpatrolIndex = (patrolIndex % #patrolOffsets) + 1',
    '\t\t\thumanoid:MoveTo(buildSafeWaypoint(patrolOffsets[patrolIndex]))',
    '\t\t\tsetState("Patrol", now)',
    '\t\tend',
    '\telseif state == "Patrol" then',
    '\t\tif nearestDist <= 12.0 then',
    '\t\t\thumanoid:MoveTo(hrp.Position)',
    '\t\t\tsetState("Greet", now)',
    '\t\telseif elapsed >= 4.5 then',
    '\t\t\tsetState("Idle", now)',
    '\t\tend',
    '\tend',
    '',
    '\tlocal targetYaw = 0',
    '\tlocal targetPitch = 0',
    '\tif nearestHrp then',
    '\t\tlocal localPos = upperTorso.CFrame:PointToObjectSpace(nearestHrp.Position)',
    '\t\ttargetYaw = math.clamp(math.atan2(-localPos.X, -localPos.Z), -math.rad(55), math.rad(55))',
    '\t\tlocal horiz = math.max(0.1, math.sqrt(localPos.X * localPos.X + localPos.Z * localPos.Z))',
    '\t\ttargetPitch = math.clamp(math.atan2(localPos.Y - 0.6, horiz), -math.rad(25), math.rad(25))',
    '\tend',
    '\tlocal blend = math.clamp(dt * 8, 0, 1)',
    '\tcurrentYaw += (targetYaw - currentYaw) * blend',
    '\tcurrentPitch += (targetPitch - currentPitch) * blend',
    '',
    '\tlocal breath = math.sin(now * 2.2)',
    '\tsetJointOffset("Neck", CFrame.Angles(currentPitch + breath * 0.03, currentYaw, 0))',
    '',
    '\tif state == "Celebrate" then',
    '\t\tlocal hop = math.abs(math.sin(elapsed * 8.0)) * 0.35',
    '\t\tlocal slash = math.sin(elapsed * 10.5) * 0.95',
    '\t\tsetJointOffset("Root", CFrame.new(0, hop, 0))',
    '\t\tsetJointOffset("Waist", CFrame.Angles(0.1, math.sin(elapsed * 5.2) * 0.28, 0))',
    '\t\tsetJointOffset("RightShoulder", CFrame.Angles(1.55 + slash, -0.35 * slash, 0.55))',
    '\t\tsetJointOffset("RightElbow", CFrame.Angles(0.32, 0, 0))',
    '\t\tsetJointOffset("RightWrist", CFrame.Angles(-0.18, 0, 0))',
    '\t\tsetJointOffset("LeftShoulder", CFrame.Angles(0.65, 0, -0.32))',
    '\t\tsetJointOffset("LeftElbow", CFrame.Angles(0.45, 0, 0))',
    '\t\tsetJointOffset("LeftHip", CFrame.identity)',
    '\t\tsetJointOffset("RightHip", CFrame.identity)',
    '\t\tsetJointOffset("LeftKnee", CFrame.identity)',
    '\t\tsetJointOffset("RightKnee", CFrame.identity)',
    '\telseif state == "Greet" then',
    '\t\tlocal salute = math.sin(now * 2.5) * 0.08',
    '\t\tsetJointOffset("Root", CFrame.new(0, breath * 0.03, 0))',
    '\t\tsetJointOffset("Waist", CFrame.Angles(0.05 + 0.03 * breath, -0.1, 0))',
    '\t\tsetJointOffset("LeftShoulder", CFrame.Angles(0.14, 0, -0.12))',
    '\t\tsetJointOffset("LeftElbow", CFrame.Angles(0.24, 0, 0))',
    '\t\tsetJointOffset("RightShoulder", CFrame.Angles(1.25 + salute, 0.2, 0.3))',
    '\t\tsetJointOffset("RightElbow", CFrame.Angles(0.68, 0, 0))',
    '\t\tsetJointOffset("RightWrist", CFrame.Angles(0.12, 0, 0))',
    '\t\tsetJointOffset("LeftHip", CFrame.identity)',
    '\t\tsetJointOffset("RightHip", CFrame.identity)',
    '\t\tsetJointOffset("LeftKnee", CFrame.identity)',
    '\t\tsetJointOffset("RightKnee", CFrame.identity)',
    '\telseif state == "Patrol" then',
    '\t\tlocal stride = math.sin(now * 7.2)',
    '\t\tlocal bob = math.abs(stride) * 0.08',
    '\t\tsetJointOffset("Root", CFrame.new(0, bob, 0))',
    '\t\tsetJointOffset("Waist", CFrame.Angles(-0.04, -stride * 0.1, 0))',
    '\t\tsetJointOffset("LeftHip", CFrame.Angles(stride * 0.55, 0, 0))',
    '\t\tsetJointOffset("LeftKnee", CFrame.Angles(-math.max(0, -math.cos(now * 7.2)) * 0.65, 0, 0))',
    '\t\tsetJointOffset("RightHip", CFrame.Angles(-stride * 0.55, 0, 0))',
    '\t\tsetJointOffset("RightKnee", CFrame.Angles(-math.max(0, math.cos(now * 7.2)) * 0.65, 0, 0))',
    '\t\tsetJointOffset("LeftShoulder", CFrame.Angles(-stride * 0.45, 0, -0.08))',
    '\t\tsetJointOffset("LeftElbow", CFrame.Angles(0.28, 0, 0))',
    '\t\tsetJointOffset("RightShoulder", CFrame.Angles(0.3 + stride * 0.18, 0, 0.24))',
    '\t\tsetJointOffset("RightElbow", CFrame.Angles(0.46, 0, 0))',
    '\t\tsetJointOffset("RightWrist", CFrame.identity)',
    '\telse',
    '\t\tsetJointOffset("Root", CFrame.new(0, breath * 0.035, 0))',
    '\t\tsetJointOffset("Waist", CFrame.Angles(breath * 0.03, -0.08, 0))',
    '\t\tsetJointOffset("LeftShoulder", CFrame.Angles(0.08 + 0.04 * breath, 0, -0.14))',
    '\t\tsetJointOffset("LeftElbow", CFrame.Angles(0.22, 0, 0))',
    '\t\tsetJointOffset("RightShoulder", CFrame.Angles(0.38 + 0.05 * breath, 0, 0.22))',
    '\t\tsetJointOffset("RightElbow", CFrame.Angles(0.55, 0, 0))',
    '\t\tsetJointOffset("RightWrist", CFrame.identity)',
    '\t\tsetJointOffset("LeftHip", CFrame.identity)',
    '\t\tsetJointOffset("RightHip", CFrame.identity)',
    '\t\tsetJointOffset("LeftKnee", CFrame.identity)',
    '\t\tsetJointOffset("RightKnee", CFrame.identity)',
    '\tend',
    'end)',
    '',
  ];
  return lines.join('\n');
}

function chooseLongBracket(text) {
  for (let level = 0; level <= 8; level++) {
    const eq = '='.repeat(level);
    const close = `]${eq}]`;
    if (!String(text).includes(close)) {
      return { open: `[${eq}[`, close };
    }
  }
  throw new Error('Could not pick safe Luau long bracket delimiter.');
}

function generateNpcBuilderLuau(npcSpec, brainSource) {
  const bracket = chooseLongBracket(brainSource);
  const sanitizeVar = (s) => String(s).replace(/[^A-Za-z0-9_]/g, '');
  const primaryCol = npcSpec.palette.neonPrimary;
  const secondaryCol = npcSpec.palette.neonSecondary;
  const firstLine = npcSpec.palette.dialogueLines[0] || '';
  const lines = [
    '--!strict',
    'local function buildNpc(parent: Instance?, spawnCFrame: CFrame?): Model',
    '\tlocal model = Instance.new("Model")',
    `\tmodel.Name = ${JSON.stringify(npcSpec.name)}`,
    '\tmodel.ModelStreamingMode = Enum.ModelStreamingMode.Persistent',
    '\tlocal parts: { [string]: BasePart } = {}',
    '',
  ];

  for (const p of npcSpec.parts) {
    const v = `p_${sanitizeVar(p.name)}`;
    lines.push(`\tlocal ${v} = Instance.new("Part")`);
    lines.push(`\t${v}.Name = ${JSON.stringify(p.name)}`);
    lines.push(`\t${v}.Size = Vector3.new(${p.size.join(', ')})`);
    lines.push(`\t${v}.CFrame = CFrame.new(${p.worldCFrame.cframe12.join(', ')})`);
    lines.push(`\t${v}.Material = Enum.Material.${p.material}`);
    lines.push(`\t${v}.Color = Color3.fromRGB(${p.color.join(', ')})`);
    lines.push(`\t${v}.Transparency = ${p.transparency}`);
    lines.push(`\t${v}.CanCollide = ${p.canCollide ? 'true' : 'false'}`);
    lines.push(`\t${v}.Anchored = false`);
    lines.push(`\t${v}.TopSurface = Enum.SurfaceType.Smooth`);
    lines.push(`\t${v}.BottomSurface = Enum.SurfaceType.Smooth`);
    lines.push(`\t${v}.Parent = model`);
    lines.push(`\tparts[${JSON.stringify(p.name)}] = ${v}`);
  }
  lines.push('');
  lines.push('\tmodel.PrimaryPart = parts["HumanoidRootPart"]');

  for (const att of npcSpec.attachments) {
    lines.push(`\tdo`);
    lines.push(`\t\tlocal a = Instance.new("Attachment")`);
    lines.push(`\t\ta.Name = ${JSON.stringify(att.name)}`);
    lines.push(`\t\ta.CFrame = CFrame.new(${att.cframe.cframe12.join(', ')})`);
    lines.push(`\t\ta.Parent = parts[${JSON.stringify(att.parent)}]`);
    lines.push(`\tend`);
  }

  for (const j of npcSpec.joints) {
    lines.push(`\tdo`);
    lines.push(`\t\tlocal m = Instance.new("Motor6D")`);
    lines.push(`\t\tm.Name = ${JSON.stringify(j.name)}`);
    lines.push(`\t\tm.Part0 = parts[${JSON.stringify(j.part0)}]`);
    lines.push(`\t\tm.Part1 = parts[${JSON.stringify(j.part1)}]`);
    lines.push(`\t\tm.C0 = CFrame.new(${j.c0.cframe12.join(', ')})`);
    lines.push(`\t\tm.C1 = CFrame.new(${j.c1.cframe12.join(', ')})`);
    lines.push(`\t\tm.Parent = parts[${JSON.stringify(j.part0)}]`);
    lines.push(`\tend`);
  }

  lines.push('');
  lines.push('\tlocal accFolder = Instance.new("Folder")');
  lines.push('\taccFolder.Name = "Accessories"');
  lines.push('\taccFolder.Parent = model');
  for (const acc of npcSpec.accessories) {
    const accClass = acc.className === 'WedgePart' ? 'WedgePart' : 'Part';
    lines.push(`\tdo`);
    lines.push(`\t\tlocal aPart = Instance.new("${accClass}")`);
    lines.push(`\t\taPart.Name = ${JSON.stringify(acc.name)}`);
    if (accClass === 'Part' && acc.shape !== 'Block') {
      lines.push(`\t\taPart.Shape = Enum.PartType.${acc.shape}`);
    }
    lines.push(`\t\taPart.Size = Vector3.new(${acc.size.join(', ')})`);
    lines.push(`\t\taPart.CFrame = CFrame.new(${acc.worldCFrame.cframe12.join(', ')})`);
    lines.push(`\t\taPart.Material = Enum.Material.${acc.material}`);
    lines.push(`\t\taPart.Color = Color3.fromRGB(${acc.color.join(', ')})`);
    lines.push(`\t\taPart.Transparency = ${acc.transparency}`);
    if (acc.reflectance) {
      lines.push(`\t\taPart.Reflectance = ${acc.reflectance}`);
    }
    lines.push(`\t\taPart.Massless = true`);
    lines.push(`\t\taPart.CanCollide = false`);
    lines.push(`\t\taPart.Anchored = false`);
    lines.push(`\t\taPart.TopSurface = Enum.SurfaceType.Smooth`);
    lines.push(`\t\taPart.BottomSurface = Enum.SurfaceType.Smooth`);
    lines.push(`\t\taPart.Parent = accFolder`);
    lines.push(`\t\tlocal wc = Instance.new("WeldConstraint")`);
    lines.push(`\t\twc.Name = ${JSON.stringify('Weld_' + acc.name)}`);
    lines.push(`\t\twc.Part0 = parts[${JSON.stringify(acc.parentPart)}]`);
    lines.push(`\t\twc.Part1 = aPart`);
    lines.push(`\t\twc.Parent = aPart`);
    if (Array.isArray(acc.attachments) && acc.attachments.length > 0) {
      lines.push(`\t\tlocal localAtts: { [string]: Attachment } = {}`);
      for (const att of acc.attachments) {
        lines.push(`\t\tlocal lAtt = Instance.new("Attachment")`);
        lines.push(`\t\tlAtt.Name = ${JSON.stringify(att.name)}`);
        lines.push(`\t\tlAtt.Position = Vector3.new(${att.position.join(', ')})`);
        lines.push(`\t\tlAtt.Parent = aPart`);
        lines.push(`\t\tlocalAtts[${JSON.stringify(att.name)}] = lAtt`);
      }
      if (acc.trail) {
        lines.push(`\t\tlocal tr = Instance.new("Trail")`);
        lines.push(`\t\ttr.Name = ${JSON.stringify(acc.trail.name)}`);
        lines.push(`\t\ttr.Attachment0 = localAtts[${JSON.stringify(acc.trail.att0)}]`);
        lines.push(`\t\ttr.Attachment1 = localAtts[${JSON.stringify(acc.trail.att1)}]`);
        lines.push(`\t\ttr.Color = ColorSequence.new(Color3.fromRGB(${acc.trail.color0.join(', ')}), Color3.fromRGB(${acc.trail.color1.join(', ')}))`);
        lines.push(`\t\ttr.Lifetime = ${acc.trail.lifetime}`);
        lines.push(`\t\ttr.LightEmission = ${acc.trail.lightEmission}`);
        lines.push(`\t\ttr.Enabled = ${acc.trail.enabled ? 'true' : 'false'}`);
        lines.push(`\t\ttr.Parent = aPart`);
      }
    }
    if (acc.light) {
      lines.push(`\t\tlocal lt = Instance.new("PointLight")`);
      lines.push(`\t\tlt.Name = ${JSON.stringify(acc.light.name)}`);
      lines.push(`\t\tlt.Color = Color3.fromRGB(${acc.light.color.join(', ')})`);
      lines.push(`\t\tlt.Brightness = ${acc.light.brightness}`);
      lines.push(`\t\tlt.Range = ${acc.light.range}`);
      lines.push(`\t\tlt.Parent = aPart`);
    }
    if (acc.particles) {
      lines.push(`\t\tlocal em = Instance.new("ParticleEmitter")`);
      lines.push(`\t\tem.Name = ${JSON.stringify(acc.particles.name)}`);
      lines.push(`\t\tem.Color = ColorSequence.new(Color3.fromRGB(${acc.particles.color.join(', ')}))`);
      lines.push(`\t\tem.Rate = ${acc.particles.rate}`);
      lines.push(`\t\tem.Lifetime = NumberRange.new(${acc.particles.minLife}, ${acc.particles.maxLife})`);
      lines.push(`\t\tem.Speed = NumberRange.new(${acc.particles.minSpeed}, ${acc.particles.maxSpeed})`);
      lines.push(`\t\tem.LightEmission = 1`);
      lines.push(`\t\tem.Parent = aPart`);
    }
    lines.push(`\tend`);
  }

  lines.push('');
  lines.push('\tlocal hl = Instance.new("Highlight")');
  lines.push('\thl.Name = "SilhouetteHighlight"');
  lines.push('\thl.DepthMode = Enum.HighlightDepthMode.Occluded');
  lines.push(`\thl.FillColor = Color3.fromRGB(${primaryCol.join(', ')})`);
  lines.push('\thl.FillTransparency = 0.9');
  lines.push(`\thl.OutlineColor = Color3.fromRGB(${secondaryCol.join(', ')})`);
  lines.push('\thl.OutlineTransparency = 0.35');
  lines.push('\thl.Adornee = model');
  lines.push('\thl.Parent = model');

  lines.push('');
  lines.push('\tlocal bb = Instance.new("BillboardGui")');
  lines.push('\tbb.Name = "NameplateGui"');
  lines.push('\tbb.Size = UDim2.new(0, 260, 0, 88)');
  lines.push(`\tbb.StudsOffset = Vector3.new(0, ${roundFixed(2.35 * npcSpec.scale, 3)}, 0)`);
  lines.push('\tbb.AlwaysOnTop = false');
  lines.push('\tbb.MaxDistance = 64');
  lines.push('\tbb.Parent = parts["Head"]');
  lines.push('\tlocal card = Instance.new("Frame")');
  lines.push('\tcard.Name = "Card"');
  lines.push('\tcard.Size = UDim2.new(1, 0, 1, 0)');
  lines.push('\tcard.BackgroundColor3 = Color3.fromRGB(16, 20, 36)');
  lines.push('\tcard.BackgroundTransparency = 0.16');
  lines.push('\tcard.BorderSizePixel = 0');
  lines.push('\tcard.Parent = bb');
  lines.push('\tlocal corner = Instance.new("UICorner")');
  lines.push('\tcorner.CornerRadius = UDim.new(0, 12)');
  lines.push('\tcorner.Parent = card');
  lines.push('\tlocal stroke = Instance.new("UIStroke")');
  lines.push(`\tstroke.Color = Color3.fromRGB(${primaryCol.join(', ')})`);
  lines.push('\tstroke.Thickness = 2');
  lines.push('\tstroke.Parent = card');
  lines.push('\tlocal nameLbl = Instance.new("TextLabel")');
  lines.push('\tnameLbl.Name = "NameLabel"');
  lines.push('\tnameLbl.Size = UDim2.new(1, -16, 0, 24)');
  lines.push('\tnameLbl.Position = UDim2.new(0, 8, 0, 6)');
  lines.push('\tnameLbl.BackgroundTransparency = 1');
  lines.push('\tnameLbl.Font = Enum.Font.GothamBold');
  lines.push('\tnameLbl.TextSize = 16');
  lines.push(`\tnameLbl.TextColor3 = Color3.fromRGB(${primaryCol.join(', ')})`);
  lines.push(`\tnameLbl.Text = ${JSON.stringify(npcSpec.displayName)}`);
  lines.push('\tnameLbl.Parent = card');
  lines.push('\tlocal roleLbl = Instance.new("TextLabel")');
  lines.push('\troleLbl.Name = "RoleLabel"');
  lines.push('\troleLbl.Size = UDim2.new(1, -16, 0, 18)');
  lines.push('\troleLbl.Position = UDim2.new(0, 8, 0, 30)');
  lines.push('\troleLbl.BackgroundTransparency = 1');
  lines.push('\troleLbl.Font = Enum.Font.GothamMedium');
  lines.push('\troleLbl.TextSize = 12');
  lines.push('\troleLbl.TextColor3 = Color3.fromRGB(220, 228, 248)');
  lines.push(`\troleLbl.Text = ${JSON.stringify(npcSpec.roleTitle)}`);
  lines.push('\troleLbl.Parent = card');
  lines.push('\tlocal speechLbl = Instance.new("TextLabel")');
  lines.push('\tspeechLbl.Name = "SpeechLabel"');
  lines.push('\tspeechLbl.Size = UDim2.new(1, -16, 0, 28)');
  lines.push('\tspeechLbl.Position = UDim2.new(0, 8, 0, 52)');
  lines.push('\tspeechLbl.BackgroundTransparency = 1');
  lines.push('\tspeechLbl.Font = Enum.Font.Gotham');
  lines.push('\tspeechLbl.TextSize = 12');
  lines.push('\tspeechLbl.TextWrapped = true');
  lines.push('\tspeechLbl.TextColor3 = Color3.fromRGB(255, 224, 128)');
  lines.push(`\tspeechLbl.Text = ${JSON.stringify(firstLine)}`);
  lines.push('\tspeechLbl.Parent = card');

  lines.push('');
  lines.push('\tlocal prompt = Instance.new("ProximityPrompt")');
  lines.push('\tprompt.Name = "InteractPrompt"');
  lines.push('\tprompt.ActionText = "대화 및 가속 버프"');
  lines.push(`\tprompt.ObjectText = ${JSON.stringify(npcSpec.displayName)}`);
  lines.push('\tprompt.KeyboardKeyCode = Enum.KeyCode.E');
  lines.push('\tprompt.HoldDuration = 0');
  lines.push('\tprompt.MaxActivationDistance = 12');
  lines.push('\tprompt.RequiresLineOfSight = false');
  lines.push('\tprompt.Parent = parts["UpperTorso"]');

  lines.push('');
  lines.push('\tlocal hum = Instance.new("Humanoid")');
  lines.push('\thum.RigType = Enum.HumanoidRigType.R15');
  lines.push(`\thum.HipHeight = ${npcSpec.hipHeight}`);
  lines.push('\thum.WalkSpeed = 8');
  lines.push('\thum.DisplayDistanceType = Enum.HumanoidDisplayDistanceType.None');
  lines.push('\tlocal animator = Instance.new("Animator")');
  lines.push('\tanimator.Parent = hum');
  lines.push('\thum.Parent = model');

  for (const ik of npcSpec.ikControls) {
    lines.push(`\tdo`);
    lines.push(`\t\tlocal ikc = Instance.new("IKControl")`);
    lines.push(`\t\tikc.Name = ${JSON.stringify(ik.name)}`);
    lines.push(`\t\tikc.Type = Enum.IKControlType.${ik.type}`);
    lines.push(`\t\tikc.ChainRoot = parts[${JSON.stringify(ik.chainRoot)}]`);
    lines.push(`\t\tikc.EndEffector = parts[${JSON.stringify(ik.endEffector)}]`);
    lines.push(`\t\tikc.SmoothTime = ${ik.smoothTime}`);
    lines.push(`\t\tikc.Weight = ${ik.weight}`);
    lines.push(`\t\tikc.Enabled = false`);
    lines.push(`\t\tikc.Parent = hum`);
    lines.push(`\tend`);
  }

  lines.push('');
  lines.push('\tlocal brain = Instance.new("Script")');
  lines.push('\tbrain.Name = "NPCBrain"');
  lines.push(`\tbrain.Source = ${bracket.open}\n${brainSource}${bracket.close}`);
  lines.push('\tbrain.Parent = model');

  lines.push('');
  lines.push('\tif spawnCFrame then');
  lines.push('\t\tmodel:PivotTo(spawnCFrame)');
  lines.push('\tend');
  lines.push('\tmodel.Parent = if parent then parent else workspace');
  lines.push('\treturn model');
  lines.push('end');
  lines.push('');
  lines.push('return buildNpc');
  lines.push('');
  return lines.join('\n');
}

function escapeXmlText(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeXmlAttr(val) {
  return escapeXmlText(val).replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function wrapCdata(src) {
  return '<![CDATA[' + String(src ?? '').replace(/]]>/g, ']]]]><![CDATA[>') + ']]>';
}

function makeRef(seed) {
  const hex = crypto.createHash('sha256').update(String(seed), 'utf8').digest('hex');
  return 'RBX' + hex.slice(0, 16).toUpperCase();
}

function color3uint8(rgb) {
  const r = Math.max(0, Math.min(255, Math.round(rgb[0])));
  const g = Math.max(0, Math.min(255, Math.round(rgb[1])));
  const b = Math.max(0, Math.min(255, Math.round(rgb[2])));
  return ((0xff << 24) | (r << 16) | (g << 8) | b) >>> 0;
}

function fmtNum(n) {
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(9)));
}

function xmlCFrame(name, cframe12, ind) {
  const tags = ['X', 'Y', 'Z', 'R00', 'R01', 'R02', 'R10', 'R11', 'R12', 'R20', 'R21', 'R22'];
  const rows = [`${ind}<CoordinateFrame name="${escapeXmlAttr(name)}">`];
  for (let i = 0; i < 12; i++) {
    rows.push(`${ind}\t<${tags[i]}>${fmtNum(cframe12[i])}</${tags[i]}>`);
  }
  rows.push(`${ind}</CoordinateFrame>`);
  return rows.join('\n');
}

function xmlVec3(name, v, ind) {
  return [
    `${ind}<Vector3 name="${escapeXmlAttr(name)}">`,
    `${ind}\t<X>${fmtNum(v[0])}</X>`,
    `${ind}\t<Y>${fmtNum(v[1])}</Y>`,
    `${ind}\t<Z>${fmtNum(v[2])}</Z>`,
    `${ind}</Vector3>`,
  ].join('\n');
}

function xmlColor3(name, rgb, ind) {
  return [
    `${ind}<Color3 name="${escapeXmlAttr(name)}">`,
    `${ind}\t<R>${fmtNum(rgb[0] / 255)}</R>`,
    `${ind}\t<G>${fmtNum(rgb[1] / 255)}</G>`,
    `${ind}\t<B>${fmtNum(rgb[2] / 255)}</B>`,
    `${ind}</Color3>`,
  ].join('\n');
}

function xmlUDim2(name, xs, xo, ys, yo, ind) {
  return [
    `${ind}<UDim2 name="${escapeXmlAttr(name)}">`,
    `${ind}\t<XS>${fmtNum(xs)}</XS>`,
    `${ind}\t<XO>${fmtNum(xo)}</XO>`,
    `${ind}\t<YS>${fmtNum(ys)}</YS>`,
    `${ind}\t<YO>${fmtNum(yo)}</YO>`,
    `${ind}</UDim2>`,
  ].join('\n');
}

function xmlColorSequence(name, rgb, ind) {
  const r = fmtNum(rgb[0] / 255);
  const g = fmtNum(rgb[1] / 255);
  const b = fmtNum(rgb[2] / 255);
  return `${ind}<ColorSequence name="${escapeXmlAttr(name)}">0 ${r} ${g} ${b} 0 1 ${r} ${g} ${b} 0 </ColorSequence>`;
}

function compileNpcToRbxmx(npcSpec, brainSource) {
  const modelRef = makeRef(`${npcSpec.name}:Model`);
  const partRefs = new Map();
  for (const p of npcSpec.parts) {
    partRefs.set(p.name, makeRef(`${npcSpec.name}:Part:${p.name}`));
  }
  const accRefs = new Map();
  for (const a of npcSpec.accessories) {
    accRefs.set(a.name, makeRef(`${npcSpec.name}:Acc:${a.name}`));
  }

  const lines = [
    '<roblox xmlns:xmime="http://www.w3.org/2005/05/xmlmime" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="http://www.roblox.com/roblox.xsd" version="4">',
    '\t<Meta name="ExplicitAutoJoints">true</Meta>',
    '\t<External>null</External>',
    '\t<External>nil</External>',
    `\t<Item class="Model" referent="${modelRef}">`,
    '\t\t<Properties>',
    `\t\t\t<string name="Name">${escapeXmlText(npcSpec.name)}</string>`,
    `\t\t\t<token name="ModelStreamingMode">${ROBLOX_ENUM_TOKENS.ModelStreamingMode.Persistent}</token>`,
    `\t\t\t<Ref name="PrimaryPart">${partRefs.get(npcSpec.rootPart)}</Ref>`,
    '\t\t</Properties>',
  ];

  const attsByParent = new Map();
  for (const att of npcSpec.attachments) {
    if (!attsByParent.has(att.parent)) attsByParent.set(att.parent, []);
    attsByParent.get(att.parent).push(att);
  }
  const jointsByParent = new Map();
  for (const j of npcSpec.joints) {
    if (!jointsByParent.has(j.part0)) jointsByParent.set(j.part0, []);
    jointsByParent.get(j.part0).push(j);
  }

  const primaryCol = npcSpec.palette.neonPrimary;
  const secondaryCol = npcSpec.palette.neonSecondary;
  const firstLine = npcSpec.palette.dialogueLines[0] || '';

  for (const p of npcSpec.parts) {
    const pRef = partRefs.get(p.name);
    const matTok = ROBLOX_ENUM_TOKENS.Material[p.material] ?? 272;
    lines.push(`\t\t<Item class="Part" referent="${pRef}">`);
    lines.push('\t\t\t<Properties>');
    lines.push(`\t\t\t\t<string name="Name">${escapeXmlText(p.name)}</string>`);
    lines.push('\t\t\t\t<bool name="Anchored">false</bool>');
    lines.push(`\t\t\t\t<bool name="CanCollide">${p.canCollide ? 'true' : 'false'}</bool>`);
    lines.push(`\t\t\t\t<Color3uint8 name="Color3uint8">${color3uint8(p.color)}</Color3uint8>`);
    lines.push(`\t\t\t\t<token name="Material">${matTok}</token>`);
    lines.push(`\t\t\t\t<float name="Transparency">${fmtNum(p.transparency)}</float>`);
    lines.push(`\t\t\t\t<token name="TopSurface">${ROBLOX_ENUM_TOKENS.SurfaceType.Smooth}</token>`);
    lines.push(`\t\t\t\t<token name="BottomSurface">${ROBLOX_ENUM_TOKENS.SurfaceType.Smooth}</token>`);
    lines.push(`\t\t\t\t<token name="shape">${ROBLOX_ENUM_TOKENS.PartType.Block}</token>`);
    lines.push(xmlCFrame('CFrame', p.worldCFrame.cframe12, '\t\t\t\t'));
    lines.push(xmlVec3('size', p.size, '\t\t\t\t'));
    lines.push('\t\t\t</Properties>');

    for (const att of attsByParent.get(p.name) || []) {
      lines.push(`\t\t\t<Item class="Attachment" referent="${makeRef(`${npcSpec.name}:Att:${p.name}:${att.name}`)}">`);
      lines.push('\t\t\t\t<Properties>');
      lines.push(`\t\t\t\t\t<string name="Name">${escapeXmlText(att.name)}</string>`);
      lines.push(xmlCFrame('CFrame', att.cframe.cframe12, '\t\t\t\t\t'));
      lines.push('\t\t\t\t</Properties>');
      lines.push('\t\t\t</Item>');
    }

    for (const j of jointsByParent.get(p.name) || []) {
      lines.push(`\t\t\t<Item class="Motor6D" referent="${makeRef(`${npcSpec.name}:Motor6D:${j.name}`)}">`);
      lines.push('\t\t\t\t<Properties>');
      lines.push(`\t\t\t\t\t<string name="Name">${escapeXmlText(j.name)}</string>`);
      lines.push(`\t\t\t\t\t<Ref name="Part0">${partRefs.get(j.part0)}</Ref>`);
      lines.push(`\t\t\t\t\t<Ref name="Part1">${partRefs.get(j.part1)}</Ref>`);
      lines.push(xmlCFrame('C0', j.c0.cframe12, '\t\t\t\t\t'));
      lines.push(xmlCFrame('C1', j.c1.cframe12, '\t\t\t\t\t'));
      lines.push('\t\t\t\t</Properties>');
      lines.push('\t\t\t</Item>');
    }

    if (p.name === 'Head') {
      lines.push(`\t\t\t<Item class="BillboardGui" referent="${makeRef(`${npcSpec.name}:NameplateGui`)}">`);
      lines.push('\t\t\t\t<Properties>');
      lines.push('\t\t\t\t\t<string name="Name">NameplateGui</string>');
      lines.push('\t\t\t\t\t<bool name="AlwaysOnTop">false</bool>');
      lines.push('\t\t\t\t\t<float name="MaxDistance">64</float>');
      lines.push(xmlUDim2('Size', 0, 260, 0, 88, '\t\t\t\t\t'));
      lines.push(xmlVec3('StudsOffset', [0, roundFixed(2.35 * npcSpec.scale, 3), 0], '\t\t\t\t\t'));
      lines.push('\t\t\t\t</Properties>');
      lines.push(`\t\t\t\t<Item class="Frame" referent="${makeRef(`${npcSpec.name}:NameplateCard`)}">`);
      lines.push('\t\t\t\t\t<Properties>');
      lines.push('\t\t\t\t\t\t<string name="Name">Card</string>');
      lines.push(xmlColor3('BackgroundColor3', [16, 20, 36], '\t\t\t\t\t\t'));
      lines.push('\t\t\t\t\t\t<float name="BackgroundTransparency">0.16</float>');
      lines.push('\t\t\t\t\t\t<int name="BorderSizePixel">0</int>');
      lines.push(xmlUDim2('Size', 1, 0, 1, 0, '\t\t\t\t\t\t'));
      lines.push('\t\t\t\t\t</Properties>');
      lines.push(`\t\t\t\t\t<Item class="UICorner" referent="${makeRef(`${npcSpec.name}:NameplateCorner`)}">`);
      lines.push('\t\t\t\t\t\t<Properties>');
      lines.push('\t\t\t\t\t\t\t<string name="Name">UICorner</string>');
      lines.push('\t\t\t\t\t\t\t<UDim name="CornerRadius"><S>0</S><O>12</O></UDim>');
      lines.push('\t\t\t\t\t\t</Properties>');
      lines.push('\t\t\t\t\t</Item>');
      lines.push(`\t\t\t\t\t<Item class="UIStroke" referent="${makeRef(`${npcSpec.name}:NameplateStroke`)}">`);
      lines.push('\t\t\t\t\t\t<Properties>');
      lines.push('\t\t\t\t\t\t\t<string name="Name">UIStroke</string>');
      lines.push(xmlColor3('Color', primaryCol, '\t\t\t\t\t\t\t'));
      lines.push('\t\t\t\t\t\t\t<float name="Thickness">2</float>');
      lines.push('\t\t\t\t\t\t</Properties>');
      lines.push('\t\t\t\t\t</Item>');
      const labels = [
        { name: 'NameLabel', y: 6, h: 24, font: ROBLOX_ENUM_TOKENS.Font.GothamBold, size: 16, col: primaryCol, text: npcSpec.displayName, wrap: false },
        { name: 'RoleLabel', y: 30, h: 18, font: ROBLOX_ENUM_TOKENS.Font.GothamMedium, size: 12, col: [220, 228, 248], text: npcSpec.roleTitle, wrap: false },
        { name: 'SpeechLabel', y: 52, h: 28, font: ROBLOX_ENUM_TOKENS.Font.Gotham, size: 12, col: [255, 224, 128], text: firstLine, wrap: true },
      ];
      for (const lbl of labels) {
        lines.push(`\t\t\t\t\t<Item class="TextLabel" referent="${makeRef(`${npcSpec.name}:${lbl.name}`)}">`);
        lines.push('\t\t\t\t\t\t<Properties>');
        lines.push(`\t\t\t\t\t\t\t<string name="Name">${escapeXmlText(lbl.name)}</string>`);
        lines.push('\t\t\t\t\t\t\t<float name="BackgroundTransparency">1</float>');
        lines.push(`\t\t\t\t\t\t\t<token name="Font">${lbl.font}</token>`);
        lines.push(`\t\t\t\t\t\t\t<float name="TextSize">${lbl.size}</float>`);
        lines.push(`\t\t\t\t\t\t\t<bool name="TextWrapped">${lbl.wrap ? 'true' : 'false'}</bool>`);
        lines.push(xmlColor3('TextColor3', lbl.col, '\t\t\t\t\t\t\t'));
        lines.push(xmlUDim2('Position', 0, 8, 0, lbl.y, '\t\t\t\t\t\t\t'));
        lines.push(xmlUDim2('Size', 1, -16, 0, lbl.h, '\t\t\t\t\t\t\t'));
        lines.push(`\t\t\t\t\t\t\t<string name="Text">${escapeXmlText(lbl.text)}</string>`);
        lines.push('\t\t\t\t\t\t</Properties>');
        lines.push('\t\t\t\t\t</Item>');
      }
      lines.push('\t\t\t\t</Item>');
      lines.push('\t\t\t</Item>');
    }

    if (p.name === 'UpperTorso') {
      lines.push(`\t\t\t<Item class="ProximityPrompt" referent="${makeRef(`${npcSpec.name}:InteractPrompt`)}">`);
      lines.push('\t\t\t\t<Properties>');
      lines.push('\t\t\t\t\t<string name="Name">InteractPrompt</string>');
      lines.push('\t\t\t\t\t<string name="ActionText">대화 및 가속 버프</string>');
      lines.push(`\t\t\t\t\t<string name="ObjectText">${escapeXmlText(npcSpec.displayName)}</string>`);
      lines.push(`\t\t\t\t\t<token name="KeyboardKeyCode">${ROBLOX_ENUM_TOKENS.KeyCode.E}</token>`);
      lines.push('\t\t\t\t\t<float name="HoldDuration">0</float>');
      lines.push('\t\t\t\t\t<float name="MaxActivationDistance">12</float>');
      lines.push('\t\t\t\t\t<bool name="RequiresLineOfSight">false</bool>');
      lines.push('\t\t\t\t</Properties>');
      lines.push('\t\t\t</Item>');
    }

    lines.push('\t\t</Item>');
  }

  lines.push(`\t\t<Item class="Folder" referent="${makeRef(`${npcSpec.name}:Accessories`)}">`);
  lines.push('\t\t\t<Properties>');
  lines.push('\t\t\t\t<string name="Name">Accessories</string>');
  lines.push('\t\t\t</Properties>');
  for (const acc of npcSpec.accessories) {
    const aRef = accRefs.get(acc.name);
    const accClass = acc.className === 'WedgePart' ? 'WedgePart' : 'Part';
    const matTok = ROBLOX_ENUM_TOKENS.Material[acc.material] ?? 272;
    const shapeTok = ROBLOX_ENUM_TOKENS.PartType[acc.shape] ?? 1;
    lines.push(`\t\t\t<Item class="${accClass}" referent="${aRef}">`);
    lines.push('\t\t\t\t<Properties>');
    lines.push(`\t\t\t\t\t<string name="Name">${escapeXmlText(acc.name)}</string>`);
    lines.push('\t\t\t\t\t<bool name="Anchored">false</bool>');
    lines.push('\t\t\t\t\t<bool name="CanCollide">false</bool>');
    lines.push('\t\t\t\t\t<bool name="Massless">true</bool>');
    lines.push(`\t\t\t\t\t<Color3uint8 name="Color3uint8">${color3uint8(acc.color)}</Color3uint8>`);
    lines.push(`\t\t\t\t\t<token name="Material">${matTok}</token>`);
    lines.push(`\t\t\t\t\t<float name="Transparency">${fmtNum(acc.transparency)}</float>`);
    if (acc.reflectance) {
      lines.push(`\t\t\t\t\t<float name="Reflectance">${fmtNum(acc.reflectance)}</float>`);
    }
    lines.push(`\t\t\t\t\t<token name="TopSurface">${ROBLOX_ENUM_TOKENS.SurfaceType.Smooth}</token>`);
    lines.push(`\t\t\t\t\t<token name="BottomSurface">${ROBLOX_ENUM_TOKENS.SurfaceType.Smooth}</token>`);
    if (accClass === 'Part') {
      lines.push(`\t\t\t\t\t<token name="shape">${shapeTok}</token>`);
    }
    lines.push(xmlCFrame('CFrame', acc.worldCFrame.cframe12, '\t\t\t\t\t'));
    lines.push(xmlVec3('size', acc.size, '\t\t\t\t\t'));
    lines.push('\t\t\t\t</Properties>');
    lines.push(`\t\t\t\t<Item class="WeldConstraint" referent="${makeRef(`${npcSpec.name}:Weld:${acc.name}`)}">`);
    lines.push('\t\t\t\t\t<Properties>');
    lines.push(`\t\t\t\t\t\t<string name="Name">${escapeXmlText('Weld_' + acc.name)}</string>`);
    lines.push(`\t\t\t\t\t\t<Ref name="Part0">${partRefs.get(acc.parentPart)}</Ref>`);
    lines.push(`\t\t\t\t\t\t<Ref name="Part1">${aRef}</Ref>`);
    lines.push('\t\t\t\t\t</Properties>');
    lines.push('\t\t\t\t</Item>');
    const localAttRefs = new Map();
    for (const att of acc.attachments || []) {
      const attRef = makeRef(`${npcSpec.name}:AccAtt:${acc.name}:${att.name}`);
      localAttRefs.set(att.name, attRef);
      lines.push(`\t\t\t\t<Item class="Attachment" referent="${attRef}">`);
      lines.push('\t\t\t\t\t<Properties>');
      lines.push(`\t\t\t\t\t\t<string name="Name">${escapeXmlText(att.name)}</string>`);
      lines.push(xmlCFrame('CFrame', [att.position[0], att.position[1], att.position[2], 1, 0, 0, 0, 1, 0, 0, 0, 1], '\t\t\t\t\t\t'));
      lines.push('\t\t\t\t\t</Properties>');
      lines.push('\t\t\t\t</Item>');
    }
    if (acc.trail) {
      const c0 = acc.trail.color0;
      const c1 = acc.trail.color1;
      lines.push(`\t\t\t\t<Item class="Trail" referent="${makeRef(`${npcSpec.name}:Trail:${acc.trail.name}`)}">`);
      lines.push('\t\t\t\t\t<Properties>');
      lines.push(`\t\t\t\t\t\t<string name="Name">${escapeXmlText(acc.trail.name)}</string>`);
      lines.push(`\t\t\t\t\t\t<Ref name="Attachment0">${localAttRefs.get(acc.trail.att0)}</Ref>`);
      lines.push(`\t\t\t\t\t\t<Ref name="Attachment1">${localAttRefs.get(acc.trail.att1)}</Ref>`);
      lines.push(`\t\t\t\t\t\t<ColorSequence name="Color">0 ${fmtNum(c0[0] / 255)} ${fmtNum(c0[1] / 255)} ${fmtNum(c0[2] / 255)} 0 1 ${fmtNum(c1[0] / 255)} ${fmtNum(c1[1] / 255)} ${fmtNum(c1[2] / 255)} 0 </ColorSequence>`);
      lines.push(`\t\t\t\t\t\t<float name="Lifetime">${fmtNum(acc.trail.lifetime)}</float>`);
      lines.push(`\t\t\t\t\t\t<float name="LightEmission">${fmtNum(acc.trail.lightEmission)}</float>`);
      lines.push(`\t\t\t\t\t\t<bool name="Enabled">${acc.trail.enabled ? 'true' : 'false'}</bool>`);
      lines.push('\t\t\t\t\t</Properties>');
      lines.push('\t\t\t\t</Item>');
    }
    if (acc.light) {
      lines.push(`\t\t\t\t<Item class="PointLight" referent="${makeRef(`${npcSpec.name}:Light:${acc.light.name}`)}">`);
      lines.push('\t\t\t\t\t<Properties>');
      lines.push(`\t\t\t\t\t\t<string name="Name">${escapeXmlText(acc.light.name)}</string>`);
      lines.push(xmlColor3('Color', acc.light.color, '\t\t\t\t\t\t'));
      lines.push(`\t\t\t\t\t\t<float name="Brightness">${fmtNum(acc.light.brightness)}</float>`);
      lines.push(`\t\t\t\t\t\t<float name="Range">${fmtNum(acc.light.range)}</float>`);
      lines.push('\t\t\t\t\t</Properties>');
      lines.push('\t\t\t\t</Item>');
    }
    if (acc.particles) {
      lines.push(`\t\t\t\t<Item class="ParticleEmitter" referent="${makeRef(`${npcSpec.name}:Particles:${acc.particles.name}`)}">`);
      lines.push('\t\t\t\t\t<Properties>');
      lines.push(`\t\t\t\t\t\t<string name="Name">${escapeXmlText(acc.particles.name)}</string>`);
      lines.push(xmlColorSequence('Color', acc.particles.color, '\t\t\t\t\t\t'));
      lines.push(`\t\t\t\t\t\t<float name="Rate">${fmtNum(acc.particles.rate)}</float>`);
      lines.push(`\t\t\t\t\t\t<NumberRange name="Lifetime">${fmtNum(acc.particles.minLife)} ${fmtNum(acc.particles.maxLife)} </NumberRange>`);
      lines.push(`\t\t\t\t\t\t<NumberRange name="Speed">${fmtNum(acc.particles.minSpeed)} ${fmtNum(acc.particles.maxSpeed)} </NumberRange>`);
      lines.push('\t\t\t\t\t\t<float name="LightEmission">1</float>');
      lines.push('\t\t\t\t\t</Properties>');
      lines.push('\t\t\t\t</Item>');
    }
    lines.push('\t\t\t</Item>');
  }
  lines.push('\t\t</Item>');

  lines.push(`\t\t<Item class="Highlight" referent="${makeRef(`${npcSpec.name}:Highlight`)}">`);
  lines.push('\t\t\t<Properties>');
  lines.push('\t\t\t\t<string name="Name">SilhouetteHighlight</string>');
  lines.push(`\t\t\t\t<Ref name="Adornee">${modelRef}</Ref>`);
  lines.push(`\t\t\t\t<token name="DepthMode">${ROBLOX_ENUM_TOKENS.HighlightDepthMode.Occluded}</token>`);
  lines.push(xmlColor3('FillColor', primaryCol, '\t\t\t\t'));
  lines.push('\t\t\t\t<float name="FillTransparency">0.9</float>');
  lines.push(xmlColor3('OutlineColor', secondaryCol, '\t\t\t\t'));
  lines.push('\t\t\t\t<float name="OutlineTransparency">0.35</float>');
  lines.push('\t\t\t</Properties>');
  lines.push('\t\t</Item>');

  lines.push(`\t\t<Item class="Humanoid" referent="${makeRef(`${npcSpec.name}:Humanoid`)}">`);
  lines.push('\t\t\t<Properties>');
  lines.push('\t\t\t\t<string name="Name">Humanoid</string>');
  lines.push(`\t\t\t\t<token name="RigType">${ROBLOX_ENUM_TOKENS.HumanoidRigType.R15}</token>`);
  lines.push(`\t\t\t\t<float name="HipHeight">${fmtNum(npcSpec.hipHeight)}</float>`);
  lines.push('\t\t\t\t<float name="WalkSpeed">8</float>');
  lines.push(`\t\t\t\t<token name="DisplayDistanceType">${ROBLOX_ENUM_TOKENS.HumanoidDisplayDistanceType.None}</token>`);
  lines.push('\t\t\t</Properties>');
  lines.push(`\t\t\t<Item class="Animator" referent="${makeRef(`${npcSpec.name}:Animator`)}">`);
  lines.push('\t\t\t\t<Properties>');
  lines.push('\t\t\t\t\t<string name="Name">Animator</string>');
  lines.push('\t\t\t\t</Properties>');
  lines.push('\t\t\t</Item>');
  for (const ik of npcSpec.ikControls) {
    lines.push(`\t\t\t<Item class="IKControl" referent="${makeRef(`${npcSpec.name}:IK:${ik.name}`)}">`);
    lines.push('\t\t\t\t<Properties>');
    lines.push(`\t\t\t\t\t<string name="Name">${escapeXmlText(ik.name)}</string>`);
    lines.push(`\t\t\t\t\t<token name="Type">${ROBLOX_ENUM_TOKENS.IKControlType[ik.type] ?? 1}</token>`);
    lines.push(`\t\t\t\t\t<Ref name="ChainRoot">${partRefs.get(ik.chainRoot)}</Ref>`);
    lines.push(`\t\t\t\t\t<Ref name="EndEffector">${partRefs.get(ik.endEffector)}</Ref>`);
    lines.push(`\t\t\t\t\t<float name="SmoothTime">${fmtNum(ik.smoothTime)}</float>`);
    lines.push(`\t\t\t\t\t<float name="Weight">${fmtNum(ik.weight)}</float>`);
    lines.push('\t\t\t\t\t<bool name="Enabled">false</bool>');
    lines.push('\t\t\t\t</Properties>');
    lines.push('\t\t\t</Item>');
  }
  lines.push('\t\t</Item>');

  lines.push(`\t\t<Item class="Script" referent="${makeRef(`${npcSpec.name}:NPCBrain`)}">`);
  lines.push('\t\t\t<Properties>');
  lines.push('\t\t\t\t<string name="Name">NPCBrain</string>');
  lines.push('\t\t\t\t<bool name="Disabled">false</bool>');
  lines.push('\t\t\t\t<token name="RunContext">0</token>');
  lines.push(`\t\t\t\t<ProtectedString name="Source">${wrapCdata(brainSource)}</ProtectedString>`);
  lines.push('\t\t\t</Properties>');
  lines.push('\t\t</Item>');

  lines.push('\t</Item>');
  lines.push('</roblox>');
  lines.push('');
  return lines.join('\n');
}

function buildNpcBundle(opts = {}) {
  const bp = buildNpcBlueprint(opts);
  if (!bp.ok) return bp;
  const brainLuau = generateNpcBrainLuau(bp.npcSpec);
  const builderLuau = generateNpcBuilderLuau(bp.npcSpec, brainLuau);
  const rbxmxXml = compileNpcToRbxmx(bp.npcSpec, brainLuau);
  return {
    ok: true,
    npcSpec: bp.npcSpec,
    brainLuau,
    builderLuau,
    rbxmxXml,
    hashes: {
      brainSha256: sha256Hex(brainLuau),
      builderSha256: sha256Hex(builderLuau),
      rbxmxSha256: sha256Hex(rbxmxXml),
    },
  };
}

function cfFrom12(c) {
  return {
    pos: [c[0], c[1], c[2]],
    rot: [c[3], c[4], c[5], c[6], c[7], c[8], c[9], c[10], c[11]],
  };
}

function verifyNpcCertificate(bundle, { challenge = NPC_CHALLENGE_SPEC } = {}) {
  const spec = bundle && bundle.npcSpec;
  if (!spec) {
    const ob = makeObligation('O1_R15_TOPOLOGY_ACYCLIC', false, { detail: 'Missing npcSpec.' });
    return finalizeCertificate('npc_character', [ob], ['primary_kernel:npc_r15'], {
      verificationConfig: challenge,
    });
  }

  const parts = Array.isArray(spec.parts) ? spec.parts : [];
  const joints = Array.isArray(spec.joints) ? spec.joints : [];
  const accessories = Array.isArray(spec.accessories) ? spec.accessories : [];
  const partMap = new Map(parts.map((p) => [p.name, p]));
  const groundY = Array.isArray(spec.origin) ? spec.origin[1] : NaN;

  // O1: Canonical R15 topology & acyclic tree
  const nodeIds = parts.map((p) => p.name);
  const edges = joints.map((j) => ({ from: j.part0, to: j.part1 }));
  const tree = analyzeKinematicTree(nodeIds, edges, 'HumanoidRootPart');
  const namesMatch = parts.length === CANONICAL_R15_PARTS.length && CANONICAL_R15_PARTS.every((n) => partMap.has(n));
  const jointByName = new Map(joints.map((j) => [j.name, j]));
  const jointsMatch = joints.length === CANONICAL_R15_JOINTS.length && CANONICAL_R15_JOINTS.every(([n, p0, p1]) => {
    const j = jointByName.get(n);
    return j && j.part0 === p0 && j.part1 === p1;
  });
  const o1Pass = Boolean(tree.ok && namesMatch && jointsMatch);
  const o1 = makeObligation('O1_R15_TOPOLOGY_ACYCLIC', o1Pass, {
    metric: { partCount: parts.length, jointCount: joints.length, treeOk: tree.ok },
    threshold: { partCount: CANONICAL_R15_PARTS.length, jointCount: CANONICAL_R15_JOINTS.length },
    detail: o1Pass ? '16 canonical R15 parts and 15 Motor6D joints form a single-root acyclic tree.' : 'R15 topology mismatch or cycle detected.',
  });

  // O2: SO(3) orthogonality & Motor6D C0/C1 seam closure
  let maxOrtho = 0;
  let maxSeamPos = 0;
  let maxSeamRot = 0;
  for (const p of parts) {
    const cf = cfFrom12(p.worldCFrame.cframe12);
    maxOrtho = Math.max(maxOrtho, mat3OrthoError(cf.rot));
  }
  for (const j of joints) {
    const p0 = partMap.get(j.part0);
    const p1 = partMap.get(j.part1);
    if (!p0 || !p1) continue;
    const p0Cf = cfFrom12(p0.worldCFrame.cframe12);
    const p1Cf = cfFrom12(p1.worldCFrame.cframe12);
    const c0Cf = cfFrom12(j.c0.cframe12);
    const c1Cf = cfFrom12(j.c1.cframe12);
    maxOrtho = Math.max(maxOrtho, mat3OrthoError(c0Cf.rot), mat3OrthoError(c1Cf.rot));
    const res = cframeResidual(cframeMul(p0Cf, c0Cf), cframeMul(p1Cf, c1Cf));
    maxSeamPos = Math.max(maxSeamPos, res.posError);
    maxSeamRot = Math.max(maxSeamRot, res.rotErrorRad);
  }
  for (const a of accessories) {
    maxOrtho = Math.max(maxOrtho, mat3OrthoError(cfFrom12(a.worldCFrame.cframe12).rot));
  }
  const o2Ok = maxOrtho <= challenge.orthoTolerance && maxSeamPos <= challenge.seamTolerance && maxSeamRot <= challenge.seamTolerance;
  const o2 = makeObligation('O2_SO3_AND_MOTOR6D_CLOSURE', o2Ok, {
    metric: { maxOrtho, maxSeamPos, maxSeamRot },
    threshold: { ortho: challenge.orthoTolerance, seam: challenge.seamTolerance },
    detail: o2Ok ? 'All part/joint/accessory transforms lie in SO(3) with exact Motor6D closure.' : 'SO(3) or Motor6D closure tolerance exceeded.',
  });

  // O3: Exact Ground, HipHeight, and Non-Overlap Theorem
  const hrp = partMap.get('HumanoidRootPart');
  const lf = partMap.get('LeftFoot');
  const rf = partMap.get('RightFoot');
  const lfBot = lf ? lf.worldCFrame.position[1] - lf.size[1] * 0.5 : NaN;
  const rfBot = rf ? rf.worldCFrame.position[1] - rf.size[1] * 0.5 : NaN;
  const minFootBottom = Math.min(lfBot, rfBot);
  const footGroundErr = Math.abs(minFootBottom - groundY);
  const expectedHip = hrp ? (hrp.worldCFrame.position[1] - groundY - hrp.size[1] * 0.5) : NaN;
  const hipErr = Math.abs(spec.hipHeight - expectedHip);
  let maxLegOverlap = 0;
  for (const side of ['Left', 'Right']) {
    const u = partMap.get(`${side}UpperLeg`);
    const l = partMap.get(`${side}LowerLeg`);
    const f = partMap.get(`${side}Foot`);
    if (u && l && f) {
      const uMin = u.worldCFrame.position[1] - u.size[1] * 0.5;
      const lMax = l.worldCFrame.position[1] + l.size[1] * 0.5;
      const lMin = l.worldCFrame.position[1] - l.size[1] * 0.5;
      const fMax = f.worldCFrame.position[1] + f.size[1] * 0.5;
      maxLegOverlap = Math.max(maxLegOverlap, lMax - uMin, fMax - lMin);
    }
  }
  const bootSoles = accessories.filter((a) => a.name.startsWith('BootSole'));
  const bootUnderflow = bootSoles.reduce((mx, b) => Math.max(mx, groundY - (b.worldCFrame.position[1] - b.size[1] * 0.5)), 0);
  const o3Ok =
    Number.isFinite(footGroundErr) && footGroundErr <= challenge.groundTolerance &&
    Number.isFinite(hipErr) && hipErr <= challenge.groundTolerance &&
    maxLegOverlap <= challenge.groundTolerance &&
    bootUnderflow <= challenge.groundTolerance;
  const o3 = makeObligation('O3_EXACT_GROUND_HIPHEIGHT_NONOVERLAP', o3Ok, {
    metric: { footGroundErr, hipErr, maxLegOverlap, bootUnderflow },
    threshold: challenge.groundTolerance,
    detail: o3Ok ? 'Feet flush with groundY, exact HipHeight, zero leg overlap, boot soles non-protruding.' : 'Grounding, HipHeight, or leg overlap violation.',
  });

  // O4: Accessory Physics Safety
  const badAccs = accessories.filter((a) => !partMap.has(a.parentPart) || a.massless !== true || a.canCollide !== false || a.anchored !== false);
  const o4Ok = accessories.length >= challenge.minAccessories && badAccs.length === 0;
  const o4 = makeObligation('O4_ACCESSORY_PHYSICS_SAFETY', o4Ok, {
    metric: { accessoryCount: accessories.length, badCount: badAccs.length },
    threshold: { minAccessories: challenge.minAccessories, badCount: 0 },
    detail: o4Ok ? `${accessories.length} sculpted accessories are welded, Massless=true, CanCollide=false, Anchored=false.` : 'Accessory count or physics safety violation.',
  });

  // O5: Luau Brain & Builder Safety + FSM
  const brainAnalysis = analyzeLuau(bundle.brainLuau || '', { scriptType: 'Script' });
  const builderAnalysis = analyzeLuau(bundle.builderLuau || '', { scriptType: 'ModuleScript' });
  const brainAmbig = detectLuauAmbiguousParenSyntax(bundle.brainLuau || '');
  const builderAmbig = detectLuauAmbiguousParenSyntax(bundle.builderLuau || '');
  const missingStates = challenge.requiredStates.filter((s) => !(bundle.brainLuau || '').includes(`"${s}"`));
  const o5Ok =
    brainAnalysis.valid && brainAnalysis.counts.warnings === 0 &&
    builderAnalysis.valid && builderAnalysis.counts.warnings === 0 &&
    brainAmbig.length === 0 && builderAmbig.length === 0 &&
    missingStates.length === 0;
  const o5 = makeObligation('O5_LUAU_BRAIN_SAFETY_AND_FSM', o5Ok, {
    metric: {
      brainErrors: brainAnalysis.counts.errors,
      brainWarnings: brainAnalysis.counts.warnings,
      builderErrors: builderAnalysis.counts.errors,
      builderWarnings: builderAnalysis.counts.warnings,
      ambiguousSyntaxCount: brainAmbig.length + builderAmbig.length,
      missingStates,
    },
    threshold: { errors: 0, warnings: 0, ambiguousSyntaxCount: 0 },
    detail: o5Ok ? 'Brain & builder pass --!strict static checks, zero ambiguous-( syntax, all 4 FSM states present.' : 'Luau analysis, syntax, or FSM state failure.',
  });

  // O6: Basic XML framing & digest check (deep ref/CDATA cross-check runs in O7 independent checker)
  const xmlText = String(bundle.rbxmxXml || '');
  const hasRoot = xmlText.startsWith('<roblox ') && xmlText.includes(`version="${challenge.robloxXmlVersion}"`) && xmlText.trimEnd().endsWith('</roblox>');
  const o6Ok = hasRoot && xmlText.includes('<Item class="Model"') && xmlText.includes('<Item class="Humanoid"');
  const o6 = makeObligation('O6_RBXMX_XML_AND_REF_INTEGRITY', o6Ok, {
    metric: { xmlBytes: Buffer.byteLength(xmlText, 'utf8'), xmlSha256: sha256Hex(xmlText) },
    detail: o6Ok ? 'Standalone .rbxmx root and core Model/Humanoid XML framing valid.' : 'Invalid .rbxmx framing.',
  });

  // O7: Zero-dependency independent checker cross-verification
  const indep = independentCheckNpcBundle(bundle, challenge);
  const o7 = makeObligation('O7_DUAL_KERNEL_PARITY', indep.ok, {
    metric: indep.metrics,
    detail: indep.ok ? 'Independent zero-require verifier agreed on all 8 NPC, sword, and .rbxmx invariants.' : `Independent checker refuted: ${indep.failures.join('; ')}`,
    counterexample: indep.ok ? null : indep.failures,
  });

  // O8: Sword grip length, floor clearance, Trail attachment integrity, and OBB SAT non-intersection
  const scale = typeof spec.scale === 'number' && spec.scale > 0 ? spec.scale : 1;
  const minSwordLength = (challenge.minSwordLengthAtScale1 ?? 4.0) * scale;
  const minSwordClearance = (challenge.minSwordFloorClearanceAtScale1 ?? 0.15) * scale;
  const swordParts = accessories.filter((a) => a && typeof a.name === 'string' && a.name.startsWith('Sword'));
  const accMap = new Map(accessories.map((a) => [a.name, a]));
  const pommel = accMap.get('SwordPommel');
  const tip = accMap.get('SwordBladeTip');
  const bladeCore = accMap.get('SwordBladeCore');
  const swordLength = (pommel && tip)
    ? Math.hypot(
        tip.worldCFrame.position[0] - pommel.worldCFrame.position[0],
        tip.worldCFrame.position[1] - pommel.worldCFrame.position[1],
        tip.worldCFrame.position[2] - pommel.worldCFrame.position[2]
      )
    : 0;
  let minSwordClearanceY = Infinity;
  for (const sp of swordParts) {
    const m = cf12ToMat4(sp.worldCFrame.cframe12);
    if (!m) continue;
    const hh = sp.shape === 'Ball'
      ? Math.min(sp.size[0], sp.size[1], sp.size[2]) * 0.5
      : (sp.shape === 'Cylinder'
          ? Math.abs(m[4]) * sp.size[0] * 0.5 + Math.sqrt(Math.max(0, 1 - m[4] * m[4])) * Math.min(sp.size[1], sp.size[2]) * 0.5
          : Math.abs(m[4]) * sp.size[0] * 0.5 + Math.abs(m[5]) * sp.size[1] * 0.5 + Math.abs(m[6]) * sp.size[2] * 0.5);
    const bot = m[7] - hh;
    minSwordClearanceY = Math.min(minSwordClearanceY, bot - groundY);
  }
  const collisions = [];
  for (const bName of ['SwordBladeCore', 'SwordBladeTip']) {
    const bAcc = accMap.get(bName);
    if (!bAcc) continue;
    const bMat = cf12ToMat4(bAcc.worldCFrame.cframe12);
    if (!bMat) continue;
    const bBox = obbFromMat4AndSize(bMat, bAcc.size);
    for (const bodyName of ['UpperTorso', 'Head']) {
      const bodyPart = partMap.get(bodyName);
      if (!bodyPart) continue;
      const yMat = cf12ToMat4(bodyPart.worldCFrame.cframe12);
      if (!yMat) continue;
      if (obbOverlapIndep(bBox, obbFromMat4AndSize(yMat, bodyPart.size))) {
        collisions.push(`${bName}<->${bodyName}`);
      }
    }
  }
  const hasTrailAtts = Boolean(
    bladeCore &&
    bladeCore.trail &&
    Array.isArray(bladeCore.attachments) &&
    bladeCore.attachments.some((a) => a.name === bladeCore.trail.att0) &&
    bladeCore.attachments.some((a) => a.name === bladeCore.trail.att1)
  );
  const o8Ok =
    swordParts.length >= 10 &&
    swordLength >= minSwordLength &&
    Number.isFinite(minSwordClearanceY) && minSwordClearanceY >= minSwordClearance - challenge.groundTolerance &&
    collisions.length === 0 &&
    hasTrailAtts;
  const o8 = makeObligation('O8_SWORD_GRIP_AND_CLEARANCE', o8Ok, {
    metric: {
      swordPartCount: swordParts.length,
      swordLength,
      minSwordClearanceY: Number.isFinite(minSwordClearanceY) ? minSwordClearanceY : null,
      collisionCount: collisions.length,
      hasTrailAtts,
    },
    threshold: {
      minSwordPartCount: 10,
      minSwordLength,
      minSwordClearance,
      collisionCount: 0,
    },
    detail: o8Ok
      ? 'SE(3) sword meets length, floor clearance, Trail attachment, and OBB SAT non-intersection invariants.'
      : 'Sword length, clearance, attachment, or torso/head SAT collision violation.',
    counterexample: collisions.length > 0 ? collisions : null,
  });

  const artifactDigest = {
    name: spec.name,
    style: spec.style,
    scale: spec.scale,
    hipHeight: spec.hipHeight,
    origin: spec.origin,
    partCount: parts.length,
    jointCount: joints.length,
    accessoryCount: accessories.length,
    swordPartCount: swordParts.length,
    brainSha256: sha256Hex(bundle.brainLuau || ''),
    builderSha256: sha256Hex(bundle.builderLuau || ''),
    rbxmxSha256: sha256Hex(xmlText),
  };
  const axioms = [
    'primary_kernel:npc_r15_topology_and_seams',
    'primary_kernel:npc_ground_and_hipheight',
    'primary_kernel:npc_luau_strict_and_fsm',
    'primary_kernel:npc_sword_sat_clearance',
    ...(indep.ok ? ['secondary_kernel:independent_npc_v1'] : []),
  ];
  const cert = finalizeCertificate(
    'npc_character',
    [o1, o2, o3, o4, o5, o6, o7, o8],
    axioms,
    {
      verificationConfig: challenge,
      independentCheck: indep,
      artifactDigest,
    }
  );
  return cert;
}

function replayNpcCertificate(cert, bundle) {
  if (!cert || typeof cert !== 'object' || !cert.digestSha256) {
    return { ok: false, tampered: true, reason: 'missing_certificate_digest' };
  }
  const recomputed = verifyNpcCertificate(bundle, { challenge: cert.verificationConfig || NPC_CHALLENGE_SPEC });
  const digestMatch = recomputed.digestSha256 === cert.digestSha256;
  const statusMatch = recomputed.status === cert.status;
  return {
    ok: Boolean(recomputed.status === 'CERTIFIED' && digestMatch && statusMatch),
    tampered: !(digestMatch && statusMatch),
    recomputedStatus: recomputed.status,
    recomputedDigestSha256: recomputed.digestSha256,
    expectedDigestSha256: cert.digestSha256,
    independentOk: recomputed.independentCheck.ok,
  };
}

function postBridgeJson(port, reqPath, body, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body || {});
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method: 'POST',
        path: reqPath,
        headers: {
          Host: `127.0.0.1:${port}`,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = text ? JSON.parse(text) : {};
          } catch {
            json = { ok: false, raw: text.slice(0, 400) };
          }
          resolve({ status: res.statusCode || 0, json });
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error(`Bridge timeout after ${timeoutMs}ms`)));
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

async function sendBridgeCmd(port, action, params = {}, timeoutMs = 20000) {
  const res = await postBridgeJson(port, '/relay/command', { action, params, timeoutMs }, timeoutMs + 3000);
  if (res.status !== 200 || !res.json || !res.json.ok) {
    throw new Error(`${action} failed (HTTP ${res.status}): ${JSON.stringify(res.json)}`);
  }
  return res.json.data;
}

function buildEnumParityCheckLuau() {
  const checks = [];
  for (const [enumName, map] of Object.entries(ROBLOX_ENUM_TOKENS)) {
    for (const [itemName, expectedVal] of Object.entries(map)) {
      checks.push(`check("${enumName}", "${itemName}", ${expectedVal})`);
    }
  }
  return [
    'local HttpService = game:GetService("HttpService")',
    'local mismatches = {}',
    'local checked = 0',
    'local function check(enumName, itemName, expected)',
    '\tlocal enumObj = Enum[enumName]',
    '\tlocal item = enumObj and enumObj[itemName]',
    '\tchecked += 1',
    '\tif not item or item.Value ~= expected then',
    '\t\ttable.insert(mismatches, { enumName = enumName, itemName = itemName, expected = expected, actual = item and item.Value or nil })',
    '\tend',
    'end',
    ...checks,
    'return HttpService:JSONEncode({ checked = checked, mismatches = mismatches })',
  ].join('\n');
}

function stripStrictHeaderForLoadstring(luauSource) {
  return String(luauSource || '').replace(/^--!strict\s*\r?\n/, '');
}

async function spawnNpcInLiveStudio({
  port = 38890,
  npcBundle,
  parentPath = 'Workspace',
  position = [5.5, 0, 10.5],
  lookAt = [0, 0, 10.5],
  focusCamera = true,
} = {}) {
  const spec = npcBundle.npcSpec;
  const rootY = roundFixed(position[1] + 3.5 * spec.scale, 6);

  // 1. Check live Roblox Studio Enum token parity against ROBLOX_ENUM_TOKENS
  const enumRes = await sendBridgeCmd(port, 'run_luau', {
    code: buildEnumParityCheckLuau(),
    label: 'Verify NPC Enum Tokens',
  }, 15000);
  const enumReport = enumRes && enumRes.result ? JSON.parse(enumRes.result) : { checked: 0, mismatches: [{ error: 'no_result' }] };

  // 2. Verify NPCBrain compiles via Studio loadstring and every math.* symbol exists in live Luau
  const brainBody = stripStrictHeaderForLoadstring(npcBundle.brainLuau);
  const brainBracket = chooseLongBracket(brainBody);
  const mathRefs = Array.from(new Set(Array.from(brainBody.matchAll(/\bmath\.([A-Za-z_][A-Za-z0-9_]*)\b/g), (m) => m[1])));
  const brainCheckLuau = [
    'local HttpService = game:GetService("HttpService")',
    `local src = ${brainBracket.open}\n${brainBody}${brainBracket.close}`,
    'local fn, err = loadstring(src)',
    'local missingMath = {}',
    ...mathRefs.map((fnName) => `if math[${JSON.stringify(fnName)}] == nil then table.insert(missingMath, ${JSON.stringify(fnName)}) end`),
    'return HttpService:JSONEncode({ compiled = fn ~= nil, compileError = err and tostring(err) or nil, mathChecked = ' + mathRefs.length + ', missingMath = missingMath })',
  ].join('\n');
  const brainCheckRes = await sendBridgeCmd(port, 'run_luau', {
    code: brainCheckLuau,
    label: 'Verify NPCBrain Compile and Math APIs',
  }, 15000);
  const brainReport = brainCheckRes && brainCheckRes.result
    ? JSON.parse(brainCheckRes.result)
    : { compiled: false, compileError: 'no_result', mathChecked: 0, missingMath: ['no_result'] };

  // 3. Replace existing NPC & spawn freshly from generated builder inside Studio
  const builderBody = stripStrictHeaderForLoadstring(npcBundle.builderLuau);
  const spawnLuau = [
    'local Selection = game:GetService("Selection")',
    `local parentObj = game:FindFirstChild(${JSON.stringify(parentPath)}) or workspace`,
    `local existing = parentObj:FindFirstChild(${JSON.stringify(spec.name)})`,
    'if existing then existing:Destroy() end',
    'local buildNpc = (function()',
    builderBody,
    'end)()',
    `local targetPos = Vector3.new(${position[0]}, ${rootY}, ${position[2]})`,
    `local lookPos = Vector3.new(${lookAt[0]}, ${rootY}, ${lookAt[2]})`,
    'local spawnCF = CFrame.lookAt(targetPos, lookPos)',
    'local model = buildNpc(parentObj, spawnCF)',
    'Selection:Set({ model })',
    focusCamera
      ? [
          'if workspace.CurrentCamera then',
          '\tlocal cam = workspace.CurrentCamera',
          '\tlocal fwd = spawnCF.LookVector',
          '\tlocal right = spawnCF.RightVector',
          '\tlocal lookTarget = targetPos + Vector3.new(0, 0.35, 0)',
          '\tlocal camPos = targetPos + fwd * 8.2 + right * 3.8 + Vector3.new(0, 1.4, 0)',
          '\tcam.CameraType = Enum.CameraType.Fixed',
          '\tcam.Focus = CFrame.new(lookTarget)',
          '\tcam.CFrame = CFrame.lookAt(camPos, lookTarget)',
          '\ttask.wait(0.05)',
          '\tcam.Focus = CFrame.new(lookTarget)',
          '\tcam.CFrame = CFrame.lookAt(camPos, lookTarget)',
          'end',
        ].join('\n')
      : '',
    'return model:GetFullName()',
  ].filter(Boolean).join('\n');

  let spawnRes;
  try {
    spawnRes = await sendBridgeCmd(port, 'run_luau', {
      code: spawnLuau,
      label: `Spawn NPC ${spec.name}`,
    }, 20000);
  } catch (err) {
    if (!/compile error/i.test(String(err.message))) throw err;
    const untypedErr = new Error(`Studio loadstring compile error: ${err.message}`);
    untypedErr.code = 'STUDIO_LOADSTRING_COMPILE';
    throw untypedErr;
  }

  // 4. Verify live viewport frustum visibility after Edit camera settles
  const visLuau = [
    'task.wait(0.15)',
    'local HttpService = game:GetService("HttpService")',
    `local parentObj = game:FindFirstChild(${JSON.stringify(parentPath)}) or workspace`,
    `local npc = parentObj:FindFirstChild(${JSON.stringify(spec.name)})`,
    'local cam = workspace.CurrentCamera',
    'if not npc or not cam then return HttpService:JSONEncode({ ok = false, reason = "missing_npc_or_camera" }) end',
    'local bbCf, bbSz = npc:GetBoundingBox()',
    'local acc = npc:FindFirstChild("Accessories")',
    'local landmarks = {',
    '\tHead = npc:FindFirstChild("Head"),',
    '\tUpperTorso = npc:FindFirstChild("UpperTorso"),',
    '\tLeftFoot = npc:FindFirstChild("LeftFoot"),',
    '\tRightFoot = npc:FindFirstChild("RightFoot"),',
    '\tSwordBladeTip = acc and acc:FindFirstChild("SwordBladeTip") or nil,',
    '}',
    'local vpSize = cam.ViewportSize',
    'local projected = {}',
    'local allOnScreen = true',
    'local minNormY = 2',
    'local maxNormY = -1',
    'for k, part in landmarks do',
    '\tif part and part:IsA("BasePart") then',
    '\t\tlocal sp, onScreen = cam:WorldToViewportPoint(part.Position)',
    '\t\tlocal nx = if vpSize.X > 0 then sp.X / vpSize.X else -1',
    '\t\tlocal ny = if vpSize.Y > 0 then sp.Y / vpSize.Y else -1',
    '\t\tif not onScreen or sp.Z <= 0 or nx < 0 or nx > 1 or ny < 0 or ny > 1 then allOnScreen = false end',
    '\t\tif ny < minNormY then minNormY = ny end',
    '\t\tif ny > maxNormY then maxNormY = ny end',
    '\t\tprojected[k] = { onScreen = onScreen, nx = nx, ny = ny, depth = sp.Z }',
    '\telse',
    '\t\tallOnScreen = false',
    '\t\tprojected[k] = { missing = true }',
    '\tend',
    'end',
    'local cSp, cOn = cam:WorldToViewportPoint(bbCf.Position)',
    'projected.bboxCenter = { onScreen = cOn, nx = if vpSize.X > 0 then cSp.X / vpSize.X else -1, ny = if vpSize.Y > 0 then cSp.Y / vpSize.Y else -1, depth = cSp.Z }',
    'if not cOn or cSp.Z <= 0 then allOnScreen = false end',
    'local dir = (bbCf.Position - cam.CFrame.Position).Unit',
    'local lookDot = cam.CFrame.LookVector:Dot(dir)',
    'local vpHFrac = if maxNormY > minNormY then (maxNormY - minNormY) else 0',
    'return HttpService:JSONEncode({',
    '\tok = allOnScreen and lookDot > 0.90 and vpHFrac >= 0.25 and vpHFrac <= 0.95,',
    '\tcamPos = { cam.CFrame.Position.X, cam.CFrame.Position.Y, cam.CFrame.Position.Z },',
    '\tcamFocus = { cam.Focus.Position.X, cam.Focus.Position.Y, cam.Focus.Position.Z },',
    '\tcamLook = { cam.CFrame.LookVector.X, cam.CFrame.LookVector.Y, cam.CFrame.LookVector.Z },',
    '\tviewport = { vpSize.X, vpSize.Y },',
    '\tbboxCenter = { bbCf.Position.X, bbCf.Position.Y, bbCf.Position.Z },',
    '\tbboxSize = { bbSz.X, bbSz.Y, bbSz.Z },',
    '\tlookDot = lookDot,',
    '\tallLandmarksOnScreen = allOnScreen,',
    '\tviewportHeightFrac = vpHFrac,',
    '\tprojected = projected,',
    '})',
  ].join('\n');
  const visRes = await sendBridgeCmd(port, 'run_luau', {
    code: visLuau,
    label: 'Verify NPC Camera Frustum Visibility',
  }, 15000);
  const visibilityReport = visRes && visRes.result
    ? JSON.parse(visRes.result)
    : { ok: false, reason: 'no_visibility_result' };

  const targetPath = `${parentPath}/${spec.name}`;
  const [treeRes, rigRes, consoleRes] = await Promise.all([
    sendBridgeCmd(port, 'get_tree', { path: targetPath, depth: 3 }, 10000),
    sendBridgeCmd(port, 'rig_inspect', { path: targetPath }, 10000),
    sendBridgeCmd(port, 'console_output', { level: 'error', limit: 20, clear: false }, 10000),
  ]);

  const expectedTotalParts = spec.parts.length + spec.accessories.length;
  const errorLogs = consoleRes && Array.isArray(consoleRes.logs) ? consoleRes.logs : [];
  const npcErrorLogs = errorLogs.filter((entry) => !/Unable to load plugin icon:/i.test(String(entry && entry.message ? entry.message : entry)));
  const checks = {
    rigTypeR15: Boolean(rigRes && rigRes.rigType === 'R15'),
    hipHeightMatch: Boolean(rigRes && Math.abs((rigRes.hipHeight || 0) - spec.hipHeight) < 1e-3),
    jointCountMatch: Boolean(rigRes && Array.isArray(rigRes.joints) && rigRes.joints.length === spec.joints.length),
    partCountMatch: Boolean(rigRes && Array.isArray(rigRes.parts) && rigRes.parts.length === expectedTotalParts),
    hasAnimator: Boolean(rigRes && rigRes.hasAnimator === true),
    ikControlMatch: Boolean(rigRes && Array.isArray(rigRes.ikControls) && rigRes.ikControls.length === spec.ikControls.length),
    consoleErrorFree: npcErrorLogs.length === 0,
    enumTokensMatch: Boolean(enumReport && Array.isArray(enumReport.mismatches) && enumReport.mismatches.length === 0),
    brainCompilesAndApisExist: Boolean(brainReport && brainReport.compiled === true && Array.isArray(brainReport.missingMath) && brainReport.missingMath.length === 0),
    npcInCameraFrustum: Boolean(visibilityReport && visibilityReport.ok === true),
  };

  return {
    ok: Object.values(checks).every(Boolean),
    spawnedPath: spawnRes && spawnRes.result ? spawnRes.result : targetPath,
    position,
    rootY,
    lookAt,
    checks,
    enumReport,
    brainReport,
    visibilityReport,
    rigSummary: {
      rigType: rigRes && rigRes.rigType,
      hipHeight: rigRes && rigRes.hipHeight,
      partCount: rigRes && rigRes.parts ? rigRes.parts.length : 0,
      jointCount: rigRes && rigRes.joints ? rigRes.joints.length : 0,
      ikControlCount: rigRes && rigRes.ikControls ? rigRes.ikControls.length : 0,
      hasAnimator: Boolean(rigRes && rigRes.hasAnimator),
    },
    consoleErrorCount: consoleRes ? (consoleRes.count ?? 0) : null,
    npcConsoleErrorCount: npcErrorLogs.length,
    consoleErrors: errorLogs,
    treeOk: Boolean(treeRes && treeRes.name === spec.name),
  };
}

module.exports = {
  NPC_CHALLENGE_SPEC,
  NPC_STYLES,
  NPC_STYLE_NAMES,
  ROBLOX_ENUM_TOKENS,
  R15_PROPORTION_PARTS,
  R15_PROPORTION_JOINTS,
  buildNpcBlueprint,
  generateNpcBrainLuau,
  generateNpcBuilderLuau,
  compileNpcToRbxmx,
  buildNpcBundle,
  verifyNpcCertificate,
  replayNpcCertificate,
  spawnNpcInLiveStudio,
};
