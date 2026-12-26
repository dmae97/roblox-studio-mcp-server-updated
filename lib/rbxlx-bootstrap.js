'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const {
  makeObligation,
  finalizeCertificate,
  sha256Hex,
} = require('./formal-verifier');
const { validatePlaceFileBuffer } = require('./open-cloud');
const { loadDddGameProject, replayDopamineCertificate } = require('./dopamine-engine');
const { independentCheckRbxlx } = require('./rbxlx-independent-checker');

const RBXLX_CHALLENGE_SPEC = Object.freeze({
  schema: 'roblox-rbxlx-bootstrap-challenge/v1',
  robloxXmlVersion: '4',
  requireHttpEnabled: true,
  requireStreamingEnabled: true,
  minSpawnSpireDistance: 9.0,
  requiredServices: Object.freeze([
    'Workspace',
    'HttpService',
    'Lighting',
    'ReplicatedStorage',
    'ServerScriptService',
    'StarterPlayer',
  ]),
  scriptBindings: Object.freeze([
    Object.freeze({
      sourcePath: 'src/shared/DomainKernel.luau',
      dmPath: 'ReplicatedStorage/Shared/DomainKernel',
      className: 'ModuleScript',
      name: 'DomainKernel',
    }),
    Object.freeze({
      sourcePath: 'src/shared/ArenaLayout.luau',
      dmPath: 'ReplicatedStorage/Shared/ArenaLayout',
      className: 'ModuleScript',
      name: 'ArenaLayout',
    }),
    Object.freeze({
      sourcePath: 'src/server/DopamineGame.server.luau',
      dmPath: 'ServerScriptService/Server/DopamineGame',
      className: 'Script',
      name: 'DopamineGame',
    }),
    Object.freeze({
      sourcePath: 'src/client/DopamineJuice.client.luau',
      dmPath: 'StarterPlayer/StarterPlayerScripts/Client/DopamineJuice',
      className: 'LocalScript',
      name: 'DopamineJuice',
    }),
  ]),
});

const DEFAULT_SPAWN_POS = Object.freeze({ x: 0, y: 0.5, z: 10.5 });

function escapeXmlText(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeXmlAttr(value) {
  return escapeXmlText(value)
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapCdataSafe(source) {
  const s = String(source ?? '');
  return '<![CDATA[' + s.replace(/]]>/g, ']]]]><![CDATA[>') + ']]>';
}

function makeDeterministicReferent(seedPath) {
  const hex = crypto.createHash('sha256').update(String(seedPath), 'utf8').digest('hex');
  return 'RBX' + hex.slice(0, 16).toUpperCase();
}

function sha256Utf8(text) {
  return crypto.createHash('sha256').update(String(text ?? ''), 'utf8').digest('hex');
}

function formatNum(n) {
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(6)));
}

function renderIdentityCFrameXml(name, pos) {
  return [
    `\t\t\t\t<CoordinateFrame name="${escapeXmlAttr(name)}">`,
    `\t\t\t\t\t<X>${formatNum(pos.x)}</X>`,
    `\t\t\t\t\t<Y>${formatNum(pos.y)}</Y>`,
    `\t\t\t\t\t<Z>${formatNum(pos.z)}</Z>`,
    '\t\t\t\t\t<R00>1</R00>',
    '\t\t\t\t\t<R01>0</R01>',
    '\t\t\t\t\t<R02>0</R02>',
    '\t\t\t\t\t<R10>0</R10>',
    '\t\t\t\t\t<R11>1</R11>',
    '\t\t\t\t\t<R12>0</R12>',
    '\t\t\t\t\t<R20>0</R20>',
    '\t\t\t\t\t<R21>0</R21>',
    '\t\t\t\t\t<R22>1</R22>',
    '\t\t\t\t</CoordinateFrame>',
  ].join('\n');
}

function renderVector3Xml(name, vec) {
  return [
    `\t\t\t\t<Vector3 name="${escapeXmlAttr(name)}">`,
    `\t\t\t\t\t<X>${formatNum(vec.x)}</X>`,
    `\t\t\t\t\t<Y>${formatNum(vec.y)}</Y>`,
    `\t\t\t\t\t<Z>${formatNum(vec.z)}</Z>`,
    '\t\t\t\t</Vector3>',
  ].join('\n');
}

