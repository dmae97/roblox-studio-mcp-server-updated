'use strict';

// Independent zero-shared-import secondary verification kernel (4x4 homogeneous math,
// iterative graph peeling, curve spline equivalence, and standalone Luau delimiter scanner).

function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function clampVal(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function cfToMat4(cfObj) {
  const c = cfObj && Array.isArray(cfObj.cframe12) ? cfObj.cframe12 : null;
  if (!c || c.length !== 12 || !c.every(isNum)) return null;
  return [
    c[3], c[4], c[5], c[0],
    c[6], c[7], c[8], c[1],
    c[9], c[10], c[11], c[2],
    0, 0, 0, 1,
  ];
}

function m4Mul(a, b) {
  const out = new Array(16);
  for (let r = 0; r < 4; r++) {
    const r4 = r * 4;
    for (let c = 0; c < 4; c++) {
      out[r4 + c] =
        a[r4] * b[c] +
        a[r4 + 1] * b[4 + c] +
        a[r4 + 2] * b[8 + c] +
        a[r4 + 3] * b[12 + c];
    }
  }
  return out;
}

function m4OrthoErr(m) {
  const r00 = m[0], r01 = m[1], r02 = m[2];
  const r10 = m[4], r11 = m[5], r12 = m[6];
  const r20 = m[8], r21 = m[9], r22 = m[10];
  const cols = [
    [r00, r10, r20],
    [r01, r11, r21],
    [r02, r12, r22],
  ];
  let sq = 0;
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const dot = cols[i][0] * cols[j][0] + cols[i][1] * cols[j][1] + cols[i][2] * cols[j][2];
      const d = dot - (i === j ? 1 : 0);
      sq += d * d;
    }
  }
  const det =
    r00 * (r11 * r22 - r12 * r21) -
    r01 * (r10 * r22 - r12 * r20) +
    r02 * (r10 * r21 - r11 * r20);
  return Math.max(Math.sqrt(sq), Math.abs(det - 1));
}

function m4Residual(a, b) {
  const dx = a[3] - b[3];
  const dy = a[7] - b[7];
  const dz = a[11] - b[11];
  const posErr = Math.sqrt(dx * dx + dy * dy + dz * dz);
  // trace(R_a^T * R_b) = sum_{i,j} R_a[i,j] * R_b[i,j]
  const tr =
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2] +
    a[4] * b[4] + a[5] * b[5] + a[6] * b[6] +
    a[8] * b[8] + a[9] * b[9] + a[10] * b[10];
  const rotErr = Math.acos(clampVal((tr - 1) * 0.5, -1, 1));
  return { posErr, rotErr };
}

function peelAcyclic(nodeIds, edges) {
  const seen = new Set();
  const indeg = new Map();
  const outAdj = new Map();
  const failures = [];

  for (const id of nodeIds) {
    if (typeof id !== 'string' || !id.trim()) {
      failures.push(`invalid_node:${String(id)}`);
      continue;
    }
    if (seen.has(id)) {
      failures.push(`duplicate_node:${id}`);
      continue;
    }
    seen.add(id);
    indeg.set(id, 0);
    outAdj.set(id, []);
  }

  for (const e of edges) {
    if (!e || !seen.has(e.from) || !seen.has(e.to)) {
      failures.push(`dangling_edge:${e && e.from}->${e && e.to}`);
      continue;
    }
    if (e.from === e.to) {
      failures.push(`self_loop:${e.from}`);
      continue;
    }
    outAdj.get(e.from).push(e.to);
    indeg.set(e.to, indeg.get(e.to) + 1);
  }

  const rawInDeg = new Map(indeg);
  const queue = [];
  for (const [id, d] of indeg.entries()) {
    if (d === 0) queue.push(id);
  }
  let visited = 0;
  while (queue.length > 0) {
    const u = queue.shift();
    visited++;
    for (const v of outAdj.get(u)) {
      const nd = indeg.get(v) - 1;
      indeg.set(v, nd);
      if (nd === 0) queue.push(v);
    }
  }
  const acyclic = visited === seen.size && !failures.some((f) => f.startsWith('self_loop:'));
  if (!acyclic && !failures.some((f) => f.startsWith('self_loop:'))) {
    failures.push('cycle_detected');
  }
  return { seen, indeg, rawInDeg, outAdj, acyclic, failures };
}

