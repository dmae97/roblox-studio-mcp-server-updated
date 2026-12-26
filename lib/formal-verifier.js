'use strict';

const crypto = require('crypto');
const {
  isFiniteNum,
  isFiniteVec3,
  isFiniteQuat,
  roundFixed,
  quatNorm,
  quatNormalize,
  quatFromMat3,
  quatToEulerXYZ,
  quatToMat3,
  quatAngleBetween,
  v3Dist,
  mat3OrthoError,
  mat3Det,
  projectToSO3,
  cframe,
  cframeFromComponents,
  cframeToComponents,
  cframeMul,
  cframeInv,
  cframeResidual,
  analyzeDirectedGraph,
  analyzeKinematicTree,
} = require('./math-kernel');
const { analyzeLuau, tokenizeLuau } = require('./luau-analyzer');
const { normalizeRigSpec } = require('./rigging-engine');
const { buildCurveAnimationFromKeyframes, generateAnimationLuauBuilder } = require('./animation-engine');
const { verifyAssetBlueprint, generateAssetLuauBuilder, computeOrientedHalfHeight } = require('./asset-engine');
const {
  independentCheckRig,
  independentCheckAnimation,
  independentCheckDag,
  independentCheckLuauBalance,
  independentCheckAsset,
} = require('./independent-checker');

function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map((v) => canonicalJson(v)).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
}

function sha256Hex(payload) {
  const str = typeof payload === 'string' ? payload : canonicalJson(payload);
  return crypto.createHash('sha256').update(str, 'utf8').digest('hex');
}

function makeObligation(id, pass, { metric = null, threshold = null, detail = '', counterexample = null } = {}) {
  return {
    id,
    status: pass ? 'PASS' : 'FAIL',
    metric,
    threshold,
    detail,
    counterexample,
  };
}

function classifyAxiom(axiomId) {
  if (axiomId.startsWith('runtime_assumption:')) {
    return {
      id: axiomId,
      tier: 'external_megatheorem',
      scope: 'roblox_runtime',
      description: 'Assumes live Roblox Luau engine semantics match static model.',
    };
  }
  if (axiomId.startsWith('secondary_kernel:')) {
    return {
      id: axiomId,
      tier: 'independent_kernel',
      scope: 'cross_check',
      description: 'Zero-shared-import secondary checker agreed with primary kernel.',
    };
  }
  return {
    id: axiomId,
    tier: 'primary_kernel',
    scope: 'mathematical_check',
    description: 'Primary deterministic kernel obligation check.',
  };
}

function finalizeCertificate(kind, obligations, axioms, extra = {}) {
  const failed = obligations.filter((o) => o.status === 'FAIL');
  const status = failed.length === 0 ? 'CERTIFIED' : 'REFUTED';
  const uniqueAxioms = Array.from(new Set(axioms));
  const assumptions = uniqueAxioms.map(classifyAxiom);
  let verificationTier = 'T2_REFUTED';
  if (status === 'CERTIFIED') {
    const hasExt = assumptions.some((a) => a.tier === 'external_megatheorem');
    const hasIndep = assumptions.some((a) => a.tier === 'independent_kernel');
    if (hasExt) verificationTier = 'T1_STATIC_CHECKED';
    else if (hasIndep) verificationTier = 'T0_DUAL_KERNEL_PROVED';
    else verificationTier = 'T1_SINGLE_KERNEL_PROVED';
  }
  const core = {
    schema: 'roblox-mcp-cert/v1',
    kind,
    status,
    verificationTier,
    obligations,
    failedCount: failed.length,
    passedCount: obligations.length - failed.length,
    axioms: uniqueAxioms,
    assumptions,
    ...extra,
    kind,
  };
  return {
    ok: status === 'CERTIFIED',
    ...core,
    digestSha256: sha256Hex(core),
  };
}

// --- 1. Luau Static & Security Certificate ---

function verifyLuauCertificate(source, { scriptType = 'auto', strictNoPlaceholders = false, dualKernel = true } = {}) {
  const analysis = analyzeLuau(source, { scriptType, strictNoPlaceholders });
  if (analysis.error) {
    return finalizeCertificate(
      'luau_script',
      [makeObligation('LUAU_INPUT_VALID', false, { detail: analysis.error })],
      ['kernel:luau_lexer_v3']
    );
  }

  const byCode = (codes) => analysis.issues.filter((i) => codes.includes(i.code));
  const syntaxErrs = byCode(['UNCLOSED_LONG_COMMENT', 'UNCLOSED_LONG_STRING', 'UNCLOSED_STRING', 'UNMATCHED_DELIMITER', 'UNCLOSED_DELIMITER', 'UNMATCHED_UNTIL', 'UNMATCHED_END', 'UNCLOSED_BLOCK']);
  const boundaryErrs = byCode(['CLIENT_SERVER_BOUNDARY', 'SERVER_LOCALPLAYER_ACCESS', 'SERVER_INPUT_SERVICE']);
  const loopErrs = byCode(['INFINITE_LOOP_NO_YIELD']);
  const moduleErrs = byCode(['MODULE_MISSING_RETURN']);
  const stubErrs = byCode(['PLACEHOLDER_STUB']);
  const deprecatedWarns = byCode([
    'DEPRECATED_WAIT', 'DEPRECATED_SPAWN', 'DEPRECATED_DELAY',
    'DEPRECATED_BODY_MOVER', 'DEPRECATED_HUMANOID_LOAD_ANIMATION',
    'DEPRECATED_COLLISION_GROUP_API', 'DEPRECATED_LEGACY_CHAT', 'DEPRECATED_KEYFRAME_PROVIDER',
  ]);
  const securityWarns = byCode([
    'LOADSTRING_SECURITY', 'DATASTORE_WITHOUT_PCALL', 'UNVALIDATED_REMOTE_EVENT',
    'PROCESS_RECEIPT_MISSING_DECISION', 'PROCESS_RECEIPT_NO_IDEMPOTENCY',
    'UNSAFE_PURCHASE_FINISHED_GRANT', 'NETWORK_ASYNC_WITHOUT_PCALL',
  ]);
  const perfWarns = byCode(['INSTANCE_NEW_PARENT_ARG']);

  const sorryFree = stubErrs.length === 0;
  const obligations = [
    makeObligation('LUAU_SYNTAX_BALANCED', syntaxErrs.length === 0, {
      metric: syntaxErrs.length,
      threshold: 0,
      detail: 'Lexed tokens, delimiters, strings, and blocks are balanced.',
      counterexample: syntaxErrs[0] || null,
    }),
    makeObligation('LUAU_CLIENT_SERVER_BOUNDARY', boundaryErrs.length === 0, {
      metric: boundaryErrs.length,
      threshold: 0,
      detail: 'No client-server service or LocalPlayer boundary violations.',
      counterexample: boundaryErrs[0] || null,
    }),
    makeObligation('LUAU_LOOP_TERMINATION_OR_YIELD', loopErrs.length === 0, {
      metric: loopErrs.length,
      threshold: 0,
      detail: 'Every infinite loop yields or exits inside its own block span.',
      counterexample: loopErrs[0] || null,
    }),
    makeObligation('LUAU_MODULE_RETURN', moduleErrs.length === 0, {
      metric: moduleErrs.length,
      threshold: 0,
      detail: 'ModuleScripts contain a top-level return statement.',
      counterexample: moduleErrs[0] || null,
    }),
    makeObligation('LUAU_NO_PLACEHOLDERS', sorryFree, {
      metric: stubErrs.length,
      threshold: 0,
      detail: strictNoPlaceholders ? 'No TODO/FIXME/sorry/stub markers.' : 'Placeholder check disabled.',
      counterexample: stubErrs[0] || null,
    }),
    makeObligation('LUAU_NO_DEPRECATED_APIS', deprecatedWarns.length === 0, {
      metric: deprecatedWarns.length,
      threshold: 0,
      detail: 'Zero deprecated Roblox API calls (wait/spawn/delay/BodyMovers/Humanoid:LoadAnimation/PhysicsService collision groups).',
      counterexample: deprecatedWarns[0] || null,
    }),
    makeObligation('LUAU_SECURITY_HARDENED', securityWarns.length === 0, {
      metric: securityWarns.length,
      threshold: 0,
      detail: 'DataStore calls pcall-wrapped, OnServerEvent callbacks validated, zero loadstring().',
      counterexample: securityWarns[0] || null,
    }),
    makeObligation('LUAU_PERF_INSTANCE_NEW', perfWarns.length === 0, {
      metric: perfWarns.length,
      threshold: 0,
      detail: 'No Instance.new(class, parent) anti-pattern.',
      counterexample: perfWarns[0] || null,
    }),
  ];

  const axioms = [
    'kernel:luau_lexer_v3',
    'kernel:luau_block_cfg_v3',
    'runtime_assumption:roblox_luau_engine_semantics',
  ];

  if (dualKernel) {
    const indep = independentCheckLuauBalance(source);
    const primaryBalanced = syntaxErrs.length === 0;
    const parityOk = indep.balanced === primaryBalanced;
    obligations.push(makeObligation('LUAU_DUAL_KERNEL_PARITY', parityOk, {
      metric: { primaryBalanced, secondaryBalanced: indep.balanced },
      threshold: 'primary == secondary',
      detail: 'Independent zero-shared-import Luau delimiter scanner agrees with primary lexer/parser.',
      counterexample: parityOk ? null : { failures: indep.failures },
    }));
    axioms.push('secondary_kernel:independent_luau_balance_v1');
  }

  return finalizeCertificate('luau_script', obligations, axioms, {
    scriptType,
    sorryFree,
    verificationConfig: {
      scriptType,
      strictNoPlaceholders: Boolean(strictNoPlaceholders),
      dualKernel: Boolean(dualKernel),
    },
    stats: analysis.stats,
    counts: analysis.counts,
  });
}

// --- 2. Rig Kinematics & SO(3)/SE(3) Certificate ---

const R15_REQUIRED_PARTS = [
  'HumanoidRootPart', 'LowerTorso', 'UpperTorso', 'Head',
  'LeftUpperArm', 'LeftLowerArm', 'LeftHand',
  'RightUpperArm', 'RightLowerArm', 'RightHand',
  'LeftUpperLeg', 'LeftLowerLeg', 'LeftFoot',
  'RightUpperLeg', 'RightLowerLeg', 'RightFoot',
];

const R6_REQUIRED_PARTS = [
  'HumanoidRootPart', 'Torso', 'Head', 'Left Arm', 'Right Arm', 'Left Leg', 'Right Leg',
];

