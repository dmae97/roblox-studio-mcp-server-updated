'use strict';

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function rotr32(x, n) {
  return ((x >>> n) | (x << (32 - n))) >>> 0;
}

function utf8BytesIndep(str) {
  const s = String(str);
  const out = [];
  for (let i = 0; i < s.length; i++) {
    let code = s.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < s.length) {
      const low = s.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        code = ((code - 0xd800) << 10) + (low - 0xdc00) + 0x10000;
        i++;
      }
    }
    if (code < 0x80) {
      out.push(code);
    } else if (code < 0x800) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      out.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }
  return out;
}

function sha256HexIndep(input) {
  const bytes = utf8BytesIndep(input);
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while ((bytes.length % 64) !== 56) bytes.push(0);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  bytes.push(
    (highBits >>> 24) & 0xff, (highBits >>> 16) & 0xff, (highBits >>> 8) & 0xff, highBits & 0xff,
    (lowBits >>> 24) & 0xff, (lowBits >>> 16) & 0xff, (lowBits >>> 8) & 0xff, lowBits & 0xff
  );

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < bytes.length; offset += 64) {
    for (let t = 0; t < 16; t++) {
      const idx = offset + t * 4;
      w[t] = (
        ((bytes[idx] << 24) >>> 0) |
        (bytes[idx + 1] << 16) |
        (bytes[idx + 2] << 8) |
        bytes[idx + 3]
      ) >>> 0;
    }
    for (let t = 16; t < 64; t++) {
      const s0 = (rotr32(w[t - 15], 7) ^ rotr32(w[t - 15], 18) ^ (w[t - 15] >>> 3)) >>> 0;
      const s1 = (rotr32(w[t - 2], 17) ^ rotr32(w[t - 2], 19) ^ (w[t - 2] >>> 10)) >>> 0;
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let t = 0; t < 64; t++) {
      const S1 = (rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25)) >>> 0;
      const ch = ((e & f) ^ ((~e) & g)) >>> 0;
      const temp1 = (h + S1 + ch + SHA256_K[t] + w[t]) >>> 0;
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

function decodeXmlEntitiesIndep(raw) {
  return String(raw || '').replace(/&(#x[0-9a-fA-F]+|#[0-9]+|lt|gt|amp|quot|apos);/g, (m, ent) => {
    if (ent === 'lt') return '<';
    if (ent === 'gt') return '>';
    if (ent === 'amp') return '&';
    if (ent === 'quot') return '"';
    if (ent === 'apos') return "'";
    if (ent.startsWith('#x')) {
      const cp = parseInt(ent.slice(2), 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
    }
    if (ent.startsWith('#')) {
      const cp = parseInt(ent.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
    }
    return m;
  });
}

function parseAttributesIndep(attrText) {
  const attrs = {};
  let i = 0;
  const s = attrText;
  while (i < s.length) {
    while (i < s.length && /\s/.test(s[i])) i++;
    if (i >= s.length) break;
    const nameStart = i;
    while (i < s.length && /[A-Za-z0-9_:\-.]/.test(s[i])) i++;
    if (i === nameStart) {
      return { ok: false, error: `bad_attribute_name_at:${s.slice(i, i + 16)}` };
    }
    const name = s.slice(nameStart, i);
    while (i < s.length && /\s/.test(s[i])) i++;
    if (s[i] !== '=') return { ok: false, error: `missing_equals_for_attr:${name}` };
    i++;
    while (i < s.length && /\s/.test(s[i])) i++;
    const quote = s[i];
    if (quote !== '"' && quote !== "'") return { ok: false, error: `unquoted_attr:${name}` };
    i++;
    const valStart = i;
    const closeIdx = s.indexOf(quote, valStart);
    if (closeIdx === -1) return { ok: false, error: `unclosed_attr_quote:${name}` };
    if (Object.prototype.hasOwnProperty.call(attrs, name)) {
      return { ok: false, error: `duplicate_attr:${name}` };
    }
    attrs[name] = decodeXmlEntitiesIndep(s.slice(valStart, closeIdx));
    i = closeIdx + 1;
  }
  return { ok: true, attrs };
}

function parseRbxlxStrictIndep(xmlText) {
  const src = String(xmlText || '');
  const trimmed = src.trimStart();
  const errors = [];
  if (!trimmed.startsWith('<roblox')) {
    return {
      ok: false,
      root: null,
      itemCount: 0,
      referents: [],
      duplicateReferents: [],
      missingReferentCount: 0,
      errors: ['missing_roblox_root_header'],
    };
  }

  const stack = [];
  let root = null;
  let i = 0;
  const len = src.length;
  let itemCount = 0;
  const seenReferents = new Set();
  const referents = [];
  const duplicateReferents = [];
  let missingReferentCount = 0;

  while (i < len) {
    const lt = src.indexOf('<', i);
    if (lt === -1) {
      const tail = src.slice(i);
      if (tail.includes(']]>')) errors.push('raw_cdata_end_outside_cdata');
      if (stack.length > 0) {
        stack[stack.length - 1].text += decodeXmlEntitiesIndep(tail);
      } else if (tail.trim().length > 0) {
        errors.push('trailing_text_outside_root');
      }
      break;
    }

    if (lt > i) {
      const textChunk = src.slice(i, lt);
      if (textChunk.includes(']]>')) errors.push('raw_cdata_end_outside_cdata');
      if (stack.length > 0) {
        stack[stack.length - 1].text += decodeXmlEntitiesIndep(textChunk);
      } else if (textChunk.trim().length > 0) {
        errors.push('text_outside_root');
      }
    }

    if (src.startsWith('<![CDATA[', lt)) {
      const endIdx = src.indexOf(']]>', lt + 9);
      if (endIdx === -1) {
        errors.push('unclosed_cdata');
        break;
      }
      if (stack.length === 0) {
        errors.push('cdata_outside_root');
      } else {
        stack[stack.length - 1].text += src.slice(lt + 9, endIdx);
      }
      i = endIdx + 3;
      continue;
    }

    if (src.startsWith('<!--', lt)) {
      const endIdx = src.indexOf('-->', lt + 4);
      if (endIdx === -1) {
        errors.push('unclosed_comment');
        break;
      }
      i = endIdx + 3;
      continue;
    }

    if (src.startsWith('</', lt)) {
      const gt = src.indexOf('>', lt + 2);
      if (gt === -1) {
        errors.push('unclosed_end_tag');
        break;
      }
      const closeTag = src.slice(lt + 2, gt).trim();
      if (stack.length === 0) {
        errors.push(`unexpected_closing_tag:${closeTag}`);
      } else {
        const top = stack.pop();
        if (top.tag !== closeTag) {
          errors.push(`mismatched_closing_tag:${top.tag}!=${closeTag}`);
        }
      }
      i = gt + 1;
      continue;
    }

    // Open or self-closing tag: scan until '>' respecting quoted attribute values
    let quote = null;
    let gt = -1;
    for (let k = lt + 1; k < len; k++) {
      const ch = src[k];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        gt = k;
        break;
      }
    }
    if (gt === -1) {
      errors.push('unclosed_start_tag');
      break;
    }

    let inner = src.slice(lt + 1, gt).trim();
    const selfClosing = inner.endsWith('/');
    if (selfClosing) inner = inner.slice(0, -1).trim();

    const sp = inner.search(/\s/);
    const tag = sp === -1 ? inner : inner.slice(0, sp);
    const attrPart = sp === -1 ? '' : inner.slice(sp + 1);
    if (!/^[A-Za-z_][A-Za-z0-9_:\-.]*$/.test(tag)) {
      errors.push(`invalid_tag_name:${tag}`);
      break;
    }

    const parsedAttrs = parseAttributesIndep(attrPart);
    if (!parsedAttrs.ok) {
      errors.push(parsedAttrs.error);
      break;
    }

    const node = { tag, attrs: parsedAttrs.attrs, children: [], text: '' };
    if (tag === 'Item') {
      itemCount++;
      const ref = node.attrs.referent;
      if (!ref || !ref.trim()) {
        missingReferentCount++;
      } else if (seenReferents.has(ref)) {
        duplicateReferents.push(ref);
      } else {
        seenReferents.add(ref);
        referents.push(ref);
      }
    }

    if (stack.length === 0) {
      if (root !== null) {
        errors.push('multiple_root_elements');
      } else {
        root = node;
      }
    } else {
      stack[stack.length - 1].children.push(node);
    }
    if (!selfClosing) stack.push(node);
    i = gt + 1;
  }

  if (stack.length > 0) {
    errors.push(`unclosed_tags:${stack.map((n) => n.tag).join(',')}`);
  }
  if (!root || root.tag !== 'roblox') {
    errors.push('root_not_roblox');
  } else if (root.attrs.version !== '4') {
    errors.push(`bad_roblox_version:${String(root.attrs.version)}`);
  }

  return {
    ok: errors.length === 0 && duplicateReferents.length === 0 && missingReferentCount === 0,
    root,
    itemCount,
    referents,
    duplicateReferents,
    missingReferentCount,
    errors,
  };
}

function getPropertiesNodeIndep(itemNode) {
  if (!itemNode || !Array.isArray(itemNode.children)) return null;
  return itemNode.children.find((c) => c.tag === 'Properties') || null;
}

function getPropChildIndep(itemNode, propTag, propName) {
  const props = getPropertiesNodeIndep(itemNode);
  if (!props) return null;
  return props.children.find((c) => c.tag === propTag && c.attrs.name === propName) || null;
}

function getItemNameIndep(itemNode) {
  const n = getPropChildIndep(itemNode, 'string', 'Name');
  return n ? n.text : null;
}

function findChildItemsIndep(parentNode) {
  if (!parentNode || !Array.isArray(parentNode.children)) return [];
  return parentNode.children.filter((c) => c.tag === 'Item');
}

function indexItemsByPathIndep(rootNode) {
  const byPath = new Map();
  if (!rootNode) return byPath;

  const visit = (itemNode, prefix) => {
    const className = itemNode.attrs.class || '';
    const itemName = getItemNameIndep(itemNode) || className;
    const dmPath = prefix ? `${prefix}/${itemName}` : itemName;
    if (!byPath.has(dmPath)) {
      byPath.set(dmPath, itemNode);
    }
    for (const child of findChildItemsIndep(itemNode)) {
      visit(child, dmPath);
    }
  };

  for (const topItem of findChildItemsIndep(rootNode)) {
    visit(topItem, '');
  }
  return byPath;
}

function extractCFrameXZIndep(itemNode) {
  const cf = getPropChildIndep(itemNode, 'CoordinateFrame', 'CFrame');
  if (!cf) return null;
  const xNode = cf.children.find((c) => c.tag === 'X');
  const zNode = cf.children.find((c) => c.tag === 'Z');
  if (!xNode || !zNode) return null;
  const x = Number(xNode.text);
  const z = Number(zNode.text);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  return { x, z };
}

function independentCheckRbxlx({ xmlText, challenge = {}, expectedScripts = [] } = {}) {
  const failures = [];
  const parsed = parseRbxlxStrictIndep(xmlText);
  if (!parsed.ok) {
    failures.push(...parsed.errors);
    if (parsed.duplicateReferents.length > 0) {
      failures.push(`duplicate_referents:${parsed.duplicateReferents.join(',')}`);
    }
    if (parsed.missingReferentCount > 0) {
      failures.push(`missing_referents:${parsed.missingReferentCount}`);
    }
  }

  const byPath = indexItemsByPathIndep(parsed.root);
  const topItems = parsed.root ? findChildItemsIndep(parsed.root) : [];

  const httpItem = topItems.find((it) => it.attrs.class === 'HttpService') || null;
  const httpProp = httpItem ? getPropChildIndep(httpItem, 'bool', 'HttpEnabled') : null;
  const httpEnabled = Boolean(httpProp && httpProp.text.trim() === 'true');
  if (challenge.requireHttpEnabled !== false && !httpEnabled) {
    failures.push('http_service_not_enabled');
  }

  const wsItem = topItems.find((it) => it.attrs.class === 'Workspace') || null;
  const streamProp = wsItem ? getPropChildIndep(wsItem, 'bool', 'StreamingEnabled') : null;
  const streamingEnabled = Boolean(streamProp && streamProp.text.trim() === 'true');
  if (challenge.requireStreamingEnabled !== false && !streamingEnabled) {
    failures.push('workspace_streaming_not_enabled');
  }

  const wsChildren = wsItem ? findChildItemsIndep(wsItem) : [];
  const baseplate = wsChildren.find((it) => it.attrs.class === 'Part' && getItemNameIndep(it) === 'Baseplate') || null;
  if (!baseplate) {
    failures.push('missing_workspace_baseplate');
  }

  const spawnItem = wsChildren.find((it) => it.attrs.class === 'SpawnLocation' && getItemNameIndep(it) === 'ArenaSpawn') || null;
  let spawnDistFromOrigin = null;
  const minDist = typeof challenge.minSpawnSpireDistance === 'number' ? challenge.minSpawnSpireDistance : 9.0;
  if (!spawnItem) {
    failures.push('missing_workspace_arenaspawn');
  } else {
    const xz = extractCFrameXZIndep(spawnItem);
    if (!xz) {
      failures.push('missing_arenaspawn_cframe');
    } else {
      spawnDistFromOrigin = Math.hypot(xz.x, xz.z);
      if (spawnDistFromOrigin < minDist) {
        failures.push(`spawn_too_close_to_spire:${spawnDistFromOrigin.toFixed(3)}<${minDist}`);
      }
    }
  }

  const foundScripts = [];
  for (const exp of expectedScripts) {
    const dmPath = exp.dmPath || exp.path;
    const expectedClass = exp.className || exp.scriptType;
    const item = byPath.get(dmPath) || null;
    if (!item) {
      failures.push(`missing_script:${dmPath}`);
      continue;
    }
    if (item.attrs.class !== expectedClass) {
      failures.push(`script_class_mismatch:${dmPath}:${item.attrs.class}!=${expectedClass}`);
      continue;
    }
    const disabledProp = getPropChildIndep(item, 'bool', 'Disabled');
    if ((expectedClass === 'Script' || expectedClass === 'LocalScript') && disabledProp && disabledProp.text.trim() === 'true') {
      failures.push(`script_disabled:${dmPath}`);
    }
    const sourceProp = getPropChildIndep(item, 'ProtectedString', 'Source');
    if (!sourceProp) {
      failures.push(`missing_script_source:${dmPath}`);
      continue;
    }
    const actualSha = sha256HexIndep(sourceProp.text);
    if (exp.sha256 && actualSha !== exp.sha256) {
      failures.push(`script_sha256_mismatch:${dmPath}`);
    }
    foundScripts.push({ dmPath, className: expectedClass, sha256: actualSha });
  }

  return {
    ok: failures.length === 0,
    checker: 'independent_rbxlx_v1',
    itemCount: parsed.itemCount,
    referentCount: parsed.referents.length,
    foundScripts,
    httpEnabled,
    streamingEnabled,
    spawnDistFromOrigin,
    failures,
  };
}

module.exports = {
  parseRbxlxStrictIndep,
  sha256HexIndep,
  independentCheckRbxlx,
};