function independentCheckRig(rigSpec, { seamTolerance = 1e-3, orthoTolerance = 1e-5 } = {}) {
  const failures = [];
  if (!rigSpec || !Array.isArray(rigSpec.parts) || rigSpec.parts.length === 0) {
    return {
      ok: false,
      checker: 'independent_4x4_v1',
      maxOrthoError: Infinity,
      maxSeamPosError: Infinity,
      maxSeamRotErrorRad: Infinity,
      treeValid: false,
      failures: ['missing_parts'],
    };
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

  const peeled = peelAcyclic(nodeIds, edges);
  failures.push(...peeled.failures);

  let treeValid = peeled.failures.length === 0 && peeled.acyclic;
  if (!peeled.seen.has(rootId)) {
    failures.push(`missing_root:${rootId}`);
    treeValid = false;
  } else if (peeled.rawInDeg.get(rootId) !== 0) {
    failures.push(`root_has_parent:${rootId}`);
    treeValid = false;
  }

  for (const [id, cnt] of peeled.rawInDeg.entries()) {
    if (cnt > 1) {
      failures.push(`multi_parent:${id}`);
      treeValid = false;
    }
  }

  if (treeValid && peeled.seen.has(rootId)) {
    const reach = new Set([rootId]);
    const bfs = [rootId];
    while (bfs.length > 0) {
      const cur = bfs.shift();
      for (const nxt of peeled.outAdj.get(cur) || []) {
        if (!reach.has(nxt)) {
          reach.add(nxt);
          bfs.push(nxt);
        }
      }
    }
    if (reach.size !== peeled.seen.size) {
      failures.push('unreachable_nodes');
      treeValid = false;
    }
  }

  let maxOrthoError = 0;
  const checkM4 = (label, cfObj) => {
    const m = cfToMat4(cfObj);
    if (!m) {
      failures.push(`invalid_cframe:${label}`);
      maxOrthoError = Infinity;
      return null;
    }
    const oe = m4OrthoErr(m);
    if (oe > maxOrthoError) maxOrthoError = oe;
    if (oe > orthoTolerance) failures.push(`so3_violation:${label}:${oe}`);
    return m;
  };

  const partMats = new Map();
  for (const p of rigSpec.parts) {
    const m = checkM4(`part:${p.name}`, p.worldCFrame);
    if (m) partMats.set(p.name, m);
  }

  let maxSeamPosError = 0;
  let maxSeamRotErrorRad = 0;

  if (isSkinned) {
    const boneWorldMats = new Map();
    const boneLocalMats = new Map();
    for (const b of rigSpec.bones || []) {
      const wm = checkM4(`bone:${b.name}.world`, b.worldCFrame);
      const lm = checkM4(`bone:${b.name}.local`, b.localCFrame);
      if (wm) boneWorldMats.set(b.name, wm);
      if (lm) boneLocalMats.set(b.name, lm);
    }
    const rootMat = partMats.get(rigSpec.rootPart) || partMats.get(rigSpec.parts[0].name);
    for (const b of rigSpec.bones || []) {
      const pm = b.parent ? boneWorldMats.get(b.parent) : rootMat;
      const lm = boneLocalMats.get(b.name);
      const wm = boneWorldMats.get(b.name);
      if (!pm || !lm || !wm) continue;
      const res = m4Residual(m4Mul(pm, lm), wm);
      if (res.posErr > maxSeamPosError) maxSeamPosError = res.posErr;
      if (res.rotErr > maxSeamRotErrorRad) maxSeamRotErrorRad = res.rotErr;
      if (res.posErr > seamTolerance || res.rotErr > seamTolerance) {
        failures.push(`bone_seam:${b.name}`);
      }
    }
  } else {
    for (const j of rigSpec.joints || []) {
      const c0 = checkM4(`joint:${j.name}.c0`, j.c0);
      const c1 = checkM4(`joint:${j.name}.c1`, j.c1);
      const p0 = partMats.get(j.part0);
      const p1 = partMats.get(j.part1);
      if (!c0 || !c1 || !p0 || !p1) continue;
      const res = m4Residual(m4Mul(p0, c0), m4Mul(p1, c1));
      if (res.posErr > maxSeamPosError) maxSeamPosError = res.posErr;
      if (res.rotErr > maxSeamRotErrorRad) maxSeamRotErrorRad = res.rotErr;
      if (res.posErr > seamTolerance || res.rotErr > seamTolerance) {
        failures.push(`motor_seam:${j.name}`);
      }
    }
  }

  return {
    ok: failures.length === 0,
    checker: 'independent_4x4_v1',
    maxOrthoError,
    maxSeamPosError,
    maxSeamRotErrorRad,
    treeValid,
    failures,
  };
}

function eulerXYZToR3(rx, ry, rz) {
  const cx = Math.cos(rx), sx = Math.sin(rx);
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const cz = Math.cos(rz), sz = Math.sin(rz);
  // Rx * Ry * Rz
  return [
    cy * cz, -cy * sz, sy,
    cx * sz + sx * sy * cz, cx * cz - sx * sy * sz, -sx * cy,
    sx * sz - cx * sy * cz, sx * cz + cx * sy * sz, cx * cy,
  ];
}

function r3AngleDiff(a, b) {
  const tr =
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2] +
    a[3] * b[3] + a[4] * b[4] + a[5] * b[5] +
    a[6] * b[6] + a[7] * b[7] + a[8] * b[8];
  return Math.acos(clampVal((tr - 1) * 0.5, -1, 1));
}

function qToR3(q) {
  const len = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]);
  const w = q[0] / len, x = q[1] / len, y = q[2] / len, z = q[3] / len;
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
    2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
    2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y),
  ];
}

function evalCurveKeysIndep(keys, t) {
  if (!Array.isArray(keys) || keys.length === 0) return 0;
  if (keys.length === 1 || t <= keys[0].time) return keys[0].value;
  if (t >= keys[keys.length - 1].time) return keys[keys.length - 1].value;
  let a = keys[0], b = keys[1];
  for (let i = 0; i < keys.length - 1; i++) {
    if (t >= keys[i].time && t <= keys[i + 1].time) {
      a = keys[i];
      b = keys[i + 1];
      break;
    }
  }
  const dt = b.time - a.time;
  if (dt <= 1e-12) return a.value;
  const u = clampVal((t - a.time) / dt, 0, 1);
  if (a.interpolation === 'Constant') return u >= 1 ? b.value : a.value;
  if (a.interpolation === 'Linear') return a.value + (b.value - a.value) * u;
  const m0 = (isNum(a.rightTangent) ? a.rightTangent : 0) * dt;
  const m1 = (isNum(b.leftTangent) ? b.leftTangent : 0) * dt;
  const u2 = u * u;
  const u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * a.value + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * b.value + (u3 - u2) * m1;
}

function cubicSegmentExtremaIndep(v0, m0dt, v1, m1dt) {
  const c3 = 2 * (v0 - v1) + m0dt + m1dt;
  const c2 = 3 * (v1 - v0) - 2 * m0dt - m1dt;
  const c1 = m0dt;
  const evalP = (u) => ((c3 * u + c2) * u + c1) * u + v0;
  const evalD = (u) => (3 * c3 * u + 2 * c2) * u + c1;
  let minVal = Math.min(v0, v1);
  let maxVal = Math.max(v0, v1);
  const a = 3 * c3;
  const b = 2 * c2;
  const checkU = (u) => {
    if (u > 0 && u < 1) {
      const y = evalP(u);
      if (y < minVal) minVal = y;
      if (y > maxVal) maxVal = y;
    }
  };
  if (Math.abs(a) >= 1e-12) {
    const disc = b * b - 4 * a * c1;
    if (disc >= 0) {
      const sq = Math.sqrt(disc);
      checkU((-b - sq) / (2 * a));
      checkU((-b + sq) / (2 * a));
    }
  } else if (Math.abs(b) >= 1e-12) {
    checkU(-c1 / b);
  }
  let maxAbsDeriv = Math.max(Math.abs(evalD(0)), Math.abs(evalD(1)));
  if (Math.abs(a) >= 1e-12) {
    const uStar = -c2 / (3 * c3);
    if (uStar > 0 && uStar < 1) {
      const dv = Math.abs(evalD(uStar));
      if (dv > maxAbsDeriv) maxAbsDeriv = dv;
    }
  }
  const overshoot = Math.max(0, maxVal - Math.max(v0, v1), Math.min(v0, v1) - minVal);
  return { overshoot, maxAbsDeriv };
}

