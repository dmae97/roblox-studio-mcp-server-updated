'use strict';

const EPS = 1e-6;

function isFiniteNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function clamp(v, lo, hi) {
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

function degToRad(deg) {
  return (deg * Math.PI) / 180;
}

function radToDeg(rad) {
  return (rad * 180) / Math.PI;
}

function roundFixed(v, digits = 6) {
  if (!isFiniteNum(v)) return v;
  const f = 10 ** digits;
  const r = Math.round(v * f) / f;
  return Object.is(r, -0) ? 0 : r;
}

// --- Vec3 ---

function vec3(x = 0, y = 0, z = 0) {
  return [x, y, z];
}

function isFiniteVec3(v) {
  return Array.isArray(v) && v.length === 3 && isFiniteNum(v[0]) && isFiniteNum(v[1]) && isFiniteNum(v[2]);
}

function v3Add(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function v3Sub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function v3Scale(a, s) {
  return [a[0] * s, a[1] * s, a[2] * s];
}

function v3Dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function v3Cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function v3NormSq(a) {
  return a[0] * a[0] + a[1] * a[1] + a[2] * a[2];
}

function v3Norm(a) {
  return Math.sqrt(v3NormSq(a));
}

function v3Dist(a, b) {
  return v3Norm(v3Sub(a, b));
}

function v3Normalize(a, fallback = [0, 1, 0]) {
  const n = v3Norm(a);
  if (n < 1e-12) return [fallback[0], fallback[1], fallback[2]];
  return [a[0] / n, a[1] / n, a[2] / n];
}

function v3Lerp(a, b, t) {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

function v3AngleBetween(a, b) {
  const na = v3Norm(a);
  const nb = v3Norm(b);
  if (na < 1e-12 || nb < 1e-12) return 0;
  return Math.acos(clamp(v3Dot(a, b) / (na * nb), -1, 1));
}

function v3ProjectPlane(v, normal) {
  const n = v3Normalize(normal);
  return v3Sub(v, v3Scale(n, v3Dot(v, n)));
}

// --- Unit Quaternion (S^3), layout [w, x, y, z] ---

function quat(w = 1, x = 0, y = 0, z = 0) {
  return [w, x, y, z];
}

function quatIdentity() {
  return [1, 0, 0, 0];
}

function isFiniteQuat(q) {
  return (
    Array.isArray(q) &&
    q.length === 4 &&
    isFiniteNum(q[0]) &&
    isFiniteNum(q[1]) &&
    isFiniteNum(q[2]) &&
    isFiniteNum(q[3])
  );
}

function quatNorm(q) {
  return Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]);
}

function quatNormalize(q) {
  const n = quatNorm(q);
  if (n < 1e-12) return [1, 0, 0, 0];
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
}

function quatConj(q) {
  return [q[0], -q[1], -q[2], -q[3]];
}

function quatMul(a, b) {
  return [
    a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
    a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
    a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
    a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
  ];
}

function quatRotateVec3(q, v) {
  const uq = quatNormalize(q);
  const res = quatMul(quatMul(uq, [0, v[0], v[1], v[2]]), quatConj(uq));
  return [res[1], res[2], res[3]];
}

function quatFromAxisAngle(axis, angleRad) {
  const n = v3Normalize(axis, [0, 1, 0]);
  const half = angleRad * 0.5;
  const s = Math.sin(half);
  return quatNormalize([Math.cos(half), n[0] * s, n[1] * s, n[2] * s]);
}

// Matches Roblox CFrame.fromEulerAnglesXYZ(rx, ry, rz) = Rx * Ry * Rz
function quatFromEulerXYZ(rx, ry, rz) {
  const hx = rx * 0.5;
  const hy = ry * 0.5;
  const hz = rz * 0.5;
  const qx = [Math.cos(hx), Math.sin(hx), 0, 0];
  const qy = [Math.cos(hy), 0, Math.sin(hy), 0];
  const qz = [Math.cos(hz), 0, 0, Math.sin(hz)];
  return quatNormalize(quatMul(quatMul(qx, qy), qz));
}

function quatToMat3(q) {
  const u = quatNormalize(q);
  const w = u[0], x = u[1], y = u[2], z = u[3];
  const xx = x * x, yy = y * y, zz = z * z;
  const xy = x * y, xz = x * z, yz = y * z;
  const wx = w * x, wy = w * y, wz = w * z;
  return [
    1 - 2 * (yy + zz), 2 * (xy - wz),     2 * (xz + wy),
    2 * (xy + wz),     1 - 2 * (xx + zz), 2 * (yz - wx),
    2 * (xz - wy),     2 * (yz + wx),     1 - 2 * (xx + yy),
  ];
}

function quatFromMat3(R) {
  const r00 = R[0], r01 = R[1], r02 = R[2];
  const r10 = R[3], r11 = R[4], r12 = R[5];
  const r20 = R[6], r21 = R[7], r22 = R[8];
  const trace = r00 + r11 + r22;
  let w, x, y, z;
  if (trace > 0) {
    const s = Math.sqrt(trace + 1.0) * 2;
    w = 0.25 * s;
    x = (r21 - r12) / s;
    y = (r02 - r20) / s;
    z = (r10 - r01) / s;
  } else if (r00 > r11 && r00 > r22) {
    const s = Math.sqrt(1.0 + r00 - r11 - r22) * 2;
    w = (r21 - r12) / s;
    x = 0.25 * s;
    y = (r01 + r10) / s;
    z = (r02 + r20) / s;
  } else if (r11 > r22) {
    const s = Math.sqrt(1.0 + r11 - r00 - r22) * 2;
    w = (r02 - r20) / s;
    x = (r01 + r10) / s;
    y = 0.25 * s;
    z = (r12 + r21) / s;
  } else {
    const s = Math.sqrt(1.0 + r22 - r00 - r11) * 2;
    w = (r10 - r01) / s;
    x = (r02 + r20) / s;
    y = (r12 + r21) / s;
    z = 0.25 * s;
  }
  return quatNormalize([w, x, y, z]);
}

// Extracts intrinsic XYZ Euler angles matching R = Rx(rx) * Ry(ry) * Rz(rz)
function quatToEulerXYZ(q) {
  const R = quatToMat3(q);
  const r00 = R[0], r01 = R[1], r02 = R[2];
  const r10 = R[3], r11 = R[4], r12 = R[5];
  const r22 = R[8];
  const sinY = clamp(r02, -1, 1);
  const ry = Math.asin(sinY);
  let rx, rz;
  if (Math.abs(sinY) < 1 - 1e-7) {
    rx = Math.atan2(-r12, r22);
    rz = Math.atan2(-r01, r00);
  } else {
    // Gimbal lock: cos(ry) ~ 0
    rx = Math.atan2(R[7], r11);
    rz = 0;
  }
  return [rx, ry, rz];
}

function quatSlerp(a, b, t) {
  const qa = quatNormalize(a);
  let qb = quatNormalize(b);
  let dot = qa[0] * qb[0] + qa[1] * qb[1] + qa[2] * qb[2] + qa[3] * qb[3];
  if (dot < 0) {
    qb = [-qb[0], -qb[1], -qb[2], -qb[3]];
    dot = -dot;
  }
  dot = clamp(dot, -1, 1);
  if (dot > 0.999999) {
    return quatNormalize([
      qa[0] + (qb[0] - qa[0]) * t,
      qa[1] + (qb[1] - qa[1]) * t,
      qa[2] + (qb[2] - qa[2]) * t,
      qa[3] + (qb[3] - qa[3]) * t,
    ]);
  }
  const theta0 = Math.acos(dot);
  const sinTheta0 = Math.sin(theta0);
  const theta = theta0 * t;
  const s0 = Math.sin(theta0 - theta) / sinTheta0;
  const s1 = Math.sin(theta) / sinTheta0;
  return quatNormalize([
    qa[0] * s0 + qb[0] * s1,
    qa[1] * s0 + qb[1] * s1,
    qa[2] * s0 + qb[2] * s1,
    qa[3] * s0 + qb[3] * s1,
  ]);
}

function quatAngleBetween(a, b) {
  const qa = quatNormalize(a);
  const qb = quatNormalize(b);
  const dot = Math.abs(qa[0] * qb[0] + qa[1] * qb[1] + qa[2] * qb[2] + qa[3] * qb[3]);
  return 2 * Math.acos(clamp(dot, 0, 1));
}

function isUnitQuat(q, eps = EPS) {
  if (!isFiniteQuat(q)) return false;
  return Math.abs(quatNorm(q) - 1) <= eps;
}

// --- SO(3) Matrix (row-major 9-element array) ---

function mat3Identity() {
  return [1, 0, 0, 0, 1, 0, 0, 0, 1];
}

function mat3Mul(a, b) {
  return [
    a[0] * b[0] + a[1] * b[3] + a[2] * b[6],
    a[0] * b[1] + a[1] * b[4] + a[2] * b[7],
    a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
    a[3] * b[0] + a[4] * b[3] + a[5] * b[6],
    a[3] * b[1] + a[4] * b[4] + a[5] * b[7],
    a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
    a[6] * b[0] + a[7] * b[3] + a[8] * b[6],
    a[6] * b[1] + a[7] * b[4] + a[8] * b[7],
    a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
  ];
}

function mat3MulVec3(m, v) {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ];
}