function verifyRigCertificate(rawRigSpec, { strictStandard = true, seamTolerance = 1e-3, orthoTolerance = 1e-5, dualKernel = true } = {}) {
  const rigSpec = normalizeRigSpec(rawRigSpec);
  if (!rigSpec || !Array.isArray(rigSpec.parts) || rigSpec.parts.length === 0) {
    return finalizeCertificate(
      'rig_blueprint',
      [makeObligation('RIG_INPUT_VALID', false, { detail: 'rigSpec with non-empty parts array is required.' })],
      ['kernel:se3_kinematic_tree']
    );
  }

  const isSkinned = rigSpec.kind === 'skinned_bone';
  const nodeIds = isSkinned
    ? (rigSpec.bones || []).map((b) => b.name)
    : rigSpec.parts.map((p) => p.name);
  const edges = isSkinned
    ? (rigSpec.bones || []).filter((b) => b.parent).map((b) => ({ from: b.parent, to: b.name }))
    : (rigSpec.joints || []).map((j) => ({ from: j.part0, to: j.part1 }));
  const rootId = isSkinned
    ? ((rigSpec.bones || []).find((b) => !b.parent)?.name || '')
    : rigSpec.rootPart;

  const tree = analyzeKinematicTree(nodeIds, edges, rootId);
  const acyclicOk = tree.acyclic && tree.duplicateNodes.length === 0 && tree.missingReferences.length === 0;
  const reachOk = tree.rootExists && !tree.rootHasParent && tree.multiParentNodes.length === 0 && tree.orphans.length === 0;

  // SO(3) rotation matrix validation on every part, joint, bone
  let maxOrthoError = 0;
  let badRotCounter = null;
  const checkCf = (label, cfObj) => {
    if (!cfObj || !Array.isArray(cfObj.cframe12) || cfObj.cframe12.length !== 12) {
      badRotCounter = { label, reason: 'missing_cframe12' };
      maxOrthoError = Infinity;
      return;
    }
    try {
      const cf = cframeFromComponents(cfObj.cframe12);
      const oe = mat3OrthoError(cf.rot);
      const detErr = Math.abs(mat3Det(cf.rot) - 1);
      const worst = Math.max(oe, detErr);
      if (worst > maxOrthoError) maxOrthoError = worst;
      if (worst > orthoTolerance && !badRotCounter) {
        badRotCounter = { label, orthoError: oe, det: mat3Det(cf.rot) };
      }
    } catch (e) {
      maxOrthoError = Infinity;
      badRotCounter = { label, reason: e.message };
    }
  };

  for (const p of rigSpec.parts) checkCf(`part:${p.name}`, p.worldCFrame);
  for (const j of rigSpec.joints || []) {
    checkCf(`joint:${j.name}.c0`, j.c0);
    checkCf(`joint:${j.name}.c1`, j.c1);
  }
  for (const b of rigSpec.bones || []) {
    checkCf(`bone:${b.name}.world`, b.worldCFrame);
    checkCf(`bone:${b.name}.local`, b.localCFrame);
  }

  // Exact rest-pose seam closure
  let maxSeamPosError = 0;
  let maxSeamRotErrorRad = 0;
  let badSeamCounter = null;

  if (isSkinned) {
    const boneByName = new Map((rigSpec.bones || []).map((b) => [b.name, b]));
    const rootPart = rigSpec.parts.find((p) => p.name === rigSpec.rootPart) || rigSpec.parts[0];
    const rootPartCf = cframeFromComponents(rootPart.worldCFrame.cframe12);
    for (const b of rigSpec.bones || []) {
      const parentCf = b.parent ? cframeFromComponents(boneByName.get(b.parent).worldCFrame.cframe12) : rootPartCf;
      const localCf = cframeFromComponents(b.localCFrame.cframe12);
      const worldCf = cframeFromComponents(b.worldCFrame.cframe12);
      const composed = cframeMul(parentCf, localCf);
      const res = cframeResidual(composed, worldCf);
      if (res.posError > maxSeamPosError) maxSeamPosError = res.posError;
      if (res.rotErrorRad > maxSeamRotErrorRad) maxSeamRotErrorRad = res.rotErrorRad;
      if ((res.posError > seamTolerance || res.rotErrorRad > seamTolerance) && !badSeamCounter) {
        badSeamCounter = { bone: b.name, ...res };
      }
    }
  } else {
    const partByName = new Map(rigSpec.parts.map((p) => [p.name, p]));
    for (const j of rigSpec.joints || []) {
      const p0 = partByName.get(j.part0);
      const p1 = partByName.get(j.part1);
      if (!p0 || !p1) continue;
      const t0 = cframeFromComponents(p0.worldCFrame.cframe12);
      const t1 = cframeFromComponents(p1.worldCFrame.cframe12);
      const c0 = cframeFromComponents(j.c0.cframe12);
      const c1 = cframeFromComponents(j.c1.cframe12);
      const a0 = cframeMul(t0, c0);
      const a1 = cframeMul(t1, c1);
      const res = cframeResidual(a0, a1);
      if (res.posError > maxSeamPosError) maxSeamPosError = res.posError;
      if (res.rotErrorRad > maxSeamRotErrorRad) maxSeamRotErrorRad = res.rotErrorRad;
      if ((res.posError > seamTolerance || res.rotErrorRad > seamTolerance) && !badSeamCounter) {
        badSeamCounter = { joint: j.name, ...res };
      }
    }
  }

  // Standard R15/R6 schema check
  let schemaOk = true;
  let schemaCounter = null;
  if (strictStandard && (rigSpec.rigType === 'R15' || rigSpec.rigType === 'R6')) {
    const partNames = new Set(rigSpec.parts.map((p) => p.name));
    const required = rigSpec.rigType === 'R15' ? R15_REQUIRED_PARTS : R6_REQUIRED_PARTS;
    const missing = required.filter((r) => !partNames.has(r));
    if (missing.length > 0) {
      schemaOk = false;
      schemaCounter = { rigType: rigSpec.rigType, missingParts: missing };
    }
  }

  // Ragdoll limits check
  let ragdollOk = true;
  let ragdollCounter = null;
  for (const rc of rigSpec.ragdollConstraints || []) {
    const valid =
      isFiniteNum(rc.upperAngle) && rc.upperAngle > 0 && rc.upperAngle <= 180 &&
      isFiniteNum(rc.twistLowerAngle) && isFiniteNum(rc.twistUpperAngle) &&
      rc.twistLowerAngle <= rc.twistUpperAngle &&
      rc.twistLowerAngle >= -180 && rc.twistUpperAngle <= 180;
    if (!valid) {
      ragdollOk = false;
      ragdollCounter = rc;
      break;
    }
  }

  // IK chains check (chainRoot must be strict ancestor of endEffector in kinematic tree)
  let ikOk = true;
  let ikCounter = null;
  const parentOf = new Map();
  for (const e of edges) parentOf.set(e.to, e.from);
  for (const ik of rigSpec.ikControls || []) {
    let cur = ik.endEffector;
    let found = false;
    const seen = new Set();
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      if (cur === ik.chainRoot) {
        found = true;
        break;
      }
      cur = parentOf.get(cur);
    }
    if (!found || ik.chainRoot === ik.endEffector) {
      ikOk = false;
      ikCounter = ik;
      break;
    }
  }

  const obligations = [
    makeObligation('RIG_ACYCLIC_TREE', acyclicOk, {
      metric: tree.cycle ? tree.cycle.length : 0,
      threshold: 0,
      detail: 'No duplicate nodes, dangling joint references, or cycles.',
      counterexample: acyclicOk ? null : { cycle: tree.cycle, duplicates: tree.duplicateNodes, missing: tree.missingReferences },
    }),
    makeObligation('RIG_SINGLE_ROOT_REACHABLE', reachOk, {
      metric: tree.orphans.length + tree.multiParentNodes.length,
      threshold: 0,
      detail: 'Every part/bone has at most one parent and is reachable from root.',
      counterexample: reachOk ? null : { rootExists: tree.rootExists, rootHasParent: tree.rootHasParent, multiParentNodes: tree.multiParentNodes, orphans: tree.orphans },
    }),
    makeObligation('RIG_SO3_PROPER_ROTATIONS', !badRotCounter, {
      metric: maxOrthoError,
      threshold: orthoTolerance,
      detail: 'Every CFrame rotation matrix satisfies ||R^T R - I||_F <= tol and |det(R) - 1| <= tol.',
      counterexample: badRotCounter,
    }),
    makeObligation('RIG_SEAM_CLOSURE', !badSeamCounter, {
      metric: { maxSeamPosError, maxSeamRotErrorRad },
      threshold: seamTolerance,
      detail: 'Every Motor6D satisfies T_part0 * C0 = T_part1 * C1 (or Bone parent * local = world).',
      counterexample: badSeamCounter,
    }),
    makeObligation('RIG_STANDARD_SCHEMA', schemaOk, {
      metric: schemaCounter ? schemaCounter.missingParts.length : 0,
      threshold: 0,
      detail: 'Standard R15/R6 presets include all required Roblox limbs.',
      counterexample: schemaCounter,
    }),
    makeObligation('RIG_RAGDOLL_LIMITS', ragdollOk, {
      metric: (rigSpec.ragdollConstraints || []).length,
      threshold: '0 < upperAngle <= 180, -180 <= twistLower <= twistUpper <= 180',
      detail: 'All BallSocketConstraint cone and twist limits are physically valid.',
      counterexample: ragdollCounter,
    }),
    makeObligation('RIG_IK_CHAIN_VALID', ikOk, {
      metric: (rigSpec.ikControls || []).length,
      threshold: 'chainRoot strict ancestor of endEffector',
      detail: 'All IKControl specs form valid ancestor->descendant chains.',
      counterexample: ikCounter,
    }),
  ];

  const axioms = [
    'kernel:so3_matrix_check',
    'kernel:se3_seam_closure',
    'kernel:kinematic_tree_verifier',
  ];

  if (dualKernel) {
    const indep = independentCheckRig(rigSpec, { seamTolerance, orthoTolerance });
    const primaryCoreOk = acyclicOk && reachOk && !badRotCounter && !badSeamCounter;
    const parityOk = indep.ok && indep.ok === primaryCoreOk;
    obligations.push(makeObligation('RIG_DUAL_KERNEL_PARITY', parityOk, {
      metric: {
        primaryCoreOk,
        secondaryOk: indep.ok,
        maxOrthoDiff: Math.abs((Number.isFinite(maxOrthoError) ? maxOrthoError : 0) - (Number.isFinite(indep.maxOrthoError) ? indep.maxOrthoError : 0)),
      },
      threshold: 'secondary ok == true and matches primary',
      detail: 'Independent 4x4 homogeneous matrix kernel agrees with primary SE(3) verifier.',
      counterexample: parityOk ? null : { failures: indep.failures },
    }));
    axioms.push('secondary_kernel:independent_4x4_v1');
  }

  return finalizeCertificate('rig_blueprint', obligations, axioms, {
    preset: rigSpec.preset,
    rigType: rigSpec.rigType,
    rigKind: rigSpec.kind,
    verificationConfig: {
      strictStandard: Boolean(strictStandard),
      seamTolerance,
      orthoTolerance,
      dualKernel: Boolean(dualKernel),
    },
    maxSeamPosError,
    maxSeamRotErrorRad,
    maxOrthoError,
  });
}