function independentCheckAnimation(animSpec, {
  rigSpec = null,
  maxAngularVelRadPerSec = 35,
  loopPosTolerance = 1e-3,
  loopRotTolerance = 1e-2,
  quatNormTolerance = 1e-4,
  curvePosTolerance = 5e-2,
  curveRotTolerance = 0.15,
  overshootPosTolerance = 0.05,
  overshootRotTolerance = 0.15,
} = {}) {
  const failures = [];
  const ks = animSpec && animSpec.keyframeSequence
    ? animSpec.keyframeSequence
    : (animSpec && Array.isArray(animSpec.keyframes) ? animSpec : null);
  const ca = animSpec && animSpec.curveAnimation
    ? animSpec.curveAnimation
    : (animSpec && animSpec.tracks && typeof animSpec.tracks === 'object' ? animSpec : null);

  if (!ks && !ca) {
    return {
      ok: false,
      checker: 'independent_curve_v1',
      maxQuatNormErr: Infinity,
      maxAngularVel: 0,
      maxCurvePosErr: 0,
      maxCurveRotErrRad: 0,
      maxCurveOvershootPos: 0,
      maxCurveOvershootRot: 0,
      failures: ['missing_animation_data'],
    };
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

  let maxQuatNormErr = 0;
  let maxAngularVel = 0;
  let maxCurvePosErr = 0;
  let maxCurveRotErrRad = 0;
  let maxCurveOvershootPos = 0;
  let maxCurveOvershootRot = 0;

  if (ks) {
    if (!isNum(ks.duration) || ks.duration <= 0) failures.push('ks_invalid_duration');
    const frames = ks.keyframes || [];
    if (frames.length === 0) failures.push('ks_empty_keyframes');
    const seenJoints = new Set();
    for (let i = 0; i < frames.length; i++) {
      const t = frames[i].time;
      if (!isNum(t) || t < -1e-6 || (isNum(ks.duration) && t > ks.duration + 1e-6)) {
        failures.push(`ks_bad_time:${i}`);
      }
      if (i > 0 && t <= frames[i - 1].time) failures.push(`ks_non_increasing:${i}`);
      for (const [jn, p] of Object.entries(frames[i].poses || {})) {
        seenJoints.add(jn);
        if (!Array.isArray(p.position) || p.position.length !== 3 || !p.position.every(isNum)) {
          failures.push(`ks_bad_pos:${jn}`);
          continue;
        }
        if (!Array.isArray(p.quaternion) || p.quaternion.length !== 4 || !p.quaternion.every(isNum)) {
          failures.push(`ks_bad_quat:${jn}`);
          maxQuatNormErr = Infinity;
          continue;
        }
        const nErr = Math.abs(Math.sqrt(p.quaternion[0] ** 2 + p.quaternion[1] ** 2 + p.quaternion[2] ** 2 + p.quaternion[3] ** 2) - 1);
        if (nErr > maxQuatNormErr) maxQuatNormErr = nErr;
        if (nErr > quatNormTolerance) failures.push(`ks_quat_norm:${jn}`);
      }
      if (i > 0) {
        const dt = t - frames[i - 1].time;
        if (dt > 1e-6) {
          for (const jn of Object.keys(frames[i].poses || {})) {
            const pa = frames[i - 1].poses && frames[i - 1].poses[jn];
            const pb = frames[i].poses[jn];
            if (!pa || !pb || !Array.isArray(pa.quaternion) || !Array.isArray(pb.quaternion)) continue;
            const dot = Math.abs(
              pa.quaternion[0] * pb.quaternion[0] +
              pa.quaternion[1] * pb.quaternion[1] +
              pa.quaternion[2] * pb.quaternion[2] +
              pa.quaternion[3] * pb.quaternion[3]
            );
            const ang = 2 * Math.acos(clampVal(dot, 0, 1));
            const vel = ang / dt;
            if (vel > maxAngularVel) maxAngularVel = vel;
            if (vel > maxAngularVelRadPerSec) failures.push(`ks_ang_vel:${jn}`);
          }
        }
      }
    }
    if (validJoints) {
      for (const jn of seenJoints) {
        if (!validJoints.has(jn)) failures.push(`ks_unknown_joint:${jn}`);
      }
    }
    if (ks.loop && frames.length >= 2) {
      const f0 = frames[0].poses || {};
      const fl = frames[frames.length - 1].poses || {};
      for (const jn of seenJoints) {
        if (!f0[jn] || !fl[jn]) {
          failures.push(`ks_loop_missing:${jn}`);
          continue;
        }
        const pe = Math.hypot(
          f0[jn].position[0] - fl[jn].position[0],
          f0[jn].position[1] - fl[jn].position[1],
          f0[jn].position[2] - fl[jn].position[2]
        );
        const qa = f0[jn].quaternion;
        const qb = fl[jn].quaternion;
        const dot = Math.abs(qa[0] * qb[0] + qa[1] * qb[1] + qa[2] * qb[2] + qa[3] * qb[3]);
        const re = 2 * Math.acos(clampVal(dot, 0, 1));
        if (pe > loopPosTolerance || re > loopRotTolerance) failures.push(`ks_loop_gap:${jn}`);
      }
    }
  }

  if (ca) {
    if (!isNum(ca.duration) || ca.duration <= 0) failures.push('ca_invalid_duration');
    const validInterp = new Set(['Constant', 'Linear', 'Cubic']);
    const tracks = ca.tracks || {};
    for (const [jn, tr] of Object.entries(tracks)) {
      if (validJoints && !validJoints.has(jn)) failures.push(`ca_unknown_joint:${jn}`);
      for (const grp of ['position', 'rotation']) {
        const chMap = tr && tr[grp];
        if (!chMap || typeof chMap !== 'object') {
          failures.push(`ca_missing_${grp}:${jn}`);
          continue;
        }
        for (const axis of ['X', 'Y', 'Z']) {
          const keys = chMap[axis];
          if (!Array.isArray(keys) || keys.length === 0) {
            failures.push(`ca_empty_keys:${jn}.${grp}.${axis}`);
            continue;
          }
          for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            if (!k || !isNum(k.time) || !isNum(k.value)) {
              failures.push(`ca_non_finite_key:${jn}.${grp}.${axis}[${i}]`);
              continue;
            }
            if (k.time < -1e-6 || (isNum(ca.duration) && k.time > ca.duration + 1e-6)) {
              failures.push(`ca_oob_time:${jn}.${grp}.${axis}[${i}]`);
            }
            if (i > 0 && k.time <= keys[i - 1].time) {
              failures.push(`ca_non_increasing:${jn}.${grp}.${axis}[${i}]`);
            }
            const mode = k.interpolation || 'Cubic';
            if (!validInterp.has(mode)) failures.push(`ca_bad_interp:${jn}.${grp}.${axis}[${i}]`);
            if (mode !== 'Cubic' && k.rightTangent !== undefined && k.rightTangent !== null) {
              failures.push(`ca_right_tangent_non_cubic:${jn}.${grp}.${axis}[${i}]`);
            }
            if (k.leftTangent !== undefined && k.leftTangent !== null && !isNum(k.leftTangent)) {
              failures.push(`ca_bad_left_tangent:${jn}.${grp}.${axis}[${i}]`);
            }
            if (k.rightTangent !== undefined && k.rightTangent !== null && !isNum(k.rightTangent)) {
              failures.push(`ca_bad_right_tangent:${jn}.${grp}.${axis}[${i}]`);
            }
          }
          // Exact analytical cubic Hermite overshoot check across every segment
          for (let i = 0; i < keys.length - 1; i++) {
            const kA = keys[i];
            const kB = keys[i + 1];
            if (!kA || !kB || !isNum(kA.time) || !isNum(kB.time) || !isNum(kA.value) || !isNum(kB.value)) continue;
            if ((kA.interpolation || 'Cubic') !== 'Cubic') continue;
            const dt = kB.time - kA.time;
            if (dt <= 1e-12) continue;
            const m0dt = (isNum(kA.rightTangent) ? kA.rightTangent : 0) * dt;
            const m1dt = (isNum(kB.leftTangent) ? kB.leftTangent : 0) * dt;
            const ext = cubicSegmentExtremaIndep(kA.value, m0dt, kB.value, m1dt);
            if (grp === 'position') {
              if (ext.overshoot > maxCurveOvershootPos) maxCurveOvershootPos = ext.overshoot;
              if (ext.overshoot > overshootPosTolerance) failures.push(`ca_cubic_overshoot:${jn}.${grp}.${axis}[${i}]`);
            } else {
              if (ext.overshoot > maxCurveOvershootRot) maxCurveOvershootRot = ext.overshoot;
              if (ext.overshoot > overshootRotTolerance) failures.push(`ca_cubic_overshoot:${jn}.${grp}.${axis}[${i}]`);
            }
          }
          if (ca.loop && keys.length >= 2) {
            const k0 = keys[0];
            const kl = keys[keys.length - 1];
            const tol = grp === 'position' ? loopPosTolerance : loopRotTolerance;
            if (grp === 'position') {
              if (Math.abs(k0.value - kl.value) > tol) failures.push(`ca_loop_gap:${jn}.${grp}.${axis}`);
            } else {
              const modDelta = Math.abs(Math.atan2(Math.sin(k0.value - kl.value), Math.cos(k0.value - kl.value)));
              if (modDelta > tol) failures.push(`ca_loop_gap:${jn}.${grp}.${axis}`);
            }
          }
        }
      }
    }
  }

  // Cross-check KeyframeSequence vs CurveAnimation numerical equivalence
  if (ks && ca && Array.isArray(ks.keyframes) && ks.keyframes.length > 0 && ca.tracks) {
    const frames = ks.keyframes;
    for (const kf of frames) {
      for (const [jn, p] of Object.entries(kf.poses || {})) {
        const tr = ca.tracks[jn];
        if (!tr || !tr.position || !tr.rotation) {
          failures.push(`equiv_missing_track:${jn}`);
          continue;
        }
        const cp = [
          evalCurveKeysIndep(tr.position.X, kf.time),
          evalCurveKeysIndep(tr.position.Y, kf.time),
          evalCurveKeysIndep(tr.position.Z, kf.time),
        ];
        const cr = [
          evalCurveKeysIndep(tr.rotation.X, kf.time),
          evalCurveKeysIndep(tr.rotation.Y, kf.time),
          evalCurveKeysIndep(tr.rotation.Z, kf.time),
        ];
        const pe = Math.hypot(cp[0] - p.position[0], cp[1] - p.position[1], cp[2] - p.position[2]);
        const re = r3AngleDiff(qToR3(p.quaternion), eulerXYZToR3(cr[0], cr[1], cr[2]));
        if (pe > maxCurvePosErr) maxCurvePosErr = pe;
        if (re > maxCurveRotErrRad) maxCurveRotErrRad = re;
        if (pe > 1e-2 || re > 1e-2) failures.push(`equiv_keyframe_mismatch:${jn}@${kf.time}`);
      }
    }

    // Check segment midpoints to catch Euler wraparound flips or cubic overshoot
    for (let i = 0; i < frames.length - 1; i++) {
      const fA = frames[i];
      const fB = frames[i + 1];
      const tMid = 0.5 * (fA.time + fB.time);
      for (const jn of Object.keys(fA.poses || {})) {
        const pa = fA.poses[jn];
        const pb = fB.poses && fB.poses[jn];
        const tr = ca.tracks[jn];
        if (!pa || !pb || !tr || !tr.position || !tr.rotation) continue;
        // Skip linear midpoint check on very large Euler segments near gimbal lock
        const pMid = [
          0.5 * (pa.position[0] + pb.position[0]),
          0.5 * (pa.position[1] + pb.position[1]),
          0.5 * (pa.position[2] + pb.position[2]),
        ];
        const cp = [
          evalCurveKeysIndep(tr.position.X, tMid),
          evalCurveKeysIndep(tr.position.Y, tMid),
          evalCurveKeysIndep(tr.position.Z, tMid),
        ];
        const pe = Math.hypot(cp[0] - pMid[0], cp[1] - pMid[1], cp[2] - pMid[2]);
        if (pe > maxCurvePosErr) maxCurvePosErr = pe;
        if (pe > curvePosTolerance + 1.0) failures.push(`equiv_mid_pos_overshoot:${jn}@${tMid}`);

        // Shortest-arc quaternion midpoint vs evaluated Euler curve
        const qa = pa.quaternion;
        let qb = pb.quaternion;
        let dot = qa[0] * qb[0] + qa[1] * qb[1] + qa[2] * qb[2] + qa[3] * qb[3];
        if (dot < 0) qb = [-qb[0], -qb[1], -qb[2], -qb[3]];
        const qMid = [qa[0] + qb[0], qa[1] + qb[1], qa[2] + qb[2], qa[3] + qb[3]];
        const cr = [
          evalCurveKeysIndep(tr.rotation.X, tMid),
          evalCurveKeysIndep(tr.rotation.Y, tMid),
          evalCurveKeysIndep(tr.rotation.Z, tMid),
        ];
        const re = r3AngleDiff(qToR3(qMid), eulerXYZToR3(cr[0], cr[1], cr[2]));
        if (re > maxCurveRotErrRad) maxCurveRotErrRad = re;
        if (re > Math.max(curveRotTolerance, 1.25)) failures.push(`equiv_mid_rot_flip:${jn}@${tMid}`);
      }
    }

    const ksMarkerCount = frames.reduce((acc, kf) => acc + (Array.isArray(kf.markers) ? kf.markers.length : 0), 0);
    const caMarkerCount = Array.isArray(ca.markers) ? ca.markers.length : 0;
    if (ksMarkerCount !== caMarkerCount) {
      failures.push(`equiv_marker_count:${ksMarkerCount}!=${caMarkerCount}`);
    }
  }

  return {
    ok: failures.length === 0,
    checker: 'independent_curve_v1',
    maxQuatNormErr,
    maxAngularVel,
    maxCurvePosErr,
    maxCurveRotErrRad,
    maxCurveOvershootPos,
    maxCurveOvershootRot,
    failures,
  };
}