function mat3Transpose(m) {
  return [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
}

function mat3Det(m) {
  return (
    m[0] * (m[4] * m[8] - m[5] * m[7]) -
    m[1] * (m[3] * m[8] - m[5] * m[6]) +
    m[2] * (m[3] * m[7] - m[4] * m[6])
  );
}

function mat3OrthoError(R) {
  if (!Array.isArray(R) || R.length !== 9 || !R.every(isFiniteNum)) return Infinity;
  const RtR = mat3Mul(mat3Transpose(R), R);
  const id = mat3Identity();
  let sumSq = 0;
  for (let i = 0; i < 9; i++) {
    const d = RtR[i] - id[i];
    sumSq += d * d;
  }
  return Math.sqrt(sumSq);
}

function isProperRotationMat3(R, eps = EPS) {
  const orthoErr = mat3OrthoError(R);
  if (!Number.isFinite(orthoErr) || orthoErr > eps) return false;
  return Math.abs(mat3Det(R) - 1) <= eps;
}

// --- SE(3) CFrame ---

function cframe(pos = [0, 0, 0], rot = mat3Identity()) {
  const p = [pos[0], pos[1], pos[2]];
  const R = rot.length === 4 ? quatToMat3(rot) : rot.slice(0, 9);
  return { pos: p, rot: R };
}

function cframeIdentity() {
  return { pos: [0, 0, 0], rot: mat3Identity() };
}

function cframeFromComponents(arr12) {
  if (!Array.isArray(arr12) || arr12.length !== 12 || !arr12.every(isFiniteNum)) {
    throw new Error('CFrame components must be a finite 12-number array [x,y,z,R00..R22].');
  }
  return { pos: [arr12[0], arr12[1], arr12[2]], rot: arr12.slice(3, 12) };
}

function cframeToComponents(cf) {
  return [
    cf.pos[0], cf.pos[1], cf.pos[2],
    cf.rot[0], cf.rot[1], cf.rot[2],
    cf.rot[3], cf.rot[4], cf.rot[5],
    cf.rot[6], cf.rot[7], cf.rot[8],
  ];
}

function cframeFromEulerXYZ(pos, rx = 0, ry = 0, rz = 0) {
  return cframe(pos, quatToMat3(quatFromEulerXYZ(rx, ry, rz)));
}

function cframeMul(a, b) {
  return {
    pos: v3Add(a.pos, mat3MulVec3(a.rot, b.pos)),
    rot: mat3Mul(a.rot, b.rot),
  };
}

function cframeInv(cf) {
  const Rt = mat3Transpose(cf.rot);
  const negRtP = mat3MulVec3(Rt, [-cf.pos[0], -cf.pos[1], -cf.pos[2]]);
  return { pos: negRtP, rot: Rt };
}

function cframePointToWorld(cf, p) {
  return v3Add(cf.pos, mat3MulVec3(cf.rot, p));
}

function cframeLookAt(eye, target, up = [0, 1, 0]) {
  const back = v3Normalize(v3Sub(eye, target), [0, 0, 1]);
  let upHint = v3Normalize(up, [0, 1, 0]);
  if (Math.abs(v3Dot(back, upHint)) > 0.9999) {
    upHint = Math.abs(back[1]) < 0.9 ? [0, 1, 0] : [0, 0, -1];
  }
  const right = v3Normalize(v3Cross(upHint, back), [1, 0, 0]);
  const trueUp = v3Cross(back, right);
  // Columns are right (+X), trueUp (+Y), back (+Z)
  return {
    pos: [eye[0], eye[1], eye[2]],
    rot: [
      right[0], trueUp[0], back[0],
      right[1], trueUp[1], back[1],
      right[2], trueUp[2], back[2],
    ],
  };
}

function cframeLerp(a, b, t) {
  const qa = quatFromMat3(a.rot);
  const qb = quatFromMat3(b.rot);
  return {
    pos: v3Lerp(a.pos, b.pos, t),
    rot: quatToMat3(quatSlerp(qa, qb, t)),
  };
}

function cframeResidual(a, b) {
  const posError = v3Dist(a.pos, b.pos);
  const rotErrorRad = quatAngleBetween(quatFromMat3(a.rot), quatFromMat3(b.rot));
  return { posError, rotErrorRad };
}

// --- Curves & Roblox Easings ---

function easingIn(t, style) {
  switch (style) {
    case 'Linear':
      return t;
    case 'Constant':
      return t >= 1 ? 1 : 0;
    case 'Sine':
      return 1 - Math.cos((t * Math.PI) * 0.5);
    case 'Quad':
      return t * t;
    case 'Cubic':
    case 'CubicV2':
      return t * t * t;
    case 'Quart':
      return t * t * t * t;
    case 'Quint':
      return t * t * t * t * t;
    case 'Exponential':
      return t === 0 ? 0 : 2 ** (10 * (t - 1));
    case 'Back': {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return c3 * t * t * t - c1 * t * t;
    }
    case 'Bounce':
      return 1 - easingBounceOut(1 - t);
    case 'Elastic': {
      if (t === 0 || t === 1) return t;
      const c4 = (2 * Math.PI) / 3;
      return -(2 ** (10 * t - 10)) * Math.sin((t * 10 - 10.75) * c4);
    }
    default:
      return t;
  }
}

function easingBounceOut(t) {
  const n1 = 7.5625;
  const d1 = 2.75;
  if (t < 1 / d1) return n1 * t * t;
  if (t < 2 / d1) {
    const u = t - 1.5 / d1;
    return n1 * u * u + 0.75;
  }
  if (t < 2.5 / d1) {
    const u = t - 2.25 / d1;
    return n1 * u * u + 0.9375;
  }
  const u = t - 2.625 / d1;
  return n1 * u * u + 0.984375;
}

function evalEasing(t, style = 'Linear', direction = 'Out') {
  const u = clamp(t, 0, 1);
  if (style === 'Linear') return u;
  if (style === 'Constant') return u >= 1 ? 1 : 0;
  if (direction === 'In') return easingIn(u, style);
  if (direction === 'InOut') {
    if (u < 0.5) return 0.5 * easingIn(2 * u, style);
    return 1 - 0.5 * easingIn(2 * (1 - u), style);
  }
  // Out
  return 1 - easingIn(1 - u, style);
}

function cubicHermite(p0, m0, p1, m1, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;
  return h00 * p0 + h10 * m0 + h01 * p1 + h11 * m1;
}

function catmullRom(p0, p1, p2, p3, t) {
  const m1 = 0.5 * (p2 - p0);
  const m2 = 0.5 * (p3 - p1);
  return cubicHermite(p1, m1, p2, m2, t);
}

// Computes unit quaternion rotating unit vector `from` onto unit vector `to`
function quatFromTwoUnitVecs(from, to) {
  const a = v3Normalize(from, [0, 1, 0]);
  const b = v3Normalize(to, [0, 1, 0]);
  const dot = clamp(v3Dot(a, b), -1, 1);
  if (dot > 1 - 1e-10) return quatIdentity();
  if (dot < -1 + 1e-10) {
    let axis = v3Cross([1, 0, 0], a);
    if (v3Norm(axis) < 1e-6) axis = v3Cross([0, 1, 0], a);
    return quatFromAxisAngle(axis, Math.PI);
  }
  const c = v3Cross(a, b);
  return quatNormalize([1 + dot, c[0], c[1], c[2]]);
}

// --- Inverse Kinematics Solvers ---

function solveTwoBoneIK({
  root,
  mid,
  end,
  target,
  pole = null,
  minBendRad = 0.01,
  maxBendRad = Math.PI - 0.01,
}) {
  if (!isFiniteVec3(root) || !isFiniteVec3(mid) || !isFiniteVec3(end) || !isFiniteVec3(target)) {
    return { ok: false, error: 'root, mid, end, and target must be finite 3D vectors.' };
  }
  const L1 = v3Dist(root, mid);
  const L2 = v3Dist(mid, end);
  if (L1 < 1e-6 || L2 < 1e-6) {
    return { ok: false, error: 'Two-bone IK requires non-zero bone lengths L1 and L2.' };
  }

  const minReach = Math.sqrt(Math.max(0, L1 * L1 + L2 * L2 - 2 * L1 * L2 * Math.cos(clamp(minBendRad, 0, Math.PI))));
  const maxReach = Math.min(L1 + L2, Math.sqrt(Math.max(0, L1 * L1 + L2 * L2 - 2 * L1 * L2 * Math.cos(clamp(maxBendRad, 0, Math.PI)))));
  const toTarget = v3Sub(target, root);
  const targetDistance = v3Norm(toTarget);
  const dir = targetDistance > 1e-9 ? v3Scale(toTarget, 1 / targetDistance) : v3Normalize(v3Sub(end, root), [0, -1, 0]);
  const reachable = targetDistance >= minReach - 1e-9 && targetDistance <= maxReach + 1e-9;
  const clampedDist = clamp(targetDistance, minReach, maxReach);

  // Determine bend plane perpendicular vector toward pole
  let poleVec = null;
  if (isFiniteVec3(pole)) {
    poleVec = v3ProjectPlane(v3Sub(pole, root), dir);
  }
  if (!poleVec || v3Norm(poleVec) < 1e-6) {
    const restMidProj = v3ProjectPlane(v3Sub(mid, root), dir);
    poleVec = v3Norm(restMidProj) >= 1e-6 ? restMidProj : v3ProjectPlane([0, 0, -1], dir);
    if (v3Norm(poleVec) < 1e-6) poleVec = v3ProjectPlane([1, 0, 0], dir);
  }
  const bendDir = v3Normalize(poleVec, [0, 0, -1]);

  // Law of cosines: distance from root along dir to mid projection, and perpendicular height
  const cosAlpha = clamp((L1 * L1 + clampedDist * clampedDist - L2 * L2) / (2 * L1 * clampedDist), -1, 1);
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));
  const midOut = v3Add(root, v3Add(v3Scale(dir, L1 * cosAlpha), v3Scale(bendDir, L1 * sinAlpha)));
  const endOut = v3Add(root, v3Scale(dir, clampedDist));

  const restUpperDir = v3Normalize(v3Sub(mid, root));
  const restLowerDir = v3Normalize(v3Sub(end, mid));
  const upperDir = v3Normalize(v3Sub(midOut, root));
  const lowerDir = v3Normalize(v3Sub(endOut, midOut));

  const upperQuat = quatFromTwoUnitVecs(restUpperDir, upperDir);
  // Lower rotation relative to rotated upper segment
  const rotatedRestLower = quatRotateVec3(upperQuat, restLowerDir);
  const lowerQuat = quatFromTwoUnitVecs(rotatedRestLower, lowerDir);

  const l1Err = Math.abs(v3Dist(root, midOut) - L1);
  const l2Err = Math.abs(v3Dist(midOut, endOut) - L2);

  return {
    ok: true,
    solver: 'analytical_2bone',
    reachable,
    reachMargin: L1 + L2 - targetDistance,
    chainLength: L1 + L2,
    targetDistance,
    joints: [root.slice(), midOut, endOut],
    upperQuat,
    lowerQuat,
    upperEulerXYZ: quatToEulerXYZ(upperQuat),
    lowerEulerXYZ: quatToEulerXYZ(lowerQuat),
    residualPos: v3Dist(endOut, target),
    lengthErrors: [l1Err, l2Err],
    maxLengthDrift: Math.max(l1Err, l2Err),
  };
}