// --- 3. Animation Continuity, Quaternion & Velocity Certificate ---

function validateCurveAnimationPrimary(ca, { rigSpec = null, loopPosTolerance = 1e-3, loopRotTolerance = 1e-2 } = {}) {
  if (!ca || typeof ca !== 'object' || !ca.tracks || typeof ca.tracks !== 'object') {
    return { ok: false, counterexample: { reason: 'missing_tracks' }, trackCount: 0 };
  }
  if (!isFiniteNum(ca.duration) || ca.duration <= 0) {
    return { ok: false, counterexample: { reason: 'invalid_duration', duration: ca.duration }, trackCount: 0 };
  }
  const trackEntries = Object.entries(ca.tracks);
  if (trackEntries.length === 0) {
    return { ok: false, counterexample: { reason: 'empty_tracks' }, trackCount: 0 };
  }

  let validJoints = null;
  if (rigSpec) {
    validJoints = new Set();
    for (const j of rigSpec.joints || []) {
      validJoints.add(j.name);
      validJoints.add(j.part1);
    }
    for (const b of rigSpec.bones || []) validJoints.add(b.name);
  }

  const validModes = new Set(['Constant', 'Linear', 'Cubic']);
  for (const [jn, tr] of trackEntries) {
    if (validJoints && !validJoints.has(jn)) {
      return { ok: false, counterexample: { joint: jn, reason: 'unknown_joint' }, trackCount: trackEntries.length };
    }
    for (const grp of ['position', 'rotation']) {
      const chMap = tr && tr[grp];
      if (!chMap || typeof chMap !== 'object') {
        return { ok: false, counterexample: { joint: jn, group: grp, reason: 'missing_channel_group' }, trackCount: trackEntries.length };
      }
      for (const axis of ['X', 'Y', 'Z']) {
        const keys = chMap[axis];
        if (!Array.isArray(keys) || keys.length === 0) {
          return { ok: false, counterexample: { joint: jn, group: grp, axis, reason: 'empty_keys' }, trackCount: trackEntries.length };
        }
        for (let i = 0; i < keys.length; i++) {
          const k = keys[i];
          if (!k || !isFiniteNum(k.time) || !isFiniteNum(k.value)) {
            return { ok: false, counterexample: { joint: jn, group: grp, axis, index: i, reason: 'non_finite_key' }, trackCount: trackEntries.length };
          }
          if (k.time < -1e-6 || k.time > ca.duration + 1e-6) {
            return { ok: false, counterexample: { joint: jn, group: grp, axis, index: i, time: k.time, reason: 'out_of_bounds_time' }, trackCount: trackEntries.length };
          }
          if (i > 0 && k.time <= keys[i - 1].time) {
            return { ok: false, counterexample: { joint: jn, group: grp, axis, index: i, reason: 'non_monotonic_time' }, trackCount: trackEntries.length };
          }
          const mode = k.interpolation || 'Cubic';
          if (!validModes.has(mode)) {
            return { ok: false, counterexample: { joint: jn, group: grp, axis, index: i, mode, reason: 'invalid_interpolation' }, trackCount: trackEntries.length };
          }
          if (mode !== 'Cubic' && k.rightTangent !== undefined && k.rightTangent !== null) {
            return { ok: false, counterexample: { joint: jn, group: grp, axis, index: i, mode, reason: 'right_tangent_on_non_cubic' }, trackCount: trackEntries.length };
          }
        }
        if (ca.loop && keys.length >= 2) {
          const k0 = keys[0];
          const kl = keys[keys.length - 1];
          if (grp === 'position') {
            if (Math.abs(k0.value - kl.value) > loopPosTolerance) {
              return { ok: false, counterexample: { joint: jn, group: grp, axis, reason: 'loop_gap' }, trackCount: trackEntries.length };
            }
          } else {
            const modDelta = Math.abs(Math.atan2(Math.sin(k0.value - kl.value), Math.cos(k0.value - kl.value)));
            if (modDelta > loopRotTolerance) {
              return { ok: false, counterexample: { joint: jn, group: grp, axis, reason: 'loop_rot_gap' }, trackCount: trackEntries.length };
            }
          }
        }
      }
    }
  }
  return { ok: true, counterexample: null, trackCount: trackEntries.length };
}

function verifyAnimationCertificate(animSpec, {
  rigSpec = null,
  maxAngularVelRadPerSec = 35,
  loopPosTolerance = 1e-3,
  loopRotTolerance = 1e-2,
  quatNormTolerance = 1e-4,
  dualKernel = true,
} = {}) {
  const normRig = rigSpec ? normalizeRigSpec(rigSpec) : null;
  const ks = animSpec && animSpec.keyframeSequence
    ? animSpec.keyframeSequence
    : (animSpec && Array.isArray(animSpec.keyframes) ? animSpec : null);
  const ca = animSpec && animSpec.curveAnimation
    ? animSpec.curveAnimation
    : (animSpec && animSpec.tracks && typeof animSpec.tracks === 'object' ? animSpec : null);

  if (!ks && !ca) {
    return finalizeCertificate(
      'animation_clip',
      [makeObligation('ANIM_INPUT_VALID', false, { detail: 'animation with keyframes or curveAnimation tracks is required.' })],
      ['kernel:s3_quaternion_check']
    );
  }

  const obligations = [];
  const axioms = [];
  let maxQuatNormErr = 0;
  let maxLoopPosErr = 0;
  let maxLoopRotErrRad = 0;
  let maxAngularVel = 0;
  let metaName = (ks && ks.name) || (ca && ca.name) || 'animation';
  let metaRigType = (ks && ks.rigType) || (ca && ca.rigType) || 'R15';
  let metaDuration = (ks && ks.duration) ?? (ca && ca.duration) ?? 0;
  let metaLoop = Boolean((ks && ks.loop) || (ca && ca.loop));

  if (ks) {
    axioms.push('kernel:s3_quaternion_check', 'kernel:animation_continuity_checker');
    const frames = ks.keyframes || [];
    const duration = ks.duration;

    if (frames.length === 0) {
      obligations.push(makeObligation('ANIM_INPUT_VALID', false, { detail: 'keyframeSequence contains zero keyframes.' }));
    } else {
      let timelineOk = isFiniteNum(duration) && duration > 0;
      let timelineCounter = null;
      for (let i = 0; i < frames.length; i++) {
        const t = frames[i].time;
        if (!isFiniteNum(t) || t < -1e-6 || t > duration + 1e-6) {
          timelineOk = false;
          timelineCounter = { index: i, time: t, duration };
          break;
        }
        if (i > 0 && t <= frames[i - 1].time) {
          timelineOk = false;
          timelineCounter = { index: i, prevTime: frames[i - 1].time, time: t };
          break;
        }
      }

      let quatCounter = null;
      const animatedJoints = new Set();
      for (const kf of frames) {
        for (const [jn, p] of Object.entries(kf.poses || {})) {
          animatedJoints.add(jn);
          if (!isFiniteVec3(p.position) || !isFiniteQuat(p.quaternion)) {
            quatCounter = { time: kf.time, joint: jn, reason: 'non_finite_pose' };
            maxQuatNormErr = Infinity;
            break;
          }
          const err = Math.abs(quatNorm(p.quaternion) - 1);
          if (err > maxQuatNormErr) maxQuatNormErr = err;
          if (err > quatNormTolerance && !quatCounter) {
            quatCounter = { time: kf.time, joint: jn, normError: err };
          }
        }
        if (quatCounter) break;
      }

      let coverageOk = true;
      let coverageCounter = null;
      if (normRig) {
        const validJoints = new Set();
        for (const j of normRig.joints || []) {
          validJoints.add(j.name);
          validJoints.add(j.part1);
        }
        for (const b of normRig.bones || []) validJoints.add(b.name);
        for (const jn of animatedJoints) {
          if (!validJoints.has(jn)) {
            coverageOk = false;
            coverageCounter = { missingJoint: jn, rigType: normRig.rigType };
            break;
          }
        }
      }

      let loopCounter = null;
      if (ks.loop && frames.length >= 2) {
        const first = frames[0].poses || {};
        const last = frames[frames.length - 1].poses || {};
        for (const jn of animatedJoints) {
          const pa = first[jn];
          const pb = last[jn];
          if (!pa || !pb) {
            loopCounter = { joint: jn, reason: 'missing_endpoint_pose' };
            maxLoopPosErr = Infinity;
            maxLoopRotErrRad = Infinity;
            break;
          }
          const pe = v3Dist(pa.position, pb.position);
          const re = quatAngleBetween(pa.quaternion, pb.quaternion);
          if (pe > maxLoopPosErr) maxLoopPosErr = pe;
          if (re > maxLoopRotErrRad) maxLoopRotErrRad = re;
          if ((pe > loopPosTolerance || re > loopRotTolerance) && !loopCounter) {
            loopCounter = { joint: jn, posError: pe, rotErrorRad: re };
          }
        }
      }

      let velCounter = null;
      for (let i = 1; i < frames.length; i++) {
        const dt = frames[i].time - frames[i - 1].time;
        if (dt <= 1e-6) continue;
        const prevP = frames[i - 1].poses || {};
        const currP = frames[i].poses || {};
        for (const jn of Object.keys(currP)) {
          if (!prevP[jn]) continue;
          const angle = quatAngleBetween(prevP[jn].quaternion, currP[jn].quaternion);
          const vel = angle / dt;
          if (vel > maxAngularVel) maxAngularVel = vel;
          if (vel > maxAngularVelRadPerSec && !velCounter) {
            velCounter = { joint: jn, time: frames[i].time, angularVelRadPerSec: vel };
          }
        }
      }

      let markersOk = true;
      let markerCounter = null;
      for (const kf of frames) {
        for (const mk of kf.markers || []) {
          if (!mk || typeof mk.name !== 'string' || !mk.name.trim()) {
            markersOk = false;
            markerCounter = { time: kf.time, marker: mk };
            break;
          }
        }
        if (!markersOk) break;
      }

      obligations.push(
        makeObligation('ANIM_FINITE_TIMELINE', timelineOk, {
          metric: { keyframeCount: frames.length, duration },
          threshold: '0 <= t_0 < t_1 < ... <= duration',
          detail: 'Keyframe timestamps are finite, strictly increasing, and within duration.',
          counterexample: timelineCounter,
        }),
        makeObligation('ANIM_QUATERNION_NORMALIZED', !quatCounter, {
          metric: maxQuatNormErr,
          threshold: quatNormTolerance,
          detail: 'All pose positions are finite and quaternions satisfy | ||q|| - 1 | <= tol.',
          counterexample: quatCounter,
        }),
        makeObligation('ANIM_RIG_JOINT_COVERAGE', coverageOk, {
          metric: animatedJoints.size,
          threshold: normRig ? 'subset of target rig joints/bones' : 'skipped (no rigSpec provided)',
          detail: 'Every animated joint exists in the supplied target rig.',
          counterexample: coverageCounter,
        }),
        makeObligation('ANIM_LOOP_CONTINUITY', !loopCounter, {
          metric: { maxLoopPosErr, maxLoopRotErrRad },
          threshold: ks.loop ? { pos: loopPosTolerance, rotRad: loopRotTolerance } : 'non-looping',
          detail: 'Looping clips satisfy p(T) ~= p(0) and angle(q(T), q(0)) ~= 0.',
          counterexample: loopCounter,
        }),
        makeObligation('ANIM_ANGULAR_VELOCITY_BOUND', !velCounter, {
          metric: maxAngularVel,
          threshold: maxAngularVelRadPerSec,
          detail: 'Frame-to-frame joint angular velocity stays within physical bound.',
          counterexample: velCounter,
        }),
        makeObligation('ANIM_MARKER_INTEGRITY', markersOk, {
          metric: frames.reduce((s, kf) => s + (kf.markers ? kf.markers.length : 0), 0),
          threshold: 'non-empty marker names',
          detail: 'All KeyframeMarkers have valid names inside the timeline.',
          counterexample: markerCounter,
        })
      );
    }
  }

  let indepAnim = null;
  if (ca) {
    axioms.push('kernel:curve_animation_checker');
    const curveCheck = validateCurveAnimationPrimary(ca, {
      rigSpec: normRig,
      loopPosTolerance,
      loopRotTolerance,
    });
    obligations.push(makeObligation('ANIM_CURVE_VALID', curveCheck.ok, {
      metric: curveCheck.trackCount,
      threshold: 'monotonic finite keys, valid modes, rightTangent only on Cubic, loop parity',
      detail: 'All CurveAnimation FloatCurve tracks satisfy Roblox structural & continuity invariants.',
      counterexample: curveCheck.counterexample,
    }));

    if (ks) {
      const ksMarkers = (ks.keyframes || []).reduce((s, kf) => s + (Array.isArray(kf.markers) ? kf.markers.length : 0), 0);
      const caMarkers = Array.isArray(ca.markers) ? ca.markers.length : 0;
      obligations.push(makeObligation('ANIM_CURVE_MARKERS_PARITY', ksMarkers === caMarkers, {
        metric: { keyframeMarkers: ksMarkers, curveMarkers: caMarkers },
        threshold: 'keyframeMarkers == curveMarkers',
        detail: 'CurveAnimation MarkerCurve count matches KeyframeSequence markers.',
        counterexample: ksMarkers === caMarkers ? null : { ksMarkers, caMarkers },
      }));
    }
  }

  if (dualKernel) {
    indepAnim = independentCheckAnimation(animSpec, {
      rigSpec: normRig,
      maxAngularVelRadPerSec,
      loopPosTolerance,
      loopRotTolerance,
      quatNormTolerance,
    });
    if (ks && ca) {
      const equivFails = indepAnim.failures.filter((f) => f.startsWith('equiv_'));
      obligations.push(makeObligation('ANIM_CURVE_EQUIVALENCE', equivFails.length === 0, {
        metric: { maxCurvePosErr: indepAnim.maxCurvePosErr, maxCurveRotErrRad: indepAnim.maxCurveRotErrRad },
        threshold: 'keyframes <= 1e-2, zero midpoint flips',
        detail: 'Independent FloatCurve Hermite evaluation matches KeyframeSequence without wraparound flips.',
        counterexample: equivFails.length > 0 ? equivFails[0] : null,
      }));
    }
    const primarySoFar = obligations.every((o) => o.status === 'PASS');
    const parityOk = indepAnim.ok === primarySoFar && indepAnim.ok;
    obligations.push(makeObligation('ANIM_DUAL_KERNEL_PARITY', parityOk, {
      metric: { primaryOk: primarySoFar, secondaryOk: indepAnim.ok },
      threshold: 'secondary ok == true and matches primary',
      detail: 'Independent curve/quaternion checker agrees with primary animation verifier.',
      counterexample: parityOk ? null : { failures: indepAnim.failures },
    }));
    axioms.push('secondary_kernel:independent_curve_v1');
  }

  return finalizeCertificate('animation_clip', obligations, axioms, {
    name: metaName,
    rigType: metaRigType,
    duration: metaDuration,
    loop: metaLoop,
    verificationConfig: {
      maxAngularVelRadPerSec,
      loopPosTolerance,
      loopRotTolerance,
      quatNormTolerance,
      dualKernel: Boolean(dualKernel),
    },
    maxQuatNormErr,
    maxLoopPosErr,
    maxLoopRotErrRad,
    maxAngularVelRadPerSec: maxAngularVel,
    ...(indepAnim ? {
      maxCurvePosErr: indepAnim.maxCurvePosErr,
      maxCurveRotErrRad: indepAnim.maxCurveRotErrRad,
      maxCurveOvershootPos: indepAnim.maxCurveOvershootPos,
      maxCurveOvershootRot: indepAnim.maxCurveOvershootRot,
    } : {}),
  });
}