function independentCheckDag(subtasks, dependencies) {
  const ids = (subtasks || []).map((s) => (typeof s === 'string' ? s : s && s.id));
  const res = peelAcyclic(ids, dependencies || []);
  return {
    ok: res.failures.length === 0 && res.acyclic,
    checker: 'independent_dag_v1',
    acyclic: res.acyclic,
    failures: res.failures,
  };
}

function independentCheckLuauBalance(source) {
  if (typeof source !== 'string') {
    return { ok: false, checker: 'independent_luau_balance_v1', balanced: false, failures: ['non_string_source'] };
  }
  const failures = [];
  const delims = [];
  const blocks = [];
  const inlineIfs = [];
  const interpDepths = [];
  const n = source.length;
  let i = 0;
  let prevTok = null;

  const matchEq = (pos) => {
    if (source[pos] !== '[') return -1;
    let j = pos + 1;
    while (j < n && source[j] === '=') j++;
    return source[j] === '[' ? j - pos - 1 : -1;
  };

  const skipInterpText = () => {
    while (i < n) {
      if (source[i] === '\\') {
        i += 2;
        continue;
      }
      if (source[i] === '`') {
        i++;
        prevTok = 'string';
        return true;
      }
      if (source[i] === '{') {
        interpDepths.push(0);
        delims.push('interp');
        i++;
        prevTok = 'interp_open';
        return true;
      }
      i++;
    }
    failures.push('unclosed_interp_string');
    return false;
  };

  const inlineTriggers = new Set(['=', '(', '[', ',', '{', 'return', 'and', 'or', 'not', '::', 'interp_open', '+', '-', '*', '/', '//', '%', '^', '..', '==', '~=', '<', '<=', '>', '>=', '#', '+=', '-=', '*=', '/=', '//=', '%=', '^=', '..=']);
  const stmtEnds = new Set(['local', 'return', 'break', 'continue']);
  const unwindInline = () => {
    while (
      inlineIfs.length > 0 &&
      inlineIfs[inlineIfs.length - 1].d === delims.length &&
      inlineIfs[inlineIfs.length - 1].b === blocks.length &&
      inlineIfs[inlineIfs.length - 1].s === 'else'
    ) {
      inlineIfs.pop();
    }
  };

  while (i < n) {
    const ch = source[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\v') {
      i++;
      continue;
    }
    if (ch === '-' && source[i + 1] === '-') {
      i += 2;
      const eq = matchEq(i);
      if (eq >= 0) {
        const close = ']' + '='.repeat(eq) + ']';
        const end = source.indexOf(close, i + 2 + eq);
        if (end === -1) {
          failures.push('unclosed_long_comment');
          break;
        }
        i = end + close.length;
      } else {
        while (i < n && source[i] !== '\n') i++;
      }
      continue;
    }
    if (ch === '`') {
      i++;
      skipInterpText();
      continue;
    }
    if (ch === '{' && interpDepths.length > 0) {
      interpDepths[interpDepths.length - 1]++;
      delims.push('{');
      i++;
      prevTok = '{';
      continue;
    }
    if (ch === '}' && interpDepths.length > 0) {
      if (interpDepths[interpDepths.length - 1] === 0) {
        interpDepths.pop();
        unwindInline();
        if (delims[delims.length - 1] === 'interp') delims.pop();
        else failures.push('mismatched_interp_close');
        i++;
        skipInterpText();
        continue;
      }
      interpDepths[interpDepths.length - 1]--;
      unwindInline();
      if (delims.pop() !== '{') failures.push('mismatched_brace');
      i++;
      prevTok = '}';
      continue;
    }
    const eq = matchEq(i);
    if (eq >= 0) {
      const close = ']' + '='.repeat(eq) + ']';
      const end = source.indexOf(close, i + 2 + eq);
      if (end === -1) {
        failures.push('unclosed_long_string');
        break;
      }
      i = end + close.length;
      prevTok = 'string';
      continue;
    }
    if (ch === '"' || ch === "'") {
      const q = ch;
      i++;
      let closed = false;
      while (i < n && source[i] !== '\n') {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        if (source[i] === q) {
          i++;
          closed = true;
          break;
        }
        i++;
      }
      if (!closed) failures.push('unclosed_string');
      prevTok = 'string';
      continue;
    }
    if ((ch >= '0' && ch <= '9') || (ch === '.' && source[i + 1] >= '0' && source[i + 1] <= '9')) {
      i++;
      while (i < n && /[A-Za-z0-9_.]/.test(source[i]) && !(source[i] === '.' && source[i + 1] === '.')) i++;
      prevTok = 'number';
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const start = i;
      i++;
      while (i < n && /[A-Za-z0-9_]/.test(source[i])) i++;
      const word = source.slice(start, i);
      if (prevTok === '.' || prevTok === ':') {
        prevTok = 'field';
        continue;
      }
      if (stmtEnds.has(word)) {
        unwindInline();
      }
      if (word === 'function') {
        blocks.push({ kind: 'function' });
      } else if (word === 'if') {
        const topI = inlineIfs[inlineIfs.length - 1];
        const inInline = topI && topI.d === delims.length && topI.b === blocks.length && (prevTok === 'then' || prevTok === 'else' || prevTok === 'elseif');
        if ((prevTok && inlineTriggers.has(prevTok)) || inInline) {
          inlineIfs.push({ s: 'cond', d: delims.length, b: blocks.length });
        } else {
          blocks.push({ kind: 'if' });
        }
      } else if (word === 'then') {
        const topI = inlineIfs[inlineIfs.length - 1];
        if (topI && topI.d === delims.length && topI.b === blocks.length && topI.s === 'cond') topI.s = 'then';
      } else if (word === 'elseif') {
        const topI = inlineIfs[inlineIfs.length - 1];
        if (topI && topI.d === delims.length && topI.b === blocks.length) {
          if (topI.s === 'else') {
            inlineIfs.pop();
            const o = inlineIfs[inlineIfs.length - 1];
            if (o && o.d === delims.length && o.b === blocks.length) o.s = 'cond';
          } else if (topI.s === 'then') {
            topI.s = 'cond';
          }
        }
      } else if (word === 'else') {
        unwindInline();
        const topI = inlineIfs[inlineIfs.length - 1];
        if (topI && topI.d === delims.length && topI.b === blocks.length && topI.s === 'then') topI.s = 'else';
      } else if (word === 'for' || word === 'while') {
        unwindInline();
        blocks.push({ kind: word, waitDo: true });
      } else if (word === 'do') {
        const top = blocks[blocks.length - 1];
        if (top && top.waitDo) top.waitDo = false;
        else blocks.push({ kind: 'do' });
      } else if (word === 'repeat') {
        unwindInline();
        blocks.push({ kind: 'repeat' });
      } else if (word === 'until') {
        unwindInline();
        const top = blocks.pop();
        if (!top || top.kind !== 'repeat') failures.push('unmatched_until');
      } else if (word === 'end') {
        unwindInline();
        const top = blocks.pop();
        if (!top || top.kind === 'repeat') failures.push('unmatched_end');
      }
      prevTok = word;
      continue;
    }
    const two = source.slice(i, i + 2);
    const three = source.slice(i, i + 3);
    if (three === '...' || three === '..=' || three === '//=') {
      i += 3;
      prevTok = three;
      continue;
    }
    if (['+=', '-=', '*=', '/=', '%=', '^=', '==', '~=', '<=', '>=', '..', '//', '::', '->'].includes(two)) {
      i += 2;
      prevTok = two;
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') {
      delims.push(ch);
      i++;
      prevTok = ch;
      continue;
    }
    if (ch === ')' || ch === ']' || ch === '}') {
      unwindInline();
      const want = ch === ')' ? '(' : (ch === ']' ? '[' : '{');
      if (delims.pop() !== want) failures.push(`mismatched_delim:${ch}`);
      i++;
      prevTok = ch;
      continue;
    }
    if (ch === ',' || ch === ';') {
      unwindInline();
    }
    i++;
    prevTok = ch;
  }

  for (const d of delims) {
    if (d !== 'interp') failures.push(`unclosed_delim:${d}`);
  }
  if (blocks.length > 0) failures.push(`unclosed_blocks:${blocks.length}`);

  return {
    ok: failures.length === 0,
    checker: 'independent_luau_balance_v1',
    balanced: failures.length === 0,
    failures,
  };
}

