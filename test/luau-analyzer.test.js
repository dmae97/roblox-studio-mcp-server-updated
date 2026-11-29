'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { analyzeLuau } = require('../lib/luau-analyzer');
const { listTemplates, generateLuauScript } = require('../lib/luau-templates');

test('all built-in templates and RobloxStudioMCP.lua pass static Luau analysis with zero errors', () => {
  for (const meta of listTemplates()) {
    const gen = generateLuauScript({ template: meta.template });
    const res = analyzeLuau(gen.source, { scriptType: gen.scriptType });
    assert.equal(res.valid, true, `Template ${meta.template} failed: ${JSON.stringify(res.issues)}`);
    assert.equal(res.counts.errors, 0, `Template ${meta.template} had errors`);
  }

  const pluginSource = fs.readFileSync(path.join(__dirname, '..', 'plugin', 'RobloxStudioMCP.lua'), 'utf8');
  const pluginRes = analyzeLuau(pluginSource, { scriptType: 'Script' });
  assert.equal(pluginRes.valid, true, `Plugin failed analysis: ${JSON.stringify(pluginRes.issues)}`);
});

test('inline Luau if-expressions do not cause false block imbalance errors', () => {
  const code = `--!strict
local function clampLabel(n: number): string
\tlocal text = if n > 0 then "positive" else "zero"
\treturn if n == 0 then "none" else text
end
return clampLabel
`;
  const res = analyzeLuau(code, { scriptType: 'ModuleScript' });
  assert.equal(res.valid, true, JSON.stringify(res.issues));
  assert.equal(res.counts.errors, 0);
});

test('catches syntax errors, deprecated APIs, client-server boundary violations, and unsafe loops', () => {
  const broken = `
local Players = game:GetService("Players")
local ds = game:GetService("DataStoreService"):GetDataStore("Test")
wait(1)
local p = Instance.new("Part", workspace)
local bv = Instance.new("BodyVelocity")
while true do
\tlocal x = ds:GetAsync("k")
`;
  const res = analyzeLuau(broken, { scriptType: 'LocalScript' });
  assert.equal(res.valid, false);
  const codes = new Set(res.issues.map((i) => i.code));
  assert.ok(codes.has('UNCLOSED_BLOCK'));
  assert.ok(codes.has('DEPRECATED_WAIT'));
  assert.ok(codes.has('INSTANCE_NEW_PARENT_ARG'));
  assert.ok(codes.has('DEPRECATED_BODY_MOVER'));
  assert.ok(codes.has('CLIENT_SERVER_BOUNDARY'));
  assert.ok(codes.has('INFINITE_LOOP_NO_YIELD'));
  assert.ok(codes.has('DATASTORE_WITHOUT_PCALL'));
});

test('catches server LocalPlayer access and ModuleScript missing return', () => {
  const serverBad = `local lp = Players.LocalPlayer`;
  const r1 = analyzeLuau(serverBad, { scriptType: 'Script' });
  assert.equal(r1.valid, false);
  assert.ok(r1.issues.some((i) => i.code === 'SERVER_LOCALPLAYER_ACCESS'));

  const modBad = `local M = {}\nfunction M.ping() end`;
  const r2 = analyzeLuau(modBad, { scriptType: 'ModuleScript' });
  assert.equal(r2.valid, false);
  assert.ok(r2.issues.some((i) => i.code === 'MODULE_MISSING_RETURN'));
});
