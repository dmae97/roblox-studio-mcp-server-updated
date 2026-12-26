'use strict';

const path = require('path');
const {
  isFiniteNum,
  isFiniteVec3,
  roundFixed,
  cframeFromEulerXYZ,
  cframeFromComponents,
  cframeToComponents,
  mat3OrthoError,
  mat3Det,
} = require('./math-kernel');

const ASSET_STYLES = Object.freeze(['stylized', 'realistic', 'scifi', 'fantasy', 'lowpoly']);

const STYLE_PALETTES = {
  stylized: {
    wood: { material: 'WoodPlanks', color: [148, 96, 56] },
    stone: { material: 'Slate', color: [118, 124, 134] },
    metal: { material: 'Metal', color: [188, 198, 212] },
    foliage: { material: 'Grass', color: [72, 168, 86] },
    accent: { material: 'SmoothPlastic', color: [0, 162, 255] },
    glow: { material: 'Neon', color: [0, 210, 255] },
    glass: { material: 'Glass', color: [165, 224, 255] },
    fabric: { material: 'Fabric', color: [198, 68, 72] },
    gold: { material: 'Metal', color: [242, 196, 68] },
    dark: { material: 'SmoothPlastic', color: [48, 52, 62] },
  },
  realistic: {
    wood: { material: 'Wood', color: [112, 74, 46] },
    stone: { material: 'Cobblestone', color: [104, 102, 98] },
    metal: { material: 'CorrodedMetal', color: [142, 146, 152] },
    foliage: { material: 'LeafyGrass', color: [62, 114, 52] },
    accent: { material: 'Granite', color: [128, 76, 62] },
    glow: { material: 'Neon', color: [255, 196, 110] },
    glass: { material: 'Glass', color: [185, 205, 215] },
    fabric: { material: 'Fabric', color: [120, 48, 48] },
    gold: { material: 'Foil', color: [204, 164, 72] },
    dark: { material: 'Basalt', color: [52, 54, 58] },
  },
  scifi: {
    wood: { material: 'DiamondPlate', color: [78, 86, 102] },
    stone: { material: 'Concrete', color: [68, 76, 92] },
    metal: { material: 'Metal', color: [212, 222, 238] },
    foliage: { material: 'Neon', color: [38, 228, 178] },
    accent: { material: 'SmoothPlastic', color: [0, 178, 255] },
    glow: { material: 'Neon', color: [46, 240, 255] },
    glass: { material: 'ForceField', color: [78, 216, 255] },
    fabric: { material: 'SmoothPlastic', color: [42, 48, 66] },
    gold: { material: 'Neon', color: [255, 172, 48] },
    dark: { material: 'Metal', color: [30, 34, 44] },
  },
  fantasy: {
    wood: { material: 'Wood', color: [108, 68, 48] },
    stone: { material: 'Marble', color: [216, 210, 200] },
    metal: { material: 'Metal', color: [168, 174, 212] },
    foliage: { material: 'Grass', color: [84, 176, 134] },
    accent: { material: 'SmoothPlastic', color: [152, 92, 255] },
    glow: { material: 'Neon', color: [192, 118, 255] },
    glass: { material: 'Glass', color: [202, 168, 255] },
    fabric: { material: 'Fabric', color: [132, 48, 176] },
    gold: { material: 'Metal', color: [255, 208, 82] },
    dark: { material: 'Slate', color: [52, 46, 72] },
  },
  lowpoly: {
    wood: { material: 'SmoothPlastic', color: [162, 110, 68] },
    stone: { material: 'SmoothPlastic', color: [148, 154, 166] },
    metal: { material: 'SmoothPlastic', color: [198, 206, 218] },
    foliage: { material: 'SmoothPlastic', color: [92, 198, 92] },
    accent: { material: 'SmoothPlastic', color: [255, 132, 56] },
    glow: { material: 'Neon', color: [255, 224, 96] },
    glass: { material: 'Glass', color: [192, 232, 255] },
    fabric: { material: 'SmoothPlastic', color: [228, 76, 86] },
    gold: { material: 'SmoothPlastic', color: [255, 208, 64] },
    dark: { material: 'SmoothPlastic', color: [62, 68, 82] },
  },
};

const VALID_ROBLOX_MATERIALS = new Set([
  'Plastic', 'SmoothPlastic', 'Wood', 'WoodPlanks', 'Marble', 'Slate', 'Concrete',
  'Granite', 'Brick', 'Pebble', 'Cobblestone', 'CorrodedMetal', 'DiamondPlate',
  'Foil', 'Metal', 'Grass', 'LeafyGrass', 'Sand', 'Fabric', 'Ice', 'Snow',
  'Glass', 'Neon', 'ForceField', 'Basalt', 'CrackedLava', 'Rock', 'Sandstone',
]);

function partDef(name, size, offset, slot, extra = {}) {
  return {
    name,
    className: extra.className || 'Part',
    shape: extra.shape || 'Block',
    size,
    offset,
    eulerXYZ: extra.eulerXYZ || [0, 0, 0],
    slot,
    transparency: extra.transparency ?? 0,
    reflectance: extra.reflectance ?? 0,
    canCollide: extra.canCollide !== undefined ? extra.canCollide : true,
    anchored: extra.anchored,
    isPrimary: Boolean(extra.isPrimary),
    isWheel: Boolean(extra.isWheel),
    tags: Array.isArray(extra.tags) ? extra.tags : [],
    attributes: extra.attributes || {},
    overrideMaterial: extra.material || null,
    overrideColor: extra.color || null,
  };
}