function renderScriptItemXml({ dmPath, className, name, source, indent = '\t\t\t' }) {
  const ref = makeDeterministicReferent(dmPath);
  const extraProps = (className === 'Script' || className === 'LocalScript')
    ? [
        `${indent}\t\t<bool name="Disabled">false</bool>`,
        `${indent}\t\t<token name="RunContext">0</token>`,
      ]
    : [];
  return [
    `${indent}<Item class="${escapeXmlAttr(className)}" referent="${escapeXmlAttr(ref)}">`,
    `${indent}\t<Properties>`,
    `${indent}\t\t<string name="Name">${escapeXmlText(name)}</string>`,
    ...extraProps,
    `${indent}\t\t<ProtectedString name="Source">${wrapCdataSafe(source)}</ProtectedString>`,
    `${indent}\t</Properties>`,
    `${indent}</Item>`,
  ].join('\n');
}

function compileScriptsToRbxlx({
  placeName = 'DDD Dopamine Surge',
  scripts = [],
  spawnPos = DEFAULT_SPAWN_POS,
  httpEnabled = true,
  streamingEnabled = true,
} = {}) {
  const byDm = new Map();
  const expectedScripts = [];
  for (const sc of scripts) {
    const dmPath = sc.dmPath || sc.path;
    const className = sc.className || sc.scriptType;
    const name = sc.name || String(dmPath).split('/').pop();
    const source = String(sc.source ?? '');
    const sha256 = sha256Utf8(source);
    const entry = {
      sourcePath: sc.sourcePath || null,
      dmPath,
      className,
      name,
      source,
      sha256,
    };
    byDm.set(dmPath, entry);
    expectedScripts.push({
      sourcePath: entry.sourcePath,
      dmPath,
      className,
      name,
      sha256,
    });
  }

  const sharedItems = expectedScripts
    .filter((e) => e.dmPath.startsWith('ReplicatedStorage/Shared/'))
    .map((e) => renderScriptItemXml({ ...byDm.get(e.dmPath), indent: '\t\t\t' }));
  const serverItems = expectedScripts
    .filter((e) => e.dmPath.startsWith('ServerScriptService/Server/'))
    .map((e) => renderScriptItemXml({ ...byDm.get(e.dmPath), indent: '\t\t\t' }));
  const clientItems = expectedScripts
    .filter((e) => e.dmPath.startsWith('StarterPlayer/StarterPlayerScripts/Client/'))
    .map((e) => renderScriptItemXml({ ...byDm.get(e.dmPath), indent: '\t\t\t\t' }));

  const safePlaceName = String(placeName || 'DDD Dopamine Surge');
  const lines = [
    '<roblox xmlns:xmime="http://www.w3.org/2005/05/xmlmime" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="http://www.roblox.com/roblox.xsd" version="4">',
    '\t<Meta name="ExplicitAutoJoints">true</Meta>',
    '\t<External>null</External>',
    '\t<External>nil</External>',
    `\t<Item class="Workspace" referent="${makeDeterministicReferent('Workspace')}">`,
    '\t\t<Properties>',
    '\t\t\t<string name="Name">Workspace</string>',
    `\t\t\t<bool name="FilteringEnabled">true</bool>`,
    `\t\t\t<bool name="StreamingEnabled">${streamingEnabled ? 'true' : 'false'}</bool>`,
    '\t\t</Properties>',
    `\t\t<Item class="Part" referent="${makeDeterministicReferent('Workspace/Baseplate')}">`,
    '\t\t\t<Properties>',
    '\t\t\t\t<string name="Name">Baseplate</string>',
    '\t\t\t\t<bool name="Anchored">true</bool>',
    '\t\t\t\t<bool name="CanCollide">true</bool>',
    '\t\t\t\t<bool name="Locked">true</bool>',
    '\t\t\t\t<Color3uint8 name="Color3uint8">4281546039</Color3uint8>',
    '\t\t\t\t<token name="TopSurface">0</token>',
    renderIdentityCFrameXml('CFrame', { x: 0, y: -8, z: 0 }),
    renderVector3Xml('size', { x: 256, y: 16, z: 256 }),
    '\t\t\t</Properties>',
    '\t\t</Item>',
    `\t\t<Item class="SpawnLocation" referent="${makeDeterministicReferent('Workspace/ArenaSpawn')}">`,
    '\t\t\t<Properties>',
    '\t\t\t\t<string name="Name">ArenaSpawn</string>',
    '\t\t\t\t<bool name="Anchored">true</bool>',
    '\t\t\t\t<bool name="CanCollide">true</bool>',
    '\t\t\t\t<bool name="Enabled">true</bool>',
    '\t\t\t\t<bool name="Neutral">true</bool>',
    '\t\t\t\t<int name="Duration">0</int>',
    renderIdentityCFrameXml('CFrame', spawnPos),
    renderVector3Xml('size', { x: 6, y: 1, z: 6 }),
    '\t\t\t</Properties>',
    '\t\t</Item>',
    '\t</Item>',
    `\t<Item class="HttpService" referent="${makeDeterministicReferent('HttpService')}">`,
    '\t\t<Properties>',
    '\t\t\t<string name="Name">HttpService</string>',
    `\t\t\t<bool name="HttpEnabled">${httpEnabled ? 'true' : 'false'}</bool>`,
    '\t\t</Properties>',
    '\t</Item>',
    `\t<Item class="Lighting" referent="${makeDeterministicReferent('Lighting')}">`,
    '\t\t<Properties>',
    '\t\t\t<string name="Name">Lighting</string>',
    '\t\t\t<float name="Brightness">2.2</float>',
    '\t\t\t<float name="ClockTime">17.6</float>',
    '\t\t\t<bool name="GlobalShadows">true</bool>',
    '\t\t\t<token name="Technology">4</token>',
    '\t\t</Properties>',
    '\t</Item>',
    `\t<Item class="ReplicatedStorage" referent="${makeDeterministicReferent('ReplicatedStorage')}">`,
    '\t\t<Properties>',
    '\t\t\t<string name="Name">ReplicatedStorage</string>',
    '\t\t</Properties>',
    `\t\t<Item class="Folder" referent="${makeDeterministicReferent('ReplicatedStorage/Shared')}">`,
    '\t\t\t<Properties>',
    '\t\t\t\t<string name="Name">Shared</string>',
    '\t\t\t</Properties>',
    ...sharedItems,
    '\t\t</Item>',
    '\t</Item>',
    `\t<Item class="ServerScriptService" referent="${makeDeterministicReferent('ServerScriptService')}">`,
    '\t\t<Properties>',
    '\t\t\t<string name="Name">ServerScriptService</string>',
    '\t\t</Properties>',
    `\t\t<Item class="Folder" referent="${makeDeterministicReferent('ServerScriptService/Server')}">`,
    '\t\t\t<Properties>',
    '\t\t\t\t<string name="Name">Server</string>',
    '\t\t\t</Properties>',
    ...serverItems,
    '\t\t</Item>',
    '\t</Item>',
    `\t<Item class="StarterPlayer" referent="${makeDeterministicReferent('StarterPlayer')}">`,
    '\t\t<Properties>',
    '\t\t\t<string name="Name">StarterPlayer</string>',
    '\t\t</Properties>',
    `\t\t<Item class="StarterPlayerScripts" referent="${makeDeterministicReferent('StarterPlayer/StarterPlayerScripts')}">`,
    '\t\t\t<Properties>',
    '\t\t\t\t<string name="Name">StarterPlayerScripts</string>',
    '\t\t\t</Properties>',
    `\t\t\t<Item class="Folder" referent="${makeDeterministicReferent('StarterPlayer/StarterPlayerScripts/Client')}">`,
    '\t\t\t\t<Properties>',
    '\t\t\t\t\t<string name="Name">Client</string>',
    '\t\t\t\t</Properties>',
    ...clientItems,
    '\t\t\t</Item>',
    '\t\t</Item>',
    '\t</Item>',
    `\t<Item class="StringValue" referent="${makeDeterministicReferent('BootstrapMeta')}">`,
    '\t\t<Properties>',
    '\t\t\t<string name="Name">BootstrapMeta</string>',
    `\t\t\t<string name="Value">${escapeXmlText(safePlaceName)}</string>`,
    '\t\t</Properties>',
    '\t</Item>',
    '</roblox>',
    '',
  ];

  const xmlText = lines.join('\n');
  return {
    xmlText,
    xmlSha256: sha256Utf8(xmlText),
    expectedScripts,
    spawnPos: { ...spawnPos },
  };
}