// --- 4. DAG Acyclicity & Scheduling Certificate ---

function verifyDagCertificate(subtasks, dependencies, { dualKernel = true } = {}) {
  const nodeIds = (subtasks || []).map((s) => (typeof s === 'string' ? s : s && s.id));
  const analysis = analyzeDirectedGraph(nodeIds, dependencies || []);

  const obligations = [
    makeObligation('DAG_UNIQUE_NODES', analysis.duplicateNodes.length === 0 && analysis.invalidNodes.length === 0, {
      metric: analysis.duplicateNodes.length + analysis.invalidNodes.length,
      threshold: 0,
      detail: 'All subtask node IDs are non-empty unique strings.',
      counterexample: (analysis.duplicateNodes.length || analysis.invalidNodes.length)
        ? { duplicateNodes: analysis.duplicateNodes, invalidNodes: analysis.invalidNodes }
        : null,
    }),
    makeObligation('DAG_VALID_EDGES', analysis.missingReferences.length === 0, {
      metric: analysis.missingReferences.length,
      threshold: 0,
      detail: 'Every dependency edge references existing from/to node IDs.',
      counterexample: analysis.missingReferences[0] || null,
    }),
    makeObligation('DAG_ACYCLIC', analysis.acyclic, {
      metric: analysis.cycle ? analysis.cycle.length : 0,
      threshold: 0,
      detail: 'Task graph contains zero self-loops or directed cycles.',
      counterexample: analysis.cycle ? { cycle: analysis.cycle } : null,
    }),
  ];

  const axioms = ['kernel:kahn_topo_sort', 'kernel:dfs_cycle_witness'];
  if (dualKernel) {
    const indep = independentCheckDag(subtasks, dependencies);
    const primaryOk = obligations.every((o) => o.status === 'PASS');
    const parityOk = indep.ok === primaryOk;
    obligations.push(makeObligation('DAG_DUAL_KERNEL_PARITY', parityOk, {
      metric: { primaryOk, secondaryOk: indep.ok },
      threshold: 'primary == secondary',
      detail: 'Independent iterative peeling checker agrees with primary DAG verifier.',
      counterexample: parityOk ? null : { failures: indep.failures },
    }));
    axioms.push('secondary_kernel:independent_dag_v1');
  }

  return finalizeCertificate('task_dag', obligations, axioms, {
    verificationConfig: {
      dualKernel: Boolean(dualKernel),
    },
    schedule: analysis.acyclic
      ? {
          topologicalOrder: analysis.topologicalOrder,
          parallelWaves: analysis.waves,
          criticalPath: analysis.criticalPath,
          criticalPathLength: analysis.criticalPathLength,
        }
      : null,
  });
}

// --- 5. Challenge vs Solution Specification Comparator ---

