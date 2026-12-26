'use strict';

const { EventEmitter } = require('events');

const SUPPORTED_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const MAX_STDIO_BUFFER_BYTES = 16 * 1024 * 1024;

function checkJsonType(expected, value) {
  if (expected === 'array') return Array.isArray(value);
  if (expected === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value);
  if (expected === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (expected === 'integer') return typeof value === 'number' && Number.isInteger(value);
  if (expected === 'boolean') return typeof value === 'boolean';
  if (expected === 'string') return typeof value === 'string';
  if (expected === 'null') return value === null;
  return true;
}

function validateToolArgs(schema, args) {
  if (!schema || typeof schema !== 'object') return null;
  if (Array.isArray(schema.required)) {
    for (const key of schema.required) {
      if (args[key] === undefined || args[key] === null) {
        return `Missing required argument "${key}".`;
      }
    }
  }
  const props = schema.properties && typeof schema.properties === 'object' ? schema.properties : null;
  if (!props) return null;

  for (const [key, spec] of Object.entries(props)) {
    if (args[key] === undefined || !spec || typeof spec !== 'object') continue;
    const val = args[key];
    if (spec.type && !checkJsonType(spec.type, val)) {
      return `Argument "${key}" must be of type "${spec.type}".`;
    }
    if (Array.isArray(spec.enum) && !spec.enum.includes(val)) {
      return `Argument "${key}" must be one of: ${spec.enum.join(', ')}.`;
    }
    if (spec.type === 'array' && Array.isArray(val) && spec.items && spec.items.type) {
      for (let i = 0; i < val.length; i++) {
        if (!checkJsonType(spec.items.type, val[i])) {
          return `Argument "${key}[${i}]" must be of type "${spec.items.type}".`;
        }
      }
    }
  }
  return null;
}

function createTextContent(text) {
  return { type: 'text', text: typeof text === 'string' ? text : JSON.stringify(text, null, 2) };
}

function formatToolResult(payload, isError = false) {
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2);
  const res = { content: [createTextContent(text)] };
  if (isError) res.isError = true;
  return res;
}

class McpServer {
  constructor({ name, version, instructions = '' }) {
    this.name = name;
    this.version = version;
    this.instructions = instructions;
    this.logLevel = 'info';
    this.tools = new Map();
    this.resources = new Map();
    this.prompts = new Map();
  }

  registerTool(toolDef) {
    this.tools.set(toolDef.name, toolDef);
  }

  registerResource(resourceDef) {
    this.resources.set(resourceDef.uri, resourceDef);
  }

  registerPrompt(promptDef) {
    this.prompts.set(promptDef.name, promptDef);
  }