const VALID_MATERIALS_INDEP = new Set([
  'Plastic', 'SmoothPlastic', 'Wood', 'WoodPlanks', 'Marble', 'Slate', 'Concrete',
  'Granite', 'Brick', 'Pebble', 'Cobblestone', 'CorrodedMetal', 'DiamondPlate',
  'Foil', 'Metal', 'Grass', 'LeafyGrass', 'Sand', 'Fabric', 'Ice', 'Snow',
  'Glass', 'Neon', 'ForceField', 'Basalt', 'CrackedLava', 'Rock', 'Sandstone',
]);

function partHalfHeightIndep(size, mat4, shape) {
  if (shape === 'Ball') {
    return Math.min(size[0], size[1], size[2]) * 0.5;
  }
  if (shape === 'Cylinder') {
    const ay = Math.abs(mat4[4]);
    const rad = Math.min(size[1], size[2]) * 0.5;
    return ay * size[0] * 0.5 + Math.sqrt(Math.max(0, 1 - ay * ay)) * rad;
  }
  return (
    Math.abs(mat4[4]) * size[0] * 0.5 +
    Math.abs(mat4[5]) * size[1] * 0.5 +
    Math.abs(mat4[6]) * size[2] * 0.5
  );
}

function independentCheckAsset(assetSpec, { orthoTolerance = 1e-5, groundTolerance = 1e-3 } = {}) {
  const failures = [];
  if (!assetSpec || !Array.isArray(assetSpec.parts) || assetSpec.parts.length === 0) {
    return {
      ok: false,
      checker: 'independent_asset_v1',
      maxOrthoError: Infinity,
      minBottomY: null,
      groundError: Infinity,
      failures: ['missing_parts'],
    };
  }

  const partNames = new Set();
  const anchored = new Map();
  let maxOrthoError = 0;
  let minBottomY = Infinity;

  for (const p of assetSpec.parts) {
    if (!p || typeof p.name !== 'string' || !p.name.trim()) {
      failures.push('invalid_part_name');
      continue;
    }
    if (partNames.has(p.name)) {
      failures.push(`duplicate_part:${p.name}`);
      continue;
    }
    partNames.add(p.name);
    anchored.set(p.name, Boolean(p.anchored));
    if (!Array.isArray(p.size) || p.size.length !== 3 || !p.size.every((v) => isNum(v) && v > 0)) {
      failures.push(`invalid_size:${p.name}`);
      continue;
    }
    if (p.shape === 'Cylinder' && Math.abs(p.size[1] - p.size[2]) > 1e-4) {
      failures.push(`non_circular_cylinder:${p.name}`);
    }
    if (p.material && !VALID_MATERIALS_INDEP.has(p.material)) {
      failures.push(`invalid_material:${p.name}`);
    }
    if (p.color !== undefined) {
      if (!Array.isArray(p.color) || p.color.length !== 3 || !p.color.every((c) => isNum(c) && c >= 0 && c <= 255)) {
        failures.push(`invalid_color:${p.name}`);
      }
    }
    if (p.transparency !== undefined && (!isNum(p.transparency) || p.transparency < 0 || p.transparency > 1)) {
      failures.push(`invalid_transparency:${p.name}`);
    }
    const m4 = cfToMat4({ cframe12: p.cframe12 });
    if (!m4) {
      failures.push(`invalid_cframe:${p.name}`);
      maxOrthoError = Infinity;
      continue;
    }
    const oe = m4OrthoErr(m4);
    if (oe > maxOrthoError) maxOrthoError = oe;
    if (oe > orthoTolerance) failures.push(`so3_violation:${p.name}`);
    const bottom = m4[7] - partHalfHeightIndep(p.size, m4, p.shape);
    if (bottom < minBottomY) minBottomY = bottom;
  }

  const primaryOk = partNames.has(assetSpec.primaryPart);
  if (!primaryOk) failures.push(`missing_primary:${String(assetSpec.primaryPart)}`);

  const attKeys = new Set();
  for (const att of assetSpec.attachments || []) {
    if (!att || !partNames.has(att.parent) || typeof att.name !== 'string' || !att.name.trim()) {
      failures.push(`bad_attachment:${att && att.name}`);
      continue;
    }
    attKeys.add(`${att.parent}.${att.name}`);
  }
  const adj = new Map();
  for (const name of partNames) adj.set(name, []);
  for (const w of assetSpec.welds || []) {
    if (!w || !partNames.has(w.part0) || !partNames.has(w.part1)) {
      failures.push(`bad_weld:${w && w.name}`);
      continue;
    }
    adj.get(w.part0).push(w.part1);
    adj.get(w.part1).push(w.part0);
  }
  for (const j of assetSpec.joints || []) {
    if (!j || !partNames.has(j.part0) || !partNames.has(j.part1) || !attKeys.has(`${j.part0}.${j.attachment0}`) || !attKeys.has(`${j.part1}.${j.attachment1}`)) {
      failures.push(`bad_joint:${j && j.name}`);
      continue;
    }
    adj.get(j.part0).push(j.part1);
    adj.get(j.part1).push(j.part0);
  }
  for (const e of assetSpec.effects || []) {
    if (!e || !partNames.has(e.parent)) {
      failures.push(`bad_effect:${e && e.name}`);
      continue;
    }
    const props = e.properties || {};
    if (props.Attachment0Ref && !attKeys.has(`${e.parent}.${props.Attachment0Ref}`)) {
      failures.push(`bad_effect_att0:${e.name}`);
    }
    if (props.Attachment1Ref && !attKeys.has(`${e.parent}.${props.Attachment1Ref}`)) {
      failures.push(`bad_effect_att1:${e.name}`);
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
  for (const name of partNames) {
    if (!visited.has(name) && !anchored.get(name)) {
      failures.push(`disconnected_part:${name}`);
    }
  }

  const hasOrigin = Array.isArray(assetSpec.origin) && assetSpec.origin.length === 3 && isNum(assetSpec.origin[1]);
  const groundError = hasOrigin && Number.isFinite(minBottomY) ? Math.abs(minBottomY - assetSpec.origin[1]) : 0;
  if (hasOrigin && groundError > groundTolerance) {
    failures.push(`ground_error:${groundError}`);
  }

  return {
    ok: failures.length === 0,
    checker: 'independent_asset_v1',
    maxOrthoError,
    minBottomY: Number.isFinite(minBottomY) ? minBottomY : null,
    groundError,
    failures,
  };
}

function stripLuauCommentsIndep(src) {
  const s = String(src || '');
  let out = '';
  let i = 0;
  const n = s.length;
  while (i < n) {
    const ch = s[i];
    if (ch === '-' && s[i + 1] === '-') {
      i += 2;
      if (s[i] === '[') {
        let eq = 0;
        let j = i + 1;
        while (j < n && s[j] === '=') { eq++; j++; }
        if (s[j] === '[') {
          const close = ']' + '='.repeat(eq) + ']';
          const end = s.indexOf(close, j + 1);
          if (end === -1) break;
          for (let k = i; k < end + close.length; k++) {
            if (s[k] === '\n') out += '\n';
          }
          i = end + close.length;
          continue;
        }
      }
      while (i < n && s[i] !== '\n') i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const q = ch;
      out += ch;
      i++;
      while (i < n) {
        const c = s[i];
        out += c;
        i++;
        if (c === '\\' && i < n) { out += s[i]; i++; continue; }
        if (c === q || c === '\n') break;
      }
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function stripStringsIndep(codeNoComments) {
  let out = '';
  let i = 0;
  const n = codeNoComments.length;
  while (i < n) {
    const ch = codeNoComments[i];
    if (ch === '"' || ch === "'") {
      const q = ch;
      i++;
      while (i < n) {
        const c = codeNoComments[i];
        i++;
        if (c === '\\' && i < n) { i++; continue; }
        if (c === q || c === '\n') break;
      }
      out += '""';
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function independentCheckRelease({
  scripts = [],
  lootTables = [],
  metadata = {},
  streamingEnabled = null,
  worldStats = {},
} = {}) {
  const failures = [];
  let processReceiptCount = 0;
  let usesDataStore = false;
  let hasBindToClose = false;
  let hasPolicyInfo = false;
  let hasPaidRandomCheck = false;
  const funnelSteps = [];

  for (const s of Array.isArray(scripts) ? scripts : []) {
    if (!s || typeof s.source !== 'string') continue;
    const label = String(s.name || s.path || 'script');
    const st = String(s.scriptType || 'auto');
    const noComments = stripLuauCommentsIndep(s.source);
    const codeOnly = stripStringsIndep(noComments);

    if (st === 'LocalScript') {
      if (/\b(AnalyticsService|MemoryStoreService|DataStoreService)\b/.test(codeOnly) || /\.ProcessReceipt\s*=/.test(codeOnly)) {
        failures.push(`client_server_violation:${label}`);
      }
    }

    const isServer = st === 'Script' || st === 'ModuleScript' || st === 'auto';
    if (isServer) {
      const prMatches = codeOnly.match(/\.ProcessReceipt\s*=/g);
      if (prMatches) processReceiptCount += prMatches.length;
      if (/\bDataStoreService\b/.test(codeOnly) || /GetService\(\s*["']DataStoreService["']\s*\)/.test(noComments)) {
        usesDataStore = true;
      }
      if (/:BindToClose\s*\(/.test(codeOnly)) hasBindToClose = true;
      if (/GetPolicyInfoForPlayerAsync\s*\(/.test(codeOnly)) hasPolicyInfo = true;
      if (/\bArePaidRandomItemsRestricted\b/.test(codeOnly)) hasPaidRandomCheck = true;

      const fRe = /:LogOnboardingFunnelStepEvent\s*\([^,]+,\s*(-?\d+)\s*,\s*(["'])([^"']*)\2/g;
      let m;
      while ((m = fRe.exec(noComments)) !== null) {
        funnelSteps.push({ step: Number(m[1]), name: m[3], script: label });
      }
    }
  }

  if (processReceiptCount > 1) {
    failures.push(`duplicate_process_receipt:${processReceiptCount}`);
  }
  if (usesDataStore && !hasBindToClose) {
    failures.push('datastore_missing_bind_to_close');
  }

  const tables = Array.isArray(lootTables) ? lootTables : [];
  let lootValid = true;
  for (const tbl of tables) {
    const entries = tbl && Array.isArray(tbl.entries) ? tbl.entries : [];
    if (entries.length === 0) {
      lootValid = false;
      failures.push(`empty_loot_table:${tbl && tbl.name}`);
      continue;
    }
    const seen = new Set();
    let sum = 0;
    for (const e of entries) {
      const item = e && typeof e.item === 'string' ? e.item.trim() : '';
      const pct = e && e.percent;
      if (!item || seen.has(item) || !isNum(pct) || pct <= 0) {
        lootValid = false;
        failures.push(`invalid_loot_entry:${tbl && tbl.name}:${item}`);
        continue;
      }
      seen.add(item);
      sum += pct;
    }
    if (Math.abs(sum - 100) > 1e-6) {
      lootValid = false;
      failures.push(`loot_sum_not_100:${tbl && tbl.name}:${sum}`);
    }
  }
  if (tables.length > 0 && (!hasPolicyInfo || !hasPaidRandomCheck)) {
    failures.push('paid_random_missing_policy_gate');
  }

  if (funnelSteps.length > 0) {
    const uniq = new Map();
    for (const f of funnelSteps) {
      if (!Number.isInteger(f.step) || f.step < 1 || f.step > 100) {
        failures.push(`funnel_step_out_of_range:${f.step}`);
      }
      if (!f.name || f.name.length > 50) {
        failures.push(`funnel_name_invalid:${f.step}`);
      }
      if (uniq.has(f.step) && uniq.get(f.step) !== f.name) {
        failures.push(`funnel_duplicate_step:${f.step}`);
      }
      uniq.set(f.step, f.name);
    }
    const sorted = Array.from(uniq.keys()).sort((a, b) => a - b);
    for (let i = 0; i < sorted.length; i++) {
      if (sorted[i] !== i + 1) {
        failures.push(`funnel_non_contiguous:${sorted.join(',')}`);
        break;
      }
    }
  }

  const ws = worldStats && typeof worldStats === 'object' ? worldStats : {};
  const partCount = isNum(ws.partCount) ? ws.partCount : 0;
  const extentStuds = isNum(ws.extentStuds) ? ws.extentStuds : 0;
  const needsStreaming = partCount > 1500 || extentStuds > 512;
  if (needsStreaming && streamingEnabled !== true) {
    failures.push('streaming_required');
  }

  const meta = metadata && typeof metadata === 'object' ? metadata : {};
  const nameLen = typeof meta.name === 'string' ? meta.name.trim().length : 0;
  const metadataOk = !meta.name || (nameLen >= 3 && nameLen <= 50);
  if (!metadataOk) failures.push('invalid_metadata_name');

  return {
    ok: failures.length === 0,
    checker: 'independent_release_v1',
    processReceiptCount,
    usesDataStore,
    hasBindToClose,
    hasPolicyInfo,
    hasPaidRandomCheck,
    lootValid,
    funnelStepCount: funnelSteps.length,
    needsStreaming,
    failures,
  };
}

module.exports = {
  independentCheckRig,
  independentCheckAnimation,
  independentCheckDag,
  independentCheckLuauBalance,
  independentCheckAsset,
  independentCheckRelease,
};
