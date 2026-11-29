'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { StudioBridge } = require('../lib/studio-bridge');

function httpRequest({ port, method, path, body }) {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? JSON.stringify(body) : null;
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method,
        path,
        headers: payload
          ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
          : {},
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({ status: res.statusCode, json: text ? JSON.parse(text) : null });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

test('fails fast with setup hint when Studio plugin is disconnected', async () => {
  const bridge = new StudioBridge({ port: 0 });
  await bridge.start();
  try {
    const res = await bridge.sendCommand('get_tree', { path: 'Workspace' });
    assert.equal(res.ok, false);
    assert.match(res.hint, /npm run setup/);
  } finally {
    await bridge.close();
  }
});

test('executes live round-trip command via plugin long-poll and /result', async () => {
  const bridge = new StudioBridge({ port: 0 });
  const status = await bridge.start();
  assert.equal(status.bridgeState, 'listening');

  try {
    const conn = await httpRequest({
      port: status.port,
      method: 'POST',
      path: '/connect',
      body: { placeId: 12345, placeName: 'DemoPlace', pluginVersion: '2.0.0' },
    });
    assert.equal(conn.status, 200);
    assert.equal(bridge.isStudioConnected(), true);

    // Start long-poll before enqueueing command
    const pollPromise = httpRequest({
      port: status.port,
      method: 'GET',
      path: '/poll?timeout=5000&placeName=DemoPlace',
    });

    const cmdPromise = bridge.sendCommand('read_script', { path: 'ServerScriptService/Main' }, 5000);
    const polled = await pollPromise;
    assert.equal(polled.status, 200);
    assert.equal(polled.json.command.action, 'read_script');
    assert.equal(polled.json.command.params.path, 'ServerScriptService/Main');

    const postRes = await httpRequest({
      port: status.port,
      method: 'POST',
      path: '/result',
      body: { id: polled.json.command.id, ok: true, data: { source: 'print("hello")' } },
    });
    assert.equal(postRes.status, 200);

    const finalRes = await cmdPromise;
    assert.equal(finalRes.ok, true);
    assert.equal(finalRes.data.source, 'print("hello")');
  } finally {
    await bridge.close();
  }
});