const ASSET_PRESETS = {
  sword: {
    category: 'weapon',
    defaultStyle: 'stylized',
    description: 'Balanced heroic sword with fuller, crossguard, pommel, trail attachments, and glow light.',
    primaryPart: 'Handle',
    parts: [
      partDef('Handle', [0.35, 1.3, 0.35], [0, 0.65, 0], 'dark', { isPrimary: true }),
      partDef('Pommel', [0.5, 0.4, 0.5], [0, 0.15, 0], 'gold', { shape: 'Ball' }),
      partDef('Crossguard', [1.8, 0.3, 0.55], [0, 1.35, 0], 'gold'),
      partDef('Blade', [0.55, 4.2, 0.18], [0, 3.55, 0], 'metal', { reflectance: 0.2 }),
      partDef('Fuller', [0.16, 3.4, 0.24], [0, 3.35, 0], 'glow'),
      partDef('Tip', [0.55, 0.85, 0.18], [0, 6.075, 0], 'metal', { className: 'WedgePart' }),
    ],
    attachments: [
      { name: 'TrailBottom', parent: 'Blade', position: [0, -1.7, 0] },
      { name: 'TrailTop', parent: 'Blade', position: [0, 2.0, 0] },
    ],
    effects: [
      { className: 'Trail', parent: 'Blade', name: 'BladeTrail', properties: { Lifetime: 0.22, Attachment0Ref: 'TrailBottom', Attachment1Ref: 'TrailTop', LightEmission: 0.8 } },
      { className: 'PointLight', parent: 'Fuller', name: 'BladeGlow', properties: { Brightness: 1.4, Range: 6 } },
    ],
  },

  axe: {
    category: 'weapon',
    defaultStyle: 'fantasy',
    description: 'Double-headed battle axe with haft, pommel, and forged edges.',
    primaryPart: 'Handle',
    parts: [
      partDef('Handle', [0.34, 4.6, 0.34], [0, 2.3, 0], 'wood', { isPrimary: true }),
      partDef('Pommel', [0.55, 0.45, 0.55], [0, 0.2, 0], 'gold', { shape: 'Ball' }),
      partDef('AxeHead', [0.7, 1.2, 0.65], [0, 3.9, 0], 'dark'),
      partDef('EdgeLeft', [1.25, 1.85, 0.2], [-0.9, 3.9, 0], 'metal', { reflectance: 0.25 }),
      partDef('EdgeRight', [1.25, 1.85, 0.2], [0.9, 3.9, 0], 'metal', { reflectance: 0.25 }),
      partDef('TrimBand', [0.46, 0.35, 0.46], [0, 3.1, 0], 'gold'),
    ],
    attachments: [
      { name: 'TrailBottom', parent: 'EdgeLeft', position: [0, -0.7, 0] },
      { name: 'TrailTop', parent: 'EdgeLeft', position: [0, 0.7, 0] },
    ],
    effects: [
      { className: 'Trail', parent: 'EdgeLeft', name: 'SwingTrail', properties: { Lifetime: 0.2, Attachment0Ref: 'TrailBottom', Attachment1Ref: 'TrailTop', LightEmission: 0.6 } },
    ],
  },

  staff: {
    category: 'weapon',
    defaultStyle: 'fantasy',
    description: 'Arcane caster staff with crystal orb, floating halo ring, light, and sparkles.',
    primaryPart: 'Handle',
    parts: [
      partDef('Handle', [0.32, 5.2, 0.32], [0, 2.6, 0], 'wood', { isPrimary: true }),
      partDef('BaseCap', [0.48, 0.45, 0.48], [0, 0.225, 0], 'gold'),
      partDef('Cradle', [1.1, 0.35, 0.9], [0, 5.3, 0], 'gold'),
      partDef('CrystalOrb', [0.85, 1.1, 0.85], [0, 5.95, 0], 'glow', { shape: 'Ball', transparency: 0.1 }),
      partDef('HaloRing', [1.55, 0.14, 1.55], [0, 5.95, 0], 'accent', { eulerXYZ: [0.35, 0, 0.25], transparency: 0.15 }),
    ],
    attachments: [
      { name: 'OrbEmitter', parent: 'CrystalOrb', position: [0, 0, 0] },
    ],
    effects: [
      { className: 'PointLight', parent: 'CrystalOrb', name: 'ArcaneLight', properties: { Brightness: 2.2, Range: 12 } },
      { className: 'ParticleEmitter', parent: 'CrystalOrb', name: 'ArcaneSparks', properties: { Rate: 18, Lifetime: [0.6, 1.1], Speed: [1, 2.5], LightEmission: 1 } },
    ],
  },

  sci_fi_blaster: {
    category: 'weapon',
    defaultStyle: 'scifi',
    description: 'Sci-fi plasma blaster with receiver, barrel, optic scope, energy cell, and muzzle point.',
    primaryPart: 'Handle',
    parts: [
      partDef('Handle', [0.4, 1.1, 0.65], [0, 0.55, 0.6], 'dark', { isPrimary: true }),
      partDef('Receiver', [0.65, 0.95, 2.4], [0, 1.25, 0], 'metal'),
      partDef('Barrel', [1.9, 0.38, 0.38], [0, 1.35, -1.9], 'dark', { shape: 'Cylinder', eulerXYZ: [0, Math.PI / 2, 0] }),
      partDef('MuzzleGlow', [0.42, 0.42, 0.22], [0, 1.35, -2.9], 'glow'),
      partDef('Scope', [0.36, 0.36, 1.15], [0, 1.9, -0.15], 'dark'),
      partDef('EnergyCell', [0.72, 0.45, 0.95], [0, 1.22, 0.15], 'glow', { transparency: 0.15 }),
    ],
    attachments: [
      { name: 'Muzzle', parent: 'MuzzleGlow', position: [0, 0, -0.15] },
    ],
    effects: [
      { className: 'PointLight', parent: 'MuzzleGlow', name: 'MuzzleLight', properties: { Brightness: 1.6, Range: 8 } },
    ],
  },

  tree: {
    category: 'environment',
    defaultStyle: 'stylized',
    description: 'Layered stylized tree with root flare, tapered trunk, and 3-tier canopy.',
    primaryPart: 'Trunk',
    parts: [
      partDef('RootFlare', [2.6, 1.2, 2.6], [0, 0.6, 0], 'wood'),
      partDef('Trunk', [1.4, 8.5, 1.4], [0, 4.8, 0], 'wood', { isPrimary: true }),
      partDef('CanopyLower', [7.8, 3.0, 7.8], [0, 8.8, 0], 'foliage', { shape: 'Ball' }),
      partDef('CanopyMid', [6.2, 2.8, 6.2], [0.4, 11.0, -0.3], 'foliage', { shape: 'Ball' }),
      partDef('CanopyTop', [4.2, 2.6, 4.2], [-0.2, 12.8, 0.2], 'foliage', { shape: 'Ball' }),
    ],
  },

  rock_cluster: {
    category: 'environment',
    defaultStyle: 'realistic',
    description: 'Natural rock cluster with central boulder and 4 tilted outcrop stones.',
    primaryPart: 'MainBoulder',
    parts: [
      partDef('MainBoulder', [4.4, 3.2, 3.8], [0, 1.6, 0], 'stone', { isPrimary: true, eulerXYZ: [0.05, 0.3, -0.06] }),
      partDef('RockA', [2.4, 2.1, 2.2], [-2.1, 1.0, 0.8], 'stone', { eulerXYZ: [0.22, -0.4, 0.14] }),
      partDef('RockB', [2.2, 1.7, 2.6], [2.0, 0.85, -0.9], 'stone', { eulerXYZ: [-0.18, 0.65, 0.12] }),
      partDef('RockC', [1.7, 1.3, 1.8], [0.7, 0.65, 2.1], 'stone', { eulerXYZ: [0.15, 0.2, -0.25] }),
      partDef('RockD', [1.5, 1.2, 1.4], [-1.3, 0.6, -1.9], 'stone', { eulerXYZ: [-0.2, -0.5, -0.1] }),
    ],
  },

  house: {
    category: 'environment',
    defaultStyle: 'stylized',
    description: 'Compact game-ready house with doorway opening, pitched wedge roof, and glowing windows.',
    primaryPart: 'Floor',
    parts: [
      partDef('Floor', [14, 1, 12], [0, 0.5, 0], 'stone', { isPrimary: true }),
      partDef('BackWall', [14, 8, 1], [0, 5, 5.5], 'wood'),
      partDef('LeftWall', [1, 8, 10], [-6.5, 5, 0], 'wood'),
      partDef('RightWall', [1, 8, 10], [6.5, 5, 0], 'wood'),
      partDef('FrontLeftWall', [4.8, 8, 1], [-4.6, 5, -5.5], 'wood'),
      partDef('FrontRightWall', [4.8, 8, 1], [4.6, 5, -5.5], 'wood'),
      partDef('DoorLintel', [4.4, 2.5, 1], [0, 7.75, -5.5], 'wood'),
      partDef('WindowGlowL', [2.2, 2.2, 1.15], [-4.6, 5.2, -5.5], 'glow', { transparency: 0.2 }),
      partDef('WindowGlowR', [2.2, 2.2, 1.15], [4.6, 5.2, -5.5], 'glow', { transparency: 0.2 }),
      partDef('RoofLeft', [15.2, 3.6, 7.2], [0, 10.8, -3.5], 'fabric', { className: 'WedgePart' }),
      partDef('RoofRight', [15.2, 3.6, 7.2], [0, 10.8, 3.5], 'fabric', { className: 'WedgePart', eulerXYZ: [0, Math.PI, 0] }),
    ],
  },

  tower: {
    category: 'environment',
    defaultStyle: 'fantasy',
    description: 'Watchtower with plinth, main shaft, crenellated battlements, and glowing beacon.',
    primaryPart: 'BasePlinth',
    parts: [
      partDef('BasePlinth', [7.2, 2.0, 7.2], [0, 1.0, 0], 'stone', { isPrimary: true }),
      partDef('TowerShaft', [5.2, 12.0, 5.2], [0, 8.0, 0], 'stone'),
      partDef('BattlementRing', [6.8, 1.2, 6.8], [0, 14.6, 0], 'dark'),
      partDef('ParapetN', [6.8, 1.6, 0.9], [0, 16.0, -2.95], 'stone'),
      partDef('ParapetS', [6.8, 1.6, 0.9], [0, 16.0, 2.95], 'stone'),
      partDef('ParapetE', [0.9, 1.6, 5.0], [2.95, 16.0, 0], 'stone'),
      partDef('ParapetW', [0.9, 1.6, 5.0], [-2.95, 16.0, 0], 'stone'),
      partDef('BeaconCore', [1.8, 2.2, 1.8], [0, 16.5, 0], 'glow', { shape: 'Ball', transparency: 0.1 }),
    ],
    effects: [
      { className: 'PointLight', parent: 'BeaconCore', name: 'BeaconLight', properties: { Brightness: 3.0, Range: 28 } },
    ],
  },

  portal: {
    category: 'environment',
    defaultStyle: 'scifi',
    description: 'Teleport gateway arch with plinth, side pillars, lintel, vortex core, and particle field.',
    primaryPart: 'Plinth',
    parts: [
      partDef('Plinth', [9.5, 1.2, 3.2], [0, 0.6, 0], 'stone', { isPrimary: true }),
      partDef('PillarLeft', [1.8, 9.0, 2.2], [-3.5, 5.7, 0], 'dark'),
      partDef('PillarRight', [1.8, 9.0, 2.2], [3.5, 5.7, 0], 'dark'),
      partDef('Lintel', [9.2, 1.8, 2.4], [0, 10.6, 0], 'metal'),
      partDef('VortexCore', [5.2, 8.2, 0.35], [0, 5.3, 0], 'glow', { transparency: 0.35, canCollide: false, tags: ['PortalVortex'] }),
    ],
    effects: [
      { className: 'ParticleEmitter', parent: 'VortexCore', name: 'PortalSwirl', properties: { Rate: 28, Lifetime: [0.8, 1.6], Speed: [1.5, 3.5], LightEmission: 1 } },
      { className: 'PointLight', parent: 'VortexCore', name: 'PortalGlow', properties: { Brightness: 2.5, Range: 20 } },
    ],
  },

  campfire: {
    category: 'environment',
    defaultStyle: 'realistic',
    description: 'Campfire ring with 6 stones, crossed logs, glowing embers, Fire, and warm PointLight.',
    primaryPart: 'EmberCore',
    parts: [
      partDef('EmberCore', [0.45, 2.2, 2.2], [0, 0.225, 0], 'glow', { shape: 'Cylinder', eulerXYZ: [0, 0, Math.PI / 2], isPrimary: true, color: [255, 118, 32], material: 'Neon' }),
      partDef('LogA', [3.4, 0.55, 0.55], [0, 0.55, 0], 'wood', { eulerXYZ: [0, 0, 0.18] }),
      partDef('LogB', [3.4, 0.55, 0.55], [0, 0.55, 0], 'wood', { eulerXYZ: [0, 1.05, 0.18] }),
      partDef('LogC', [3.4, 0.55, 0.55], [0, 0.55, 0], 'wood', { eulerXYZ: [0, -1.05, 0.18] }),
      ...Array.from({ length: 6 }, (_, i) => {
        const ang = (i / 6) * Math.PI * 2;
        return partDef(`Stone_${i + 1}`, [1.1, 0.75, 0.95], [Math.cos(ang) * 2.1, 0.375, Math.sin(ang) * 2.1], 'stone', { eulerXYZ: [0, -ang, 0] });
      }),
    ],
    effects: [
      { className: 'Fire', parent: 'EmberCore', name: 'CampFire', properties: { Heat: 6, Size: 5 } },
      { className: 'PointLight', parent: 'EmberCore', name: 'WarmGlow', properties: { Brightness: 2.2, Range: 20, Color: [255, 175, 96] } },
    ],
  },

  chest: {
    category: 'prop',
    defaultStyle: 'fantasy',
    description: 'Interactive treasure chest with gold bands, lock plate, and ProximityPrompt.',
    primaryPart: 'ChestBase',
    parts: [
      partDef('ChestBase', [4.2, 2.0, 2.6], [0, 1.0, 0], 'wood', { isPrimary: true, tags: ['LootChest'] }),
      partDef('Lid', [4.3, 0.95, 2.7], [0, 2.45, 0], 'wood'),
      partDef('GoldBandL', [0.35, 3.05, 2.82], [-1.35, 1.525, 0], 'gold'),
      partDef('GoldBandR', [0.35, 3.05, 2.82], [1.35, 1.525, 0], 'gold'),
      partDef('LockPlate', [0.7, 0.75, 0.3], [0, 1.95, -1.4], 'gold'),
    ],
    effects: [
      { className: 'ProximityPrompt', parent: 'ChestBase', name: 'OpenChestPrompt', properties: { ActionText: 'Open', ObjectText: 'Treasure Chest', HoldDuration: 0.35, MaxActivationDistance: 10 } },
    ],
  },

  street_lamp: {
    category: 'prop',
    defaultStyle: 'realistic',
    description: 'Street lamp post with plinth, arm, lantern cap, and warm bulb light.',
    primaryPart: 'BasePlinth',
    parts: [
      partDef('BasePlinth', [1.8, 0.8, 1.8], [0, 0.4, 0], 'dark', { isPrimary: true }),
      partDef('Post', [0.5, 9.5, 0.5], [0, 5.55, 0], 'dark'),
      partDef('Arm', [2.8, 0.38, 0.38], [1.3, 10.1, 0], 'dark'),
      partDef('LanternCap', [1.2, 0.35, 1.2], [2.4, 9.85, 0], 'metal'),
      partDef('Bulb', [0.75, 0.8, 0.75], [2.4, 9.3, 0], 'glow', { shape: 'Ball' }),
    ],
    effects: [
      { className: 'PointLight', parent: 'Bulb', name: 'StreetLight', properties: { Brightness: 2.5, Range: 26 } },
    ],
  },

  crate_barrel: {
    category: 'prop',
    defaultStyle: 'stylized',
    description: 'Reinforced wooden cargo crate with frame trims and cross braces.',
    primaryPart: 'CrateBody',
    parts: [
      partDef('CrateBody', [3.2, 3.2, 3.2], [0, 1.6, 0], 'wood', { isPrimary: true }),
      partDef('TrimTop', [3.45, 0.38, 3.45], [0, 3.05, 0], 'dark'),
      partDef('TrimBottom', [3.45, 0.38, 3.45], [0, 0.19, 0], 'dark'),
      partDef('CrossBraceA', [3.8, 0.32, 0.2], [0, 1.6, -1.62], 'dark', { eulerXYZ: [0, 0, 0.7854] }),
      partDef('CrossBraceB', [3.8, 0.32, 0.2], [0, 1.6, 1.62], 'dark', { eulerXYZ: [0, 0, -0.7854] }),
    ],
  },

  vehicle_chassis: {
    category: 'gameplay',
    defaultStyle: 'scifi',
    description: 'Drivable starter vehicle chassis with VehicleSeat, windshield, headlights, and 4 hinged wheels.',
    primaryPart: 'Chassis',
    parts: [
      partDef('Chassis', [6.2, 1.0, 11.0], [0, 1.6, 0], 'accent', { isPrimary: true }),
      partDef('Cabin', [5.2, 1.8, 5.2], [0, 3.0, 0.4], 'dark'),
      partDef('Windshield', [4.8, 1.4, 0.3], [0, 3.0, -2.25], 'glass', { transparency: 0.45 }),
      partDef('DriverSeat', [2.0, 0.6, 2.0], [0, 2.4, -0.4], 'dark', { className: 'VehicleSeat' }),
      partDef('HeadlightL', [1.1, 0.45, 0.25], [-2.1, 1.65, -5.55], 'glow'),
      partDef('HeadlightR', [1.1, 0.45, 0.25], [2.1, 1.65, -5.55], 'glow'),
      partDef('WheelFL', [1.0, 2.4, 2.4], [-3.6, 1.2, -3.5], 'dark', { shape: 'Cylinder', isWheel: true }),
      partDef('WheelFR', [1.0, 2.4, 2.4], [3.6, 1.2, -3.5], 'dark', { shape: 'Cylinder', isWheel: true }),
      partDef('WheelRL', [1.0, 2.4, 2.4], [-3.6, 1.2, 3.5], 'dark', { shape: 'Cylinder', isWheel: true }),
      partDef('WheelRR', [1.0, 2.4, 2.4], [3.6, 1.2, 3.5], 'dark', { shape: 'Cylinder', isWheel: true }),
    ],
    effects: [
      { className: 'PointLight', parent: 'HeadlightL', name: 'HeadLightL', properties: { Brightness: 2, Range: 18 } },
      { className: 'PointLight', parent: 'HeadlightR', name: 'HeadLightR', properties: { Brightness: 2, Range: 18 } },
    ],
  },

  obby_stage: {
    category: 'gameplay',
    defaultStyle: 'lowpoly',
    description: 'Ready-to-play Obby stage with StartPad, 3 jump platforms, KillBrick hazard beam, and CheckpointPad.',
    primaryPart: 'StartPad',
    parts: [
      partDef('StartPad', [8, 1.2, 8], [0, 0.6, 0], 'accent', { isPrimary: true, anchored: true }),
      partDef('Step1', [5, 1.0, 5], [0, 1.6, -9.5], 'metal', { anchored: true }),
      partDef('Step2', [4.5, 1.0, 4.5], [3.5, 2.8, -17.5], 'accent', { anchored: true }),
      partDef('Step3', [5, 1.0, 5], [-2.5, 4.0, -26.0], 'metal', { anchored: true }),
      partDef('HazardBeam', [5.2, 0.6, 0.8], [-2.5, 4.8, -26.0], 'glow', { anchored: true, color: [255, 68, 68], material: 'Neon', tags: ['KillBrick'] }),
      partDef('CheckpointPad', [8, 1.2, 8], [0, 4.6, -36.0], 'gold', { anchored: true, tags: ['Checkpoint'], attributes: { Stage: 1 } }),
    ],
  },

  collectible_coin: {
    category: 'gameplay',
    defaultStyle: 'stylized',
    description: 'Spin-ready collectible coin with inner core, Highlight outline, and sparkle emitter.',
    primaryPart: 'CoinDisc',
    parts: [
      partDef('CoinDisc', [0.45, 2.6, 2.6], [0, 1.3, 0], 'gold', { shape: 'Cylinder', isPrimary: true, canCollide: false, tags: ['Collectible'], attributes: { Value: 10 } }),
      partDef('CoinCore', [0.55, 1.3, 1.3], [0, 1.3, 0], 'glow', { shape: 'Cylinder', canCollide: false }),
    ],
    effects: [
      { className: 'Highlight', parent: 'CoinDisc', name: 'CoinOutline', properties: { FillTransparency: 0.7, OutlineTransparency: 0.05 } },
      { className: 'ParticleEmitter', parent: 'CoinCore', name: 'CoinSparkle', properties: { Rate: 10, Lifetime: [0.5, 0.9], Speed: [0.8, 1.8], LightEmission: 1 } },
    ],
  },
};