function clampToCone(parentDir, desiredDir, maxAngleRad) {
  const angle = v3AngleBetween(parentDir, desiredDir);
  if (angle <= maxAngleRad || angle < 1e-9) return v3Normalize(desiredDir, parentDir);
  const axis = v3Cross(parentDir, desiredDir);
  if (v3Norm(axis) < 1e-9) {
    let fallbackAxis = v3Cross(parentDir, [1, 0, 0]);
    if (v3Norm(fallbackAxis) < 1e-6) fallbackAxis = v3Cross(parentDir, [0, 1, 0]);
    return v3Normalize(quatRotateVec3(quatFromAxisAngle(fallbackAxis, maxAngleRad), parentDir), parentDir);
  }
  return v3Normalize(quatRotateVec3(quatFromAxisAngle(axis, maxAngleRad), parentDir), parentDir);
}

function computeMaxLengthDrift(positions, lengths) {
  let maxDrift = 0;
  for (let i = 0; i < lengths.length; i++) {
    const d = Math.abs(v3Dist(positions[i], positions[i + 1]) - lengths[i]);
    if (d > maxDrift) maxDrift = d;
  }
  return maxDrift;
}

function solveFabrik({
  positions,
  target,
  pole = null,
  maxIterations = 32,
  tolerance = 1e-4,
  maxJointAngleRad = null,
}) {
  if (!Array.isArray(positions) || positions.length < 2 || !positions.every(isFiniteVec3) || !isFiniteVec3(target)) {
    return { ok: false, error: 'positions must be >= 2 finite Vec3 points and target must be finite Vec3.' };
  }
  const n = positions.length;
  const pts = positions.map((p) => p.slice());
  const root = pts[0].slice();
  const lengths = [];
  let chainLength = 0;
  for (let i = 0; i < n - 1; i++) {
    const len = v3Dist(pts[i], pts[i + 1]);
    if (len < 1e-9) return { ok: false, error: `Degenerate zero-length segment at index ${i}.` };
    lengths.push(len);
    chainLength += len;
  }

  const targetDistance = v3Dist(root, target);
  const reachable = targetDistance <= chainLength + 1e-9;

  if (!reachable) {
    const dir = v3Normalize(v3Sub(target, root), [0, 1, 0]);
    for (let i = 0; i < n - 1; i++) {
      pts[i + 1] = v3Add(pts[i], v3Scale(dir, lengths[i]));
    }
    return {
      ok: true,
      solver: 'fabrik',
      reachable: false,
      converged: false,
      iterations: 1,
      tolerance,
      chainLength,
      targetDistance,
      positions: pts,
      residualPos: v3Dist(pts[n - 1], target),
      maxLengthDrift: computeMaxLengthDrift(pts, lengths),
    };
  }

  // Optional pole nudge breaks collinear singularity cleanly
  if (isFiniteVec3(pole) && n >= 3) {
    const dir = v3Normalize(v3Sub(target, root), [0, 1, 0]);
    const poleProj = v3ProjectPlane(v3Sub(pole, root), dir);
    if (v3Norm(poleProj) > 1e-6) {
      const bend = v3Normalize(poleProj);
      for (let i = 1; i < n - 1; i++) {
        pts[i] = v3Add(pts[i], v3Scale(bend, lengths[i - 1] * 0.05));
      }
    }
  }

  const hasConeLimit = isFiniteNum(maxJointAngleRad) && maxJointAngleRad > 0 && maxJointAngleRad < Math.PI;
  let iterations = 0;
  let residualPos = v3Dist(pts[n - 1], target);
  const maxIter = Math.max(1, Math.floor(maxIterations));

  for (let iter = 1; iter <= maxIter; iter++) {
    iterations = iter;
    // Backward reaching
    pts[n - 1] = target.slice();
    for (let i = n - 2; i >= 0; i--) {
      const dir = v3Normalize(v3Sub(pts[i], pts[i + 1]), [0, 1, 0]);
      pts[i] = v3Add(pts[i + 1], v3Scale(dir, lengths[i]));
    }

    // Forward reaching from fixed root
    pts[0] = root.slice();
    for (let i = 0; i < n - 1; i++) {
      let dir = v3Normalize(v3Sub(pts[i + 1], pts[i]), [0, 1, 0]);
      if (hasConeLimit && i > 0) {
        const parentDir = v3Normalize(v3Sub(pts[i], pts[i - 1]), dir);
        dir = clampToCone(parentDir, dir, maxJointAngleRad);
      }
      pts[i + 1] = v3Add(pts[i], v3Scale(dir, lengths[i]));
    }

    residualPos = v3Dist(pts[n - 1], target);
    if (residualPos <= tolerance) break;
  }

  return {
    ok: true,
    solver: 'fabrik',
    reachable,
    converged: residualPos <= tolerance,
    iterations,
    tolerance,
    chainLength,
    targetDistance,
    positions: pts,
    residualPos,
    maxLengthDrift: computeMaxLengthDrift(pts, lengths),
  };
}

