// MCP app connectors: connect the AI to any app that has an MCP server (Blender, Godot, files,
// browsers, Git, databases, Windows apps...). Servers run locally, so they keep working offline.
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const { spawn } = require('child_process');

let D = null; // { dataDir, settings(), save(patch), send }
const S = () => D.settings();
const IS_WIN = process.platform === 'win32';
const conns = new Map(); // id -> { client, transport, tools, status, error, log }

// Ready-made connectors. kind npm = installed with npm into the app's data folder and run with the
// app's own Node (no Node needed after install); kind uv = Python server installed with uv.
const PRESETS = [
  { id: 'files', name: 'Files', icon: '📁', kind: 'npm', pkg: '@modelcontextprotocol/server-filesystem', bin: 'mcp-server-filesystem', args: ['{projects}', '{home}'],
    desc: 'Read, write, search and move files in your projects and home folder.' },
  { id: 'desktop', name: 'Desktop Commander', icon: '🖥', kind: 'npm', pkg: '@wonderwhy-er/desktop-commander', bin: 'desktop-commander', args: [],
    desc: 'Terminal, long-running processes, file search and edits across the whole PC.' },
  { id: 'windows', name: 'Windows apps', icon: '🪟', kind: 'uv', pkg: 'windows-mcp', args: [],
    desc: 'Use any Windows app: read its buttons and fields, click, type, switch windows, launch apps.' },
  { id: 'blender', name: 'Blender', icon: '🧊', kind: 'uv', pkg: 'mcp-for-blender', args: [],
    desc: 'Build and edit 3D scenes, models and materials in Blender. Also install the Blender add-on (addon.py from the blender-mcp project) and press "Connect" in Blender.' },
  { id: 'godot', name: 'Godot', icon: '🎮', kind: 'npm', pkg: '@coding-solo/godot-mcp', bin: 'godot-mcp', args: [], env: { GODOT_PATH: '{godot}' },
    desc: 'Run Godot projects, read debug output, create scenes and nodes.' },
  { id: 'browser', name: 'Browser', icon: '🌐', kind: 'npm', pkg: '@playwright/mcp', bin: 'playwright-mcp', args: ['--browser', 'msedge'],
    desc: 'Drive a real browser: open pages, click, fill forms, read content (uses Microsoft Edge).' },
  { id: 'git', name: 'Git', icon: '🌿', kind: 'uv', pkg: 'mcp-server-git', args: ['--repository', '{projects}'],
    desc: 'Status, diffs, commits, branches and history of your project repositories.' },
  { id: 'sqlite', name: 'SQLite database', icon: '🗄', kind: 'uv', pkg: 'mcp-server-sqlite', args: ['--db-path', '{data}/mcp/data.db'],
    desc: 'Create tables, run SQL queries and keep data for your apps and games.' },
  { id: 'memory', name: 'Memory', icon: '🧠', kind: 'npm', pkg: '@modelcontextprotocol/server-memory', bin: 'mcp-server-memory', args: [], env: { MEMORY_FILE_PATH: '{data}/mcp/memory.json' },
    desc: 'A knowledge graph the AI keeps between chats (people, projects, facts).' },
  { id: 'thinking', name: 'Step-by-step thinking', icon: '🪜', kind: 'npm', pkg: '@modelcontextprotocol/server-sequential-thinking', bin: 'mcp-server-sequential-thinking', args: [],
    desc: 'Helps smaller models plan and revise multi-step solutions.' },
];

function init(deps) { D = deps; }
const servers = () => S().mcpServers || [];
const saveServers = (list) => D.save({ mcpServers: list });
const npmDir = () => path.join(D.dataDir, 'mcp', 'node');

function fill(v) {
  const home = require('os').homedir();
  return String(v).replace(/\{projects\}/g, S().workspace || home).replace(/\{home\}/g, home).replace(/\{data\}/g, D.dataDir)
    .replace(/\{godot\}/g, S().godotPath || '');
}

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { shell: IS_WIN, windowsHide: true, env: { ...process.env, ...(opts.env || {}) }, cwd: opts.cwd });
    let out = '';
    const on = (d) => { out += d; const l = String(d).trim().split('\n').pop(); if (l && opts.log) opts.log(l.slice(0, 160)); };
    p.stdout.on('data', on); p.stderr.on('data', on);
    p.on('error', (e) => reject(e.code === 'ENOENT' ? Object.assign(new Error(`${cmd} is not installed`), { missing: cmd }) : e));
    p.on('close', (c) => (c === 0 ? resolve(out) : reject(Object.assign(new Error(`${cmd} ${args.join(' ')} failed (exit ${c}): ${out.trim().split('\n').slice(-3).join(' ')}`), { missing: /is not recognized as|command not found/i.test(out) ? cmd : '' }))));
  });
}
async function has(cmd) { try { await run(cmd, ['--version']); return true; } catch { return false; } }

