'use strict';

// Zero-dependency independent verifier for stylized R15 NPC blueprints, Luau brain/builder,
// and standalone .rbxmx Roblox Model XML artifacts.

const CANONICAL_R15_PARTS = [
  'HumanoidRootPart',
  'LowerTorso',
  'UpperTorso',
  'Head',
  'LeftUpperArm',
  'LeftLowerArm',
  'LeftHand',
  'RightUpperArm',
  'RightLowerArm',
  'RightHand',
  'LeftUpperLeg',
  'LeftLowerLeg',
  'LeftFoot',
  'RightUpperLeg',
  'RightLowerLeg',
  'RightFoot',
];

const CANONICAL_R15_JOINTS = [
  ['Root', 'HumanoidRootPart', 'LowerTorso'],
  ['Waist', 'LowerTorso', 'UpperTorso'],
  ['Neck', 'UpperTorso', 'Head'],
  ['LeftShoulder', 'UpperTorso', 'LeftUpperArm'],
  ['LeftElbow', 'LeftUpperArm', 'LeftLowerArm'],
  ['LeftWrist', 'LeftLowerArm', 'LeftHand'],
  ['RightShoulder', 'UpperTorso', 'RightUpperArm'],
  ['RightElbow', 'RightUpperArm', 'RightLowerArm'],
  ['RightWrist', 'RightLowerArm', 'RightHand'],
  ['LeftHip', 'LowerTorso', 'LeftUpperLeg'],
  ['LeftKnee', 'LeftUpperLeg', 'LeftLowerLeg'],
  ['LeftAnkle', 'LeftLowerLeg', 'LeftFoot'],
  ['RightHip', 'LowerTorso', 'RightUpperLeg'],
  ['RightKnee', 'RightUpperLeg', 'RightLowerLeg'],
  ['RightAnkle', 'RightLowerLeg', 'RightFoot'],
];

const VALID_ROBLOX_MATERIALS_INDEP = new Set([
  'Plastic', 'SmoothPlastic', 'Wood', 'WoodPlanks', 'Marble', 'Slate', 'Concrete',
  'Granite', 'Brick', 'Pebble', 'Cobblestone', 'CorrodedMetal', 'DiamondPlate',
  'Foil', 'Metal', 'Grass', 'LeafyGrass', 'Sand', 'Fabric', 'Ice', 'Snow',
  'Glass', 'Neon', 'ForceField', 'Basalt', 'CrackedLava', 'Rock', 'Sandstone',
]);

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function utf8ToBytesIndep(str) {
  const s = String(str ?? '');
  const bytes = [];
  for (let i = 0; i < s.length; i++) {
    let code = s.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < s.length) {
      const next = s.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i++;
      }
    }
    if (code <= 0x7f) {
      bytes.push(code);
    } else if (code <= 0x7ff) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code <= 0xffff) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }
  return bytes;
}

function rotr32(x, n) {
  return (x >>> n) | (x << (32 - n));
}

function sha256HexNpcIndep(input) {
  const msg = utf8ToBytesIndep(input);
  const bitLen = msg.length * 8;
  msg.push(0x80);
  while ((msg.length % 64) !== 56) msg.push(0);
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  msg.push((hi >>> 24) & 0xff, (hi >>> 16) & 0xff, (hi >>> 8) & 0xff, hi & 0xff);
  msg.push((lo >>> 24) & 0xff, (lo >>> 16) & 0xff, (lo >>> 8) & 0xff, lo & 0xff);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let i = 0; i < msg.length; i += 64) {
    for (let j = 0; j < 16; j++) {
      const k = i + j * 4;
      w[j] = ((msg[k] << 24) | (msg[k + 1] << 16) | (msg[k + 2] << 8) | msg[k + 3]) >>> 0;
    }
    for (let j = 16; j < 64; j++) {
      const s0 = (rotr32(w[j - 15], 7) ^ rotr32(w[j - 15], 18) ^ (w[j - 15] >>> 3)) >>> 0;
      const s1 = (rotr32(w[j - 2], 17) ^ rotr32(w[j - 2], 19) ^ (w[j - 2] >>> 10)) >>> 0;
      w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let j = 0; j < 64; j++) {
      const S1 = (rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25)) >>> 0;
      const ch = ((e & f) ^ (~e & g)) >>> 0;
      const temp1 = (h + S1 + ch + SHA256_K[j] + w[j]) >>> 0;
      const S0 = (rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22)) >>> 0;
      const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => v.toString(16).padStart(8, '0'))
    .join('');
}

function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function isVec3(v) {
  return Array.isArray(v) && v.length === 3 && v.every(isNum);
}

function clampUnit(x) {
  return x < -1 ? -1 : (x > 1 ? 1 : x);
}

function cf12ToMat4(c) {
  if (!Array.isArray(c) || c.length !== 12 || !c.every(isNum)) return null;
  return [
    c[3], c[4], c[5], c[0],
    c[6], c[7], c[8], c[1],
    c[9], c[10], c[11], c[2],
    0, 0, 0, 1,
  ];
}