const ASSET_PRESET_NAMES = Object.freeze(Object.keys(ASSET_PRESETS));

// Exact vertical support-function half-height for Roblox Block/Wedge, Ball, and X-axis Cylinder
function computeOrientedHalfHeight(size, rot9, shape = 'Block') {
  if (shape === 'Ball') {
    return Math.min(size[0], size[1], size[2]) * 0.5;
  }
  if (shape === 'Cylinder') {
    const ay = Math.abs(rot9[3]);
    const rad = Math.min(size[1], size[2]) * 0.5;
    return ay * size[0] * 0.5 + Math.sqrt(Math.max(0, 1 - ay * ay)) * rad;
  }
  return (
    Math.abs(rot9[3]) * size[0] * 0.5 +
    Math.abs(rot9[4]) * size[1] * 0.5 +
    Math.abs(rot9[5]) * size[2] * 0.5
  );
}

function sanitizeLuaId(str, fallback = 'Asset') {
  const cleaned = String(str || '').replace(/[^A-Za-z0-9_]/g, '');
  if (!cleaned) return fallback;
  return /^[0-9]/.test(cleaned) ? `_${cleaned}` : cleaned;
}

function toSlug(str, fallback = 'asset') {
  const cleaned = String(str || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return cleaned || fallback;
}

function fmtVal(val) {
  if (typeof val === 'number') return String(val);
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (typeof val === 'string') return JSON.stringify(val);
  if (Array.isArray(val) && val.length === 2) return `NumberRange.new(${val[0]}, ${val[1]})`;
  if (Array.isArray(val) && val.length === 3) return `Color3.fromRGB(${val[0]}, ${val[1]}, ${val[2]})`;
  return JSON.stringify(val);
}

function generateAssetLuauBuilder(assetSpec) {
  const hasTags = assetSpec.parts.some((p) => Array.isArray(p.tags) && p.tags.length > 0);
  const lines = [
    '--!strict',
    `-- Auto-generated ${assetSpec.preset} (${assetSpec.style}) Roblox 3D asset "${assetSpec.name}"`,
    `local container = Instance.new("${assetSpec.containerClass}")`,
    `container.Name = ${JSON.stringify(assetSpec.name)}`,
    'local partsByName: { [string]: BasePart } = {}',
    'local attachmentsByKey: { [string]: Attachment } = {}',
    ...(hasTags ? ['local CollectionService = game:GetService("CollectionService")'] : []),
    '',
  ];

  for (const p of assetSpec.parts) {
    const vName = `p_${sanitizeLuaId(p.name, 'Part')}`;
    lines.push(`local ${vName} = Instance.new("${p.className}")`);
    lines.push(`${vName}.Name = ${JSON.stringify(p.name)}`);
    if (p.className === 'Part' && p.shape && p.shape !== 'Block') {
      lines.push(`${vName}.Shape = Enum.PartType.${p.shape}`);
    }
    lines.push(`${vName}.Size = Vector3.new(${p.size.join(', ')})`);
    lines.push(`${vName}.CFrame = CFrame.new(${p.cframe12.join(', ')})`);
    lines.push(`${vName}.Color = Color3.fromRGB(${p.color.join(', ')})`);
    lines.push(`${vName}.Material = Enum.Material.${p.material}`);
    lines.push(`${vName}.Transparency = ${p.transparency}`);
    lines.push(`${vName}.Reflectance = ${p.reflectance}`);
    lines.push(`${vName}.CanCollide = ${p.canCollide ? 'true' : 'false'}`);
    lines.push(`${vName}.Anchored = ${p.anchored ? 'true' : 'false'}`);
    for (const [ak, av] of Object.entries(p.attributes || {})) {
      lines.push(`${vName}:SetAttribute(${JSON.stringify(ak)}, ${fmtVal(av)})`);
    }
    lines.push(`${vName}.Parent = container`);
    lines.push(`partsByName[${JSON.stringify(p.name)}] = ${vName}`);
    if (Array.isArray(p.tags) && p.tags.length > 0) {
      for (const tg of p.tags) {
        lines.push(`CollectionService:AddTag(${vName}, ${JSON.stringify(tg)})`);
      }
    }
    lines.push('');
  }

  if (assetSpec.containerClass === 'Model') {
    lines.push(`container.PrimaryPart = partsByName[${JSON.stringify(assetSpec.primaryPart)}]`);
  }

  for (let i = 0; i < assetSpec.attachments.length; i++) {
    const att = assetSpec.attachments[i];
    const aVar = `att_${i}`;
    lines.push(`local ${aVar} = Instance.new("Attachment")`);
    lines.push(`${aVar}.Name = ${JSON.stringify(att.name)}`);
    lines.push(`${aVar}.Position = Vector3.new(${att.position.join(', ')})`);
    lines.push(`${aVar}.Parent = partsByName[${JSON.stringify(att.parent)}]`);
    lines.push(`attachmentsByKey[${JSON.stringify(`${att.parent}.${att.name}`)}] = ${aVar}`);
  }

  for (let i = 0; i < assetSpec.welds.length; i++) {
    const w = assetSpec.welds[i];
    const wVar = `weld_${i}`;
    lines.push(`local ${wVar} = Instance.new("WeldConstraint")`);
    lines.push(`${wVar}.Name = ${JSON.stringify(w.name)}`);
    lines.push(`${wVar}.Part0 = partsByName[${JSON.stringify(w.part0)}]`);
    lines.push(`${wVar}.Part1 = partsByName[${JSON.stringify(w.part1)}]`);
    lines.push(`${wVar}.Parent = partsByName[${JSON.stringify(w.part0)}]`);
  }

  for (let i = 0; i < assetSpec.joints.length; i++) {
    const j = assetSpec.joints[i];
    const jVar = `hinge_${i}`;
    lines.push(`local ${jVar} = Instance.new("${j.className}")`);
    lines.push(`${jVar}.Name = ${JSON.stringify(j.name)}`);
    lines.push(`${jVar}.Attachment0 = attachmentsByKey[${JSON.stringify(`${j.part0}.${j.attachment0}`)}]`);
    lines.push(`${jVar}.Attachment1 = attachmentsByKey[${JSON.stringify(`${j.part1}.${j.attachment1}`)}]`);
    lines.push(`${jVar}.ActuatorType = Enum.ActuatorType.Motor`);
    lines.push(`${jVar}.Parent = partsByName[${JSON.stringify(j.part0)}]`);
  }

  for (let i = 0; i < assetSpec.effects.length; i++) {
    const eff = assetSpec.effects[i];
    const eVar = `eff_${i}`;
    lines.push(`local ${eVar} = Instance.new("${eff.className}")`);
    lines.push(`${eVar}.Name = ${JSON.stringify(eff.name)}`);
    for (const [pk, pv] of Object.entries(eff.properties || {})) {
      if (pk === 'Attachment0Ref') {
        lines.push(`${eVar}.Attachment0 = attachmentsByKey[${JSON.stringify(`${eff.parent}.${pv}`)}]`);
      } else if (pk === 'Attachment1Ref') {
        lines.push(`${eVar}.Attachment1 = attachmentsByKey[${JSON.stringify(`${eff.parent}.${pv}`)}]`);
      } else {
        lines.push(`${eVar}.${pk} = ${fmtVal(pv)}`);
      }
    }
    lines.push(`${eVar}.Parent = partsByName[${JSON.stringify(eff.parent)}]`);
  }

  lines.push('');
  lines.push('container.Parent = workspace');
  lines.push('return container');
  lines.push('');
  return lines.join('\n');
}

function buildAssetBlueprint({
  preset = 'sword',
  name = null,
  style = null,
  scale = 1,
  origin = [0, 0, 0],
  asTool = null,
} = {}) {
  const key = String(preset || 'sword').toLowerCase();
  const def = ASSET_PRESETS[key];
  if (!def) {
    return {
      ok: false,
      error: `Unknown asset preset "${preset}". Supported: ${ASSET_PRESET_NAMES.join(', ')}`,
    };
  }
  if (!isFiniteNum(scale) || scale <= 0) {
    return { ok: false, error: 'scale must be a finite positive number.' };
  }
  if (!isFiniteVec3(origin)) {
    return { ok: false, error: 'origin must be a finite 3-element array [x, y, z].' };
  }

  const chosenStyle = ASSET_STYLES.includes(String(style || '').toLowerCase())
    ? String(style).toLowerCase()
    : def.defaultStyle;
  const palette = STYLE_PALETTES[chosenStyle];
  const useTool = typeof asTool === 'boolean' ? asTool : false;
  const containerClass = useTool ? 'Tool' : 'Model';
  const assetName = name && String(name).trim()
    ? String(name).trim()
    : `${def.category === 'weapon' ? 'Weapon' : 'Asset'}_${key}_${chosenStyle}`;

  const rawParts = def.parts.map((p) => {
    const slotInfo = palette[p.slot] || palette.metal;
    const size = [
      roundFixed(p.size[0] * scale, 6),
      roundFixed(p.size[1] * scale, 6),
      roundFixed(p.size[2] * scale, 6),
    ];
    const cf = cframeFromEulerXYZ(
      [p.offset[0] * scale, p.offset[1] * scale, p.offset[2] * scale],
      p.eulerXYZ[0],
      p.eulerXYZ[1],
      p.eulerXYZ[2]
    );
    const halfH = computeOrientedHalfHeight(size, cf.rot, p.shape);
    const bottomY = cf.pos[1] - halfH;
    return { def: p, size, cf, bottomY, slotInfo };
  });

  const minRawBottomY = Math.min(...rawParts.map((r) => r.bottomY));
  const yShift = origin[1] - minRawBottomY;

  let primaryPartName = def.primaryPart;
  const parts = rawParts.map((r) => {
    let pName = r.def.name;
    if (useTool && r.def.name === def.primaryPart) {
      pName = 'Handle';
      primaryPartName = 'Handle';
    }
    const worldPos = [
      roundFixed(r.cf.pos[0] + origin[0], 6),
      roundFixed(r.cf.pos[1] + yShift, 6),
      roundFixed(r.cf.pos[2] + origin[2], 6),
    ];
    const shiftedCf = { pos: worldPos, rot: r.cf.rot };
    const defaultAnchored = !useTool && !r.def.isWheel && (r.def.anchored !== undefined ? r.def.anchored : def.category !== 'weapon');
    return {
      name: pName,
      className: r.def.className,
      shape: r.def.shape,
      size: r.size,
      position: worldPos,
      cframe12: cframeToComponents(shiftedCf).map((v) => roundFixed(v, 8)),
      material: r.def.overrideMaterial || r.slotInfo.material,
      color: (r.def.overrideColor || r.slotInfo.color).slice(),
      transparency: r.def.transparency,
      reflectance: r.def.reflectance,
      canCollide: r.def.canCollide,
      anchored: useTool ? false : defaultAnchored,
      isWheel: r.def.isWheel,
      tags: r.def.tags.slice(),
      attributes: { ...r.def.attributes },
    };
  });

  const nameMap = (n) => (useTool && n === def.primaryPart ? 'Handle' : n);
  const attachments = (def.attachments || []).map((a) => ({
    name: a.name,
    parent: nameMap(a.parent),
    position: [
      roundFixed(a.position[0] * scale, 6),
      roundFixed(a.position[1] * scale, 6),
      roundFixed(a.position[2] * scale, 6),
    ],
  }));

  const welds = [];
  const joints = [];
  for (const p of parts) {
    if (p.name === primaryPartName) continue;
    if (p.isWheel) {
      const a0Name = `${p.name}_ChassisAtt`;
      const a1Name = `${p.name}_AxleAtt`;
      const chassisPart = parts.find((x) => x.name === primaryPartName);
      attachments.push({
        name: a0Name,
        parent: primaryPartName,
        position: [
          roundFixed(p.position[0] - chassisPart.position[0], 6),
          roundFixed(p.position[1] - chassisPart.position[1], 6),
          roundFixed(p.position[2] - chassisPart.position[2], 6),
        ],
      });
      attachments.push({
        name: a1Name,
        parent: p.name,
        position: [0, 0, 0],
      });
      joints.push({
        name: `Hinge_${p.name}`,
        className: 'HingeConstraint',
        part0: primaryPartName,
        part1: p.name,
        attachment0: a0Name,
        attachment1: a1Name,
      });
    } else {
      welds.push({
        name: `Weld_${p.name}`,
        part0: primaryPartName,
        part1: p.name,
      });
    }
  }

  const effects = (def.effects || []).map((e) => ({
    className: e.className,
    name: e.name,
    parent: nameMap(e.parent),
    properties: { ...(e.properties || {}) },
  }));

  const assetSpec = {
    preset: key,
    category: def.category,
    style: chosenStyle,
    name: assetName,
    containerClass,
    scale: roundFixed(scale, 6),
    origin: [roundFixed(origin[0], 6), roundFixed(origin[1], 6), roundFixed(origin[2], 6)],
    primaryPart: primaryPartName,
    parts,
    attachments,
    welds,
    joints,
    effects,
  };

  const luauBuilder = generateAssetLuauBuilder(assetSpec);

  return {
    ok: true,
    assetSpec,
    luauBuilder,
    stats: {
      partCount: parts.length,
      weldCount: welds.length,
      jointCount: joints.length,
      attachmentCount: attachments.length,
      effectCount: effects.length,
    },
  };
}

function verifyAssetBlueprint(assetSpec, { orthoTolerance = 1e-5, groundTolerance = 1e-3 } = {}) {
  const obligations = [];
  if (!assetSpec || !Array.isArray(assetSpec.parts) || assetSpec.parts.length === 0) {
    return {
      ok: false,
      obligations: [{ id: 'ASSET_PARTS_VALID', status: 'FAIL', detail: 'assetSpec with non-empty parts array is required.' }],
    };
  }

  const partNames = new Set();
  let badPart = null;
  let maxOrthoError = 0;
  let badRot = null;
  let minBottomY = Infinity;

  for (const p of assetSpec.parts) {
    if (!p || typeof p.name !== 'string' || !p.name.trim() || partNames.has(p.name)) {
      badPart = { name: p && p.name, reason: 'missing_or_duplicate_name' };
      break;
    }
    partNames.add(p.name);
    if (!Array.isArray(p.size) || p.size.length !== 3 || !p.size.every((v) => isFiniteNum(v) && v > 0)) {
      badPart = { name: p.name, size: p.size, reason: 'invalid_size' };
      break;
    }
    if (p.shape === 'Cylinder' && Math.abs(p.size[1] - p.size[2]) > 1e-4) {
      badPart = { name: p.name, size: p.size, reason: 'non_circular_cylinder' };
      break;
    }
    if (p.material && !VALID_ROBLOX_MATERIALS.has(p.material)) {
      badPart = { name: p.name, material: p.material, reason: 'invalid_material' };
      break;
    }
    if (p.color !== undefined) {
      if (!Array.isArray(p.color) || p.color.length !== 3 || !p.color.every((c) => isFiniteNum(c) && c >= 0 && c <= 255)) {
        badPart = { name: p.name, color: p.color, reason: 'invalid_color' };
        break;
      }
    }
    if (p.transparency !== undefined && (!isFiniteNum(p.transparency) || p.transparency < 0 || p.transparency > 1)) {
      badPart = { name: p.name, transparency: p.transparency, reason: 'invalid_transparency' };
      break;
    }
    if (!Array.isArray(p.cframe12) || p.cframe12.length !== 12 || !p.cframe12.every(isFiniteNum)) {
      badRot = { name: p.name, reason: 'invalid_cframe12' };
      maxOrthoError = Infinity;
      break;
    }
    const cf = cframeFromComponents(p.cframe12);
    const oe = Math.max(mat3OrthoError(cf.rot), Math.abs(mat3Det(cf.rot) - 1));
    if (oe > maxOrthoError) maxOrthoError = oe;
    if (oe > orthoTolerance && !badRot) badRot = { name: p.name, orthoError: oe };
    const bottomY = cf.pos[1] - computeOrientedHalfHeight(p.size, cf.rot, p.shape);
    if (bottomY < minBottomY) minBottomY = bottomY;
  }

  const primaryOk = partNames.has(assetSpec.primaryPart);

  // Referential integrity for attachments, welds, joints, and effects
  const attKeys = new Set();
  const badRefs = [];
  for (const att of assetSpec.attachments || []) {
    if (!att || !partNames.has(att.parent) || typeof att.name !== 'string' || !att.name.trim()) {
      badRefs.push({ kind: 'attachment', parent: att && att.parent, name: att && att.name });
      continue;
    }
    attKeys.add(`${att.parent}.${att.name}`);
  }
  for (const w of assetSpec.welds || []) {
    if (!w || !partNames.has(w.part0) || !partNames.has(w.part1)) {
      badRefs.push({ kind: 'weld', name: w && w.name, part0: w && w.part0, part1: w && w.part1 });
    }
  }
  for (const j of assetSpec.joints || []) {
    if (!j || !partNames.has(j.part0) || !partNames.has(j.part1) || !attKeys.has(`${j.part0}.${j.attachment0}`) || !attKeys.has(`${j.part1}.${j.attachment1}`)) {
      badRefs.push({ kind: 'joint', name: j && j.name, part0: j && j.part0, part1: j && j.part1 });
    }
  }
  for (const e of assetSpec.effects || []) {
    if (!e || !partNames.has(e.parent)) {
      badRefs.push({ kind: 'effect', name: e && e.name, parent: e && e.parent });
      continue;
    }
    const props = e.properties || {};
    if (props.Attachment0Ref && !attKeys.has(`${e.parent}.${props.Attachment0Ref}`)) {
      badRefs.push({ kind: 'effect_att0', name: e.name, ref: props.Attachment0Ref });
    }
    if (props.Attachment1Ref && !attKeys.has(`${e.parent}.${props.Attachment1Ref}`)) {
      badRefs.push({ kind: 'effect_att1', name: e.name, ref: props.Attachment1Ref });
    }
  }

  // Build undirected assembly connectivity graph from primaryPart
  const adj = new Map();
  for (const name of partNames) adj.set(name, []);
  for (const w of assetSpec.welds || []) {
    if (adj.has(w.part0) && adj.has(w.part1)) {
      adj.get(w.part0).push(w.part1);
      adj.get(w.part1).push(w.part0);
    }
  }
  for (const j of assetSpec.joints || []) {
    if (adj.has(j.part0) && adj.has(j.part1)) {
      adj.get(j.part0).push(j.part1);
      adj.get(j.part1).push(j.part0);
    }
  }
  const visited = new Set();
  if (primaryOk) {
    const queue = [assetSpec.primaryPart];
    visited.add(assetSpec.primaryPart);
    while (queue.length > 0) {
      const cur = queue.shift();
      for (const nxt of adj.get(cur) || []) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          queue.push(nxt);
        }
      }
    }
  }
  const disconnected = [];
  for (const p of assetSpec.parts) {
    if (!visited.has(p.name) && !p.anchored) {
      disconnected.push(p.name);
    }
  }

  const hasOrigin = Array.isArray(assetSpec.origin) && assetSpec.origin.length === 3 && isFiniteNum(assetSpec.origin[1]);
  const groundErr = hasOrigin && Number.isFinite(minBottomY) ? Math.abs(minBottomY - assetSpec.origin[1]) : 0;
  const groundOk = !hasOrigin || groundErr <= groundTolerance;

  obligations.push(
    { id: 'ASSET_PARTS_VALID', status: badPart ? 'FAIL' : 'PASS', metric: assetSpec.parts.length, threshold: 'unique names, positive sizes, valid materials, circular cylinders', detail: 'All asset parts have valid names, positive dimensions, circular cylinder cross-sections, colors, transparency, and Roblox materials.', counterexample: badPart },
    { id: 'ASSET_SO3_ROTATIONS', status: badRot ? 'FAIL' : 'PASS', metric: maxOrthoError, threshold: orthoTolerance, detail: 'All part CFrame rotations satisfy SO(3) orthogonality and det=1.', counterexample: badRot },
    { id: 'ASSET_PRIMARY_PART', status: primaryOk ? 'PASS' : 'FAIL', metric: assetSpec.primaryPart, threshold: 'exists in parts', detail: 'Asset primaryPart exists inside parts list.', counterexample: primaryOk ? null : { primaryPart: assetSpec.primaryPart } },
    { id: 'ASSET_REFERENCES_VALID', status: badRefs.length === 0 ? 'PASS' : 'FAIL', metric: badRefs.length, threshold: 0, detail: 'Every attachment, weld, joint, and effect references existing parts and attachments.', counterexample: badRefs.length ? badRefs[0] : null },
    { id: 'ASSET_CONNECTED_ASSEMBLY', status: disconnected.length === 0 ? 'PASS' : 'FAIL', metric: disconnected.length, threshold: 0, detail: 'Every non-anchored part connects to primaryPart via WeldConstraint or HingeConstraint.', counterexample: disconnected.length ? disconnected : null },
    { id: 'ASSET_GROUND_SNAPPED', status: groundOk ? 'PASS' : 'FAIL', metric: groundErr, threshold: groundTolerance, detail: 'Lowest exact shape-supported extent rests at origin Y.', counterexample: groundOk ? null : { minBottomY, expectedY: assetSpec.origin[1], groundErr } }
  );

  return {
    ok: obligations.every((o) => o.status === 'PASS'),
    obligations,
    maxOrthoError,
    minBottomY: Number.isFinite(minBottomY) ? roundFixed(minBottomY, 6) : null,
    groundError: roundFixed(groundErr, 8),
  };
}