// what the user must install once (Node.js for npm connectors, uv for Python ones)
async function prereqs() { return { npm: await has('npm'), uv: await has('uv') }; }
const PREREQ_WINGET = { npm: 'OpenJS.NodeJS.LTS', uv: 'astral-sh.uv' };
async function installPrereq(which, log = () => {}) {
  if (!PREREQ_WINGET[which]) throw new Error('Unknown tool ' + which);
  if (!IS_WIN) throw new Error(`Install ${which === 'npm' ? 'Node.js' : 'uv'} with your package manager.`);
  log(`Installing ${which === 'npm' ? 'Node.js' : 'uv'} with winget…`);
  await run('winget', ['install', '-e', '--id', PREREQ_WINGET[which], '--accept-package-agreements', '--accept-source-agreements', '--silent'], { log });
  return true;
}

async function npmBinPath(pkg, bin) {
  const pj = JSON.parse(await fsp.readFile(path.join(npmDir(), 'node_modules', ...pkg.split('/'), 'package.json'), 'utf8'));
  const rel = typeof pj.bin === 'string' ? pj.bin : (pj.bin || {})[bin] || Object.values(pj.bin || {})[0];
  if (!rel) throw new Error(pkg + ' has no program to run');
  return path.join(npmDir(), 'node_modules', ...pkg.split('/'), rel);
}

// install a ready-made connector once; afterwards it runs offline
async function installPreset(id, log = () => {}) {
  const p = PRESETS.find((x) => x.id === id); if (!p) throw new Error('Unknown connector ' + id);
  let cfg;
  if (p.kind === 'npm') {
    await fsp.mkdir(npmDir(), { recursive: true });
    if (!fs.existsSync(path.join(npmDir(), 'package.json'))) await fsp.writeFile(path.join(npmDir(), 'package.json'), '{"name":"llm-studio-mcp","private":true}');
    log(`Installing ${p.pkg}…`);
    await run('npm', ['install', '--no-audit', '--no-fund', '--prefix', npmDir(), p.pkg], { log });
    const js = await npmBinPath(p.pkg, p.bin);
    // run with the app's own Node (Electron as Node), so Node.js isn't needed after installing
    cfg = { command: '{node}', args: [js, ...p.args], env: { ...(p.env || {}) } };
  } else {
    log(`Installing ${p.pkg} (Python)…`);
    await run('uv', ['tool', 'install', '--force', p.pkg], { log });
    cfg = { command: 'uvx', args: ['--offline', p.pkg, ...p.args], env: { ...(p.env || {}) } };
  }
  const list = servers().filter((s) => s.id !== p.id);
  list.push({ id: p.id, name: p.name, icon: p.icon, preset: p.id, enabled: true, ...cfg });
  saveServers(list);
  await connect(p.id).catch(() => {});
  return status();
}

// add your own: {name, command, args, env} for a local program, or {name, url} for a local web server
function addServer(s) {
  const id = String(s.id || s.name || 'server').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'server';
  if (!s.command && !s.url) throw new Error('Give a command to run or a URL');
  const args = Array.isArray(s.args) ? s.args.map(String) : String(s.args || '').match(/"[^"]*"|\S+/g)?.map((a) => a.replace(/^"|"$/g, '')) || [];
  const list = servers().filter((x) => x.id !== id);
  list.push({ id, name: s.name || id, icon: s.icon || '🔌', enabled: true, command: s.command || '', args, env: s.env || {}, url: s.url || '' });
  saveServers(list);
  return id;
}
// paste the standard {"mcpServers": {...}} JSON used by other AI apps
function importJson(text) {
  const j = JSON.parse(text); const m = j.mcpServers || j.servers || j;
  const ids = [];
  for (const [name, c] of Object.entries(m)) { if (c && (c.command || c.url)) ids.push(addServer({ name, command: c.command, args: c.args, env: c.env, url: c.url || c.serverUrl })); }
  if (!ids.length) throw new Error('No servers found in that JSON');
  return ids;
}
async function removeServer(id) { await disconnect(id); saveServers(servers().filter((s) => s.id !== id)); return status(); }
async function setEnabled(id, on) {
  saveServers(servers().map((s) => (s.id === id ? { ...s, enabled: !!on } : s)));
  if (on) await connect(id).catch(() => {}); else await disconnect(id);
  return status();
}

function toolName(sid, tool) {
  const n = `mcp_${sid}_${tool}`.replace(/[^a-zA-Z0-9_-]/g, '_');
  return n.length <= 64 ? n : n.slice(0, 55) + '_' + Math.abs([...n].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)).toString(36).slice(0, 8);
}