function solveCcdIK({
  positions,
  target,
  jointLimits = null,
  maxIterations = 40,
  tolerance = 1e-4,
}) {
  if (!Array.isArray(positions) || positions.length < 2 || !positions.every(isFiniteVec3) || !isFiniteVec3(target)) {
    return { ok: false, error: 'positions must be >= 2 finite Vec3 points and target must be finite Vec3.' };
  }
  const n = positions.length;
  const pts = positions.map((p) => p.slice());
  const lengths = [];
  let chainLength = 0;
  for (let i = 0; i < n - 1; i++) {
    const len = v3Dist(pts[i], pts[i + 1]);
    if (len < 1e-9) return { ok: false, error: `Degenerate zero-length segment at index ${i}.` };
    lengths.push(len);
    chainLength += len;
  }

  const targetDistance = v3Dist(pts[0], target);
  const reachable = targetDistance <= chainLength + 1e-9;
  let iterations = 0;
  let residualPos = v3Dist(pts[n - 1], target);
  const maxIter = Math.max(1, Math.floor(maxIterations));

  for (let iter = 1; iter <= maxIter; iter++) {
    iterations = iter;
    for (let i = n - 2; i >= 0; i--) {
      const joint = pts[i];
      const toEnd = v3Sub(pts[n - 1], joint);
      const toTarget = v3Sub(target, joint);
      const lenEnd = v3Norm(toEnd);
      const lenTarget = v3Norm(toTarget);
      if (lenEnd < 1e-9 || lenTarget < 1e-9) continue;

      let angle = v3AngleBetween(toEnd, toTarget);
      if (angle < 1e-7) continue;

      const limit = Array.isArray(jointLimits) ? jointLimits[i] : null;
      if (limit && isFiniteNum(limit.maxStepRad)) {
        angle = clamp(angle, -limit.maxStepRad, limit.maxStepRad);
      }
      let axis = v3Cross(toEnd, toTarget);
      if (v3Norm(axis) < 1e-9) {
        axis = v3Cross(toEnd, [0, 0, 1]);
        if (v3Norm(axis) < 1e-9) axis = v3Cross(toEnd, [1, 0, 0]);
      }
      const qStep = quatFromAxisAngle(axis, angle);
      for (let j = i + 1; j < n; j++) {
        const rel = v3Sub(pts[j], joint);
        pts[j] = v3Add(joint, quatRotateVec3(qStep, rel));
      }

      if (limit && isFiniteNum(limit.maxConeRad) && i > 0) {
        const parentDir = v3Normalize(v3Sub(pts[i], pts[i - 1]));
        const childDir = v3Normalize(v3Sub(pts[i + 1], pts[i]));
        const childAngle = v3AngleBetween(parentDir, childDir);
        if (childAngle > limit.maxConeRad) {
          const clampedDir = clampToCone(parentDir, childDir, limit.maxConeRad);
          const qFix = quatFromTwoUnitVecs(childDir, clampedDir);
          for (let j = i + 1; j < n; j++) {
            const rel = v3Sub(pts[j], joint);
            pts[j] = v3Add(joint, quatRotateVec3(qFix, rel));
          }
        }
      }
    }

    residualPos = v3Dist(pts[n - 1], target);
    if (residualPos <= tolerance) break;
  }

  return {
    ok: true,
    solver: 'ccd',
    reachable,
    converged: residualPos <= tolerance,
    iterations,
    tolerance,
    chainLength,
    targetDistance,
    positions: pts,
    residualPos,
    maxLengthDrift: computeMaxLengthDrift(pts, lengths),
  };
}

