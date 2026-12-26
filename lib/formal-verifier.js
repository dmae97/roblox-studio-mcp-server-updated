'use strict';

const crypto = require('crypto');
const {
  isFiniteNum,
  isFiniteVec3,
  isFiniteQuat,
  quatNorm,
  quatAngleBetween,
  v3Dist,
  mat3OrthoError,
  mat3Det,
  cframeFromComponents,
  cframeMul,
  cframeInv,
  cframeResidual,
  analyzeDirectedGraph,
  analyzeKinematicTree,
} = require('./math-kernel');
const { analyzeLuau } = require('./luau-analyzer');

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

function finalizeCertificate(kind, obligations, axioms, extra = {}) {
  const failed = obligations.filter((o) => o.status === 'FAIL');
  const status = failed.length === 0 ? 'CERTIFIED' : 'REFUTED';
  const uniqueAxioms = Array.from(new Set(axioms));
  const core = {
    schema: 'roblox-mcp-cert/v1',
    kind,
    status,
    obligations,
    failedCount: failed.length,
    passedCount: obligations.length - failed.length,
    axioms: uniqueAxioms,
    ...extra,
  };
  return {
    ok: status === 'CERTIFIED',
    ...core,
    digestSha256: sha256Hex(core),
  };
}

// --- 1. Luau Static & Security Certificate ---

function verifyLuauCertificate(source, { scriptType = 'auto', strictNoPlaceholders = false } = {}) {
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
  const deprecatedWarns = byCode(['DEPRECATED_WAIT', 'DEPRECATED_SPAWN', 'DEPRECATED_DELAY', 'DEPRECATED_BODY_MOVER', 'DEPRECATED_HUMANOID_LOAD_ANIMATION', 'DEPRECATED_COLLISION_GROUP_API']);
  const securityWarns = byCode(['LOADSTRING_SECURITY', 'DATASTORE_WITHOUT_PCALL', 'UNVALIDATED_REMOTE_EVENT']);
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
      detail: 'ModuleScripts contain a return statement.',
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

  return finalizeCertificate(
    'luau_script',
    obligations,
    [
      'kernel:luau_lexer_v3',
      'kernel:luau_block_cfg_v3',
      'runtime_assumption:roblox_luau_engine_semantics',
    ],
    {
      scriptType,
      sorryFree,
      stats: analysis.stats,
      counts: analysis.counts,
    }
  );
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

function verifyRigCertificate(rigSpec, { strictStandard = true, seamTolerance = 1e-3, orthoTolerance = 1e-5 } = {}) {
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

  return finalizeCertificate(
    'rig_blueprint',
    obligations,
    [
      'kernel:so3_matrix_check',
      'kernel:se3_seam_closure',
      'kernel:kinematic_tree_verifier',
    ],
    {
      preset: rigSpec.preset,
      rigType: rigSpec.rigType,
      kind: rigSpec.kind,
      maxSeamPosError,
      maxSeamRotErrorRad,
      maxOrthoError,
    }
  );
}

// --- 3. Animation Continuity, Quaternion & Velocity Certificate ---

function verifyAnimationCertificate(animSpec, {
  rigSpec = null,
  maxAngularVelRadPerSec = 35,
  loopPosTolerance = 1e-3,
  loopRotTolerance = 1e-2,
  quatNormTolerance = 1e-4,
} = {}) {
  const ks = animSpec && (animSpec.keyframeSequence || animSpec);
  if (!ks || !Array.isArray(ks.keyframes) || ks.keyframes.length === 0) {
    return finalizeCertificate(
      'animation_clip',
      [makeObligation('ANIM_INPUT_VALID', false, { detail: 'animation with non-empty keyframes array is required.' })],
      ['kernel:s3_quaternion_check']
    );
  }

  const frames = ks.keyframes;
  const duration = ks.duration;

  // Timeline monotonicity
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

  // Quaternion unit norm & finite pose vectors
  let maxQuatNormErr = 0;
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

  // Rig coverage
  let coverageOk = true;
  let coverageCounter = null;
  if (rigSpec) {
    const validJoints = new Set();
    for (const j of rigSpec.joints || []) {
      validJoints.add(j.name);
      validJoints.add(j.part1);
    }
    for (const b of rigSpec.bones || []) validJoints.add(b.name);
    for (const jn of animatedJoints) {
      if (!validJoints.has(jn)) {
        coverageOk = false;
        coverageCounter = { missingJoint: jn, rigType: rigSpec.rigType };
        break;
      }
    }
  }

  // Loop continuity
  let maxLoopPosErr = 0;
  let maxLoopRotErrRad = 0;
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

  // Peak angular velocity
  let maxAngularVel = 0;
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

  // Marker integrity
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

  const obligations = [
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
      threshold: rigSpec ? 'subset of target rig joints/bones' : 'skipped (no rigSpec provided)',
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
    }),
  ];

  return finalizeCertificate(
    'animation_clip',
    obligations,
    [
      'kernel:s3_quaternion_check',
      'kernel:animation_continuity_checker',
    ],
    {
      name: ks.name,
      rigType: ks.rigType,
      duration,
      loop: Boolean(ks.loop),
      maxQuatNormErr,
      maxLoopPosErr,
      maxLoopRotErrRad,
      maxAngularVelRadPerSec: maxAngularVel,
    }
  );
}