  async handleMessage(request) {
    if (!request || typeof request !== 'object' || Array.isArray(request)) {
      return {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Invalid Request' },
      };
    }

    const { method, id } = request;
    const params = request.params && typeof request.params === 'object' ? request.params : {};
    const isNotification = id === undefined;

    if (typeof method !== 'string') {
      return isNotification
        ? null
        : { jsonrpc: '2.0', id, error: { code: -32600, message: 'Invalid Request: missing method' } };
    }

    if (method.startsWith('notifications/')) {
      return null;
    }

    try {
      switch (method) {
        case 'initialize': {
          const requested = typeof params.protocolVersion === 'string'
            ? params.protocolVersion
            : '2024-11-05';
          const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
            ? requested
            : SUPPORTED_PROTOCOL_VERSIONS[0];
          const result = {
            protocolVersion,
            capabilities: {
              tools: { listChanged: false },
              resources: { subscribe: false, listChanged: false },
              prompts: { listChanged: false },
              logging: {},
            },
            serverInfo: {
              name: this.name,
              version: this.version,
            },
          };
          if (this.instructions) result.instructions = this.instructions;
          return { jsonrpc: '2.0', id, result };
        }

        case 'initialized':
          return null;

        case 'ping':
          return isNotification ? null : { jsonrpc: '2.0', id, result: {} };

        case 'logging/setLevel': {
          const validLevels = new Set(['debug', 'info', 'notice', 'warning', 'error', 'critical', 'alert', 'emergency']);
          if (typeof params.level === 'string' && validLevels.has(params.level)) {
            this.logLevel = params.level;
          }
          return isNotification ? null : { jsonrpc: '2.0', id, result: {} };
        }

        case 'completion/complete':
          return isNotification
            ? null
            : { jsonrpc: '2.0', id, result: { completion: { values: [], total: 0, hasMore: false } } };

        case 'resources/templates/list':
          return isNotification ? null : { jsonrpc: '2.0', id, result: { resourceTemplates: [] } };

        case 'tools/list': {
          const tools = Array.from(this.tools.values()).map((t) => {
            const entry = {
              name: t.name,
              description: t.description,
              inputSchema: t.inputSchema,
            };
            if (t.annotations) entry.annotations = t.annotations;
            return entry;
          });
          return { jsonrpc: '2.0', id, result: { tools } };
        }

        case 'tools/call': {
          const toolName = params.name;
          const args = params.arguments === undefined ? {} : params.arguments;
          if (typeof toolName !== 'string' || !this.tools.has(toolName)) {
            return {
              jsonrpc: '2.0',
              id,
              error: { code: -32602, message: `Unknown tool: ${String(toolName)}` },
            };
          }
          if (typeof args !== 'object' || Array.isArray(args) || args === null) {
            return {
              jsonrpc: '2.0',
              id,
              result: formatToolResult({ ok: false, error: 'Tool arguments must be a JSON object.' }, true),
            };
          }
          const tool = this.tools.get(toolName);
          const argErr = validateToolArgs(tool.inputSchema, args);
          if (argErr) {
            return {
              jsonrpc: '2.0',
              id,
              result: formatToolResult({ ok: false, error: argErr }, true),
            };
          }
          try {
            const output = await tool.handler(args);
            if (output && Array.isArray(output.content)) {
              return { jsonrpc: '2.0', id, result: output };
            }
            const isErr = Boolean(output && output.ok === false);
            return { jsonrpc: '2.0', id, result: formatToolResult(output, isErr) };
          } catch (err) {
            return {
              jsonrpc: '2.0',
              id,
              result: formatToolResult(
                { ok: false, error: err instanceof Error ? err.message : String(err) },
                true
              ),
            };
          }
        }

        case 'resources/list': {
          const resources = Array.from(this.resources.values()).map((r) => ({
            uri: r.uri,
            name: r.name,
            description: r.description,
            mimeType: r.mimeType,
          }));
          return { jsonrpc: '2.0', id, result: { resources } };
        }

        case 'resources/read': {
          const uri = params.uri;
          if (typeof uri !== 'string' || !this.resources.has(uri)) {
            return {
              jsonrpc: '2.0',
              id,
              error: { code: -32602, message: `Unknown resource URI: ${String(uri)}` },
            };
          }
          const resDef = this.resources.get(uri);
          const text = await resDef.read();
          return {
            jsonrpc: '2.0',
            id,
            result: {
              contents: [{ uri: resDef.uri, mimeType: resDef.mimeType, text }],
            },
          };
        }

        case 'prompts/list': {
          const prompts = Array.from(this.prompts.values()).map((p) => ({
            name: p.name,
            description: p.description,
            arguments: p.arguments || [],
          }));
          return { jsonrpc: '2.0', id, result: { prompts } };
        }

        case 'prompts/get': {
          const name = params.name;
          const args = params.arguments && typeof params.arguments === 'object' ? params.arguments : {};
          if (typeof name !== 'string' || !this.prompts.has(name)) {
            return {
              jsonrpc: '2.0',
              id,
              error: { code: -32602, message: `Unknown prompt: ${String(name)}` },
            };
          }
          const promptDef = this.prompts.get(name);
          const built = await promptDef.get(args);
          return { jsonrpc: '2.0', id, result: built };
        }

        default:
          return isNotification
            ? null
            : { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
      }
    } catch (err) {
      return isNotification
        ? null
        : {
            jsonrpc: '2.0',
            id,
            error: { code: -32603, message: err instanceof Error ? err.message : String(err) },
          };
    }
  }

  startStdio({ input = process.stdin, output = process.stdout } = {}) {
    const controller = new EventEmitter();
    let buffer = Buffer.alloc(0);
    let closed = false;

    const writeResponse = (msg, useHeaderFraming) => {
      if (!msg) return;
      const body = JSON.stringify(msg);
      if (useHeaderFraming) {
        const len = Buffer.byteLength(body, 'utf8');
        output.write(`Content-Length: ${len}\r\n\r\n${body}`);
      } else {
        output.write(body + '\n');
      }
    };

    const dispatchRaw = (rawText, useHeaderFraming) => {
      const trimmed = rawText.trim();
      if (!trimmed) return;

      let parsed;
      try {
        parsed = JSON.parse(trimmed);
      } catch (err) {
        writeResponse(
          { jsonrpc: '2.0', id: null, error: { code: -32700, message: `Parse error: ${err.message}` } },
          useHeaderFraming
        );
        return;
      }

      if (Array.isArray(parsed)) {
        if (parsed.length === 0) {
          writeResponse(
            { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } },
            useHeaderFraming
          );
          return;
        }
        Promise.all(parsed.map((item) => this.handleMessage(item)))
          .then((responses) => {
            const nonNull = responses.filter(Boolean);
            if (nonNull.length > 0) writeResponse(nonNull, useHeaderFraming);
          })
          .catch((err) => {
            process.stderr.write(`[roblox-studio-mcp] Unhandled batch error: ${err.message}\n`);
          });
        return;
      }

      Promise.resolve(this.handleMessage(parsed))
        .then((res) => writeResponse(res, useHeaderFraming))
        .catch((err) => {
          process.stderr.write(`[roblox-studio-mcp] Unhandled dispatch error: ${err.message}\n`);
        });
    };

    const drainBuffer = () => {
      while (buffer.length > 0) {
        // Skip leading whitespace before detecting framing mode
        let start = 0;
        while (start < buffer.length && (buffer[start] === 0x20 || buffer[start] === 0x09 || buffer[start] === 0x0d || buffer[start] === 0x0a)) {
          start++;
        }
        if (start > 0) {
          buffer = buffer.subarray(start);
          if (buffer.length === 0) return;
        }

        // LSP-style header framing (supports Content-Type before Content-Length and vice versa)
        const headPreview = buffer.subarray(0, 32).toString('ascii').toLowerCase();
        if (headPreview.startsWith('content-length:') || headPreview.startsWith('content-type:')) {
          let headerEnd = buffer.indexOf('\r\n\r\n');
          let sepLen = 4;
          if (headerEnd === -1) {
            headerEnd = buffer.indexOf('\n\n');
            sepLen = 2;
          }
          if (headerEnd === -1) return;

          const headerStr = buffer.subarray(0, headerEnd).toString('ascii');
          const match = /(?:^|\r?\n)content-length:\s*(\d+)/i.exec(headerStr);
          if (!match) {
            buffer = buffer.subarray(headerEnd + sepLen);
            writeResponse(
              { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error: missing Content-Length header' } },
              true
            );
            continue;
          }
          const contentLen = Number(match[1]);
          if (!Number.isFinite(contentLen) || contentLen < 0 || contentLen > MAX_STDIO_BUFFER_BYTES) {
            buffer = buffer.subarray(headerEnd + sepLen);
            writeResponse(
              { jsonrpc: '2.0', id: null, error: { code: -32600, message: `Invalid Content-Length: ${match[1]}` } },
              true
            );
            continue;
          }
          const bodyStart = headerEnd + sepLen;
          if (buffer.length < bodyStart + contentLen) return;

          const bodyText = buffer.subarray(bodyStart, bodyStart + contentLen).toString('utf8');
          buffer = buffer.subarray(bodyStart + contentLen);
          dispatchRaw(bodyText, true);
          continue;
        }

        // Standard MCP newline-delimited JSON framing
        const nlIdx = buffer.indexOf(0x0a);
        if (nlIdx === -1) return;

        const lineText = buffer.subarray(0, nlIdx).toString('utf8');
        buffer = buffer.subarray(nlIdx + 1);
        dispatchRaw(lineText, false);
      }
    };

    const onData = (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
      if (buffer.length + buf.length > MAX_STDIO_BUFFER_BYTES) {
        buffer = Buffer.alloc(0);
        writeResponse(
          { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Message exceeds 16 MiB stdio buffer limit' } },
          false
        );
        return;
      }
      buffer = Buffer.concat([buffer, buf]);
      drainBuffer();
    };

    const onEnd = () => {
      if (buffer.length > 0) {
        const rest = buffer.toString('utf8').trim();
        buffer = Buffer.alloc(0);
        if (rest && !rest.toLowerCase().startsWith('content-length:')) {
          dispatchRaw(rest, false);
        }
      }
      controller.close();
    };

    controller.close = () => {
      if (closed) return;
      closed = true;
      input.off('data', onData);
      input.off('end', onEnd);
      controller.emit('close');
    };

    input.on('data', onData);
    input.on('end', onEnd);
    return controller;
  }
}

module.exports = {
  McpServer,
  SUPPORTED_PROTOCOL_VERSIONS,
  formatToolResult,
  validateToolArgs,
};