async function connect(id) {
  const s = servers().find((x) => x.id === id); if (!s) throw new Error('No connector ' + id);
  await disconnect(id);
  const st = { status: 'connecting', tools: [], error: '', log: '' };
  conns.set(id, st); D.send('mcp-status', status());
  try {
    const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
    let transport;
    if (s.url) {
      const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
      transport = new StreamableHTTPClientTransport(new URL(s.url));
    } else {
      const { StdioClientTransport, getDefaultEnvironment } = require('@modelcontextprotocol/sdk/client/stdio.js');
      const env = Object.fromEntries(Object.entries(s.env || {}).map(([k, v]) => [k, fill(v)]));
      let command = s.command, args = (s.args || []).map(fill);
      if (command === '{node}') { command = process.execPath; env.ELECTRON_RUN_AS_NODE = '1'; }
      transport = new StdioClientTransport({ command, args, env: { ...getDefaultEnvironment(), ...process.env, ...env }, stderr: 'pipe' });
      if (transport.stderr) transport.stderr.on('data', (d) => { st.log = (st.log + d).slice(-4000); });
    }
    const client = new Client({ name: 'local-llm-studio', version: '1.0' }, { capabilities: {} });
    await Promise.race([client.connect(transport), new Promise((_, rej) => setTimeout(() => rej(new Error('did not answer within 60 s')), 60000))]);
    const tools = [];
    let cursor;
    do { const r = await client.listTools(cursor ? { cursor } : {}); tools.push(...r.tools); cursor = r.nextCursor; } while (cursor);
    Object.assign(st, { client, transport, status: 'connected', tools: tools.map((t) => ({ ...t, fullName: toolName(id, t.name) })) });
    transport.onclose = () => { if (conns.get(id) === st) { st.status = 'stopped'; D.send('mcp-status', status()); } };
  } catch (e) {
    st.status = 'error'; st.error = String(e.message || e).slice(0, 400) + (st.log ? ' — ' + st.log.trim().split('\n').slice(-2).join(' ').slice(0, 300) : '');
  }
  D.send('mcp-status', status());
  return status();
}
async function disconnect(id) {
  const c = conns.get(id); conns.delete(id);
  if (c && c.client) { try { await c.client.close(); } catch {} }
}
async function connectAll() { await Promise.all(servers().filter((s) => s.enabled !== false).map((s) => connect(s.id).catch(() => {}))); return status(); }
async function closeAll() { await Promise.all([...conns.keys()].map(disconnect)); }

function status() {
  return servers().map((s) => {
    const c = conns.get(s.id) || {};
    return { id: s.id, name: s.name, icon: s.icon || '🔌', enabled: s.enabled !== false, preset: s.preset || '', command: s.url ? s.url : [s.command === '{node}' ? 'node' : s.command, ...(s.args || [])].join(' '),
      status: s.enabled === false ? 'off' : c.status || 'stopped', error: c.error || '', tools: (c.tools || []).map((t) => ({ name: t.name, description: (t.description || '').slice(0, 200) })) };
  });
}

// tool schemas for the model (all connected servers, or just the ones named)
function schemas(only) {
  const out = [];
  for (const [id, c] of conns) {
    if (c.status !== 'connected' || (only && !only.includes(id))) continue;
    const s = servers().find((x) => x.id === id) || {};
    for (const t of c.tools) out.push({ type: 'function', function: { name: t.fullName, description: `[${s.name || id} app] ${t.description || t.name}`.slice(0, 1000), parameters: t.inputSchema && t.inputSchema.type ? t.inputSchema : { type: 'object', properties: {} } } });
  }
  return out;
}
const isMcpTool = (name) => /^mcp_/.test(name);
function findTool(name) { for (const [id, c] of conns) { const t = (c.tools || []).find((x) => x.fullName === name); if (t) return { id, c, t }; } return null; }
// risky-looking app actions ask first (unless auto-approve is on)
function danger(name) {
  const f = findTool(name); if (!f) return null;
  const a = f.t.annotations || {};
  if (a.readOnlyHint) return null;
  if (a.destructiveHint || /delete|remove|kill|drop|write|move|exec|run|shell|command|install|commit|push|click|type|send/i.test(f.t.name)) return `use ${f.t.name} in ${f.id}`;
  return null;
}
async function call(name, args) {
  const f = findTool(name);
  if (!f) return `Error: the app connector for ${name} isn't connected. Open 🔌 Connectors and connect it.`;
  const r = await f.c.client.callTool({ name: f.t.name, arguments: args || {} }, undefined, { timeout: 10 * 60 * 1000 });
  const texts = [], images = [];
  for (const p of r.content || []) {
    if (p.type === 'text') texts.push(p.text);
    else if (p.type === 'image') images.push(`data:${p.mimeType};base64,${p.data}`);
    else if (p.type === 'resource' && p.resource) texts.push(p.resource.text || `[${p.resource.uri}]`);
    else texts.push(JSON.stringify(p).slice(0, 2000));
  }
  if (r.structuredContent && !texts.length) texts.push(JSON.stringify(r.structuredContent, null, 1));
  const text = (r.isError ? 'Error: ' : '') + (texts.join('\n') || (images.length ? 'Image returned.' : 'Done.'));
  return images.length ? { text, image: images[0], show: true, see: true } : text;
}

module.exports = { init, PRESETS, prereqs, installPrereq, installPreset, addServer, importJson, removeServer, setEnabled, connect, connectAll, closeAll, status, schemas, isMcpTool, call, danger };