// --- Directed Graph & Kinematic Tree Analysis ---

function analyzeDirectedGraph(nodeIds, edges) {
  const duplicateNodes = [];
  const invalidNodes = [];
  const nodeSet = new Set();
  const orderedNodes = [];

  for (const id of nodeIds || []) {
    if (typeof id !== 'string' || !id.trim()) {
      invalidNodes.push(id);
      continue;
    }
    if (nodeSet.has(id)) {
      duplicateNodes.push(id);
      continue;
    }
    nodeSet.add(id);
    orderedNodes.push(id);
  }

  const adj = new Map();
  const inDegree = new Map();
  for (const id of orderedNodes) {
    adj.set(id, []);
    inDegree.set(id, 0);
  }

  const missingReferences = [];
  const selfLoops = [];
  const validEdges = [];

  for (const edge of edges || []) {
    const from = edge && edge.from;
    const to = edge && edge.to;
    const fromOk = nodeSet.has(from);
    const toOk = nodeSet.has(to);
    if (!fromOk || !toOk) {
      missingReferences.push({ from, to, missingFrom: !fromOk, missingTo: !toOk });
      continue;
    }
    if (from === to) {
      selfLoops.push(from);
      continue;
    }
    adj.get(from).push(to);
    inDegree.set(to, inDegree.get(to) + 1);
    validEdges.push({ from, to });
  }

  // 3-color DFS to extract exact cycle witness
  const WHITE = 0, GRAY = 1, BLACK = 2;
  const color = new Map();
  const stack = [];
  let cycle = null;

  if (selfLoops.length > 0) {
    cycle = [selfLoops[0], selfLoops[0]];
  } else {
    const dfs = (u) => {
      color.set(u, GRAY);
      stack.push(u);
      for (const v of adj.get(u)) {
        const c = color.get(v) || WHITE;
        if (c === GRAY) {
          const idx = stack.indexOf(v);
          cycle = [...stack.slice(idx), v];
          return true;
        }
        if (c === WHITE && dfs(v)) return true;
      }
      stack.pop();
      color.set(u, BLACK);
      return false;
    };

    for (const id of orderedNodes) {
      if ((color.get(id) || WHITE) === WHITE) {
        if (dfs(id)) break;
      }
    }
  }

  const hasErrors =
    invalidNodes.length > 0 ||
    duplicateNodes.length > 0 ||
    missingReferences.length > 0 ||
    cycle !== null;

  if (cycle !== null) {
    return {
      ok: false,
      acyclic: false,
      duplicateNodes,
      invalidNodes,
      missingReferences,
      selfLoops,
      cycle,
      topologicalOrder: [],
      waves: [],
      criticalPath: [],
      criticalPathLength: 0,
    };
  }

  // Kahn's algorithm with parallel wave grouping
  const deg = new Map(inDegree);
  let frontier = orderedNodes.filter((id) => deg.get(id) === 0);
  const topologicalOrder = [];
  const waves = [];

  while (frontier.length > 0) {
    waves.push(frontier.slice());
    const nextFrontier = [];
    for (const u of frontier) {
      topologicalOrder.push(u);
      for (const v of adj.get(u)) {
        const nd = deg.get(v) - 1;
        deg.set(v, nd);
        if (nd === 0) nextFrontier.push(v);
      }
    }
    frontier = nextFrontier;
  }

  // Longest-path DP for critical path
  const dist = new Map();
  const prev = new Map();
  for (const id of topologicalOrder) {
    dist.set(id, 1);
    prev.set(id, null);
  }
  for (const u of topologicalOrder) {
    const du = dist.get(u);
    for (const v of adj.get(u)) {
      if (du + 1 > dist.get(v)) {
        dist.set(v, du + 1);
        prev.set(v, u);
      }
    }
  }
  let endNode = null;
  let maxLen = 0;
  for (const id of topologicalOrder) {
    const d = dist.get(id);
    if (d > maxLen) {
      maxLen = d;
      endNode = id;
    }
  }
  const criticalPath = [];
  while (endNode !== null) {
    criticalPath.unshift(endNode);
    endNode = prev.get(endNode);
  }

  return {
    ok: !hasErrors,
    acyclic: true,
    duplicateNodes,
    invalidNodes,
    missingReferences,
    selfLoops,
    cycle: null,
    topologicalOrder,
    waves,
    criticalPath,
    criticalPathLength: maxLen,
  };
}