// --- 4. DAG Acyclicity & Scheduling Certificate ---

function verifyDagCertificate(subtasks, dependencies) {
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

  return finalizeCertificate(
    'task_dag',
    obligations,
    ['kernel:kahn_topo_sort', 'kernel:dfs_cycle_witness'],
    {
      schedule: analysis.acyclic
        ? {
            topologicalOrder: analysis.topologicalOrder,
            parallelWaves: analysis.waves,
            criticalPath: analysis.criticalPath,
            criticalPathLength: analysis.criticalPathLength,
          }
        : null,
    }
  );
}

// --- 5. Aggregate Bundle Certificate ---

function verifyBundleCertificate({
  scripts = [],
  rigs = [],
  animations = [],
  dag = null,
  strictNoPlaceholders = false,
} = {}) {
  const results = [];
  const allAxioms = [];
  const obligations = [];

  for (const s of scripts) {
    const cert = verifyLuauCertificate(s.source, {
      scriptType: s.scriptType || 'auto',
      strictNoPlaceholders,
    });
    results.push({ id: s.name || s.id || 'script', kind: 'luau_script', cert });
    allAxioms.push(...cert.axioms);
    obligations.push(makeObligation(`BUNDLE_SCRIPT:${s.name || s.id || 'script'}`, cert.ok, {
      metric: cert.failedCount,
      threshold: 0,
      detail: `Luau certificate ${cert.status}`,
      counterexample: cert.ok ? null : cert.obligations.find((o) => o.status === 'FAIL'),
    }));
  }

  for (const r of rigs) {
    const cert = verifyRigCertificate(r.rigSpec || r);
    const label = r.name || (r.rigSpec && r.rigSpec.name) || 'rig';
    results.push({ id: label, kind: 'rig_blueprint', cert });
    allAxioms.push(...cert.axioms);
    obligations.push(makeObligation(`BUNDLE_RIG:${label}`, cert.ok, {
      metric: cert.failedCount,
      threshold: 0,
      detail: `Rig certificate ${cert.status}`,
      counterexample: cert.ok ? null : cert.obligations.find((o) => o.status === 'FAIL'),
    }));
  }

  for (const a of animations) {
    const cert = verifyAnimationCertificate(a.animation || a, { rigSpec: a.rigSpec || null });
    const label = a.name || (a.animation && a.animation.name) || (a.keyframeSequence && a.keyframeSequence.name) || 'animation';
    results.push({ id: label, kind: 'animation_clip', cert });
    allAxioms.push(...cert.axioms);
    obligations.push(makeObligation(`BUNDLE_ANIM:${label}`, cert.ok, {
      metric: cert.failedCount,
      threshold: 0,
      detail: `Animation certificate ${cert.status}`,
      counterexample: cert.ok ? null : cert.obligations.find((o) => o.status === 'FAIL'),
    }));
  }

  if (dag) {
    const cert = verifyDagCertificate(dag.subtasks, dag.dependencies);
    results.push({ id: 'dag', kind: 'task_dag', cert });
    allAxioms.push(...cert.axioms);
    obligations.push(makeObligation('BUNDLE_DAG', cert.ok, {
      metric: cert.failedCount,
      threshold: 0,
      detail: `DAG certificate ${cert.status}`,
      counterexample: cert.ok ? null : cert.obligations.find((o) => o.status === 'FAIL'),
    }));
  }

  return finalizeCertificate('bundle', obligations, allAxioms, {
    certificateCount: results.length,
    certificates: results.map((r) => ({
      id: r.id,
      kind: r.kind,
      status: r.cert.status,
      digestSha256: r.cert.digestSha256,
      failedCount: r.cert.failedCount,
    })),
  });
}

module.exports = {
  canonicalJson,
  sha256Hex,
  verifyLuauCertificate,
  verifyRigCertificate,
  verifyAnimationCertificate,
  verifyDagCertificate,
  verifyBundleCertificate,
};