function mat4Mul(a, b) {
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

function mat4RigidInv(m) {
  const r00 = m[0], r01 = m[1], r02 = m[2], tx = m[3];
  const r10 = m[4], r11 = m[5], r12 = m[6], ty = m[7];
  const r20 = m[8], r21 = m[9], r22 = m[10], tz = m[11];
  const itx = -(r00 * tx + r10 * ty + r20 * tz);
  const ity = -(r01 * tx + r11 * ty + r21 * tz);
  const itz = -(r02 * tx + r12 * ty + r22 * tz);
  return [
    r00, r10, r20, itx,
    r01, r11, r21, ity,
    r02, r12, r22, itz,
    0, 0, 0, 1,
  ];
}

function mat4OrthoError(m) {
  const cols = [
    [m[0], m[4], m[8]],
    [m[1], m[5], m[9]],
    [m[2], m[6], m[10]],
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
    m[0] * (m[5] * m[10] - m[6] * m[9]) -
    m[1] * (m[4] * m[10] - m[6] * m[8]) +
    m[2] * (m[4] * m[9] - m[5] * m[8]);
  return Math.max(Math.sqrt(sq), Math.abs(det - 1));
}

function mat4Residual(a, b) {
  const posErr = Math.hypot(a[3] - b[3], a[7] - b[7], a[11] - b[11]);
  const tr =
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2] +
    a[4] * b[4] + a[5] * b[5] + a[6] * b[6] +
    a[8] * b[8] + a[9] * b[9] + a[10] * b[10];
  const rotErr = Math.acos(clampUnit((tr - 1) * 0.5));
  return { posErr, rotErr };
}

function orientedHalfHeightIndep(size, m, shape) {
  if (shape === 'Ball') return Math.min(size[0], size[1], size[2]) * 0.5;
  if (shape === 'Cylinder') {
    const ay = Math.abs(m[4]);
    const rad = Math.min(size[1], size[2]) * 0.5;
    return ay * size[0] * 0.5 + Math.sqrt(Math.max(0, 1 - ay * ay)) * rad;
  }
  return (
    Math.abs(m[4]) * size[0] * 0.5 +
    Math.abs(m[5]) * size[1] * 0.5 +
    Math.abs(m[6]) * size[2] * 0.5
  );
}

function obbFromMat4AndSize(m, size) {
  return {
    center: [m[3], m[7], m[11]],
    axes: [
      [m[0], m[4], m[8]],
      [m[1], m[5], m[9]],
      [m[2], m[6], m[10]],
    ],
    half: [size[0] * 0.5, size[1] * 0.5, size[2] * 0.5],
  };
}

function vecDot3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function vecCross3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

// 15-axis 3D Separating Axis Theorem check for Oriented Bounding Boxes.
function obbOverlapIndep(boxA, boxB, margin = 0) {
  const d = [
    boxB.center[0] - boxA.center[0],
    boxB.center[1] - boxA.center[1],
    boxB.center[2] - boxA.center[2],
  ];
  const candidateAxes = [
    boxA.axes[0], boxA.axes[1], boxA.axes[2],
    boxB.axes[0], boxB.axes[1], boxB.axes[2],
  ];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      candidateAxes.push(vecCross3(boxA.axes[i], boxB.axes[j]));
    }
  }
  for (const rawAxis of candidateAxes) {
    const len = Math.hypot(rawAxis[0], rawAxis[1], rawAxis[2]);
    if (len < 1e-8) continue;
    const ax = [rawAxis[0] / len, rawAxis[1] / len, rawAxis[2] / len];
    const dist = Math.abs(vecDot3(d, ax));
    const rA =
      boxA.half[0] * Math.abs(vecDot3(boxA.axes[0], ax)) +
      boxA.half[1] * Math.abs(vecDot3(boxA.axes[1], ax)) +
      boxA.half[2] * Math.abs(vecDot3(boxA.axes[2], ax));
    const rB =
      boxB.half[0] * Math.abs(vecDot3(boxB.axes[0], ax)) +
      boxB.half[1] * Math.abs(vecDot3(boxB.axes[1], ax)) +
      boxB.half[2] * Math.abs(vecDot3(boxB.axes[2], ax));
    if (dist > rA + rB + margin) {
      return false;
    }
  }
  return true;
}

function peelDirectedTreeIndep(nodeIds, edges, rootId) {
  const failures = [];
  const seen = new Set();
  const indeg = new Map();
  const adj = new Map();
  for (const id of nodeIds) {
    if (typeof id !== 'string' || !id) {
      failures.push(`invalid_node:${String(id)}`);
      continue;
    }
    if (seen.has(id)) {
      failures.push(`duplicate_node:${id}`);
      continue;
    }
    seen.add(id);
    indeg.set(id, 0);
    adj.set(id, []);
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
    adj.get(e.from).push(e.to);
    indeg.set(e.to, indeg.get(e.to) + 1);
  }
  const roots = [];
  for (const [id, d] of indeg.entries()) {
    if (d === 0) roots.push(id);
    if (d > 1) failures.push(`multi_parent:${id}:${d}`);
  }
  if (roots.length !== 1 || roots[0] !== rootId) {
    failures.push(`bad_roots:${roots.join(',')}`);
  }

  const work = new Map(indeg);
  const queue = roots.slice();
  const order = [];
  while (queue.length > 0) {
    const u = queue.shift();
    order.push(u);
    for (const v of adj.get(u)) {
      const nd = work.get(v) - 1;
      work.set(v, nd);
      if (nd === 0) queue.push(v);
    }
  }
  if (order.length !== seen.size) {
    failures.push(`unreachable_or_cycle:${order.length}/${seen.size}`);
  }
  return { ok: failures.length === 0, order, failures };
}