function analyzeKinematicTree(nodeIds, edges, rootId) {
  const graph = analyzeDirectedGraph(nodeIds, edges);
  const nodeSet = new Set(nodeIds.filter((id) => typeof id === 'string' && id.trim()));
  const rootExists = nodeSet.has(rootId);

  const inDegree = new Map();
  const adj = new Map();
  for (const id of nodeSet) {
    inDegree.set(id, 0);
    adj.set(id, []);
  }
  for (const e of edges || []) {
    if (nodeSet.has(e.from) && nodeSet.has(e.to)) {
      inDegree.set(e.to, inDegree.get(e.to) + 1);
      adj.get(e.from).push(e.to);
    }
  }

  const multiParentNodes = [];
  for (const [id, d] of inDegree.entries()) {
    if (d > 1) multiParentNodes.push(id);
  }
  const rootHasParent = rootExists && inDegree.get(rootId) > 0;

  const depths = {};
  const reachableSet = new Set();
  if (rootExists && graph.acyclic) {
    const queue = [{ id: rootId, depth: 0 }];
    while (queue.length > 0) {
      const { id, depth } = queue.shift();
      if (reachableSet.has(id)) continue;
      reachableSet.add(id);
      depths[id] = depth;
      for (const child of adj.get(id)) {
        queue.push({ id: child, depth: depth + 1 });
      }
    }
  }

  const orphans = Array.from(nodeSet).filter((id) => !reachableSet.has(id));
  const ok =
    graph.ok &&
    rootExists &&
    !rootHasParent &&
    multiParentNodes.length === 0 &&
    orphans.length === 0;

  return {
    ok,
    rootExists,
    rootHasParent,
    acyclic: graph.acyclic,
    cycle: graph.cycle,
    duplicateNodes: graph.duplicateNodes,
    missingReferences: graph.missingReferences,
    multiParentNodes,
    orphans,
    depths,
    topologicalOrder: graph.topologicalOrder,
  };
}