function buildBlenderAssetPrompt({
  name = 'hero_asset',
  description = '',
  style = 'stylized',
  format = 'glb',
  exportDir = 'assets/generated',
  workspaceRoot = process.cwd(),
} = {}) {
  const safeName = String(name || 'hero_asset').trim() || 'hero_asset';
  const slug = toSlug(safeName, 'hero-asset');
  const fmt = String(format || 'glb').toLowerCase() === 'fbx' ? 'fbx' : 'glb';
  const chosenStyle = ASSET_STYLES.includes(String(style || '').toLowerCase())
    ? String(style).toLowerCase()
    : 'stylized';
  const outDir = path.posix.join(String(exportDir || 'assets/generated').replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''));
  const exportRel = `${outDir}/${slug}.${fmt}`;
  const previewRel = `${outDir}/${slug}_preview.png`;

  const prompt = [
    `Create a game-ready Roblox 3D asset in Blender using \`rust-blender-mcp\` (companion MCP server \`blender\`).`,
    '',
    '## Asset Brief',
    `- Name: \`${safeName}\``,
    `- Style: \`${chosenStyle}\``,
    `- Description: ${String(description || safeName).trim()}`,
    `- Target export: \`${exportRel}\` (${fmt.toUpperCase()})`,
    `- 4-angle preview image: \`${previewRel}\``,
    `- Workspace root: \`${workspaceRoot}\``,
    '',
    '## Required Steps',
    '1. Build clean low-to-mid poly manifold geometry with `mesh_edit` (batched undo transaction, zero floating geometry, origin at bottom-center ground plane Z=0).',
    '2. Unwrap clean UVs and create Principled BSDF PBR material via `nodes` matching the style above.',
    '3. Run `check(profile="game")` and fix any non-manifold edges, inverted normals, or n-gons.',
    `4. Render a 4-angle inspection sheet with \`look\` and save it to \`${previewRel}\`.`,
    `5. Export to \`${exportRel}\` with \`export\` (apply modifiers and transforms, Roblox stud-friendly scale).`,
    '6. Summarize triangle count, material slots, and exact Roblox Studio 3D Importer steps (MeshPart / SurfaceAppearance / Bone skinning if rigged).',
  ].join('\n');

  return {
    ok: true,
    engine: 'blender',
    name: safeName,
    slug,
    style: chosenStyle,
    format: fmt,
    exportPath: exportRel,
    previewPath: previewRel,
    prompt,
  };
}

function listAssetPresets() {
  return Object.entries(ASSET_PRESETS).map(([preset, def]) => ({
    preset,
    category: def.category,
    defaultStyle: def.defaultStyle,
    partCount: def.parts.length,
    description: def.description,
  }));
}

module.exports = {
  ASSET_STYLES,
  ASSET_PRESETS,
  ASSET_PRESET_NAMES,
  VALID_ROBLOX_MATERIALS,
  computeOrientedHalfHeight,
  listAssetPresets,
  buildAssetBlueprint,
  verifyAssetBlueprint,
  generateAssetLuauBuilder,
  buildBlenderAssetPrompt,
};