function compareChallengeSolution({ kind, challenge = {}, solution, luauSource = null } = {}) {
  const obligations = [];
  const axioms = ['comparator:spec_fidelity_v1'];

  if (kind === 'rig') {
    const norm = normalizeRigSpec(solution);
    if (!norm) {
      obligations.push(makeObligation('SPEC_RIG_PRESENT', false, { detail: 'Valid rig solution required.' }));
    } else {
      if (challenge.preset) {
        obligations.push(makeObligation('SPEC_RIG_PRESET', norm.preset === challenge.preset, {
          metric: norm.preset,
          threshold: challenge.preset,
          detail: 'Delivered rig preset matches challenge specification.',
        }));
      }
      if (challenge.rigType) {
        obligations.push(makeObligation('SPEC_RIG_TYPE', norm.rigType === challenge.rigType, {
          metric: norm.rigType,
          threshold: challenge.rigType,
          detail: 'Delivered rigType matches challenge specification.',
        }));
      }
      if (isFiniteNum(challenge.scale)) {
        const diff = Math.abs((norm.scale ?? 1) - challenge.scale);
        obligations.push(makeObligation('SPEC_RIG_SCALE', diff <= 1e-5, {
          metric: norm.scale,
          threshold: challenge.scale,
          detail: 'Rig scale matches challenge specification.',
        }));
      }
      if (Array.isArray(challenge.origin) && challenge.origin.length === 3 && Array.isArray(norm.origin)) {
        const d = v3Dist(norm.origin, challenge.origin);
        obligations.push(makeObligation('SPEC_RIG_ORIGIN', d <= 1e-4, {
          metric: d,
          threshold: 1e-4,
          detail: 'Rig origin matches challenge specification.',
        }));
      }
      if (challenge.includeRagdoll) {
        const expected = (norm.joints || []).length;
        const actual = (norm.ragdollConstraints || []).length;
        obligations.push(makeObligation('SPEC_RIG_RAGDOLL', actual >= expected && actual > 0, {
          metric: actual,
          threshold: `>= ${expected}`,
          detail: 'Ragdoll BallSocketConstraints cover every joint.',
        }));
      }
      if (challenge.includeIK) {
        const actual = (norm.ikControls || []).length;
        obligations.push(makeObligation('SPEC_RIG_IK', actual > 0, {
          metric: actual,
          threshold: '> 0',
          detail: 'IKControl specs are present when requested.',
        }));
      }
      if (Array.isArray(challenge.requiredParts)) {
        const partSet = new Set(norm.parts.map((p) => p.name));
        const missing = challenge.requiredParts.filter((p) => !partSet.has(p));
        obligations.push(makeObligation('SPEC_RIG_REQUIRED_PARTS', missing.length === 0, {
          metric: missing.length,
          threshold: 0,
          detail: 'All required rig parts are present.',
          counterexample: missing.length ? missing : null,
        }));
      }
      if (typeof luauSource === 'string') {
        const luauCert = verifyLuauCertificate(luauSource, { scriptType: 'ModuleScript' });
        obligations.push(makeObligation('SPEC_RIG_LUAU_VALID', luauCert.ok, {
          metric: luauCert.failedCount,
          threshold: 0,
          detail: 'Generated rig Luau builder passes certification.',
          counterexample: luauCert.ok ? null : luauCert.obligations.find((o) => o.status === 'FAIL'),
        }));
        axioms.push(...luauCert.axioms);

        const missingEntities = [];
        for (const j of norm.joints || []) {
          if (!luauSource.includes(JSON.stringify(j.name))) missingEntities.push(`joint:${j.name}`);
        }
        for (const b of norm.bones || []) {
          if (!luauSource.includes(JSON.stringify(b.name))) missingEntities.push(`bone:${b.name}`);
        }
        for (const ik of norm.ikControls || []) {
          if (!luauSource.includes('Instance.new("IKControl")') || !luauSource.includes(JSON.stringify(ik.name))) {
            missingEntities.push(`ikControl:${ik.name}`);
          }
        }
        if ((norm.ragdollConstraints || []).length > 0 && !luauSource.includes('Instance.new("BallSocketConstraint")')) {
          missingEntities.push('BallSocketConstraint');
        }
        if ((norm.attachments || []).length > 0 && !luauSource.includes('Instance.new("Attachment")')) {
          missingEntities.push('RigAttachment');
        }
        obligations.push(makeObligation('SPEC_RIG_LUAU_FIDELITY', missingEntities.length === 0, {
          metric: missingEntities.length,
          threshold: 0,
          detail: 'Generated Luau builder realizes every joint, bone, attachment, ragdoll constraint, and IKControl.',
          counterexample: missingEntities.length ? missingEntities : null,
        }));
      }
    }
  } else if (kind === 'animation') {
    const ks = solution && (solution.keyframeSequence || (Array.isArray(solution.keyframes) ? solution : null));
    const ca = solution && (solution.curveAnimation || (solution.tracks ? solution : null));
    const rigType = (ks && ks.rigType) || (ca && ca.rigType);
    const loop = Boolean((ks && ks.loop) || (ca && ca.loop));
    const duration = (ks && ks.duration) ?? (ca && ca.duration);
    const markers = ca && Array.isArray(ca.markers)
      ? ca.markers
      : (ks ? ks.keyframes.flatMap((kf) => kf.markers || []) : []);
    const joints = new Set([
      ...((ca && ca.tracks) ? Object.keys(ca.tracks) : []),
      ...(ks ? ks.keyframes.flatMap((kf) => Object.keys(kf.poses || {})) : []),
    ]);

    if (challenge.rigType) {
      obligations.push(makeObligation('SPEC_ANIM_RIG_TYPE', rigType === challenge.rigType, {
        metric: rigType,
        threshold: challenge.rigType,
        detail: 'Delivered animation rigType matches challenge.',
      }));
    }
    if (typeof challenge.loop === 'boolean') {
      obligations.push(makeObligation('SPEC_ANIM_LOOP', loop === challenge.loop, {
        metric: loop,
        threshold: challenge.loop,
        detail: 'Delivered animation loop flag matches challenge.',
      }));
    }
    if (isFiniteNum(challenge.duration)) {
      const d = Math.abs((duration ?? -1) - challenge.duration);
      obligations.push(makeObligation('SPEC_ANIM_DURATION', d <= 1e-4, {
        metric: duration,
        threshold: challenge.duration,
        detail: 'Delivered animation duration matches challenge.',
      }));
    }
    if (Array.isArray(challenge.requiredMarkers)) {
      const markerNames = new Set(markers.map((m) => m.name));
      const missing = challenge.requiredMarkers.filter((m) => !markerNames.has(m));
      obligations.push(makeObligation('SPEC_ANIM_MARKERS', missing.length === 0, {
        metric: missing.length,
        threshold: 0,
        detail: 'All required animation markers are present.',
        counterexample: missing.length ? missing : null,
      }));
    }
    if (Array.isArray(challenge.requiredJoints)) {
      const missing = challenge.requiredJoints.filter((j) => !joints.has(j));
      obligations.push(makeObligation('SPEC_ANIM_JOINTS', missing.length === 0, {
        metric: missing.length,
        threshold: 0,
        detail: 'All required joints are animated.',
        counterexample: missing.length ? missing : null,
      }));
    }
    if (typeof luauSource === 'string') {
      const luauCert = verifyLuauCertificate(luauSource, { scriptType: 'ModuleScript' });
      obligations.push(makeObligation('SPEC_ANIM_LUAU_VALID', luauCert.ok, {
        metric: luauCert.failedCount,
        threshold: 0,
        detail: 'Generated animation Luau builder passes certification.',
        counterexample: luauCert.ok ? null : luauCert.obligations.find((o) => o.status === 'FAIL'),
      }));
      axioms.push(...luauCert.axioms);

      const missing = [];
      if (ca && Array.isArray(ca.markers) && ca.markers.length > 0 && !luauSource.includes('Instance.new("MarkerCurve")')) {
        missing.push('MarkerCurve');
      }
      if (ca && ca.tracks) {
        for (const jn of Object.keys(ca.tracks)) {
          if (!luauSource.includes(JSON.stringify(jn))) missing.push(`track:${jn}`);
        }
      }
      obligations.push(makeObligation('SPEC_ANIM_LUAU_FIDELITY', missing.length === 0, {
        metric: missing.length,
        threshold: 0,
        detail: 'Generated CurveAnimation Luau realizes every track and MarkerCurve.',
        counterexample: missing.length ? missing : null,
      }));
    }
  } else if (kind === 'luau') {
    const src = typeof solution === 'string' ? solution : (luauSource || '');
    const luauCert = verifyLuauCertificate(src, {
      scriptType: challenge.scriptType || 'auto',
      strictNoPlaceholders: Boolean(challenge.strictNoPlaceholders),
    });
    obligations.push(makeObligation('SPEC_LUAU_CERTIFIED', luauCert.ok, {
      metric: luauCert.failedCount,
      threshold: 0,
      detail: 'Luau script passes certification obligations.',
    }));
    axioms.push(...luauCert.axioms);
    if (challenge.requireStrictMode) {
      obligations.push(makeObligation('SPEC_LUAU_STRICT', /^\s*--!strict\b/m.test(src), {
        detail: 'Script declares --!strict header.',
      }));
    }
    if (Array.isArray(challenge.requiredServices)) {
      const missing = challenge.requiredServices.filter((s) => !src.includes(`GetService("${s}")`) && !src.includes(`GetService('${s}')`));
      obligations.push(makeObligation('SPEC_LUAU_SERVICES', missing.length === 0, {
        metric: missing.length,
        threshold: 0,
        detail: 'All required Roblox services are referenced.',
        counterexample: missing.length ? missing : null,
      }));
    }
    if (Array.isArray(challenge.requiredSymbols)) {
      const missing = challenge.requiredSymbols.filter((sym) => !src.includes(sym));
      obligations.push(makeObligation('SPEC_LUAU_SYMBOLS', missing.length === 0, {
        metric: missing.length,
        threshold: 0,
        detail: 'All required symbols appear in the delivered Luau script.',
        counterexample: missing.length ? missing : null,
      }));
    }
  } else if (kind === 'dag') {
    const subtasks = (solution && solution.subtasks) || [];
    const deps = (solution && solution.dependencies) || [];
    const ids = new Set(subtasks.map((s) => (typeof s === 'string' ? s : s && s.id)));
    if (Array.isArray(challenge.requiredSubtasks)) {
      const missing = challenge.requiredSubtasks.filter((id) => !ids.has(id));
      obligations.push(makeObligation('SPEC_DAG_SUBTASKS', missing.length === 0, {
        metric: missing.length,
        threshold: 0,
        detail: 'All required subtasks exist in DAG.',
        counterexample: missing.length ? missing : null,
      }));
    }
    if (Array.isArray(challenge.requiredEdges)) {
      const edgeSet = new Set(deps.map((e) => `${e.from}->${e.to}`));
      const missing = challenge.requiredEdges.filter((e) => !edgeSet.has(`${e.from}->${e.to}`));
      obligations.push(makeObligation('SPEC_DAG_EDGES', missing.length === 0, {
        metric: missing.length,
        threshold: 0,
        detail: 'All required dependency edges exist in DAG.',
        counterexample: missing.length ? missing : null,
      }));
    }
  } else if (kind === 'asset') {
    const spec = solution && (solution.assetSpec || solution);
    if (!spec || !Array.isArray(spec.parts)) {
      obligations.push(makeObligation('SPEC_ASSET_PRESENT', false, { detail: 'Valid assetSpec solution required.' }));
    } else {
      if (challenge.preset) {
        obligations.push(makeObligation('SPEC_ASSET_PRESET', spec.preset === challenge.preset, {
          metric: spec.preset,
          threshold: challenge.preset,
          detail: 'Asset preset matches challenge specification.',
        }));
      }
      if (challenge.style) {
        obligations.push(makeObligation('SPEC_ASSET_STYLE', spec.style === challenge.style, {
          metric: spec.style,
          threshold: challenge.style,
          detail: 'Asset material style matches challenge specification.',
        }));
      }
      if (challenge.containerClass) {
        obligations.push(makeObligation('SPEC_ASSET_CONTAINER', spec.containerClass === challenge.containerClass, {
          metric: spec.containerClass,
          threshold: challenge.containerClass,
          detail: 'Asset containerClass (Model/Tool) matches challenge specification.',
        }));
      }
      if (isFiniteNum(challenge.scale)) {
        const diff = Math.abs((spec.scale ?? 1) - challenge.scale);
        obligations.push(makeObligation('SPEC_ASSET_SCALE', diff <= 1e-5, {
          metric: spec.scale,
          threshold: challenge.scale,
          detail: 'Asset scale matches challenge specification.',
        }));
      }
      if (Array.isArray(challenge.requiredParts)) {
        const partSet = new Set(spec.parts.map((p) => p.name));
        const missing = challenge.requiredParts.filter((p) => !partSet.has(p));
        obligations.push(makeObligation('SPEC_ASSET_REQUIRED_PARTS', missing.length === 0, {
          metric: missing.length,
          threshold: 0,
          detail: 'All required asset parts are present.',
          counterexample: missing.length ? missing : null,
        }));
      }
      if (Array.isArray(challenge.requiredEffects)) {
        const effSet = new Set((spec.effects || []).map((e) => e.className));
        const missing = challenge.requiredEffects.filter((e) => !effSet.has(e));
        obligations.push(makeObligation('SPEC_ASSET_REQUIRED_EFFECTS', missing.length === 0, {
          metric: missing.length,
          threshold: 0,
          detail: 'All required asset VFX/lighting/prompt effects are present.',
          counterexample: missing.length ? missing : null,
        }));
      }
      if (typeof luauSource === 'string') {
        const luauCert = verifyLuauCertificate(luauSource, { scriptType: 'ModuleScript', strictNoPlaceholders: true });
        obligations.push(makeObligation('SPEC_ASSET_LUAU_VALID', luauCert.ok, {
          metric: luauCert.failedCount,
          threshold: 0,
          detail: 'Generated asset Luau builder passes strict static certification.',
          counterexample: luauCert.ok ? null : luauCert.obligations.find((o) => o.status === 'FAIL'),
        }));
        axioms.push(...luauCert.axioms);

        const missingEntities = [];
        for (const p of spec.parts) {
          if (!luauSource.includes(JSON.stringify(p.name))) missingEntities.push(`part:${p.name}`);
        }
        for (const w of spec.welds || []) {
          if (!luauSource.includes(JSON.stringify(w.name))) missingEntities.push(`weld:${w.name}`);
        }
        obligations.push(makeObligation('SPEC_ASSET_LUAU_FIDELITY', missingEntities.length === 0, {
          metric: missingEntities.length,
          threshold: 0,
          detail: 'Generated asset Luau builder realizes every part and weld.',
          counterexample: missingEntities.length ? missingEntities : null,
        }));
      }
    }
  } else {
    obligations.push(makeObligation('SPEC_KIND_SUPPORTED', false, { detail: `Unsupported comparator kind: ${kind}` }));
  }

  return finalizeCertificate('spec_comparator', obligations, axioms, {
    targetKind: kind,
    verificationConfig: {
      targetKind: kind,
      hasLuauSource: typeof luauSource === 'string',
    },
  });
}