module.exports = {
  EPS,
  isFiniteNum,
  clamp,
  degToRad,
  radToDeg,
  roundFixed,
  vec3,
  isFiniteVec3,
  v3Add,
  v3Sub,
  v3Scale,
  v3Dot,
  v3Cross,
  v3NormSq,
  v3Norm,
  v3Dist,
  v3Normalize,
  v3Lerp,
  v3AngleBetween,
  v3ProjectPlane,
  quat,
  quatIdentity,
  isFiniteQuat,
  quatNorm,
  quatNormalize,
  quatConj,
  quatMul,
  quatRotateVec3,
  quatFromAxisAngle,
  quatFromEulerXYZ,
  quatToEulerXYZ,
  quatFromMat3,
  quatToMat3,
  quatSlerp,
  quatAngleBetween,
  isUnitQuat,
  mat3Identity,
  mat3Mul,
  mat3MulVec3,
  mat3Transpose,
  mat3Det,
  mat3OrthoError,
  isProperRotationMat3,
  cframe,
  cframeIdentity,
  cframeFromComponents,
  cframeToComponents,
  cframeFromEulerXYZ,
  cframeMul,
  cframeInv,
  cframePointToWorld,
  cframeLookAt,
  cframeLerp,
  cframeResidual,
  evalEasing,
  cubicHermite,
  catmullRom,
  solveTwoBoneIK,
  solveFabrik,
  solveCcdIK,
  analyzeDirectedGraph,
  analyzeKinematicTree,
};