// Primary regex/cursor XML verifier (distinct implementation from independent checker)
function scanRbxlxPrimary(xmlText) {
  const src = String(xmlText || '');
  const tokenRe = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--([\s\S]*?)-->|<\/([A-Za-z_][A-Za-z0-9_:\-.]*)\s*>|<([A-Za-z_][A-Za-z0-9_:\-.]*)((?:\s+[A-Za-z_][A-Za-z0-9_:\-.]*=(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  const unescape = (v) => String(v || '')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');

  const stack = [];
  const errors = [];
  const referents = new Set();
  const duplicateReferents = [];
  const items = [];
  let rootTag = null;
  let rootVersion = null;
  let lastIdx = 0;
  let match;

  while ((match = tokenRe.exec(src)) !== null) {
    if (match.index > lastIdx) {
      const gap = src.slice(lastIdx, match.index);
      if (gap.includes(']]>') || gap.includes('<![CDATA[')) {
        errors.push('unbalanced_cdata_marker');
      }
      if (stack.length > 0) {
        stack[stack.length - 1].rawText += unescape(gap);
      } else if (gap.trim().length > 0) {
        errors.push('text_outside_root');
      }
    }
    lastIdx = tokenRe.lastIndex;

    if (match[1] !== undefined) {
      if (stack.length === 0) errors.push('cdata_outside_root');
      else stack[stack.length - 1].rawText += match[1];
      continue;
    }
    if (match[2] !== undefined) {
      continue;
    }
    if (match[3] !== undefined) {
      const closeName = match[3];
      const popped = stack.pop();
      if (!popped || popped.tag !== closeName) {
        errors.push(`tag_mismatch:${popped ? popped.tag : 'EMPTY'}!=${closeName}`);
      }
      continue;
    }

    const tag = match[4];
    const attrStr = match[5] || '';
    const isSelfClose = match[6] === '/';
    const attrs = {};
    const attrRe = /([A-Za-z_][A-Za-z0-9_:\-.]*)=("([^"]*)"|'([^']*)')/g;
    let am;
    while ((am = attrRe.exec(attrStr)) !== null) {
      if (Object.prototype.hasOwnProperty.call(attrs, am[1])) {
        errors.push(`duplicate_attr:${am[1]}`);
      }
      attrs[am[1]] = unescape(am[3] !== undefined ? am[3] : am[4]);
    }

    if (stack.length === 0) {
      if (rootTag !== null) errors.push('multiple_roots');
      rootTag = tag;
      rootVersion = attrs.version || null;
    }

    const frame = {
      tag,
      attrs,
      parent: stack.length > 0 ? stack[stack.length - 1] : null,
      children: [],
      rawText: '',
    };
    if (frame.parent) frame.parent.children.push(frame);
    if (tag === 'Item') {
      const ref = attrs.referent || '';
      if (!ref) errors.push('empty_referent');
      else if (referents.has(ref)) duplicateReferents.push(ref);
      else referents.add(ref);
      items.push(frame);
    }
    if (!isSelfClose) stack.push(frame);
  }

  if (lastIdx < src.length) {
    const rem = src.slice(lastIdx);
    if (rem.includes(']]>') || rem.includes('<![CDATA[')) errors.push('unbalanced_cdata_marker');
    if (rem.trim().length > 0) errors.push('trailing_content');
  }
  if (stack.length > 0) errors.push(`unclosed:${stack.map((f) => f.tag).join(',')}`);
  if (rootTag !== 'roblox') errors.push(`bad_root:${String(rootTag)}`);

  const getProp = (item, propTag, propName) => {
    const pNode = item.children.find((c) => c.tag === 'Properties');
    if (!pNode) return null;
    return pNode.children.find((c) => c.tag === propTag && c.attrs.name === propName) || null;
  };

  const scriptMap = new Map();
  let httpEnabled = false;
  let streamingEnabled = false;
  let spawnDist = null;
  let hasBaseplate = false;

  const computePath = (item) => {
    const parts = [];
    let cur = item;
    while (cur && cur.tag === 'Item') {
      const nm = getProp(cur, 'string', 'Name');
      parts.push(nm ? nm.rawText : (cur.attrs.class || ''));
      cur = cur.parent;
    }
    return parts.reverse().join('/');
  };

  for (const it of items) {
    const cls = it.attrs.class;
    const dmPath = computePath(it);
    if (cls === 'HttpService' && dmPath === 'HttpService') {
      const prop = getProp(it, 'bool', 'HttpEnabled');
      httpEnabled = Boolean(prop && prop.rawText.trim() === 'true');
    } else if (cls === 'Workspace' && dmPath === 'Workspace') {
      const prop = getProp(it, 'bool', 'StreamingEnabled');
      streamingEnabled = Boolean(prop && prop.rawText.trim() === 'true');
    } else if (cls === 'Part' && dmPath === 'Workspace/Baseplate') {
      hasBaseplate = true;
    } else if (cls === 'SpawnLocation' && dmPath === 'Workspace/ArenaSpawn') {
      const cf = getProp(it, 'CoordinateFrame', 'CFrame');
      if (cf) {
        const xn = cf.children.find((c) => c.tag === 'X');
        const zn = cf.children.find((c) => c.tag === 'Z');
        if (xn && zn && Number.isFinite(Number(xn.rawText)) && Number.isFinite(Number(zn.rawText))) {
          spawnDist = Math.hypot(Number(xn.rawText), Number(zn.rawText));
        }
      }
    } else if (cls === 'ModuleScript' || cls === 'Script' || cls === 'LocalScript') {
      const srcProp = getProp(it, 'ProtectedString', 'Source');
      const disProp = getProp(it, 'bool', 'Disabled');
      scriptMap.set(dmPath, {
        className: cls,
        disabled: Boolean(disProp && disProp.rawText.trim() === 'true'),
        sha256: srcProp ? sha256Utf8(srcProp.rawText) : null,
      });
    }
  }

  return {
    ok: errors.length === 0 && rootVersion === '4' && duplicateReferents.length === 0,
    rootVersion,
    itemCount: items.length,
    referentCount: referents.size,
    duplicateReferents,
    errors,
    httpEnabled,
    streamingEnabled,
    hasBaseplate,
    spawnDist,
    scriptMap,
  };
}

function verifyRbxlxCertificate({
  xmlText,
  expectedScripts = [],
  challenge = RBXLX_CHALLENGE_SPEC,
  placeBufferValidation = null,
} = {}) {
  const primary = scanRbxlxPrimary(xmlText);
  const scriptChecks = [];
  let allScriptsOk = true;
  for (const exp of expectedScripts) {
    const dmPath = exp.dmPath || exp.path;
    const expectedClass = exp.className || exp.scriptType;
    const found = primary.scriptMap.get(dmPath);
    const ok = Boolean(
      found &&
      found.className === expectedClass &&
      !found.disabled &&
      found.sha256 === exp.sha256
    );
    if (!ok) allScriptsOk = false;
    scriptChecks.push({ dmPath, ok, actualSha256: found ? found.sha256 : null, expectedSha256: exp.sha256 });
  }

  const buf = Buffer.from(String(xmlText || ''), 'utf8');
  const openCloudHeaderOk = buf.length >= 8 && buf.slice(0, 16).toString('latin1').trimStart().startsWith('<roblox');
  const bufferOk = placeBufferValidation
    ? Boolean(placeBufferValidation.ok && openCloudHeaderOk)
    : openCloudHeaderOk;

  const settingsOk =
    (challenge.requireHttpEnabled === false || primary.httpEnabled) &&
    (challenge.requireStreamingEnabled === false || primary.streamingEnabled);

  const minSpawnDist = typeof challenge.minSpawnSpireDistance === 'number' ? challenge.minSpawnSpireDistance : 9.0;
  const spawnOk = primary.hasBaseplate && typeof primary.spawnDist === 'number' && primary.spawnDist >= minSpawnDist;

  const obligations = [
    makeObligation('RBXLX_XML_WELL_FORMED', primary.ok, {
      metric: { rootVersion: primary.rootVersion, itemCount: primary.itemCount, errors: primary.errors.length },
      threshold: `root=<roblox version="${challenge.robloxXmlVersion}">, 0 XML errors`,
      detail: 'Generated .rbxlx parses strictly with balanced tags, valid CDATA, and Roblox XML v4 root.',
      counterexample: primary.ok ? null : primary.errors,
    }),
    makeObligation('RBXLX_REFERENTS_UNIQUE', primary.duplicateReferents.length === 0 && !primary.errors.includes('empty_referent'), {
      metric: { referentCount: primary.referentCount, duplicates: primary.duplicateReferents.length },
      threshold: 'unique non-empty referent on every Item',
      detail: 'Every DataModel Item carries a deterministic, unique referent identifier.',
      counterexample: primary.duplicateReferents.length > 0 ? primary.duplicateReferents : null,
    }),
    makeObligation('RBXLX_SETTINGS_PRECONFIGURED', settingsOk, {
      metric: { httpEnabled: primary.httpEnabled, streamingEnabled: primary.streamingEnabled },
      threshold: 'HttpEnabled == true && StreamingEnabled == true',
      detail: 'Pre-enables HttpService.HttpEnabled and Workspace.StreamingEnabled inside the place file.',
    }),
    makeObligation('RBXLX_SPAWN_CLEAR_OF_SPIRE', spawnOk, {
      metric: { hasBaseplate: primary.hasBaseplate, spawnDistFromOrigin: primary.spawnDist },
      threshold: `Baseplate present && hypot(x, z) >= ${minSpawnDist}`,
      detail: 'SpawnLocation ArenaSpawn is anchored clear of the central spire.',
    }),
    makeObligation('RBXLX_SCRIPT_SHA256_PARITY', allScriptsOk && expectedScripts.length > 0, {
      metric: { expectedCount: expectedScripts.length, passedCount: scriptChecks.filter((c) => c.ok).length },
      threshold: 'byte-for-byte SHA-256 parity across all embedded scripts',
      detail: 'Every embedded ModuleScript/Script/LocalScript decodes to its exact certified source bytes.',
      counterexample: allScriptsOk ? null : scriptChecks.filter((c) => !c.ok),
    }),
    makeObligation('RBXLX_OPENCLOUD_BUFFER_VALID', bufferOk, {
      metric: { bytes: buf.length, headerOk: openCloudHeaderOk, bufferValidated: Boolean(placeBufferValidation) },
      threshold: 'valid .rbxlx header compatible with validatePlaceFileBuffer',
      detail: 'Output place buffer passes Open Cloud .rbxlx header validation without XML prolog mismatch.',
      counterexample: bufferOk ? null : (placeBufferValidation ? placeBufferValidation.error : 'invalid_header'),
    }),
  ];

  const primaryCoreOk = obligations.every((o) => o.status === 'PASS');
  const indep = independentCheckRbxlx({ xmlText, challenge, expectedScripts });
  const parityOk = indep.ok && indep.ok === primaryCoreOk;

  obligations.push(makeObligation('RBXLX_DUAL_KERNEL_PARITY', parityOk, {
    metric: { primaryCoreOk, secondaryOk: indep.ok, secondaryItems: indep.itemCount },
    threshold: 'primary == secondary (zero-import)',
    detail: 'Zero-import secondary XML/SHA-256 verifier agrees with primary bootstrap compiler.',
    counterexample: parityOk ? null : indep.failures,
  }));

  const axioms = [
    'kernel:rbxlx_xml_compiler_v1',
    'secondary_kernel:independent_rbxlx_v1',
  ];

  return finalizeCertificate('rbxlx_bootstrap', obligations, axioms, {
    xmlSha256: sha256Utf8(xmlText),
    scriptManifestSha256: sha256Hex(expectedScripts),
    itemCount: primary.itemCount,
    scriptCount: expectedScripts.length,
  });
}

function replayRbxlxCertificate(certificate, artifact) {
  if (!certificate || typeof certificate !== 'object' || !certificate.digestSha256 || !certificate.kind) {
    return { ok: false, kind: null, tampered: true, expectedDigest: null, actualDigest: null, replayed: null };
  }
  const replayed = verifyRbxlxCertificate({
    xmlText: artifact.xmlText,
    expectedScripts: artifact.expectedScripts,
    challenge: artifact.challenge || RBXLX_CHALLENGE_SPEC,
    placeBufferValidation: artifact.placeBufferValidation || null,
  });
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

function writeFileIdempotent(filePath, content) {
  const buf = Buffer.from(content, 'utf8');
  if (fs.existsSync(filePath)) {
    const existing = fs.readFileSync(filePath);
    if (existing.equals(buf)) return false;
  }
  const tmpPath = `${filePath}.tmp-${process.pid}`;
  try {
    fs.writeFileSync(tmpPath, buf);
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    if (fs.existsSync(tmpPath)) {
      try { fs.unlinkSync(tmpPath); } catch {}
    }
    throw err;
  }
  return true;
}

function buildDddBootstrapPlace({
  gameDir = path.join(__dirname, '..', 'games', 'ddd-dopamine-surge'),
  outFileName = 'DDD_Dopamine_Surge.rbxlx',
  certFileName = 'rbxlx-certificate.json',
} = {}) {
  const loaded = loadDddGameProject(gameDir);
  const mathReplay = replayDopamineCertificate(loaded.certificates.mathCertificate, loaded.artifact);
  const fullReplay = replayDopamineCertificate(loaded.certificates.fullCertificate, loaded.artifact);
  if (!mathReplay.ok || mathReplay.tampered || !fullReplay.ok || fullReplay.tampered) {
    return {
      ok: false,
      error: 'DDD source certificate replay failed; refusing to compile bootstrap .rbxlx.',
    };
  }

  const byPath = new Map(loaded.artifact.scripts.map((s) => [s.path, s]));
  const scripts = RBXLX_CHALLENGE_SPEC.scriptBindings.map((b) => {
    const sc = byPath.get(b.sourcePath);
    if (!sc) throw new Error(`Missing DDD script required for .rbxlx: ${b.sourcePath}`);
    return {
      sourcePath: b.sourcePath,
      dmPath: b.dmPath,
      className: b.className,
      name: b.name,
      source: sc.source,
    };
  });

  const compiled = compileScriptsToRbxlx({
    placeName: loaded.certificates.gameName || 'DDD Dopamine Surge',
    scripts,
    spawnPos: DEFAULT_SPAWN_POS,
    httpEnabled: true,
    streamingEnabled: true,
  });

  const rbxlxPath = path.join(gameDir, outFileName);
  const certPath = path.join(gameDir, certFileName);
  const updated = writeFileIdempotent(rbxlxPath, compiled.xmlText);
  const placeBufferValidation = validatePlaceFileBuffer(rbxlxPath);
  const certificate = verifyRbxlxCertificate({
    xmlText: compiled.xmlText,
    expectedScripts: compiled.expectedScripts,
    challenge: RBXLX_CHALLENGE_SPEC,
    placeBufferValidation,
  });

  const certBundle = {
    schema: 'roblox-rbxlx-bootstrap-bundle/v1',
    gameName: loaded.certificates.gameName || 'DDD Dopamine Surge',
    outFileName,
    xmlSha256: compiled.xmlSha256,
    expectedScripts: compiled.expectedScripts,
    certificate,
  };
  writeFileIdempotent(certPath, JSON.stringify(certBundle, null, 2) + '\n');

  return {
    ok: certificate.ok && placeBufferValidation.ok,
    rbxlxPath,
    certPath,
    xmlSha256: compiled.xmlSha256,
    sizeBytes: placeBufferValidation.sizeBytes || Buffer.byteLength(compiled.xmlText, 'utf8'),
    updated,
    certificate,
    expectedScripts: compiled.expectedScripts,
    xmlText: compiled.xmlText,
    placeBufferValidation,
  };
}

module.exports = {
  RBXLX_CHALLENGE_SPEC,
  escapeXmlText,
  escapeXmlAttr,
  wrapCdataSafe,
  makeDeterministicReferent,
  compileScriptsToRbxlx,
  scanRbxlxPrimary,
  verifyRbxlxCertificate,
  replayRbxlxCertificate,
  buildDddBootstrapPlace,
};