function verifyAssetCertificate(assetSpec, { luauSource = null, dualKernel = true, orthoTolerance = 1e-5, groundTolerance = 1e-3 } = {}) {
  const checked = verifyAssetBlueprint(assetSpec, { orthoTolerance, groundTolerance });
  const obligations = checked.obligations.slice();
  const axioms = ['kernel:asset_geometry_checker', 'kernel:so3_matrix_check'];
  if (typeof luauSource === 'string') {
    const luauCert = verifyLuauCertificate(luauSource, { scriptType: 'ModuleScript', strictNoPlaceholders: true, dualKernel });
    obligations.push(makeObligation('ASSET_LUAU_VALID', luauCert.ok, {
      metric: luauCert.failedCount,
      threshold: 0,
      detail: 'Generated asset Luau builder passes strict static certification.',
      counterexample: luauCert.ok ? null : luauCert.obligations.find((o) => o.status === 'FAIL'),
    }));
    axioms.push(...luauCert.axioms);
  }
  if (dualKernel) {
    const indep = independentCheckAsset(assetSpec, { orthoTolerance, groundTolerance });
    const primaryAssetOk = checked.ok;
    const parityOk = indep.ok && indep.ok === primaryAssetOk;
    obligations.push(makeObligation('ASSET_DUAL_KERNEL_PARITY', parityOk, {
      metric: { primaryOk: primaryAssetOk, secondaryOk: indep.ok },
      threshold: 'secondary ok == true and matches primary',
      detail: 'Independent zero-shared-import asset geometry checker agrees with primary asset verifier.',
      counterexample: parityOk ? null : { failures: indep.failures },
    }));
    axioms.push('secondary_kernel:independent_asset_v1');
  }
  return finalizeCertificate('asset_blueprint', obligations, axioms, {
    preset: assetSpec && assetSpec.preset,
    style: assetSpec && assetSpec.style,
    category: assetSpec && assetSpec.category,
    partCount: assetSpec && Array.isArray(assetSpec.parts) ? assetSpec.parts.length : 0,
    ...(typeof luauSource === 'string' ? { luauSourceSha256: sha256Hex(luauSource) } : {}),
    verificationConfig: {
      hasLuauSource: typeof luauSource === 'string',
      dualKernel: Boolean(dualKernel),
      orthoTolerance,
      groundTolerance,
    },
    maxOrthoError: checked.maxOrthoError,
    minBottomY: checked.minBottomY,
    groundError: checked.groundError,
  });
}

// --- 6. Tamper-Evident Certificate Replay ---

function verifyCertificateReplay(certificate, artifact, opts = {}) {
  if (!certificate || typeof certificate !== 'object' || !certificate.digestSha256 || !certificate.kind) {
    return { ok: false, kind: null, tampered: true, expectedDigest: null, actualDigest: null, replayed: null, error: 'Invalid certificate payload.' };
  }
  const cfg = certificate.verificationConfig && typeof certificate.verificationConfig === 'object'
    ? certificate.verificationConfig
    : {};
  const pick = (key, fallback) => (opts[key] !== undefined ? opts[key] : (cfg[key] !== undefined ? cfg[key] : fallback));

  let replayed = null;
  switch (certificate.kind) {
    case 'luau_script':
      replayed = verifyLuauCertificate(typeof artifact === 'string' ? artifact : (artifact && artifact.source) || '', {
        scriptType: (artifact && artifact.scriptType) || cfg.scriptType || certificate.scriptType || 'auto',
        strictNoPlaceholders: Boolean(pick('strictNoPlaceholders', false)),
        dualKernel: Boolean(pick('dualKernel', true)),
      });
      break;
    case 'rig_blueprint':
      replayed = verifyRigCertificate(artifact && artifact.rigSpec ? artifact.rigSpec : artifact, {
        strictStandard: Boolean(pick('strictStandard', true)),
        seamTolerance: pick('seamTolerance', 1e-3),
        orthoTolerance: pick('orthoTolerance', 1e-5),
        dualKernel: Boolean(pick('dualKernel', true)),
      });
      break;
    case 'animation_clip':
      replayed = verifyAnimationCertificate(artifact, {
        rigSpec: opts.rigSpec || null,
        maxAngularVelRadPerSec: pick('maxAngularVelRadPerSec', 35),
        loopPosTolerance: pick('loopPosTolerance', 1e-3),
        loopRotTolerance: pick('loopRotTolerance', 1e-2),
        quatNormTolerance: pick('quatNormTolerance', 1e-4),
        dualKernel: Boolean(pick('dualKernel', true)),
      });
      break;
    case 'task_dag':
      replayed = verifyDagCertificate(artifact && artifact.subtasks, artifact && artifact.dependencies, {
        dualKernel: Boolean(pick('dualKernel', true)),
      });
      break;
    case 'bundle':
      replayed = verifyBundleCertificate({
        ...(artifact || {}),
        strictNoPlaceholders: Boolean(pick('strictNoPlaceholders', false)),
        dualKernel: Boolean(pick('dualKernel', true)),
      });
      break;
    case 'asset_blueprint': {
      const spec = artifact && artifact.assetSpec ? artifact.assetSpec : artifact;
      const luauSrc = opts.luauSource !== undefined ? opts.luauSource : (artifact && typeof artifact.luauSource === 'string' ? artifact.luauSource : null);
      replayed = verifyAssetCertificate(spec, {
        luauSource: luauSrc,
        dualKernel: Boolean(pick('dualKernel', true)),
        orthoTolerance: pick('orthoTolerance', 1e-5),
        groundTolerance: pick('groundTolerance', 1e-3),
      });
      break;
    }
    case 'spec_comparator':
      replayed = compareChallengeSolution(artifact && typeof artifact === 'object' ? artifact : {});
      break;
    case 'release_audit': {
      const { verifyReleaseCertificate } = require('./release-engine');
      replayed = verifyReleaseCertificate({
        ...(artifact && typeof artifact === 'object' ? artifact : {}),
        strictNoPlaceholders: Boolean(pick('strictNoPlaceholders', false)),
        dualKernel: Boolean(pick('dualKernel', true)),
        requirePublishReady: Boolean(pick('requirePublishReady', false)),
      });
      break;
    }
    default:
      return { ok: false, kind: certificate.kind, tampered: true, expectedDigest: certificate.digestSha256, actualDigest: null, replayed: null, error: `Unsupported certificate kind: ${certificate.kind}` };
  }
  const match = replayed.digestSha256 === certificate.digestSha256 && replayed.status === certificate.status;
  return {
    ok: match,
    kind: certificate.kind,
    tampered: !match,
    expectedDigest: certificate.digestSha256,
    actualDigest: replayed.digestSha256,
    replayed,
  };
}

// --- 7. Bounded Certificate-Guided Auto-Repair ---

function cloneJson(val) {
  return JSON.parse(JSON.stringify(val));
}

function makeTransformObjFromCf(cf) {
  const q = quatFromMat3(cf.rot);
  return {
    position: cf.pos.map((v) => roundFixed(v, 6)),
    eulerXYZ: quatToEulerXYZ(q).map((v) => roundFixed(v, 6)),
    cframe12: cframeToComponents(cf).map((v) => roundFixed(v, 8)),
  };
}