function unescapeXmlEntities(str) {
  return String(str ?? '')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

function parseRbxmxStrictIndep(xmlText) {
  const src = String(xmlText ?? '');
  const errors = [];
  if (src.trimStart().startsWith('<?xml')) {
    errors.push('xml_prolog_not_allowed');
  }

  const stack = [];
  const items = [];
  const itemsByRef = new Map();
  let rootTag = null;
  let rootVersion = null;
  let pos = 0;

  while (pos < src.length) {
    const lt = src.indexOf('<', pos);
    if (lt === -1) {
      const tail = src.slice(pos);
      if (tail.includes(']]>')) errors.push('unbalanced_cdata_end');
      if (stack.length > 0) {
        stack[stack.length - 1].text += unescapeXmlEntities(tail);
      } else if (tail.trim().length > 0) {
        errors.push('trailing_text');
      }
      break;
    }

    if (lt > pos) {
      const chunk = src.slice(pos, lt);
      if (chunk.includes(']]>')) errors.push('unbalanced_cdata_end');
      if (stack.length > 0) {
        stack[stack.length - 1].text += unescapeXmlEntities(chunk);
      } else if (chunk.trim().length > 0) {
        errors.push('text_outside_root');
      }
    }

    if (src.startsWith('<![CDATA[', lt)) {
      const close = src.indexOf(']]>', lt + 9);
      if (close === -1) {
        errors.push('unterminated_cdata');
        break;
      }
      const cdataBody = src.slice(lt + 9, close);
      if (stack.length === 0) errors.push('cdata_outside_root');
      else stack[stack.length - 1].text += cdataBody;
      pos = close + 3;
      continue;
    }

    if (src.startsWith('<!--', lt)) {
      const close = src.indexOf('-->', lt + 4);
      if (close === -1) {
        errors.push('unterminated_comment');
        break;
      }
      pos = close + 3;
      continue;
    }

    const gt = src.indexOf('>', lt + 1);
    if (gt === -1) {
      errors.push('unterminated_tag');
      break;
    }

    const inner = src.slice(lt + 1, gt);
    pos = gt + 1;

    if (inner.startsWith('/')) {
      const closeName = inner.slice(1).trim();
      const top = stack.pop();
      if (!top || top.tag !== closeName) {
        errors.push(`tag_mismatch:${top ? top.tag : 'EMPTY'}!=${closeName}`);
      }
      continue;
    }

    const isSelfClose = inner.endsWith('/');
    const body = isSelfClose ? inner.slice(0, -1).trim() : inner.trim();
    const wsIdx = body.search(/\s/);
    const tag = wsIdx === -1 ? body : body.slice(0, wsIdx);
    const attrSrc = wsIdx === -1 ? '' : body.slice(wsIdx + 1);

    const attrs = {};
    let aPos = 0;
    while (aPos < attrSrc.length) {
      while (aPos < attrSrc.length && /\s/.test(attrSrc[aPos])) aPos++;
      if (aPos >= attrSrc.length) break;
      const eq = attrSrc.indexOf('=', aPos);
      if (eq === -1) {
        errors.push(`malformed_attr:${tag}`);
        break;
      }
      const aName = attrSrc.slice(aPos, eq).trim();
      aPos = eq + 1;
      while (aPos < attrSrc.length && /\s/.test(attrSrc[aPos])) aPos++;
      const quote = attrSrc[aPos];
      if (quote !== '"' && quote !== "'") {
        errors.push(`unquoted_attr:${aName}`);
        break;
      }
      const qEnd = attrSrc.indexOf(quote, aPos + 1);
      if (qEnd === -1) {
        errors.push(`unterminated_attr:${aName}`);
        break;
      }
      if (Object.prototype.hasOwnProperty.call(attrs, aName)) {
        errors.push(`duplicate_attr:${aName}`);
      }
      attrs[aName] = unescapeXmlEntities(attrSrc.slice(aPos + 1, qEnd));
      aPos = qEnd + 1;
    }

    if (stack.length === 0) {
      if (rootTag !== null) errors.push('multiple_roots');
      rootTag = tag;
      rootVersion = attrs.version || null;
    }

    const node = {
      tag,
      attrs,
      parent: stack.length > 0 ? stack[stack.length - 1] : null,
      children: [],
      text: '',
    };
    if (node.parent) node.parent.children.push(node);

    if (tag === 'Item') {
      const ref = attrs.referent || '';
      if (!ref) errors.push('empty_referent');
      else if (itemsByRef.has(ref)) errors.push(`duplicate_referent:${ref}`);
      else itemsByRef.set(ref, node);
      items.push(node);
    }

    if (!isSelfClose) stack.push(node);
  }

  if (stack.length > 0) errors.push(`unclosed_tags:${stack.map((n) => n.tag).join(',')}`);
  if (rootTag !== 'roblox') errors.push(`invalid_root:${String(rootTag)}`);
  if (rootVersion !== '4') errors.push(`invalid_version:${String(rootVersion)}`);

  const getProps = (item) => {
    const pNode = item.children.find((c) => c.tag === 'Properties');
    const out = {};
    if (!pNode) return out;
    for (const c of pNode.children) {
      if (c.attrs && c.attrs.name) {
        out[c.attrs.name] = { tag: c.tag, text: c.text, node: c };
      }
    }
    return out;
  };

  const refTargets = [];
  const danglingRefs = [];
  const parsedItems = items.map((it) => {
    const props = getProps(it);
    const ref = it.attrs.referent || '';
    const cls = it.attrs.class || '';
    const name = props.Name ? props.Name.text : '';
    const itemRefs = {};
    for (const [k, v] of Object.entries(props)) {
      if (v.tag === 'Ref') {
        const target = v.text.trim();
        itemRefs[k] = target;
        refTargets.push({ from: ref, prop: k, target });
        if (target && target !== 'null' && !itemsByRef.has(target)) {
          danglingRefs.push(`${cls}:${name}.${k}->${target}`);
        }
      }
    }
    return {
      ref,
      className: cls,
      name,
      parentRef: it.parent && it.parent.tag === 'Item' ? it.parent.attrs.referent : null,
      props,
      refs: itemRefs,
    };
  });

  if (danglingRefs.length > 0) {
    errors.push(`dangling_refs:${danglingRefs.join(',')}`);
  }

  const topItems = parsedItems.filter((it) => it.parentRef === null);
  if (topItems.length !== 1 || topItems[0].className !== 'Model') {
    errors.push(`expected_single_top_model:${topItems.map((i) => i.className).join(',')}`);
  }

  return {
    ok: errors.length === 0,
    rootTag,
    rootVersion,
    items: parsedItems,
    itemsByRef: new Map(parsedItems.map((i) => [i.ref, i])),
    topModel: topItems[0] || null,
    refCount: refTargets.length,
    danglingRefs,
    errors,
  };
}

function stripLuauCommentsAndStringsIndep(source) {
  const src = String(source ?? '');
  const out = [];
  const len = src.length;
  let i = 0;

  const matchLongOpen = (idx) => {
    if (src[idx] !== '[') return -1;
    let j = idx + 1;
    while (j < len && src[j] === '=') j++;
    return j < len && src[j] === '[' ? j - idx - 1 : -1;
  };

  while (i < len) {
    const ch = src[i];
    if (ch === '-' && src[i + 1] === '-') {
      const lvl = matchLongOpen(i + 2);
      if (lvl >= 0) {
        const close = ']' + '='.repeat(lvl) + ']';
        const end = src.indexOf(close, i + 4 + lvl);
        if (end === -1) return { ok: false, error: 'unterminated_long_comment', cleaned: '' };
        for (let k = i; k < end + close.length; k++) out.push(src[k] === '\n' ? '\n' : ' ');
        i = end + close.length;
        continue;
      }
      while (i < len && src[i] !== '\n') {
        out.push(' ');
        i++;
      }
      continue;
    }

    const lvl = matchLongOpen(i);
    if (lvl >= 0) {
      const close = ']' + '='.repeat(lvl) + ']';
      const end = src.indexOf(close, i + 2 + lvl);
      if (end === -1) return { ok: false, error: 'unterminated_long_string', cleaned: '' };
      for (let k = i; k < end + close.length; k++) out.push(src[k] === '\n' ? '\n' : ' ');
      i = end + close.length;
      continue;
    }

    if (ch === '"' || ch === "'") {
      const q = ch;
      out.push(' ');
      i++;
      let closed = false;
      while (i < len) {
        if (src[i] === '\\' && i + 1 < len) {
          out.push(' ', src[i + 1] === '\n' ? '\n' : ' ');
          i += 2;
          continue;
        }
        if (src[i] === q) {
          out.push(' ');
          i++;
          closed = true;
          break;
        }
        if (src[i] === '\n') break;
        out.push(' ');
        i++;
      }
      if (!closed) return { ok: false, error: 'unterminated_string', cleaned: '' };
      continue;
    }

    out.push(ch);
    i++;
  }

  return { ok: true, error: null, cleaned: out.join('') };
}

function scanNpcLuauIndep(source, { checkPlaceholders = true } = {}) {
  const raw = String(source ?? '');
  const failures = [];
  if (!raw.startsWith('--!strict')) {
    failures.push('missing_strict_header');
  }
  if (checkPlaceholders && /\b(TODO|FIXME|STUB|sorry)\b/i.test(raw)) {
    failures.push('placeholder_marker_present');
  }

  const stripped = stripLuauCommentsAndStringsIndep(raw);
  if (!stripped.ok) {
    failures.push(stripped.error);
    return { ok: false, failures };
  }
  const code = stripped.cleaned;

  if (/\b(?:wait|spawn|delay)\s*\(/.test(code)) {
    const deprecatedMatches = code.match(/(^|[^.\w:])(wait|spawn|delay)\s*\(/g) || [];
    if (deprecatedMatches.length > 0) {
      failures.push(`deprecated_global:${deprecatedMatches[0].trim()}`);
    }
  }

  const nonLuauMathMatch = code.match(/\bmath\.(hypot|trunc|cbrt|expm1|log1p|imul|clz32)\b/);
  if (nonLuauMathMatch) {
    failures.push(`non_luau_math_api:${nonLuauMathMatch[0]}`);
  }

  const lines = code.split(/\r?\n/);
  let prevSignificant = '';
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('(') && prevSignificant && !/(?:return|then|do|else|elseif|repeat|[=+\-*/%,;({[]|and|or|not|::)$/.test(prevSignificant)) {
      failures.push(`ambiguous_paren_line:${i + 1}`);
    }
    prevSignificant = trimmed;
  }

  let depth = 0;
  let repeatDepth = 0;
  const tokRe = /\b(function|if|elseif|for|while|do|repeat|until|end)\b/g;
  const tokens = [];
  let m;
  while ((m = tokRe.exec(code)) !== null) {
    const prevCh = m.index > 0 ? code[m.index - 1] : '';
    if (prevCh === '.' || prevCh === ':') continue;
    tokens.push({ word: m[1], idx: m.index });
  }

  const isExprIf = (tokIdx) => {
    const lineStart = code.lastIndexOf('\n', tokens[tokIdx].idx - 1) + 1;
    const beforeOnLine = code.slice(lineStart, tokens[tokIdx].idx).trimEnd();
    if (!beforeOnLine) return false;
    const lastCh = beforeOnLine[beforeOnLine.length - 1];
    return lastCh === '=' || lastCh === '(' || lastCh === ',' || lastCh === '{' || /\b(?:return|then|else|elseif|and|or|not)$/.test(beforeOnLine);
  };

  const pendingLoopDo = [];
  const blockStack = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i].word;
    if (t === 'function') {
      depth++;
      blockStack.push('function');
    } else if (t === 'if') {
      if (!isExprIf(i)) {
        depth++;
        blockStack.push('if');
      }
    } else if (t === 'elseif') {
      // Continues enclosing if block; does not add nesting.
    } else if (t === 'for' || t === 'while') {
      pendingLoopDo.push(true);
    } else if (t === 'do') {
      if (pendingLoopDo.length > 0) {
        pendingLoopDo.pop();
      }
      depth++;
      blockStack.push('do');
    } else if (t === 'repeat') {
      repeatDepth++;
    } else if (t === 'until') {
      repeatDepth--;
      if (repeatDepth < 0) failures.push('unmatched_until');
    } else if (t === 'end') {
      depth--;
      blockStack.pop();
      if (depth < 0) failures.push('unmatched_end');
    }
  }
  if (depth !== 0) failures.push(`unbalanced_blocks:${depth}`);
  if (repeatDepth !== 0) failures.push(`unbalanced_repeat:${repeatDepth}`);

  return { ok: failures.length === 0, failures };
}

function checkVerticalIntervalOverlap(intervals, tol) {
  let maxOverlap = 0;
  const sorted = intervals.slice().sort((a, b) => a.minY - b.minY);
  for (let i = 0; i < sorted.length - 1; i++) {
    const cur = sorted[i];
    const nxt = sorted[i + 1];
    const overlap = cur.maxY - nxt.minY;
    if (overlap > maxOverlap) maxOverlap = overlap;
  }
  return { maxOverlap, ok: maxOverlap <= tol };
}

function independentCheckNpcBundle(bundle, opts = {}) {
  const failures = [];
  const orthoTol = opts.orthoTolerance ?? 1e-9;
  const seamTol = opts.seamTolerance ?? 1e-9;
  const groundTol = opts.groundTolerance ?? 1e-6;
  const minAccessories = opts.minAccessories ?? 20;

  if (!bundle || !bundle.npcSpec || typeof bundle.npcSpec !== 'object') {
    return { ok: false, checker: 'independent_npc_v1', metrics: {}, failures: ['missing_npcSpec'] };
  }

  const spec = bundle.npcSpec;
  const parts = Array.isArray(spec.parts) ? spec.parts : [];
  const joints = Array.isArray(spec.joints) ? spec.joints : [];
  const accessories = Array.isArray(spec.accessories) ? spec.accessories : [];
  const groundY = isVec3(spec.origin) ? spec.origin[1] : NaN;

  // 1. Canonical R15 parts & joints + acyclic tree
  const partNames = parts.map((p) => p && p.name);
  const partSet = new Set(partNames);
  if (parts.length !== CANONICAL_R15_PARTS.length) {
    failures.push(`r15_part_count:${parts.length}`);
  }
  for (const name of CANONICAL_R15_PARTS) {
    if (!partSet.has(name)) failures.push(`missing_r15_part:${name}`);
  }
  if (joints.length !== CANONICAL_R15_JOINTS.length) {
    failures.push(`r15_joint_count:${joints.length}`);
  }
  const jointByName = new Map(joints.map((j) => [j.name, j]));
  for (const [jName, p0, p1] of CANONICAL_R15_JOINTS) {
    const j = jointByName.get(jName);
    if (!j || j.part0 !== p0 || j.part1 !== p1) {
      failures.push(`bad_r15_joint:${jName}`);
    }
  }
  const tree = peelDirectedTreeIndep(
    partNames,
    joints.map((j) => ({ from: j.part0, to: j.part1 })),
    'HumanoidRootPart'
  );
  if (!tree.ok) failures.push(...tree.failures.map((f) => `tree:${f}`));

  // 2. SO(3) orthogonality & Motor6D closure / FK parity
  let maxOrthoErr = 0;
  let maxSeamPosErr = 0;
  let maxSeamRotErr = 0;
  let maxFkErr = 0;
  const partByName = new Map();
  const partMats = new Map();

  for (const p of parts) {
    partByName.set(p.name, p);
    const m = cf12ToMat4(p.worldCFrame && p.worldCFrame.cframe12);
    if (!m) {
      failures.push(`invalid_part_cf:${p.name}`);
      continue;
    }
    const oe = mat4OrthoError(m);
    if (oe > maxOrthoErr) maxOrthoErr = oe;
    partMats.set(p.name, m);
  }

  const jointByChild = new Map();
  for (const j of joints) {
    jointByChild.set(j.part1, j);
    const p0m = partMats.get(j.part0);
    const p1m = partMats.get(j.part1);
    const c0m = cf12ToMat4(j.c0 && j.c0.cframe12);
    const c1m = cf12ToMat4(j.c1 && j.c1.cframe12);
    if (!p0m || !p1m || !c0m || !c1m) {
      failures.push(`invalid_joint_cf:${j.name}`);
      continue;
    }
    maxOrthoErr = Math.max(maxOrthoErr, mat4OrthoError(c0m), mat4OrthoError(c1m));
    const lhs = mat4Mul(p0m, c0m);
    const rhs = mat4Mul(p1m, c1m);
    const res = mat4Residual(lhs, rhs);
    if (res.posErr > maxSeamPosErr) maxSeamPosErr = res.posErr;
    if (res.rotErr > maxSeamRotErr) maxSeamRotErr = res.rotErr;
  }

  if (tree.ok && partMats.has('HumanoidRootPart')) {
    const fk = new Map();
    fk.set('HumanoidRootPart', partMats.get('HumanoidRootPart'));
    for (const pName of tree.order) {
      if (pName === 'HumanoidRootPart') continue;
      const j = jointByChild.get(pName);
      const pm = fk.get(j.part0);
      const c0m = cf12ToMat4(j.c0.cframe12);
      const c1m = cf12ToMat4(j.c1.cframe12);
      const recomputed = mat4Mul(mat4Mul(pm, c0m), mat4RigidInv(c1m));
      fk.set(pName, recomputed);
      const err = mat4Residual(recomputed, partMats.get(pName));
      maxFkErr = Math.max(maxFkErr, err.posErr, err.rotErr);
    }
  }
  if (maxOrthoErr > orthoTol) failures.push(`so3_ortho:${maxOrthoErr}`);
  if (maxSeamPosErr > seamTol || maxSeamRotErr > seamTol) {
    failures.push(`seam_closure:pos=${maxSeamPosErr},rot=${maxSeamRotErr}`);
  }
  if (maxFkErr > seamTol) failures.push(`fk_drift:${maxFkErr}`);

  // 3. Exact Ground, HipHeight, and Non-Overlap Theorem
  let minFootBottomY = Infinity;
  let hipHeightErr = Infinity;
  let maxLegOverlap = 0;
  let minBootSoleBottomY = Infinity;

  const hrp = partByName.get('HumanoidRootPart');
  const hrpMat = partMats.get('HumanoidRootPart');
  const leftFoot = partByName.get('LeftFoot');
  const rightFoot = partByName.get('RightFoot');
  if (isNum(groundY) && hrp && hrpMat && leftFoot && rightFoot) {
    const lfMat = partMats.get('LeftFoot');
    const rfMat = partMats.get('RightFoot');
    const lfBot = lfMat[7] - orientedHalfHeightIndep(leftFoot.size, lfMat, 'Block');
    const rfBot = rfMat[7] - orientedHalfHeightIndep(rightFoot.size, rfMat, 'Block');
    minFootBottomY = Math.min(lfBot, rfBot);
    if (Math.abs(minFootBottomY - groundY) > groundTol) {
      failures.push(`foot_ground_error:${minFootBottomY - groundY}`);
    }
    const expectedHip = hrpMat[7] - groundY - hrp.size[1] * 0.5;
    hipHeightErr = Math.abs((isNum(spec.hipHeight) ? spec.hipHeight : NaN) - expectedHip);
    if (!isNum(hipHeightErr) || hipHeightErr > groundTol) {
      failures.push(`hip_height_error:${hipHeightErr}`);
    }
  } else {
    failures.push('missing_grounding_parts');
  }

  for (const side of ['Left', 'Right']) {
    const legNames = [`${side}UpperLeg`, `${side}LowerLeg`, `${side}Foot`];
    const intervals = [];
    for (const ln of legNames) {
      const p = partByName.get(ln);
      const m = partMats.get(ln);
      if (p && m) {
        const hh = orientedHalfHeightIndep(p.size, m, 'Block');
        intervals.push({ name: ln, minY: m[7] - hh, maxY: m[7] + hh });
      }
    }
    if (intervals.length === 3) {
      const ov = checkVerticalIntervalOverlap(intervals, groundTol);
      if (ov.maxOverlap > maxLegOverlap) maxLegOverlap = ov.maxOverlap;
      if (!ov.ok) failures.push(`leg_overlap_${side}:${ov.maxOverlap}`);
    }
  }

  // 4. Accessory physics & material safety
  const accNames = new Set();
  const accByName = new Map();
  const accMats = new Map();
  if (accessories.length < minAccessories) {
    failures.push(`accessory_count_low:${accessories.length}`);
  }
  for (const acc of accessories) {
    if (!acc || !acc.name || accNames.has(acc.name)) {
      failures.push(`duplicate_or_missing_acc:${acc && acc.name}`);
      continue;
    }
    accNames.add(acc.name);
    accByName.set(acc.name, acc);
    if (!partSet.has(acc.parentPart)) {
      failures.push(`acc_bad_parent:${acc.name}->${acc.parentPart}`);
    }
    if (acc.className !== undefined && acc.className !== 'Part' && acc.className !== 'WedgePart') {
      failures.push(`acc_bad_class:${acc.name}:${acc.className}`);
    }
    if (acc.massless !== true) failures.push(`acc_not_massless:${acc.name}`);
    if (acc.canCollide !== false) failures.push(`acc_collidable:${acc.name}`);
    if (acc.anchored !== false) failures.push(`acc_anchored:${acc.name}`);
    if (!isVec3(acc.size) || acc.size.some((s) => s <= 0)) {
      failures.push(`acc_bad_size:${acc.name}`);
    }
    if (!Array.isArray(acc.color) || acc.color.length !== 3 || acc.color.some((c) => !isNum(c) || c < 0 || c > 255)) {
      failures.push(`acc_bad_color:${acc.name}`);
    }
    if (!VALID_ROBLOX_MATERIALS_INDEP.has(acc.material)) {
      failures.push(`acc_bad_material:${acc.name}:${acc.material}`);
    }
    const am = cf12ToMat4(acc.worldCFrame && acc.worldCFrame.cframe12);
    if (!am) {
      failures.push(`acc_bad_cf:${acc.name}`);
    } else {
      accMats.set(acc.name, am);
      const oe = mat4OrthoError(am);
      if (oe > maxOrthoErr) maxOrthoErr = oe;
      if (oe > orthoTol) failures.push(`acc_so3:${acc.name}:${oe}`);
      if (acc.name.startsWith('BootSole')) {
        const bot = am[7] - orientedHalfHeightIndep(acc.size, am, acc.shape || 'Block');
        if (bot < minBootSoleBottomY) minBootSoleBottomY = bot;
        if (isNum(groundY) && bot < groundY - groundTol) {
          failures.push(`boot_sole_below_ground:${acc.name}:${bot - groundY}`);
        }
      }
    }
  }

  // 4b. Sword sub-assembly length, floor clearance, and OBB SAT non-intersection check
  const scale = isNum(spec.scale) && spec.scale > 0 ? spec.scale : 1;
  const minSwordLength = (opts.minSwordLengthAtScale1 ?? 4.0) * scale;
  const minSwordClearanceReq = (opts.minSwordFloorClearanceAtScale1 ?? 0.15) * scale;
  const requiredSwordParts = [
    'SwordPommel',
    'SwordGripWrap',
    'SwordGuardCenter',
    'SwordBladeCore',
    'SwordBladeTip',
    'SwordBladeFuller',
  ];
  const swordParts = accessories.filter((a) => a && typeof a.name === 'string' && a.name.startsWith('Sword'));
  const swordPartCount = swordParts.length;
  for (const reqName of requiredSwordParts) {
    const sp = accByName.get(reqName);
    if (!sp) {
      failures.push(`sword_missing_part:${reqName}`);
    } else if (sp.parentPart !== 'RightHand') {
      failures.push(`sword_bad_parent:${reqName}->${sp.parentPart}`);
    }
  }
  let swordLength = 0;
  let minSwordClearanceY = Infinity;
  let swordSelfCollisionCount = 0;
  const pommelMat = accMats.get('SwordPommel');
  const tipMat = accMats.get('SwordBladeTip');
  if (pommelMat && tipMat) {
    swordLength = Math.hypot(tipMat[3] - pommelMat[3], tipMat[7] - pommelMat[7], tipMat[11] - pommelMat[11]);
    if (swordLength < minSwordLength) {
      failures.push(`sword_too_short:${swordLength}<${minSwordLength}`);
    }
  }
  for (const sp of swordParts) {
    const sm = accMats.get(sp.name);
    if (!sm || !isVec3(sp.size)) continue;
    const bot = sm[7] - orientedHalfHeightIndep(sp.size, sm, sp.className === 'WedgePart' ? 'Block' : (sp.shape || 'Block'));
    const clearance = isNum(groundY) ? (bot - groundY) : NaN;
    if (isNum(clearance) && clearance < minSwordClearanceY) {
      minSwordClearanceY = clearance;
    }
    if (isNum(clearance) && clearance < minSwordClearanceReq - groundTol) {
      failures.push(`sword_floor_clearance:${sp.name}:${clearance}<${minSwordClearanceReq}`);
    }
  }
  for (const bladeName of ['SwordBladeCore', 'SwordBladeTip']) {
    const bm = accMats.get(bladeName);
    const bp = accByName.get(bladeName);
    if (!bm || !bp) continue;
    const bladeBox = obbFromMat4AndSize(bm, bp.size);
    for (const bodyName of ['UpperTorso', 'Head']) {
      const ym = partMats.get(bodyName);
      const yp = partByName.get(bodyName);
      if (!ym || !yp) continue;
      if (obbOverlapIndep(bladeBox, obbFromMat4AndSize(ym, yp.size))) {
        swordSelfCollisionCount++;
        failures.push(`sword_self_collision:${bladeName}<->${bodyName}`);
      }
    }
  }

  // 5. Luau brain & builder safety
  const brainCheck = scanNpcLuauIndep(bundle.brainLuau, { checkPlaceholders: true });
  const builderCheck = scanNpcLuauIndep(bundle.builderLuau, { checkPlaceholders: true });
  if (!brainCheck.ok) failures.push(...brainCheck.failures.map((f) => `brain_luau:${f}`));
  if (!builderCheck.ok) failures.push(...builderCheck.failures.map((f) => `builder_luau:${f}`));
  const requiredStates = opts.requiredStates || ['Idle', 'Patrol', 'Greet', 'Celebrate'];
  for (const st of requiredStates) {
    if (!String(bundle.brainLuau || '').includes(`"${st}"`)) {
      failures.push(`brain_missing_state:${st}`);
    }
  }

  // 6. Strict .rbxmx XML & Ref integrity
  const xmlParsed = parseRbxmxStrictIndep(bundle.rbxmxXml);
  let brainXmlHashMatch = false;
  let rbxmxMotorCount = 0;
  let rbxmxWeldCount = 0;
  let rbxmxPartCount = 0;
  let rbxmxAccessoryCount = 0;
  let rbxmxTrailCount = 0;
  if (!xmlParsed.ok) {
    failures.push(...xmlParsed.errors.map((e) => `rbxmx:${e}`));
  } else {
    const primaryRef = xmlParsed.topModel && xmlParsed.topModel.refs.PrimaryPart;
    const primaryItem = primaryRef ? xmlParsed.itemsByRef.get(primaryRef) : null;
    if (!primaryItem || primaryItem.name !== 'HumanoidRootPart') {
      failures.push('rbxmx_bad_primary_part_ref');
    }
    if (!xmlParsed.topModel || !xmlParsed.topModel.props.ModelStreamingMode) {
      failures.push('rbxmx_missing_streaming_mode');
    }

    const bodyPartItems = xmlParsed.items.filter((i) => i.className === 'Part' && i.parentRef === xmlParsed.topModel.ref);
    rbxmxPartCount = bodyPartItems.length;
    if (bodyPartItems.length !== CANONICAL_R15_PARTS.length) {
      failures.push(`rbxmx_r15_part_count:${bodyPartItems.length}`);
    }

    const accFolder = xmlParsed.items.find((i) => i.className === 'Folder' && i.name === 'Accessories' && i.parentRef === xmlParsed.topModel.ref);
    if (!accFolder) {
      failures.push('rbxmx_missing_accessories_folder');
    } else {
      const accXmlItems = xmlParsed.items.filter((i) => i.parentRef === accFolder.ref && (i.className === 'Part' || i.className === 'WedgePart'));
      rbxmxAccessoryCount = accXmlItems.length;
      if (accXmlItems.length !== accessories.length) {
        failures.push(`rbxmx_accessory_count:${accXmlItems.length}!=${accessories.length}`);
      }
    }

    const trailItems = xmlParsed.items.filter((i) => i.className === 'Trail' && i.name === 'BladeSlashTrail');
    rbxmxTrailCount = trailItems.length;
    if (trailItems.length !== 1) {
      failures.push(`rbxmx_trail_count:${trailItems.length}`);
    } else {
      const tr = trailItems[0];
      const a0 = tr.refs.Attachment0 ? xmlParsed.itemsByRef.get(tr.refs.Attachment0) : null;
      const a1 = tr.refs.Attachment1 ? xmlParsed.itemsByRef.get(tr.refs.Attachment1) : null;
      if (!a0 || a0.className !== 'Attachment' || a0.name !== 'SwordTrailBase') {
        failures.push('rbxmx_trail_bad_att0');
      }
      if (!a1 || a1.className !== 'Attachment' || a1.name !== 'SwordTrailTip') {
        failures.push('rbxmx_trail_bad_att1');
      }
    }

    const motorItems = xmlParsed.items.filter((i) => i.className === 'Motor6D');
    rbxmxMotorCount = motorItems.length;
    if (motorItems.length !== CANONICAL_R15_JOINTS.length) {
      failures.push(`rbxmx_motor_count:${motorItems.length}`);
    }
    for (const m of motorItems) {
      if (!m.refs.Part0 || !m.refs.Part1 || !xmlParsed.itemsByRef.has(m.refs.Part0) || !xmlParsed.itemsByRef.has(m.refs.Part1)) {
        failures.push(`rbxmx_motor_bad_ref:${m.name}`);
      }
    }

    const weldItems = xmlParsed.items.filter((i) => i.className === 'WeldConstraint');
    rbxmxWeldCount = weldItems.length;
    if (weldItems.length !== accessories.length) {
      failures.push(`rbxmx_weld_count:${weldItems.length}!=${accessories.length}`);
    }
    for (const w of weldItems) {
      if (!w.refs.Part0 || !w.refs.Part1 || !xmlParsed.itemsByRef.has(w.refs.Part0) || !xmlParsed.itemsByRef.has(w.refs.Part1)) {
        failures.push(`rbxmx_weld_bad_ref:${w.name}`);
      }
    }

    const hum = xmlParsed.items.find((i) => i.className === 'Humanoid');
    if (!hum || !hum.props.HipHeight) {
      failures.push('rbxmx_missing_humanoid');
    } else {
      const xmlHip = Number(hum.props.HipHeight.text);
      if (!isNum(xmlHip) || Math.abs(xmlHip - spec.hipHeight) > groundTol) {
        failures.push(`rbxmx_hip_mismatch:${xmlHip}!=${spec.hipHeight}`);
      }
    }

    if (!xmlParsed.items.some((i) => i.className === 'ProximityPrompt')) failures.push('rbxmx_missing_prompt');
    if (!xmlParsed.items.some((i) => i.className === 'BillboardGui')) failures.push('rbxmx_missing_billboard');
    if (!xmlParsed.items.some((i) => i.className === 'Highlight')) failures.push('rbxmx_missing_highlight');

    const brainScript = xmlParsed.items.find((i) => i.className === 'Script' && i.name === 'NPCBrain');
    if (!brainScript || !brainScript.props.Source) {
      failures.push('rbxmx_missing_brain_script');
    } else {
      const expectedHash = sha256HexNpcIndep(bundle.brainLuau);
      const actualHash = sha256HexNpcIndep(brainScript.props.Source.text);
      brainXmlHashMatch = expectedHash === actualHash;
      if (!brainXmlHashMatch) failures.push('rbxmx_brain_sha256_mismatch');
    }
  }

  return {
    ok: failures.length === 0,
    checker: 'independent_npc_v1',
    metrics: {
      r15PartCount: parts.length,
      motor6dCount: joints.length,
      accessoryCount: accessories.length,
      maxOrthoErr,
      maxSeamPosErr,
      maxSeamRotErr,
      maxFkErr,
      minFootBottomY,
      minBootSoleBottomY: Number.isFinite(minBootSoleBottomY) ? minBootSoleBottomY : null,
      hipHeightErr,
      maxLegOverlap,
      rbxmxPartCount,
      rbxmxAccessoryCount,
      rbxmxMotorCount,
      rbxmxWeldCount,
      rbxmxTrailCount,
      rbxmxRefCount: xmlParsed.refCount,
      swordPartCount,
      swordLength,
      minSwordClearanceY: Number.isFinite(minSwordClearanceY) ? minSwordClearanceY : null,
      swordSelfCollisionCount,
      brainXmlHashMatch,
    },
    failures,
  };
}

module.exports = {
  CANONICAL_R15_PARTS,
  CANONICAL_R15_JOINTS,
  sha256HexNpcIndep,
  cf12ToMat4,
  mat4Mul,
  mat4OrthoError,
  mat4Residual,
  obbFromMat4AndSize,
  obbOverlapIndep,
  peelDirectedTreeIndep,
  parseRbxmxStrictIndep,
  scanNpcLuauIndep,
  independentCheckNpcBundle,
};