function repairRigOnce(rawSpec, repairsApplied) {
  const spec = normalizeRigSpec(cloneJson(rawSpec));
  if (!spec || !Array.isArray(spec.parts)) return rawSpec;

  const projectCfObj = (obj, label) => {
    if (!obj || !Array.isArray(obj.cframe12) || obj.cframe12.length !== 12) return cframe([0, 0, 0]);
    const raw = cframeFromComponents(obj.cframe12);
    if (mat3OrthoError(raw.rot) > 1e-6 || Math.abs(mat3Det(raw.rot) - 1) > 1e-6) {
      const fixedRot = projectToSO3(raw.rot);
      const fixed = cframe(raw.pos, fixedRot);
      repairsApplied.push(`project_so3:${label}`);
      return fixed;
    }
    return raw;
  };

  const partCfs = new Map();
  for (const p of spec.parts) {
    const cf = projectCfObj(p.worldCFrame, `part:${p.name}`);
    p.worldCFrame = makeTransformObjFromCf(cf);
    partCfs.set(p.name, cf);
  }

  if (spec.kind === 'skinned_bone') {
    const boneWorld = new Map();
    for (const b of spec.bones || []) {
      const wf = projectCfObj(b.worldCFrame, `bone:${b.name}`);
      b.worldCFrame = makeTransformObjFromCf(wf);
      boneWorld.set(b.name, wf);
    }
    const rootCf = partCfs.get(spec.rootPart) || cframe([0, 0, 0]);
    for (const b of spec.bones || []) {
      const parentCf = b.parent ? (boneWorld.get(b.parent) || rootCf) : rootCf;
      const expectedLocal = cframeMul(cframeInv(parentCf), boneWorld.get(b.name));
      const curLocal = b.localCFrame && Array.isArray(b.localCFrame.cframe12)
        ? cframeFromComponents(b.localCFrame.cframe12)
        : expectedLocal;
      const res = cframeResidual(cframeMul(parentCf, curLocal), boneWorld.get(b.name));
      if (res.posError > 1e-4 || res.rotErrorRad > 1e-4) {
        b.localCFrame = makeTransformObjFromCf(expectedLocal);
        repairsApplied.push(`recompute_bone_local:${b.name}`);
      }
    }
  } else {
    for (const j of spec.joints || []) {
      const p0Cf = partCfs.get(j.part0);
      const p1Cf = partCfs.get(j.part1);
      if (!p0Cf || !p1Cf) continue;
      const c0Cf = projectCfObj(j.c0, `joint:${j.name}.c0`);
      const c1Cf = projectCfObj(j.c1, `joint:${j.name}.c1`);
      j.c0 = makeTransformObjFromCf(c0Cf);
      j.c1 = makeTransformObjFromCf(c1Cf);
      const res = cframeResidual(cframeMul(p0Cf, c0Cf), cframeMul(p1Cf, c1Cf));
      if (res.posError > 1e-4 || res.rotErrorRad > 1e-4) {
        const pivotCf = cframeMul(p0Cf, c0Cf);
        const fixedC1 = cframeMul(cframeInv(p1Cf), pivotCf);
        j.pivot = makeTransformObjFromCf(pivotCf);
        j.c1 = makeTransformObjFromCf(fixedC1);
        repairsApplied.push(`reclose_joint_seam:${j.name}`);
      }
    }
  }

  for (const rc of spec.ragdollConstraints || []) {
    if (!isFiniteNum(rc.upperAngle) || rc.upperAngle <= 0 || rc.upperAngle > 180) {
      rc.upperAngle = isFiniteNum(rc.upperAngle) ? Math.min(180, Math.max(1, rc.upperAngle)) : 60;
      repairsApplied.push(`clamp_ragdoll_upper:${rc.jointName}`);
    }
    if (!isFiniteNum(rc.twistLowerAngle) || rc.twistLowerAngle < -180 || rc.twistLowerAngle > 180) {
      rc.twistLowerAngle = -30;
      repairsApplied.push(`clamp_ragdoll_twist_lo:${rc.jointName}`);
    }
    if (!isFiniteNum(rc.twistUpperAngle) || rc.twistUpperAngle < -180 || rc.twistUpperAngle > 180) {
      rc.twistUpperAngle = 30;
      repairsApplied.push(`clamp_ragdoll_twist_hi:${rc.jointName}`);
    }
    if (rc.twistLowerAngle > rc.twistUpperAngle) {
      const mid = 0.5 * (rc.twistLowerAngle + rc.twistUpperAngle);
      rc.twistLowerAngle = mid;
      rc.twistUpperAngle = mid;
      repairsApplied.push(`swap_ragdoll_twist:${rc.jointName}`);
    }
  }
  return spec;
}

function repairAnimationOnce(rawAnim, rigSpec, repairsApplied) {
  const anim = cloneJson(rawAnim);
  const ks = anim && (anim.keyframeSequence || (Array.isArray(anim.keyframes) ? anim : null));
  if (ks && Array.isArray(ks.keyframes) && ks.keyframes.length > 0) {
    for (const kf of ks.keyframes) {
      for (const [jn, p] of Object.entries(kf.poses || {})) {
        if (Array.isArray(p.quaternion) && p.quaternion.length === 4) {
          const nErr = Math.abs(quatNorm(p.quaternion) - 1);
          if (nErr > 1e-6) {
            const uq = quatNormalize(p.quaternion);
            p.quaternion = uq.map((v) => roundFixed(v, 8));
            p.eulerXYZ = quatToEulerXYZ(uq).map((v) => roundFixed(v, 6));
            p.cframe12 = cframeToComponents(cframe(p.position || [0, 0, 0], quatToMat3(uq))).map((v) => roundFixed(v, 8));
            repairsApplied.push(`normalize_quat:${jn}@${kf.time}`);
          }
        }
      }
    }
    if (ks.loop && ks.keyframes.length >= 2) {
      const first = ks.keyframes[0].poses || {};
      const last = ks.keyframes[ks.keyframes.length - 1].poses || {};
      for (const [jn, fp] of Object.entries(first)) {
        const lp = last[jn];
        const pe = lp && Array.isArray(lp.position) ? v3Dist(fp.position, lp.position) : Infinity;
        const re = lp && Array.isArray(lp.quaternion) ? quatAngleBetween(fp.quaternion, lp.quaternion) : Infinity;
        if (pe > 1e-4 || re > 1e-3) {
          last[jn] = cloneJson(fp);
          repairsApplied.push(`snap_loop_end:${jn}`);
        }
      }
    }
    const rebuiltCurve = buildCurveAnimationFromKeyframes({ ...ks, rigSpec });
    if (anim.keyframeSequence) {
      anim.curveAnimation = rebuiltCurve;
      if (typeof anim.luauBuilder === 'string') {
        anim.luauBuilder = generateAnimationLuauBuilder(ks, rebuiltCurve, 'curve');
      }
      repairsApplied.push('rebuild_curve_animation');
    } else if (anim.tracks) {
      Object.assign(anim, rebuiltCurve);
      repairsApplied.push('rebuild_curve_animation');
    }
  }
  return anim;
}

function repairAssetOnce(rawAsset, repairsApplied) {
  const isWrapper = rawAsset && rawAsset.assetSpec;
  const spec = cloneJson(isWrapper ? rawAsset.assetSpec : rawAsset);
  if (!spec || !Array.isArray(spec.parts) || spec.parts.length === 0) return rawAsset;

  const partNames = new Set();
  for (const p of spec.parts) {
    partNames.add(p.name);
    if (p.shape === 'Cylinder' && Array.isArray(p.size) && Math.abs(p.size[1] - p.size[2]) > 1e-4) {
      const d = Math.min(p.size[1], p.size[2]);
      p.size[1] = d;
      p.size[2] = d;
      repairsApplied.push(`fix_cylinder_diam:${p.name}`);
    }
    if (Array.isArray(p.color)) {
      const fixedColor = p.color.map((c) => Math.max(0, Math.min(255, Math.round(isFiniteNum(c) ? c : 180))));
      if (fixedColor.some((c, i) => c !== p.color[i])) {
        p.color = fixedColor;
        repairsApplied.push(`clamp_color:${p.name}`);
      }
    }
    if (p.transparency !== undefined && (!isFiniteNum(p.transparency) || p.transparency < 0 || p.transparency > 1)) {
      p.transparency = Math.max(0, Math.min(1, isFiniteNum(p.transparency) ? p.transparency : 0));
      repairsApplied.push(`clamp_transparency:${p.name}`);
    }
    if (Array.isArray(p.cframe12) && p.cframe12.length === 12) {
      const raw = cframeFromComponents(p.cframe12);
      if (mat3OrthoError(raw.rot) > 1e-6 || Math.abs(mat3Det(raw.rot) - 1) > 1e-6) {
        const fixed = cframe(raw.pos, projectToSO3(raw.rot));
        p.cframe12 = cframeToComponents(fixed).map((v) => roundFixed(v, 8));
        repairsApplied.push(`project_so3:${p.name}`);
      }
    }
  }

  if (!partNames.has(spec.primaryPart)) {
    spec.primaryPart = spec.parts[0].name;
    repairsApplied.push(`reset_primary:${spec.primaryPart}`);
  }

  const origAtts = Array.isArray(spec.attachments) ? spec.attachments : [];
  spec.attachments = origAtts.filter((att) => att && partNames.has(att.parent) && typeof att.name === 'string' && att.name.trim());
  if (spec.attachments.length !== origAtts.length) repairsApplied.push('prune_dangling_attachments');
  const attKeys = new Set(spec.attachments.map((a) => `${a.parent}.${a.name}`));

  const origWelds = Array.isArray(spec.welds) ? spec.welds : [];
  spec.welds = origWelds.filter((w) => w && partNames.has(w.part0) && partNames.has(w.part1));
  if (spec.welds.length !== origWelds.length) repairsApplied.push('prune_dangling_welds');

  const origJoints = Array.isArray(spec.joints) ? spec.joints : [];
  spec.joints = origJoints.filter((j) => j && partNames.has(j.part0) && partNames.has(j.part1) && attKeys.has(`${j.part0}.${j.attachment0}`) && attKeys.has(`${j.part1}.${j.attachment1}`));
  if (spec.joints.length !== origJoints.length) repairsApplied.push('prune_dangling_joints');

  const origEffects = Array.isArray(spec.effects) ? spec.effects : [];
  spec.effects = origEffects.filter((e) => {
    if (!e || !partNames.has(e.parent)) return false;
    const props = e.properties || {};
    if (props.Attachment0Ref && !attKeys.has(`${e.parent}.${props.Attachment0Ref}`)) return false;
    if (props.Attachment1Ref && !attKeys.has(`${e.parent}.${props.Attachment1Ref}`)) return false;
    return true;
  });
  if (spec.effects.length !== origEffects.length) repairsApplied.push('prune_dangling_effects');

  const adj = new Map();
  for (const name of partNames) adj.set(name, []);
  for (const w of spec.welds) { adj.get(w.part0).push(w.part1); adj.get(w.part1).push(w.part0); }
  for (const j of spec.joints) { adj.get(j.part0).push(j.part1); adj.get(j.part1).push(j.part0); }
  const visited = new Set([spec.primaryPart]);
  const q = [spec.primaryPart];
  while (q.length > 0) {
    const cur = q.shift();
    for (const nxt of adj.get(cur) || []) {
      if (!visited.has(nxt)) { visited.add(nxt); q.push(nxt); }
    }
  }
  for (const p of spec.parts) {
    if (!visited.has(p.name) && !p.anchored) {
      spec.welds.push({ name: `Weld_${p.name}`, part0: spec.primaryPart, part1: p.name });
      visited.add(p.name);
      repairsApplied.push(`weld_disconnected:${p.name}`);
    }
  }

  if (Array.isArray(spec.origin) && spec.origin.length === 3 && isFiniteNum(spec.origin[1])) {
    let minBottom = Infinity;
    for (const p of spec.parts) {
      const cf = cframeFromComponents(p.cframe12);
      const bottom = cf.pos[1] - computeOrientedHalfHeight(p.size, cf.rot, p.shape);
      if (bottom < minBottom) minBottom = bottom;
    }
    const shift = spec.origin[1] - minBottom;
    if (Number.isFinite(shift) && Math.abs(shift) > 1e-4) {
      for (const p of spec.parts) {
        const cf = cframeFromComponents(p.cframe12);
        cf.pos[1] = roundFixed(cf.pos[1] + shift, 6);
        p.cframe12 = cframeToComponents(cf).map((v) => roundFixed(v, 8));
        if (Array.isArray(p.position)) p.position[1] = cf.pos[1];
      }
      repairsApplied.push(`resnap_ground:${roundFixed(shift, 4)}`);
    }
  }

  const rebuiltLuau = generateAssetLuauBuilder(spec);
  if (isWrapper) {
    return { ...rawAsset, assetSpec: spec, luauBuilder: rebuiltLuau };
  }
  return spec;
}

function repairLuauOnce(source, { scriptType = 'auto', cert }, repairsApplied) {
  let updated = String(source || '');
  const { tokens } = tokenizeLuau(updated);

  // Replace standalone deprecated wait/spawn/delay outside strings/comments via line/col offsets
  const lineOffsets = [0];
  for (let i = 0; i < updated.length; i++) {
    if (updated[i] === '\n') lineOffsets.push(i + 1);
  }
  const replacements = [];
  for (let i = 0; i < tokens.length - 1; i++) {
    const t = tokens[i];
    const next = tokens[i + 1];
    if (t.type === 'ident' && next && next.value === '(' && (t.value === 'wait' || t.value === 'spawn' || t.value === 'delay')) {
      const start = (lineOffsets[t.line - 1] ?? 0) + (t.col - 1);
      replacements.push({ start, end: start + t.value.length, text: `task.${t.value}`, label: `upgrade_task_${t.value}:L${t.line}` });
    }
  }
  if (replacements.length > 0) {
    replacements.sort((a, b) => b.start - a.start);
    for (const r of replacements) {
      updated = updated.slice(0, r.start) + r.text + updated.slice(r.end);
      repairsApplied.push(r.label);
    }
  }

  // Rewrite simple single-line `local x = Instance.new("Class", parent)`
  const instRe = /^([ \t]*)local[ \t]+([A-Za-z_][A-Za-z0-9_]*)[ \t]*=[ \t]*Instance\.new\(\s*(["'][^"']+["'])\s*,\s*([^,\n)]+)\s*\)[ \t]*$/gm;
  updated = updated.replace(instRe, (_m, indent, varName, clsLit, parentExpr) => {
    repairsApplied.push(`defer_instance_parent:${varName}`);
    return `${indent}local ${varName} = Instance.new(${clsLit})\n${indent}${varName}.Parent = ${parentExpr.trim()}`;
  });

  if (scriptType === 'ModuleScript' && cert && cert.obligations.some((o) => o.id === 'LUAU_MODULE_RETURN' && o.status === 'FAIL')) {
    if (!updated.endsWith('\n')) updated += '\n';
    updated += 'return {}\n';
    repairsApplied.push('append_module_return');
  }

  return updated;
}

function repairArtifact({
  kind,
  artifact,
  rigSpec = null,
  scriptType = 'auto',
  strictNoPlaceholders = false,
  dualKernel = true,
  maxPasses = 3,
} = {}) {
  const verifyCurrent = (val) => {
    switch (kind) {
      case 'rig':
        return verifyRigCertificate(val, { dualKernel });
      case 'animation':
        return verifyAnimationCertificate(val, { rigSpec, dualKernel });
      case 'asset': {
        const spec = val && val.assetSpec ? val.assetSpec : val;
        const luauSrc = val && typeof val.luauBuilder === 'string' ? val.luauBuilder : null;
        return verifyAssetCertificate(spec, { luauSource: luauSrc, dualKernel });
      }
      case 'luau':
        return verifyLuauCertificate(val, { scriptType, strictNoPlaceholders, dualKernel });
      default:
        return null;
    }
  };

  const beforeCertificate = verifyCurrent(artifact);
  if (!beforeCertificate) {
    return { ok: false, error: `Unsupported auto-repair kind: ${kind}`, repaired: false, passes: 0, repairsApplied: [] };
  }
  if (beforeCertificate.status === 'CERTIFIED') {
    return {
      ok: true,
      repaired: false,
      passes: 0,
      repairsApplied: [],
      beforeCertificate,
      afterCertificate: beforeCertificate,
      artifact,
    };
  }

  let current = typeof artifact === 'string' ? artifact : cloneJson(artifact);
  let afterCertificate = beforeCertificate;
  const repairsApplied = [];
  const cap = Math.max(1, Math.min(5, Math.floor(maxPasses)));
  let passes = 0;

  for (let pass = 1; pass <= cap; pass++) {
    passes = pass;
    if (kind === 'rig') current = repairRigOnce(current, repairsApplied);
    else if (kind === 'animation') current = repairAnimationOnce(current, rigSpec, repairsApplied);
    else if (kind === 'asset') current = repairAssetOnce(current, repairsApplied);
    else if (kind === 'luau') current = repairLuauOnce(current, { scriptType, cert: afterCertificate }, repairsApplied);
    afterCertificate = verifyCurrent(current);
    if (afterCertificate.status === 'CERTIFIED') break;
  }

  return {
    ok: afterCertificate.status === 'CERTIFIED',
    repaired: repairsApplied.length > 0,
    passes,
    repairsApplied,
    beforeCertificate,
    afterCertificate,
    artifact: current,
  };
}

// --- 8. Aggregate Bundle Certificate ---

function verifyBundleCertificate({
  scripts = [],
  rigs = [],
  animations = [],
  assets = [],
  dag = null,
  strictNoPlaceholders = false,
  dualKernel = true,
} = {}) {
  const results = [];
  const allAxioms = [];
  const assumptionProvenance = {};
  const obligations = [];

  const recordProvenance = (label, axioms) => {
    allAxioms.push(...axioms);
    for (const ax of axioms) {
      if (!assumptionProvenance[ax]) assumptionProvenance[ax] = new Set();
      assumptionProvenance[ax].add(label);
    }
  };

  for (const s of scripts) {
    const cert = verifyLuauCertificate(s.source, {
      scriptType: s.scriptType || 'auto',
      strictNoPlaceholders,
      dualKernel,
    });
    const label = s.name || s.id || 'script';
    results.push({ id: label, kind: 'luau_script', cert });
    recordProvenance(`script:${label}`, cert.axioms);
    obligations.push(makeObligation(`BUNDLE_SCRIPT:${label}`, cert.ok, {
      metric: cert.failedCount,
      threshold: 0,
      detail: `Luau certificate ${cert.status}`,
      counterexample: cert.ok ? null : cert.obligations.find((o) => o.status === 'FAIL'),
    }));
  }

  for (const r of rigs) {
    const cert = verifyRigCertificate(r.rigSpec || r, { dualKernel });
    const label = r.name || (r.rigSpec && r.rigSpec.name) || 'rig';
    results.push({ id: label, kind: 'rig_blueprint', cert });
    recordProvenance(`rig:${label}`, cert.axioms);
    obligations.push(makeObligation(`BUNDLE_RIG:${label}`, cert.ok, {
      metric: cert.failedCount,
      threshold: 0,
      detail: `Rig certificate ${cert.status}`,
      counterexample: cert.ok ? null : cert.obligations.find((o) => o.status === 'FAIL'),
    }));
  }

  for (const a of animations) {
    const cert = verifyAnimationCertificate(a.animation || a, { rigSpec: a.rigSpec || null, dualKernel });
    const label = a.name || (a.animation && a.animation.name) || (a.keyframeSequence && a.keyframeSequence.name) || 'animation';
    results.push({ id: label, kind: 'animation_clip', cert });
    recordProvenance(`anim:${label}`, cert.axioms);
    obligations.push(makeObligation(`BUNDLE_ANIM:${label}`, cert.ok, {
      metric: cert.failedCount,
      threshold: 0,
      detail: `Animation certificate ${cert.status}`,
      counterexample: cert.ok ? null : cert.obligations.find((o) => o.status === 'FAIL'),
    }));
  }

  for (const as of assets) {
    const spec = as.assetSpec || as;
    const cert = verifyAssetCertificate(spec, { luauSource: as.luauSource || null, dualKernel });
    const label = as.name || (spec && spec.name) || (spec && spec.preset) || 'asset';
    results.push({ id: label, kind: 'asset_blueprint', cert });
    recordProvenance(`asset:${label}`, cert.axioms);
    obligations.push(makeObligation(`BUNDLE_ASSET:${label}`, cert.ok, {
      metric: cert.failedCount,
      threshold: 0,
      detail: `Asset certificate ${cert.status}`,
      counterexample: cert.ok ? null : cert.obligations.find((o) => o.status === 'FAIL'),
    }));
  }

  if (dag) {
    const cert = verifyDagCertificate(dag.subtasks, dag.dependencies, { dualKernel });
    results.push({ id: 'dag', kind: 'task_dag', cert });
    recordProvenance('dag', cert.axioms);
    obligations.push(makeObligation('BUNDLE_DAG', cert.ok, {
      metric: cert.failedCount,
      threshold: 0,
      detail: `DAG certificate ${cert.status}`,
      counterexample: cert.ok ? null : cert.obligations.find((o) => o.status === 'FAIL'),
    }));
  }

  const provenanceOut = {};
  for (const k of Object.keys(assumptionProvenance).sort()) {
    provenanceOut[k] = Array.from(assumptionProvenance[k]).sort();
  }

  return finalizeCertificate('bundle', obligations, allAxioms, {
    verificationConfig: {
      strictNoPlaceholders: Boolean(strictNoPlaceholders),
      dualKernel: Boolean(dualKernel),
    },
    assumptionProvenance: provenanceOut,
    certificateCount: results.length,
    certificates: results.map((r) => ({
      id: r.id,
      kind: r.kind,
      status: r.cert.status,
      verificationTier: r.cert.verificationTier,
      digestSha256: r.cert.digestSha256,
      failedCount: r.cert.failedCount,
    })),
  });
}

module.exports = {
  canonicalJson,
  sha256Hex,
  makeObligation,
  classifyAxiom,
  finalizeCertificate,
  verifyLuauCertificate,
  verifyRigCertificate,
  verifyAnimationCertificate,
  verifyDagCertificate,
  verifyBundleCertificate,
  verifyAssetCertificate,
  compareChallengeSolution,
  verifyCertificateReplay,
  repairArtifact,
};
