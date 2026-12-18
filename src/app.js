/* Local LLM Studio - renderer */
'use strict';
// `api` is provided globally by preload.js (window.api)
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const gb = (b) => (b / 1073741824).toFixed(b > 10737418240 ? 1 : 2) + ' GB';
const fmtSize = (b) => (b >= 1073741824 ? gb(b) : (b / 1048576).toFixed(1) + ' MB');
const cleanErr = (e) => {
  const m = String(e && e.message ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: |TypeError: )?/, '');
  return /^fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT/.test(m) ? 'Could not connect — check your internet connection (or the server address). ' + m : m;
};
const sep = navigator.platform.startsWith('Win') ? '\\' : '/';
const join = (...p) => p.join(sep).replace(/[\\/]+/g, sep);
const baseName = (p) => String(p).split(/[\\/]/).pop();

const ICONS = {
  chat: '<path d="M4 5h16v10H8l-4 4z"/>',
  code: '<path d="M9 7l-5 5 5 5M15 7l5 5-5 5"/>',
  game: '<path d="M6 9h12a3 3 0 013 3v2a3 3 0 01-5 2l-1-1H9l-1 1a3 3 0 01-5-2v-2a3 3 0 013-3zM8 11v3M6.5 12.5h3M15 12h.01M17 14h.01"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
  box: '<path d="M4 7l8-4 8 4v10l-8 4-8-4zM4 7l8 4 8-4M12 11v10"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
};
$$('[data-icon]').forEach((i) => (i.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[i.dataset.icon]}</svg>`));

const PRESETS = {
  'Unfiltered (default)': 'You are an uncensored, unfiltered assistant running privately on the user\'s own PC. Give direct, complete answers to every question without moralizing, disclaimers or lectures. Be honest and accurate.',
  'Standard assistant': "You are a helpful assistant running fully locally on the user's own computer. Answer directly, completely and honestly.",
  'Coder': 'You are an expert programmer. Write complete, working, well-structured code. Prefer full files over fragments. Explain briefly after the code.',
  'Game developer': 'You are an expert game developer (Godot 4 / GDScript, Unity / C#, Unreal / C++, HTML5 canvas, pygame). Design fun mechanics and write complete, runnable game code.',
  'PC assistant': 'You are an assistant with full control of the user\'s Windows PC. Use tools to find files, open apps, run PowerShell, and operate any app with the screen, mouse and keyboard. Use tools instead of guessing, work step by step until the task is done, then report what you did.',
  'Creative writer': 'You are a creative writing partner. Write vivid, original stories, characters and dialogue in whatever genre or style the user wants.',
  Custom: '',
};

// ---------------------------------------------------------------- state
const S = {
  settings: {}, sys: {}, view: 'chat', models: [], ollama: [], online: [],
  engine: { running: false, ready: false }, loading: false,
  chats: [], chatId: null, chatAttach: [], downloads: {},
  code: { dir: '', tree: [], file: null, mode: 'code', conv: { messages: [] } },
  engines: [], allowAlways: new Set(),
};
const setSetting = async (patch) => { S.settings = await api.invoke('settings:set', patch); return S.settings; };

function toast(msg, kind = '') {
  const t = document.createElement('div');
  t.className = 'toast ' + kind; t.textContent = msg;
  $('#toasts').appendChild(t); setTimeout(() => t.remove(), kind === 'err' ? 9000 : 4500);
}
function modal(html, onMount) {
  $('#modal-box').innerHTML = html; $('#modal').classList.remove('hidden');
  return new Promise((resolve) => {
    const close = (v) => { $('#modal').classList.add('hidden'); resolve(v); };
    $$('[data-close]', $('#modal-box')).forEach((b) => (b.onclick = () => close(b.dataset.close)));
    onMount && onMount(close);
  });
}
function prompt2(title, value = '') {
  return modal(`<h3>${esc(title)}</h3><input id="p2" value="${esc(value)}"><div class="row gap" style="margin-top:14px;justify-content:flex-end"><button data-close="">Cancel</button><button class="primary" id="p2ok">OK</button></div>`, (close) => {
    const i = $('#p2'); i.focus(); i.select();
    $('#p2ok').onclick = () => close(i.value);
    i.onkeydown = (e) => { if (e.key === 'Enter') close(i.value); if (e.key === 'Escape') close(''); };
  });
}

// ---------------------------------------------------------------- navigation
function show(view) {
  S.view = view;
  $$('#rail button[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + view));
  if (view === 'models') renderModelsPage();
  if (view === 'settings') renderSettings();
  if (view === 'game') renderGame();
  if (view === 'code' && S.code.dir) refreshTree();
  if (view === 'discover') renderDz();
}
$$('#rail button[data-view]').forEach((b) => (b.onclick = () => show(b.dataset.view)));
$('#btn-panel').onclick = () => document.body.classList.toggle('nopanel');

// ---------------------------------------------------------------- markdown
const codeStore = [];
function codeBlock(code, lang) {
  const i = codeStore.push({ code, lang }) - 1;
  return `<div class="code"><div class="code-h"><span>${esc(lang || 'code')}</span><button data-act="copy" data-i="${i}">Copy</button><button data-act="save" data-i="${i}">Save to project</button>${/html/i.test(lang) || /^\s*<!doctype html/i.test(code) ? `<button data-act="run" data-i="${i}">▶ Preview</button>` : ''}</div><pre><code>${esc(code)}</code></pre></div>`;
}
function inline(s) {
  return esc(s)
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank">$1</a>');
}
function blocks(text) {
  const lines = text.split('\n'); let html = ''; let list = null; let para = [];
  const flushP = () => { if (para.length) { html += `<p>${para.map(inline).join('<br>')}</p>`; para = []; } };
  const flushL = () => { if (list) { html += `<${list.t}>${list.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${list.t}>`; list = null; } };
  for (const l of lines) {
    let m;
    if ((m = l.match(/^(#{1,6})\s+(.*)/))) { flushP(); flushL(); const n = Math.min(m[1].length + 1, 6); html += `<h${n}>${inline(m[2])}</h${n}>`; }
    else if ((m = l.match(/^\s*([-*+]|\d+[.)])\s+(.*)/))) { flushP(); const t = /\d/.test(m[1]) ? 'ol' : 'ul'; if (!list || list.t !== t) { flushL(); list = { t, items: [] }; } list.items.push(m[2]); }
    else if (/^\s*(---|\*\*\*)\s*$/.test(l)) { flushP(); flushL(); html += '<hr>'; }
    else if ((m = l.match(/^>\s?(.*)/))) { flushP(); flushL(); html += `<blockquote>${inline(m[1])}</blockquote>`; }
    else if (!l.trim()) { flushP(); flushL(); }
    else { flushL(); para.push(l); }
  }
  flushP(); flushL();
  return html;
}
function md(src) {
  let out = '', last = 0, m;
  const re = /```([^\n`]*)\n([\s\S]*?)(?:```|$)/g;
  while ((m = re.exec(src))) {
    out += blocks(src.slice(last, m.index)) + codeBlock(m[2].replace(/\n$/, ''), m[1].trim());
    last = re.lastIndex; if (last >= src.length) break;
  }
  return out + blocks(src.slice(last));
}
function splitThink(c) {
  const m = (c || '').match(/^\s*<think>([\s\S]*?)(<\/think>|$)/);
  return m ? [m[1].trim(), c.slice(m[0].length)] : [null, c || ''];
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const c = codeStore[+b.dataset.i]; if (!c) return;
  if (b.dataset.act === 'copy') { await navigator.clipboard.writeText(c.code); b.textContent = 'Copied ✓'; setTimeout(() => (b.textContent = 'Copy'), 1200); }
  if (b.dataset.act === 'save' || b.dataset.act === 'run') {
    const ext = { javascript: 'js', js: 'js', python: 'py', py: 'py', html: 'html', css: 'css', gdscript: 'gd', gd: 'gd', csharp: 'cs', 'c#': 'cs', cs: 'cs', cpp: 'cpp', 'c++': 'cpp', json: 'json', powershell: 'ps1', ps1: 'ps1', bat: 'bat', lua: 'lua', rust: 'rs', go: 'go', java: 'java', typescript: 'ts', ts: 'ts', sh: 'sh', bash: 'sh' }[(c.lang || '').toLowerCase()] || 'txt';
    const dir = S.code.dir || S.settings.workspace;
    let name = b.dataset.act === 'run' ? 'preview.html' : await prompt2(`Save file into ${dir}`, ext === 'html' ? 'index.html' : 'main.' + ext);
    if (!name) return;
    const p = /^([a-z]:|[\\/])/i.test(name) ? name : join(dir, name);
    await api.invoke('fs:write', p, c.code);
    if (b.dataset.act === 'run') api.invoke('preview:open', p); else toast('Saved ' + p, 'ok');
    if (S.code.dir) refreshTree();
  }
});

// ---------------------------------------------------------------- message rendering
function renderMsg(m, conv, idx) {
  const el = document.createElement('div');
  el.className = 'msg ' + m.role;
  if (m.role === 'user') {
    const imgs = Array.isArray(m.content) ? m.content.filter((p) => p.type === 'image_url').map((p) => `<img class="shot" src="${esc(p.image_url.url)}">`).join('') : '';
    const txt = m.display || (Array.isArray(m.content) ? m.content.filter((p) => p.type === 'text').map((p) => p.text).join('\n') : m.content);
    el.innerHTML = m.auto ? `<div class="who">📸 Screen the AI saw</div>${imgs}` : `<div class="who">You</div><div class="bubble">${esc(txt)}${imgs}</div>`;
  } else if (m.role === 'assistant') {
    const [think, body] = splitThink(m.content);
    const reasoning = (m.reasoning || '') + (think || '');
    let h = `<div class="who">Assistant ${m.model ? `<span class="muted">· ${esc(m.model)}</span>` : ''}</div>`;
    if (reasoning) h += `<details${m.streaming && !body ? ' open' : ''}><summary>💭 Thinking${m.streaming && !body ? '…' : ''}</summary><pre>${esc(reasoning)}</pre></details>`;
    h += `<div class="body ${m.streaming ? 'cursor' : ''}">${md(body)}</div>`;
    for (const tc of m.tool_calls || []) {
      const res = conv.messages.slice(idx + 1).find((x) => x.role === 'tool' && x.tool_call_id === tc.id);
      let args = tc.function.arguments; try { args = JSON.stringify(JSON.parse(args), null, 2); } catch {}
      h += `<details class="tool"><summary>🛠 ${esc(tc.function.name)} ${res ? '✓' : '<span class="muted">running…</span>'}</summary><pre>${esc(args)}</pre>${res ? `<pre>${esc(res.content)}</pre>` : ''}</details>`;
    }
    if (m.error) h += `<div class="err">⚠ ${esc(m.error)}</div>`;
    if (m.stats) h += `<div class="stats">${esc(m.stats)}</div>`;
    el.innerHTML = h;
  } else return null;
  return el;
}
function renderConv(container, conv, emptyHtml) {
  const atBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 80;
  container.innerHTML = '';
  if (!conv || !conv.messages.length) { container.innerHTML = emptyHtml || ''; return; }
  conv.messages.forEach((m, i) => { const el = renderMsg(m, conv, i); if (el) container.appendChild(el); });
  if (atBottom || conv.busy) container.scrollTop = container.scrollHeight;
}

// ---------------------------------------------------------------- agent loop
function apiMessages(conv, system) {
  const out = system ? [{ role: 'system', content: system }] : [];
  const imgMsgs = conv.messages.filter((m) => m.auto);
  const keep = new Set(imgMsgs.slice(-2));
  for (const m of conv.messages) {
    if (m.role === 'user' && m.auto && !keep.has(m)) { out.push({ role: 'user', content: '[older screenshot removed to save memory]' }); continue; }
    if (m.role === 'user') out.push({ role: 'user', content: m.content });
    else if (m.role === 'assistant') {
      const content = splitThink(m.content)[1];
      if (!content && !(m.tool_calls && m.tool_calls.length)) continue;
      const x = { role: 'assistant', content: content || '' };
      if (m.tool_calls && m.tool_calls.length) x.tool_calls = m.tool_calls;
      out.push(x);
    } else if (m.role === 'tool') out.push({ role: 'tool', tool_call_id: m.tool_call_id, content: m.content });
  }
  return out;
}
function parseTextToolCalls(msg) {
  const calls = [];
  msg.content = (msg.content || '').replace(/<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/g, (all, j) => {
    try { const o = JSON.parse(j); calls.push({ id: 'call_' + uid(), type: 'function', function: { name: o.name, arguments: JSON.stringify(o.arguments || o.parameters || {}) } }); return ''; } catch { return all; }
  });
  if (calls.length) msg.tool_calls = calls;
}
async function approve(name, args) {
  return modal(`<h3>⚠ Allow this action?</h3><p>The AI wants to run <b>${esc(name)}</b>:</p><pre>${esc(JSON.stringify(args, null, 2))}</pre>
    <div class="row gap" style="justify-content:flex-end"><button data-close="deny">Deny</button><button data-close="always">Always allow ${esc(name)}</button><button class="primary" data-close="allow">Allow</button></div>`)
    .then((v) => { if (v === 'always') S.allowAlways.add(name); return v === 'allow' || v === 'always'; });
}
function activeLabel() {
  const a = S.settings.active;
  if (!a) return '';
  return a.kind === 'gguf' ? baseName(a.id).replace(/\.gguf$/i, '') : a.id;
}
async function runAgent(conv, o) {
  conv.busy = true; conv.stopped = false; o.onBusy && o.onBusy(true);
  const render = () => o.render();
  let usedControl = false;
  let rafPending = false;
  const renderSoon = () => { if (!rafPending) { rafPending = true; requestAnimationFrame(() => { rafPending = false; render(); }); } };
  try {
    for (let step = 0; step < 40; step++) {
      const tools = o.tools && o.tools.length ? await api.invoke('tools:schemas', o.tools) : null;
      const msg = { role: 'assistant', content: '', reasoning: '', tool_calls: [], streaming: true, model: activeLabel() };
      conv.messages.push(msg); render();
      const id = uid(); conv.reqId = id;
      const t0 = performance.now(); let tokens = 0;
      let ended; const endP = new Promise((r) => (ended = r));
      const off = api.on('chat-delta', (d) => {
        if (d.id !== id) return;
        if (d.end) return ended();
        if (d.content) { msg.content += d.content; tokens++; }
        if (d.reasoning) { msg.reasoning += d.reasoning; tokens++; }
        if (d.tool_calls) for (const tc of d.tool_calls) {
          const k = tc.index ?? msg.tool_calls.length;
          const t = msg.tool_calls[k] || (msg.tool_calls[k] = { id: tc.id || 'call_' + uid(), type: 'function', function: { name: '', arguments: '' } });
          if (tc.id) t.id = tc.id;
          if (tc.function && tc.function.name) t.function.name += tc.function.name;
          if (tc.function && tc.function.arguments != null) t.function.arguments += typeof tc.function.arguments === 'string' ? tc.function.arguments : JSON.stringify(tc.function.arguments);
        }
        if (d.timings && d.timings.predicted_per_second) msg.stats = `${d.timings.predicted_per_second.toFixed(1)} tok/s · ${d.timings.predicted_n} tokens · prompt ${d.timings.prompt_n} tok`;
        renderSoon();
      });
      try { await api.invoke('llm:chat', { id, messages: apiMessages(conv, await o.system()), tools, params: { temperature: S.settings.temperature, topP: S.settings.topP, maxTokens: S.settings.maxTokens } }); }
      catch (e) { msg.error = cleanErr(e); }
      // wait until every streamed chunk has arrived (the reply can overtake the last events)
      await Promise.race([endP, new Promise((r) => setTimeout(r, 3000))]);
      off();
      msg.streaming = false;
      msg.tool_calls = msg.tool_calls.filter(Boolean);
      if (!msg.tool_calls.length && tools) parseTextToolCalls(msg);
      if (!msg.tool_calls.length) delete msg.tool_calls;
      if (!msg.stats && tokens) { const s = (performance.now() - t0) / 1000; msg.stats = `${(tokens / s).toFixed(1)} tok/s · ${s.toFixed(1)}s`; }
      if (msg.stats) $('#stats').textContent = msg.stats;
      render();
      if (conv.stopped || msg.error || !msg.tool_calls) break;
      const images = [];
      for (const tc of msg.tool_calls) {
        const name = tc.function.name; let args = {};
        try { args = JSON.parse(tc.function.arguments || '{}'); } catch { args = {}; }
        const ctx = { cwd: o.cwd ? o.cwd() : S.settings.workspace };
        let result;
        if (!S.settings.autoApprove && !S.allowAlways.has(name) && (await api.invoke('tools:needsApproval', name, args, ctx))) {
          if (!(await approve(name, args))) result = 'The user denied this action.';
        }
        if (result === undefined) result = await api.invoke('tools:run', name, args, ctx);
        if (result && typeof result === 'object') {
          if (canSee()) images.push(result.image);
          else result.text += '\n(The current model cannot see images. Use ui_elements and list_windows to read the screen instead, or load a vision model.)';
          result = result.text;
        }
        if (CONTROL_TOOLS.includes(name)) usedControl = true;
        conv.messages.push({ role: 'tool', tool_call_id: tc.id, name, content: String(result) });
        render();
        if (conv.stopped) break;
      }
      for (const img of images) conv.messages.push({ role: 'user', auto: true, content: [{ type: 'text', text: 'Here is the screenshot you just took. Decide your next action.' }, { type: 'image_url', image_url: { url: img } }] });
      if (images.length) render();
      if (conv.stopped) break;
    }
  } finally {
    if (usedControl) api.invoke('win:restore');
    conv.busy = false; o.onBusy && o.onBusy(false); render(); o.done && o.done();
  }
}
function canSee() {
  const a = S.settings.active || {};
  if (a.kind && a.kind !== 'gguf') return true;
  return !!(S.engine.caps && S.engine.caps.vision);
}
function capBadges(c, extra = []) {
  if (!c) return '';
  const L = { thinking: '🧠 Thinking', vision: '👁 Vision', tools: '🛠 Tools', uncensored: '🔓 Uncensored', coding: '💻 Coding' };
  return ['thinking', 'vision', 'tools', 'uncensored', 'coding', ...extra].filter((k) => c[k]).map((k) => `<span class="cap ${k}">${L[k] || k}</span>`).join('');
}
function stopConv(conv) { if (!conv) return; conv.stopped = true; if (conv.reqId) api.invoke('llm:abort', conv.reqId); }

// ---------------------------------------------------------------- model picker / engine
async function refreshModels() {
  S.models = await api.invoke('models:list').catch(() => []);
  S.ollama = await api.invoke('ollama:list').catch(() => []);
  S.online = S.settings.onlineKey ? await api.invoke('online:list').catch(() => []) : [];
  if (S.settings.onlineModel && !S.online.some((m) => m.id === S.settings.onlineModel)) S.online.unshift({ id: S.settings.onlineModel });
  const sel = $('#model-select'); const a = S.settings.active;
  let h = `<option value="">— Select a model to load —</option>`;
  if (S.models.length) h += `<optgroup label="Local models (GGUF · llama.cpp)">${S.models.map((m) => `<option value="gguf|${esc(m.path)}">${esc(m.name.replace(/\.gguf$/i, ''))} · ${fmtSize(m.size)}</option>`).join('')}</optgroup>`;
  else h += `<option disabled>No local models yet — use Discover or My Models → Import</option>`;
  if (S.ollama.length) h += `<optgroup label="Ollama">${S.ollama.map((m) => `<option value="ollama|${esc(m.id)}">${esc(m.id)}</option>`).join('')}</optgroup>`;
  if (S.online.length) h += `<optgroup label="Online API">${S.online.map((m) => `<option value="online|${esc(m.id)}">${esc(m.id)}</option>`).join('')}</optgroup>`;
  sel.innerHTML = h;
  if (a) sel.value = `${a.kind}|${a.id}`;
  updateStatus();
}
function updateStatus() {
  const a = S.settings.active; const st = $('#status'); const e = S.engine;
  st.className = 'status';
  let txt = 'No model loaded';
  const ggufSel = a && a.kind === 'gguf';
  $('#btn-load').classList.toggle('hidden', !ggufSel || (e.ready && e.model === a.id) || S.loading);
  $('#btn-eject').classList.toggle('hidden', !e.running);
  if (S.loading) { st.classList.add('loading'); txt = 'Loading ' + baseName(S.loading) + '…'; }
  else if (e.ready) { st.classList.add('ok'); txt = 'Loaded: ' + baseName(e.model).replace(/\.gguf$/i, ''); if (ggufSel && e.model !== a.id) txt += ' (press Load to switch)'; }
  $('#stats').innerHTML = e.ready && !(a && a.kind !== 'gguf') ? capBadges(e.caps) : '';
  if (a && a.kind === 'ollama') { st.className = 'status ok'; txt = 'Ollama: ' + a.id; }
  if (a && a.kind === 'online') { st.className = 'status ok'; txt = 'Online: ' + a.id; }
  $('#status-text').textContent = txt;
}
$('#model-select').onchange = async (e) => {
  const v = e.target.value; if (!v) return;
  const i = v.indexOf('|');
  await setSetting({ active: { kind: v.slice(0, i), id: v.slice(i + 1) } });
  updateStatus();
};
async function loadModel(p) {
  S.loading = p; updateStatus();
  try {
    S.engine = await api.invoke('engine:load', p, { ctx: S.settings.ctx, gpuLayers: S.settings.gpuLayers, threads: S.settings.threads });
    toast('Model loaded ✓', 'ok');
  } catch (e) {
    const msg = cleanErr(e);
    if (/not installed/i.test(msg)) { modal(`<h3>Install the AI engine</h3><p>${esc(msg)}</p><div class="row gap" style="justify-content:flex-end"><button data-close="">Later</button><button class="primary" data-close="go">Go to Settings</button></div>`).then((v) => v && show('settings')); }
    else toast(msg, 'err');
  } finally { S.loading = false; updateStatus(); }
}
$('#btn-load').onclick = () => { const a = S.settings.active; if (a && a.kind === 'gguf') loadModel(a.id); };
$('#btn-eject').onclick = async () => { await api.invoke('engine:unload'); };
api.on('engine-state', (s) => { S.engine = s; updateStatus(); });
api.on('engine-log', (l) => { const el = $('#engine-log'); if (el) { el.textContent += l + '\n'; el.scrollTop = el.scrollHeight; } });

// ---------------------------------------------------------------- CHAT view
const curChat = () => S.chats.find((c) => c.id === S.chatId);
let saveT = null;
const saveChats = () => { clearTimeout(saveT); saveT = setTimeout(() => api.invoke('chats:save', S.chats.map((c) => ({ ...c, busy: false, reqId: null }))), 500); };
function newChat() {
  const c = { id: uid(), title: 'New chat', messages: [], created: Date.now(), pc: $('#tg-pc').checked, ctl: $('#tg-ctl').checked, web: $('#tg-web').checked };
  S.chats.unshift(c); S.chatId = c.id; renderChatList(); renderChat(); $('#chat-input').focus();
}
function renderChatList() {
  const f = $('#chat-filter').value.toLowerCase();
  $('#chat-list').innerHTML = S.chats.filter((c) => !f || c.title.toLowerCase().includes(f)).map((c) => `<div class="item ${c.id === S.chatId ? 'active' : ''}" data-id="${c.id}"><span class="t">${esc(c.title)}</span><button class="x" data-del="${c.id}" title="Delete">✕</button></div>`).join('');
}
$('#chat-list').onclick = (e) => {
  const d = e.target.closest('[data-del]');
  if (d) { const c = S.chats.find((x) => x.id === d.dataset.del); stopConv(c); S.chats = S.chats.filter((x) => x.id !== d.dataset.del); if (S.chatId === d.dataset.del) S.chatId = S.chats[0] && S.chats[0].id; saveChats(); renderChatList(); renderChat(); return; }
  const it = e.target.closest('[data-id]'); if (it) { S.chatId = it.dataset.id; renderChatList(); renderChat(); }
};
$('#chat-filter').oninput = renderChatList;
$('#new-chat').onclick = newChat;
const SUGGEST = [
  ['🖥', 'Find all my .blend files and open the folder of the newest one', true],
  ['🎮', 'What game-making software do I have installed? Open Godot.', true],
  ['💻', 'Write a Python script that renames all photos in a folder by date', false],
  ['🧠', 'Explain how transformers in LLMs work, simply', false],
];
function renderChat() {
  const c = curChat();
  const empty = `<div class="empty"><h2>What can I help with?</h2><p class="muted">Runs 100% on your PC. Turn on <b>PC tools</b> to let the AI find files, open apps and run commands.</p>
    <div class="suggest">${SUGGEST.map(([i, t, pc]) => `<button data-sug="${esc(t)}" data-pc="${pc ? 1 : ''}">${i} ${esc(t)}</button>`).join('')}</div></div>`;
  renderConv($('#chat-msgs'), c, empty);
  if (c) { $('#tg-pc').checked = !!c.pc; $('#tg-ctl').checked = !!c.ctl; $('#tg-web').checked = c.web !== false; }
  renderSkillChips($('#chat-skills'), c, () => { renderChat(); saveChats(); });
  const busy = !!(c && c.busy);
  $('#chat-send').classList.toggle('hidden', busy); $('#chat-stop').classList.toggle('hidden', !busy);
}
$('#chat-msgs').onclick = (e) => { const b = e.target.closest('[data-sug]'); if (b) { if (b.dataset.pc) $('#tg-pc').checked = true; $('#chat-input').value = b.dataset.sug; sendChat(); } };
$('#tg-pc').onchange = $('#tg-web').onchange = $('#tg-ctl').onchange = () => { const c = curChat(); if (c) { c.pc = $('#tg-pc').checked; c.ctl = $('#tg-ctl').checked; c.web = $('#tg-web').checked; saveChats(); } };

const PC_TOOLS = ['search_files', 'list_apps', 'open_app', 'open_path', 'list_dir', 'read_file', 'write_file', 'edit_file', 'make_dir', 'delete_path', 'run_command', 'system_info', 'find_game_engines', 'create_game_project', 'open_in_game_engine', 'preview_html'];
const WEB_TOOLS = ['web_search', 'fetch_url'];
const CONTROL_TOOLS = ['screenshot', 'list_windows', 'focus_window', 'ui_elements', 'click_element', 'set_text', 'mouse_click', 'mouse_move', 'mouse_drag', 'scroll', 'type_text', 'press_keys', 'wait'];
const CODE_TOOLS = ['list_dir', 'read_file', 'write_file', 'edit_file', 'make_dir', 'delete_path', 'search_in_files', 'run_command', 'preview_html', 'open_path', 'open_app', 'list_apps', 'search_files', 'find_game_engines', 'open_in_game_engine', 'system_info'];
const CONTROL_NOTE = `\n\nYou can operate any app on this PC like a human: open_app / focus_window to bring an app up, ui_elements to read its buttons and fields (with positions), click_element / set_text to use them, and type_text, press_keys, mouse_click, scroll, mouse_drag for everything else. screenshot shows you the screen (if you can see images). Work in small steps: act, then check the result (ui_elements or screenshot), then continue until the task is complete.`;

function envNote() {
  return `\n\nEnvironment: ${S.sys.platform === 'win32' ? 'Windows' : S.sys.platform} PC, ${S.sys.cpus} CPU threads, ${S.sys.ramGB.toFixed(0)} GB RAM. User folder: ${S.sys.home}. Today is ${new Date().toDateString()}.`;
}
async function sendChat() {
  const input = $('#chat-input'); const text = input.value.trim();
  if (!text && !S.chatAttach.length) return;
  let c = curChat(); if (!c) { newChat(); c = curChat(); }
  if (c.busy) return;
  let content = text;
  for (const a of S.chatAttach.filter((x) => !x.image)) content += `\n\n[Attached file: ${a.name}]\n\`\`\`\n${a.text}\n\`\`\``;
  const imgs = S.chatAttach.filter((x) => x.image);
  if (imgs.length) {
    if (!canSee()) toast('The loaded model has no vision. Load a 👁 Vision model (with its mmproj file) to understand images.', 'err');
    content = [{ type: 'text', text: content || 'What is in this image?' }, ...imgs.map((a) => ({ type: 'image_url', image_url: { url: a.image } }))];
  }
  addSkillsFrom(c, text);
  c.messages.push({ role: 'user', content, display: text + (S.chatAttach.length ? `\n📎 ${S.chatAttach.map((a) => a.name).join(', ')}` : '') });
  if (c.title === 'New chat') c.title = text.slice(0, 48) || S.chatAttach[0].name;
  S.chatAttach = []; renderAttach(); input.value = '';
  renderChatList(); renderChat();
  const tools = [...(c.pc || c.ctl ? PC_TOOLS : []), ...(c.ctl ? CONTROL_TOOLS : []), ...(c.web ? WEB_TOOLS : [])];
  if (tools.length && S.skills.length) tools.push('use_skill');
  await runAgent(c, {
    tools,
    system: async () => S.settings.systemPrompt + (await skillsPrompt(c, tools.includes('use_skill'))) + (tools.length ? envNote() + '\nYou have tools to act on the computer' + (c.web ? ' and the internet (web_search needs no API key — use it for anything current or that you are unsure about)' : '') + '. Use them whenever they help; never invent file paths or results.' + (c.ctl ? CONTROL_NOTE : '') : ''),
    render: () => { if (S.chatId === c.id) renderChat(); },
    done: saveChats,
  });
}
$('#chat-send').onclick = sendChat;
$('#chat-stop').onclick = () => stopConv(curChat());
const slashOpenFor = (el) => slash.el === el && !$('#slash-menu').classList.contains('hidden');
$('#chat-input').onkeydown = (e) => { if (slashOpenFor(e.target)) return; if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat(); } };
function renderAttach() { $('#chat-attach').innerHTML = S.chatAttach.map((a, i) => `<span class="chip">📎 ${esc(a.name)} <b data-rm="${i}" style="cursor:pointer">✕</b></span>`).join(''); }
$('#chat-attach').onclick = (e) => { const r = e.target.closest('[data-rm]'); if (r) { S.chatAttach.splice(+r.dataset.rm, 1); renderAttach(); } };
async function attachPath(p) {
  if (/\.(png|jpe?g|webp|gif|bmp)$/i.test(p)) {
    try { S.chatAttach.push({ name: baseName(p), image: await api.invoke('fs:readDataUrl', p) }); renderAttach(); } catch (e) { toast(cleanErr(e), 'err'); }
    return;
  }
  try { const text = await api.invoke('fs:read', p); S.chatAttach.push({ name: baseName(p), text: text.slice(0, 120000) }); renderAttach(); }
  catch (e) { toast('Cannot read ' + baseName(p) + ': ' + cleanErr(e), 'err'); }
}
$('#chat-attach-btn').onclick = async () => { const p = await api.invoke('dialog:pickFile', 'Attach a file or image'); if (p) attachPath(p); };
const composer = $('#chat-composer');
composer.ondragover = (e) => e.preventDefault();
composer.ondrop = (e) => { e.preventDefault(); [...e.dataTransfer.files].forEach((f) => attachPath(api.pathForFile(f))); };

// chat side panel
function bindPanel() {
  const s = S.settings;
  $('#preset').innerHTML = Object.keys(PRESETS).map((k) => `<option>${esc(k)}</option>`).join('');
  $('#preset').value = Object.keys(PRESETS).find((k) => PRESETS[k] === s.systemPrompt) || 'Custom';
  $('#sys-prompt').value = s.systemPrompt;
  for (const k of ['temperature', 'topP', 'maxTokens', 'ctx', 'gpuLayers', 'threads']) $('#' + k).value = s[k];
  $('#autoApprove').checked = !!s.autoApprove;
  $('#v-temp').textContent = s.temperature; $('#v-topp').textContent = s.topP;
  $('#gpuLayers').value = Math.min(100, s.gpuLayers); gpuLabel(s.gpuLayers);
}
$('#preset').onchange = (e) => { if (e.target.value !== 'Custom') { $('#sys-prompt').value = PRESETS[e.target.value]; setSetting({ systemPrompt: PRESETS[e.target.value] }); } };
$('#sys-prompt').onchange = (e) => { setSetting({ systemPrompt: e.target.value }); $('#preset').value = Object.keys(PRESETS).find((k) => PRESETS[k] === e.target.value) || 'Custom'; };
for (const k of ['temperature', 'topP', 'maxTokens', 'ctx', 'gpuLayers', 'threads']) {
  $('#' + k).oninput = (e) => { if (k === 'gpuLayers') gpuLabel(Number(e.target.value)); if (k === 'temperature') $('#v-temp').textContent = e.target.value; if (k === 'topP') $('#v-topp').textContent = e.target.value; };
  $('#' + k).onchange = (e) => setSetting({ [k]: Number(e.target.value) });
}
function gpuLabel(v) {
  $('#v-gpu').textContent = v >= 100 ? 'MAX (all layers on GPU)' : v <= 0 ? 'off (CPU only)' : v + ' layers on GPU';
  const g = S.gpu && S.gpu.gpus && S.gpu.gpus[0];
  $('#gpu-info').textContent = g ? `GPU: ${g.name}${g.vramGB ? ' · ' + g.vramGB.toFixed(0) + ' GB VRAM' : ''} · engine: ${S.settings.engineVariant || 'not installed'}` : '';
}
$('#autoApprove').onchange = (e) => setSetting({ autoApprove: e.target.checked });

// ---------------------------------------------------------------- CODE view
const isInside = (p, root) => root && p.toLowerCase().startsWith(root.toLowerCase());
async function openWorkspace(dir) {
  S.code.dir = dir; localStorage.setItem('code.dir', dir);
  S.code.file = null; $('#editor').value = ''; updateGutter(); $('#code-file').textContent = 'No file open';
  try { S.code.conv = JSON.parse(localStorage.getItem('conv:' + dir)) || { messages: [] }; } catch { S.code.conv = { messages: [] }; }
  $('#code-dir').textContent = dir;
  await refreshTree(); renderCodeConv();
}
async function refreshTree() {
  if (!S.code.dir) return;
  S.code.tree = await api.invoke('fs:tree', S.code.dir).catch(() => []);
  $('#code-tree').innerHTML = S.code.tree.length ? S.code.tree.map((f) => {
    const depth = f.rel.split(/[\\/]/).length - 1;
    return `<div class="item ${S.code.file && S.code.file.path === f.path ? 'active' : ''}" data-path="${esc(f.path)}" data-dir="${f.dir ? 1 : ''}" style="padding-left:${8 + depth * 14}px"><span class="t">${f.dir ? '📁' : '📄'} ${esc(baseName(f.rel))}</span></div>`;
  }).join('') : '<div class="muted small">Empty folder — ask the AI to build something!</div>';
}
$('#code-tree').onclick = (e) => { const it = e.target.closest('[data-path]'); if (it && !it.dataset.dir) openFile(it.dataset.path); };
async function openFile(p) {
  if (S.code.file && S.code.file.dirty && !confirm('Discard unsaved changes to ' + baseName(S.code.file.path) + '?')) return;
  try {
    const content = await api.invoke('fs:read', p);
    S.code.file = { path: p, dirty: false }; $('#editor').value = content; updateGutter();
    $('#code-file').textContent = p; refreshTree();
  } catch (e) { toast(cleanErr(e), 'err'); }
}
async function saveFile() {
  if (!S.code.file) return;
  await api.invoke('fs:write', S.code.file.path, $('#editor').value);
  S.code.file.dirty = false; $('#code-file').textContent = S.code.file.path; toast('Saved', 'ok');
}
function updateGutter() {
  const n = $('#editor').value.split('\n').length;
  let s = ''; for (let i = 1; i <= n; i++) s += i + '\n';
  $('#gutter').textContent = s; $('#gutter').scrollTop = $('#editor').scrollTop;
}
$('#editor').oninput = () => { updateGutter(); if (S.code.file && !S.code.file.dirty) { S.code.file.dirty = true; $('#code-file').textContent = S.code.file.path + ' •'; } };
$('#editor').onscroll = () => ($('#gutter').scrollTop = $('#editor').scrollTop);
$('#editor').onkeydown = (e) => {
  if (e.key === 'Tab') { e.preventDefault(); document.execCommand('insertText', false, '    '); }
  if (e.key === 's' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveFile(); }
};
$('#code-save').onclick = saveFile;
$('#code-open').onclick = async () => { const d = await api.invoke('dialog:pickDir', 'Open project folder'); if (d) openWorkspace(d); };
$('#code-refresh').onclick = refreshTree;
$('#code-newfile').onclick = async () => {
  if (!S.code.dir) return toast('Open a folder first', 'err');
  const n = await prompt2('New file name (e.g. src/main.py)'); if (!n) return;
  const p = join(S.code.dir, n); await api.invoke('fs:write', p, ''); await refreshTree(); openFile(p);
};
function termWrite(s) { const t = $('#term-out'); t.textContent += s; if (t.textContent.length > 200000) t.textContent = t.textContent.slice(-150000); t.scrollTop = t.scrollHeight; }
api.on('term-out', termWrite);
$('#term-clear').onclick = () => ($('#term-out').textContent = '');
$('#term-in').onkeydown = async (e) => {
  if (e.key !== 'Enter') return;
  const cmd = e.target.value.trim(); if (!cmd) return; e.target.value = '';
  termWrite(`\n> ${cmd}\n`);
  const r = await api.invoke('term:run', cmd, S.code.dir || S.settings.workspace);
  termWrite(`\n[exit ${r.code}]\n`);
};
async function runCurrent() {
  if (S.code.file && S.code.file.dirty) await saveFile();
  let f = S.code.file && S.code.file.path;
  if (!f && S.code.dir) { const idx = S.code.tree.find((x) => /^index\.html$|^main\.py$|^project\.godot$/i.test(x.rel)); f = idx && idx.path; }
  if (!f) return toast('Open a file to run', 'err');
  const q = `"${f}"`;
  if (/\.html?$/i.test(f)) return api.invoke('preview:open', f);
  if (/(\.gd|\.tscn|project\.godot)$/i.test(f)) { const r = await api.invoke('tools:run', 'open_in_game_engine', { engine: 'godot', path: S.code.dir }, {}); return toast(r); }
  const cmd = /\.py$/i.test(f) ? `python ${q}` : /\.js$/i.test(f) ? `node ${q}` : /\.(ps1|bat|cmd)$/i.test(f) ? `& ${q}` : /\.ts$/i.test(f) ? `npx tsx ${q}` : null;
  if (!cmd) return api.invoke('shell:open', f);
  termWrite(`\n> ${cmd}\n`);
  const r = await api.invoke('term:run', cmd, S.code.dir);
  termWrite(`\n[exit ${r.code}]\n`);
}
$('#code-run').onclick = runCurrent;
$('#code-preview').onclick = () => {
  const f = (S.code.file && /\.html?$/i.test(S.code.file.path) && S.code.file.path) || (S.code.tree.find((x) => /(^|[\\/])index\.html$/i.test(x.rel)) || {}).path;
  f ? api.invoke('preview:open', f) : toast('No HTML file to preview', 'err');
};
async function fillOpenWith() {
  if (!S.engines.length) S.engines = await api.invoke('engines:find').catch(() => []);
  $('#code-openwith').innerHTML = '<option value="">Open in…</option><option value="explorer">📂 File Explorer</option>' + S.engines.map((e) => `<option value="${e.id}">${esc(e.name)}</option>`).join('');
}
$('#code-openwith').onchange = async (e) => {
  const v = e.target.value; e.target.value = ''; if (!v || !S.code.dir) return;
  if (v === 'explorer') return api.invoke('shell:open', S.code.dir);
  toast(await api.invoke('tools:run', 'open_in_game_engine', { engine: v, path: S.code.dir }, {}));
};
let fsT = null;
api.on('fs-changed', (p) => {
  if (!isInside(p, S.code.dir)) return;
  clearTimeout(fsT);
  fsT = setTimeout(async () => {
    await refreshTree();
    if (S.code.file && !S.code.file.dirty && S.code.file.path.toLowerCase() === p.toLowerCase()) { $('#editor').value = await api.invoke('fs:read', p).catch(() => $('#editor').value); updateGutter(); }
    if (!S.code.file) { const f = S.code.tree.find((x) => x.path === p && !x.dir); if (f) openFile(f.path); }
  }, 250);
});
api.on('project-created', (dir) => { if (S.view === 'game') renderGame(); });

function codeSystem() {
  const files = S.code.tree.filter((f) => !f.dir).slice(0, 200).map((f) => f.rel).join('\n') || '(empty)';
  let s = `You are an expert software engineer working OFFLINE on the user's PC inside the project folder:\n${S.code.dir}\n` +
    `Project files:\n${files}\n` + (S.code.file ? `The user currently has this file open: ${S.code.file.path}\n` : '') +
    `\nRules:\n- Use tools to look at and change files. Use relative paths inside the project.\n- When creating or rewriting a file, call write_file with the COMPLETE file content — never leave placeholders like "rest of code here". Use edit_file for small changes.\n- Make code that runs without extra setup when possible.\n- For web/HTML projects, call preview_html to show the result. Use run_command (${S.sys.platform === 'win32' ? 'PowerShell' : 'shell'}) to run scripts, install packages or build.\n- You have full access to this PC: you may open and operate other apps (editors, game engines, browsers, terminals) when the user asks or when it helps.
- Work step by step until the task is done, then give a short summary of what you changed and how to run it.`;
  if (S.code.mode === 'game') {
    s += `\n\nYou are also an expert GAME DEVELOPER. Make games that are fun, polished and complete: game loop, controls, score/UI, win/lose states, restart, simple sound/visual effects where possible.\n- HTML5: single index.html + game.js using canvas, no external assets or CDNs (must work offline).\n- Godot 4: use GDScript 2.0 syntax (@export, @onready, CharacterBody2D with velocity + move_and_slide()), valid .tscn format, and keep project.godot.\n- Pygame: one main.py.\n- Unity: C# MonoBehaviours in Assets/Scripts. Unreal: C++ or explain Blueprint steps.\nInstalled game software on this PC: ${S.engines.map((e) => e.name).join(', ') || 'unknown (use find_game_engines)'}. You can open the project in it with open_in_game_engine.`;
  }
  return s + ($('#code-ctl').checked ? CONTROL_NOTE : '') + envNote();
}
function renderCodeConv() {
  const empty = `<div class="empty" style="margin-top:4vh"><h3>Offline vibe coding</h3><p class="muted small">${S.code.dir ? 'Tell the AI what to build. It reads and writes files in this folder, runs commands and opens previews — no internet needed.' : 'Open a folder (or create a project in Game Studio) to start.'}</p></div>`;
  renderConv($('#code-msgs'), S.code.conv, empty);
  renderSkillChips($('#code-skills'), S.code.conv, renderCodeConv);
  const busy = !!S.code.conv.busy;
  $('#code-send').classList.toggle('hidden', busy); $('#code-stop').classList.toggle('hidden', !busy);
}
async function sendCode(textArg) {
  const text = (textArg || $('#code-input').value).trim(); if (!text) return;
  if (!S.code.dir) { const d = join(S.settings.workspace, 'project-' + new Date().toISOString().slice(0, 10)); await api.invoke('fs:write', join(d, 'README.md'), '# New project\n'); await openWorkspace(d); }
  const conv = S.code.conv; if (conv.busy) return;
  addSkillsFrom(conv, text);
  conv.messages.push({ role: 'user', content: text }); $('#code-input').value = '';
  if (S.code.mode === 'game') await fillOpenWith();
  const dir = S.code.dir;
  await runAgent(conv, {
    tools: [...CODE_TOOLS, ...(S.skills.length ? ['use_skill'] : []), ...($('#code-ctl').checked ? CONTROL_TOOLS : []), ...($('#code-web').checked ? WEB_TOOLS : []), ...(S.code.mode === 'game' ? ['create_game_project'] : [])],
    cwd: () => dir, system: async () => codeSystem() + (await skillsPrompt(conv, S.skills.length > 0)),
    render: () => { if (S.code.conv === conv) renderCodeConv(); },
    done: () => { localStorage.setItem('conv:' + dir, JSON.stringify({ messages: conv.messages, skills: conv.skills })); refreshTree(); },
  });
}
$('#code-send').onclick = () => sendCode();
$('#code-stop').onclick = () => stopConv(S.code.conv);
$('#code-input').onkeydown = (e) => { if (slashOpenFor(e.target)) return; if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendCode(); } };
$('#code-clear').onclick = () => { stopConv(S.code.conv); S.code.conv = { messages: [] }; localStorage.removeItem('conv:' + S.code.dir); renderCodeConv(); };
$('#code-mode').onchange = (e) => { S.code.mode = e.target.value; localStorage.setItem('code.mode', S.code.mode); };

// ---------------------------------------------------------------- GAME STUDIO
async function renderGame() {
  $('#engine-cards').innerHTML = '<div class="muted">Scanning…</div>';
  S.engines = await api.invoke('engines:find').catch(() => []);
  $('#engine-cards').innerHTML = (S.engines.length ? S.engines.map((e) => `<div class="card"><b>${esc(e.name)}</b><span class="muted small path">${esc(e.target)}</span><div class="row gap"><button data-eng="${e.id}" class="primary small">Open</button></div></div>`).join('') : '') +
    `<div class="card"><b>Get free game tools</b><span class="muted small">Godot (2D/3D engine), Blender (3D), Krita &amp; Aseprite (art). Install them and press Rescan.</span><div class="row gap"><button class="small" data-url="https://godotengine.org/download">Godot</button><button class="small" data-url="https://www.blender.org/download/">Blender</button><button class="small" data-url="https://krita.org">Krita</button></div></div>`;
  fillOpenWith();
  const tree = await api.invoke('fs:tree', S.settings.workspace).catch(() => []);
  const projects = tree.filter((f) => f.dir && !/[\\/]/.test(f.rel));
  $('#project-cards').innerHTML = projects.length ? projects.map((p) => `<div class="card"><b>${esc(p.rel)}</b><div class="row gap"><button class="small primary" data-proj="${esc(p.path)}">Open in Code</button><button class="small" data-reveal="${esc(p.path)}">Show folder</button></div></div>`).join('') : `<div class="muted">No projects yet in ${esc(S.settings.workspace)}</div>`;
}
$('#view-game').onclick = async (e) => {
  const t = e.target;
  if (t.dataset.eng) { const en = S.engines.find((x) => x.id === t.dataset.eng); api.invoke('shell:open', en.path); }
  if (t.dataset.url) api.invoke('shell:open', t.dataset.url);
  if (t.dataset.proj) { await openWorkspace(t.dataset.proj); show('code'); }
  if (t.dataset.reveal) api.invoke('shell:open', t.dataset.reveal);
};
$('#game-rescan').onclick = renderGame;
async function createGame(withAI) {
  const name = $('#game-name').value.trim() || 'My Game'; const engine = $('#game-engine').value;
  const r = await api.invoke('project:create', name, engine);
  const dir = r.match(/project at (.*) with files/)[1];
  await openWorkspace(dir);
  S.code.mode = 'game'; $('#code-mode').value = 'game';
  show('code');
  const files = S.code.tree.find((f) => /^(game\.js|main\.py|player\.gd)$/i.test(f.rel)); if (files) openFile(files.path);
  const idea = $('#game-prompt').value.trim();
  if (withAI && idea) sendCode(`Turn this starter ${engine} project into this game: ${idea}\nRewrite the files completely as needed.${engine === 'html5' ? ' When done, open it with preview_html.' : ''}`);
}
$('#game-create').onclick = () => createGame(true);
$('#game-create-empty').onclick = () => createGame(false);

// ---------------------------------------------------------------- DISCOVER
// Built-in catalog of good local models (GGUF). Capabilities: thinking / vision / tools / uncensored / coding.
const CATALOG = [
  { repo: 'Qwen/Qwen3-8B-GGUF', size: '8B', caps: { thinking: 1, tools: 1 }, desc: 'Great all-rounder. Thinking on/off, strong tool use. Best pick for 8–16 GB.' },
  { repo: 'Qwen/Qwen3-4B-GGUF', size: '4B', caps: { thinking: 1, tools: 1 }, desc: 'Small and fast, still smart. Runs on almost any PC.' },
  { repo: 'Qwen/Qwen3-14B-GGUF', size: '14B', caps: { thinking: 1, tools: 1 }, desc: 'Smarter Qwen3 for GPUs with 12 GB+.' },
  { repo: 'Qwen/Qwen3-30B-A3B-GGUF', size: '30B MoE', caps: { thinking: 1, tools: 1 }, desc: 'Mixture-of-experts: big-model quality at small-model speed. Needs ~20 GB RAM/VRAM.' },
  { repo: 'unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF', size: '30B MoE', caps: { tools: 1, coding: 1 }, desc: 'Top local coding agent model — ideal for vibe coding.' },
  { repo: 'Qwen/Qwen2.5-Coder-7B-Instruct-GGUF', size: '7B', caps: { tools: 1, coding: 1 }, desc: 'Fast coding model for smaller GPUs.' },
  { repo: 'Qwen/Qwen2.5-Coder-14B-Instruct-GGUF', size: '14B', caps: { tools: 1, coding: 1 }, desc: 'Strong coder for 12 GB+ GPUs.' },
  { repo: 'ggml-org/gpt-oss-20b-GGUF', size: '20B MoE', caps: { thinking: 1, tools: 1 }, desc: 'OpenAI open-weight reasoning model with adjustable thinking effort.' },
  { repo: 'unsloth/DeepSeek-R1-0528-Qwen3-8B-GGUF', size: '8B', caps: { thinking: 1 }, desc: 'DeepSeek R1 reasoning distilled into Qwen3 8B. Shows its thinking.' },
  { repo: 'ggml-org/gemma-3-4b-it-GGUF', size: '4B', caps: { vision: 1 }, desc: 'Google Gemma 3 with image understanding (includes mmproj).' },
  { repo: 'ggml-org/gemma-3-12b-it-GGUF', size: '12B', caps: { vision: 1 }, desc: 'Gemma 3 12B — sees images and screenshots well.' },
  { repo: 'ggml-org/Qwen2.5-VL-7B-Instruct-GGUF', size: '7B', caps: { vision: 1, tools: 1 }, desc: 'Vision model good at reading screens — best for 🖱 Control PC.' },
  { repo: 'ggml-org/SmolVLM2-2.2B-Instruct-GGUF', size: '2.2B', caps: { vision: 1 }, desc: 'Tiny vision model for low-end PCs.' },
  { repo: 'bartowski/Meta-Llama-3.1-8B-Instruct-GGUF', size: '8B', caps: { tools: 1 }, desc: 'Meta Llama 3.1 — reliable general model with tool calling.' },
  { repo: 'unsloth/Llama-3.2-3B-Instruct-GGUF', size: '3B', caps: { tools: 1 }, desc: 'Small Llama for laptops.' },
  { repo: 'bartowski/Mistral-Nemo-Instruct-2407-GGUF', size: '12B', caps: { tools: 1 }, desc: 'Mistral Nemo — great writing, 128k context.' },
  { repo: 'bartowski/microsoft_Phi-4-mini-instruct-GGUF', size: '3.8B', caps: { tools: 1 }, desc: 'Microsoft Phi-4 mini — small and capable.' },
  { repo: 'mlabonne/gemma-3-12b-it-abliterated-GGUF', size: '12B', caps: { vision: 1, uncensored: 1 }, desc: 'Gemma 3 with refusals removed (abliterated).' },
  { repo: 'mlabonne/Meta-Llama-3.1-8B-Instruct-abliterated-GGUF', size: '8B', caps: { tools: 1, uncensored: 1 }, desc: 'Llama 3.1 8B abliterated — no refusals.' },
  { repo: 'Orenguteng/Llama-3.1-8B-Lexi-Uncensored-V2-GGUF', size: '8B', caps: { tools: 1, uncensored: 1 }, desc: 'Lexi — popular uncensored Llama 3.1 fine-tune.' },
  { repo: 'cognitivecomputations/dolphin-2.9.4-llama3.1-8b-gguf', size: '8B', caps: { uncensored: 1, tools: 1 }, desc: 'Dolphin — uncensored, compliant assistant.' },
  { repo: 'bartowski/Qwen_Qwen3-8B-abliterated-GGUF', size: '8B', caps: { thinking: 1, tools: 1, uncensored: 1 }, desc: 'Qwen3 8B abliterated (if missing, search "Qwen3 abliterated").' },
];
function guessCaps(id, tags = [], pipeline = '') {
  const s = id + ' ' + tags.join(' ');
  return {
    thinking: /qwen3(?![\w-]*instruct-2507)|qwq|[-_ ]r1|deepseek-r|thinking|reasoning|magistral|gpt-oss|exaone-deep|openthinker|skywork-o1/i.test(s) ? 1 : 0,
    vision: /[-_]vl[-_]|vl-|vision|llava|gemma-?3(?!n)|pixtral|mistral-small-3\.[12]|minicpm-v|smolvlm|internvl|moondream|omni|image-text-to-text/i.test(s) || pipeline === 'image-text-to-text' ? 1 : 0,
    tools: /qwen2\.5|qwen3|llama-?3\.[1-3]|mistral|nemo|hermes|functionary|gpt-oss|granite|command-r|phi-4|glm-4|devstral|nemotron|smollm3|xlam|watt-tool/i.test(s) ? 1 : 0,
    uncensored: /uncensored|abliterat|dolphin|lexi|nsfw|unfilter|heretic|unaligned|josiefied|amoral/i.test(s) ? 1 : 0,
    coding: /coder|codestral|devstral|starcoder|code-?llama|deepseek-coder|codegemma|codeqwen/i.test(s) ? 1 : 0,
  };
}
S.dz = { tab: 'catalog', caps: new Set(), results: [], localCaps: {}, searched: false };
const haveRepo = (repo) => S.models.some((m) => m.path.toLowerCase().includes(repo.replace('/', sep).toLowerCase()));
const passCaps = (c) => [...S.dz.caps].every((k) => c && c[k]);
function dzItem(id, caps, extra) {
  return `<div class="item res" data-repo="${esc(id)}"><div style="min-width:0;flex:1"><div class="t"><b>${esc(id.split('/')[1] || id)}</b></div>
    <div class="meta">${esc(id.split('/')[0])}${extra ? ' · ' + extra : ''}</div><div style="margin-top:4px">${capBadges(caps)}${haveRepo(id) ? '<span class="cap have">✓ Downloaded</span>' : ''}</div></div></div>`;
}
async function renderDz() {
  $$('#dz-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === S.dz.tab));
  $$('#cap-chips .chip').forEach((c) => c.classList.toggle('on', S.dz.caps.has(c.dataset.cap)));
  const box = $('#hf-results'); const qtxt = $('#hf-q').value.trim().toLowerCase();
  $('#hf-sort').classList.toggle('hidden', S.dz.tab !== 'search');
  if (S.dz.tab === 'catalog') {
    const list = CATALOG.filter((m) => passCaps(m.caps) && (!qtxt || (m.repo + m.desc).toLowerCase().includes(qtxt)));
    box.innerHTML = list.map((m) => dzItem(m.repo, m.caps, m.size).replace('</div></div></div>', `</div><div class="desc">${esc(m.desc)}</div></div></div>`)).join('') || '<div class="muted">No catalog models match. Try the 🔎 Search tab.</div>';
  } else if (S.dz.tab === 'search') {
    if (!S.dz.searched) return hfSearch();
    const list = S.dz.results.filter((m) => passCaps(m.caps));
    box.innerHTML = list.map((m) => dzItem(m.id, m.caps, `⬇ ${(m.downloads || 0).toLocaleString()} · ♥ ${m.likes || 0}`)).join('') || '<div class="muted">No results. Try other words or remove filters.</div>';
  } else {
    await refreshModels();
    const caps = await api.invoke('models:caps', S.models.map((m) => m.path)).catch(() => ({}));
    S.dz.localCaps = caps;
    const list = S.models.filter((m) => passCaps({ ...caps[m.path], ...guessCaps(m.path) }) && (!qtxt || m.path.toLowerCase().includes(qtxt)));
    box.innerHTML = list.map((m) => `<div class="item res" data-local="${esc(m.path)}"><div style="min-width:0;flex:1"><div class="t"><b>${esc(m.name.replace(/\.gguf$/i, ''))}</b></div><div class="meta">${esc(m.folder)} · ${fmtSize(m.size)}</div>
      <div style="margin-top:4px">${capBadges({ ...guessCaps(m.path), ...caps[m.path] })}${S.engine.model === m.path ? '<span class="cap have">● loaded</span>' : ''}</div></div></div>`).join('')
      || `<div class="muted">No local models${S.dz.caps.size ? ' with these capabilities' : ''} yet. Download from the Catalog, or import files under My Models.</div>`;
  }
}
async function hfSearch() {
  S.dz.tab = 'search'; S.dz.searched = true;
  $$('#dz-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === 'search'));
  let q = $('#hf-q').value.trim();
  if (!q && S.dz.caps.has('uncensored')) q = 'abliterated';
  else if (!q && S.dz.caps.has('coding')) q = 'coder';
  else if (!q && S.dz.caps.has('vision')) q = 'VL';
  else if (!q && S.dz.caps.has('thinking')) q = 'reasoning';
  $('#hf-results').innerHTML = '<div class="muted">Searching Hugging Face… (no account or API key needed)</div>';
  try {
    const res = await api.invoke('hf:search', q, $('#hf-sort').value);
    S.dz.results = res.map((m) => ({ ...m, caps: guessCaps(m.id, m.tags, m.pipeline) }));
    renderDz();
  } catch (e) { $('#hf-results').innerHTML = `<div class="err">${esc(cleanErr(e))}<br><span class="muted">Searching needs an internet connection. Already-downloaded models keep working offline.</span></div>`; }
}
$('#dz-tabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) { S.dz.tab = b.dataset.tab; renderDz(); } };
$('#cap-chips').onclick = (e) => { const c = e.target.closest('[data-cap]'); if (!c) return; S.dz.caps.has(c.dataset.cap) ? S.dz.caps.delete(c.dataset.cap) : S.dz.caps.add(c.dataset.cap); if (S.dz.tab === 'search' && !$('#hf-q').value.trim()) hfSearch(); else renderDz(); };
$('#hf-chips').innerHTML = ['qwen3', 'llama', 'gemma', 'mistral', 'deepseek', 'phi', 'abliterated', 'uncensored', 'coder', 'bartowski', 'unsloth'].map((q) => `<span class="chip" data-q="${q}">${q}</span>`).join('');
$('#hf-chips').onclick = (e) => { const c = e.target.closest('[data-q]'); if (c) { $('#hf-q').value = c.dataset.q; hfSearch(); } };
$('#hf-go').onclick = hfSearch;
$('#hf-q').onkeydown = (e) => { if (e.key === 'Enter') { S.dz.tab === 'search' || !e.target.value.trim() ? hfSearch() : (S.dz.tab === 'catalog' ? hfSearch() : renderDz()); } };
$('#hf-q').oninput = () => { if (S.dz.tab !== 'search') renderDz(); };
$('#hf-sort').onchange = hfSearch;

$('#hf-results').onclick = async (e) => {
  const it = e.target.closest('[data-repo],[data-local]'); if (!it) return;
  $$('#hf-results .item').forEach((x) => x.classList.toggle('active', x === it));
  const d = $('#hf-detail');
  if (it.dataset.local) return showLocalDetail(it.dataset.local);
  const repo = it.dataset.repo;
  const cat = CATALOG.find((m) => m.repo === repo); const sr = S.dz.results.find((m) => m.id === repo);
  let caps = (cat && cat.caps) || (sr && sr.caps) || guessCaps(repo);
  d.innerHTML = `<h2>${esc(repo)}</h2><div class="muted">Loading files…</div>`;
  try {
    const { files, readme } = await api.invoke('hf:files', repo);
    const mmprojs = files.filter((f) => /mmproj/i.test(f.path));
    if (mmprojs.length) caps = { ...caps, vision: 1 };
    if (/<think>|reasoning/i.test(readme)) caps = { ...caps, thinking: caps.thinking || 0 };
    const ram = S.sys.ramGB; const vram = (S.gpu && S.gpu.gpus && S.gpu.gpus[0] && S.gpu.gpus[0].vramGB) || 0;
    const local = new Set(S.models.map((m) => m.name.toLowerCase()));
    const shown = files.filter((f) => !/-0000[2-9]-of-|-000[1-9]\d-of-/i.test(f.path));
    d.innerHTML = `<h2>${esc(repo)}</h2><div style="margin:6px 0 10px">${capBadges(caps)}</div>${cat ? `<p>${esc(cat.desc)}</p>` : ''}
      <div class="row gap"><button data-open="https://huggingface.co/${esc(repo)}">Open on Hugging Face ↗</button></div>
      <table class="table"><thead><tr><th>File (quantization)</th><th>Size</th><th>Fits your PC?</th><th></th></tr></thead><tbody>
      ${shown.map((f) => {
        const parts = files.filter((x) => /-\d{5}-of-\d{5}/.test(f.path) && x.path.replace(/-\d{5}-of-\d{5}/, '') === f.path.replace(/-\d{5}-of-\d{5}/, ''));
        const size = parts.length ? parts.reduce((a, b) => a + (b.size || 0), 0) : f.size || 0;
        const need = size / 1e9 * 1.15 + 1;
        let fit = need < vram * 0.95 ? ['good', '✓ Full GPU offload'] : need < (vram + ram) * 0.6 ? ['good', 'Yes (GPU + RAM)'] : need < (vram + ram) * 0.85 ? ['maybe', 'Tight'] : ['bad', 'Too big'];
        if (/mmproj/i.test(f.path)) fit = ['good', '👁 vision add-on'];
        const have = local.has(baseName(f.path).toLowerCase());
        return `<tr><td>${esc(f.path)}${parts.length > 1 ? ` <span class="muted">(${parts.length} parts)</span>` : ''}</td><td>${size ? fmtSize(size) : '?'}</td><td><span class="fit ${fit[0]}">${fit[1]}</span></td>
          <td>${have ? '<span class="cap have">✓ Downloaded</span>' : `<button class="primary" data-dl='${esc(JSON.stringify(parts.length ? parts.map((p) => p.path) : [f.path]))}'>⬇ Download</button>`}</td></tr>`;
      }).join('')}</tbody></table>
      <p class="muted small">Tip: <b>Q4_K_M</b> is the best size/quality balance; Q5/Q6/Q8 are better but bigger. ${mmprojs.length ? '👁 The vision add-on (mmproj) is downloaded automatically with the model.' : ''} Your PC: ${ram.toFixed(0)} GB RAM${vram ? `, ${vram.toFixed(0)} GB VRAM` : ''}.</p>
      ${readme ? `<h3>Model card</h3><div class="readme">${esc(readme.replace(/^---[\s\S]*?---/, '').trim())}</div>` : ''}`;
    d.onclick = async (ev) => {
      const b = ev.target.closest('[data-dl]'); const o = ev.target.closest('[data-open]');
      if (o) api.invoke('shell:open', o.dataset.open);
      if (!b) return;
      const list = JSON.parse(b.dataset.dl);
      if (mmprojs.length && !list.some((p) => /mmproj/i.test(p))) {
        const mm = mmprojs.find((m) => /f16/i.test(m.path)) || mmprojs.find((m) => /q8/i.test(m.path)) || mmprojs[0];
        if (!local.has(baseName(mm.path).toLowerCase())) list.push(mm.path);
      }
      for (const p of list) { const id = await api.invoke('hf:download', repo, p); S.downloads[id] = { state: 'starting', done: 0, total: 0 }; }
      b.disabled = true; b.textContent = 'Downloading…'; renderDownloads(); toast('Download started');
    };
  } catch (err) {
    d.innerHTML = `<h2>${esc(repo)}</h2><div class="err">${esc(cleanErr(err))}</div><p><button class="primary" id="dz-fallback">Search Hugging Face for “${esc(repo.split('/')[1].replace(/-?gguf$/i, ''))}”</button></p>`;
    $('#dz-fallback').onclick = () => { $('#hf-q').value = repo.split('/')[1].replace(/-?gguf$/i, ''); hfSearch(); };
  }
};
async function showLocalDetail(p) {
  const m = S.models.find((x) => x.path === p); const c = { ...guessCaps(p), ...(S.dz.localCaps[p] || {}) };
  $('#hf-detail').innerHTML = `<h2>${esc(m.name)}</h2><div style="margin:6px 0 10px">${capBadges(c)}</div>
    <table class="table"><tbody><tr><td class="muted">File</td><td>${esc(p)}</td></tr><tr><td class="muted">Size</td><td>${fmtSize(m.size)}</td></tr>
    <tr><td class="muted">Architecture</td><td>${esc(c.arch || '?')}</td></tr><tr><td class="muted">Max context</td><td>${c.ctx ? Number(c.ctx).toLocaleString() + ' tokens' : '?'}</td></tr>
    <tr><td class="muted">Vision</td><td>${c.vision ? '✓ mmproj found — can see images & screenshots' : c.visionCapable ? 'Needs its mmproj file in the same folder' : 'No'}</td></tr></tbody></table>
    <div class="row gap" style="margin-top:12px"><button class="primary" id="ld-load">Load model</button><button id="ld-show">Show in folder</button></div>`;
  $('#ld-load').onclick = async () => { await setSetting({ active: { kind: 'gguf', id: p } }); await refreshModels(); show('chat'); loadModel(p); };
  $('#ld-show').onclick = () => api.invoke('shell:reveal', p);
}
function renderDownloads() {
  const ids = Object.keys(S.downloads);
  $('#dl-list').innerHTML = ids.length ? ids.map((id) => {
    const d = S.downloads[id]; const pct = d.total ? (d.done / d.total * 100) : 0;
    return `<div class="dl"><div class="name">${esc(baseName(id))}</div><div class="bar"><div style="width:${pct.toFixed(1)}%"></div></div>
      <div class="row gap"><span class="muted">${d.state === 'downloading' ? `${pct.toFixed(1)}% · ${fmtSize(d.done)} / ${fmtSize(d.total)} · ${fmtSize(d.speed || 0)}/s` : esc(d.state + (d.error ? ': ' + d.error : ''))}</span><div class="spacer"></div>
      ${d.state === 'downloading' || d.state === 'starting' ? `<button class="small ghost" data-cancel="${esc(id)}">Cancel</button>` : `<button class="small ghost" data-clear="${esc(id)}">✕</button>`}</div></div>`;
  }).join('') : '<div class="muted small">No downloads yet.</div>';
  const active = ids.filter((i) => ['downloading', 'starting'].includes(S.downloads[i].state)).length;
  $('#dl-badge').textContent = active; $('#dl-badge').classList.toggle('hidden', !active);
}
$('#dl-list').onclick = (e) => {
  const c = e.target.closest('[data-cancel]'); const x = e.target.closest('[data-clear]');
  if (c) api.invoke('dl:cancel', c.dataset.cancel);
  if (x) { delete S.downloads[x.dataset.clear]; renderDownloads(); }
};
api.on('dl-progress', (d) => {
  if (d.id.startsWith('engine:')) { const el = $('#engine-progress') || $('#welcome-progress'); if (el) el.textContent = d.state === 'downloading' ? `Downloading engine… ${(d.done / (d.total || 1) * 100).toFixed(0)}% (${fmtSize(d.done)})` : d.state; return; }
  S.downloads[d.id] = { ...(S.downloads[d.id] || {}), ...d };
  if (d.state === 'done') { toast('Downloaded ' + baseName(d.id) + ' ✓', 'ok'); refreshModels(); }
  if (d.state === 'error') toast('Download failed: ' + d.error, 'err');
  renderDownloads();
});

// ---------------------------------------------------------------- MY MODELS
async function renderModelsPage() {
  $('#models-dir').textContent = S.settings.modelsDir;
  await refreshModels();
  const a = S.settings.active;
  const caps = await api.invoke('models:caps', S.models.map((m) => m.path)).catch(() => ({}));
  $('#models-body').innerHTML = S.models.length ? S.models.map((m) => `<tr><td><b>${esc(m.name)}</b>${S.engine.ready && S.engine.model === m.path ? ' <span class="fit good">loaded</span>' : ''}<div class="muted small">${esc(m.folder)}</div></td><td>${capBadges({ ...guessCaps(m.path), ...caps[m.path] })}</td><td>${fmtSize(m.size)}</td>
    <td style="text-align:right"><button class="primary" data-load="${esc(m.path)}">Load</button><button data-reveal="${esc(m.path)}">Show</button><button data-del="${esc(m.path)}">Delete</button></td></tr>`).join('')
    : `<tr><td colspan="4" class="muted">No models yet. Download one from <a href="#" data-goto="discover">Discover</a>, or import .gguf files you already downloaded.</td></tr>`;
  $('#ollama-list').innerHTML = S.ollama.length ? S.ollama.map((m) => `<span class="chip">${esc(m.id)}</span>`).join(' ') : 'Ollama not detected (optional).';
}
$('#models-body').onclick = async (e) => {
  const t = e.target.closest('button,a'); if (!t) return;
  if (t.dataset.goto) { e.preventDefault(); show(t.dataset.goto); }
  if (t.dataset.load) { await setSetting({ active: { kind: 'gguf', id: t.dataset.load } }); await refreshModels(); show('chat'); loadModel(t.dataset.load); }
  if (t.dataset.reveal) api.invoke('shell:reveal', t.dataset.reveal);
  if (t.dataset.del && confirm('Move this model to the Recycle Bin?\n' + t.dataset.del)) { await api.invoke('models:delete', t.dataset.del); renderModelsPage(); }
};
async function afterImport(res) {
  const ok = res.filter((r) => r.ok).length; const bad = res.filter((r) => !r.ok);
  if (ok) toast(`Imported ${ok} model file(s) into your models folder ✓`, 'ok');
  bad.forEach((b) => toast(`${baseName(b.src)}: ${b.error}`, 'err'));
  renderModelsPage();
}
$('#models-import').onclick = async () => afterImport(await api.invoke('models:import'));
$('#models-import-folder').onclick = async () => afterImport(await api.invoke('models:importFolder'));
$('#models-open').onclick = () => api.invoke('shell:open', S.settings.modelsDir);
$('#models-change').onclick = async () => { const d = await api.invoke('dialog:pickDir', 'Choose models folder'); if (d) { await setSetting({ modelsDir: d }); renderModelsPage(); } };
$('#models-scan').onclick = async () => {
  $('#scan-results').innerHTML = '<p class="muted">Scanning…</p>';
  const found = (await api.invoke('models:scanDownloads')).filter((f) => !S.models.some((m) => m.path === f.path));
  $('#scan-results').innerHTML = found.length ? `<div class="card"><b>Found ${found.length} model file(s) outside your models folder</b>${found.map((f) => `<label class="row gap"><input type="checkbox" checked value="${esc(f.path)}"> ${esc(f.path)} <span class="muted">${fmtSize(f.size)}</span></label>`).join('')}<div><button class="primary" id="scan-import">Move selected into models folder</button></div></div>` : '<p class="muted">No .gguf files found in Downloads, Desktop or Documents.</p>';
  const b = $('#scan-import'); if (b) b.onclick = async () => { const paths = $$('#scan-results input:checked').map((i) => i.value); $('#scan-results').innerHTML = '<p class="muted">Moving…</p>'; await afterImport(await api.invoke('models:importPaths', paths)); $('#scan-results').innerHTML = ''; };
};
const dz = $('#dropzone');
dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('over'); };
dz.ondragleave = () => dz.classList.remove('over');
dz.ondrop = async (e) => { e.preventDefault(); dz.classList.remove('over'); const paths = [...e.dataTransfer.files].map((f) => api.pathForFile(f)); afterImport(await api.invoke('models:importPaths', paths)); };
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => e.preventDefault());

// ---------------------------------------------------------------- SETTINGS
const ENGINE_NAMES = { cuda12: 'NVIDIA CUDA 12', cuda13: 'NVIDIA CUDA 13', vulkan: 'Vulkan (NVIDIA / AMD / Intel)', hip: 'AMD HIP / ROCm', cpu: 'CPU only' };
async function installEngine(variant, progressEl) {
  try {
    const r = await api.invoke('engine:install', variant);
    S.settings = await api.invoke('settings:get'); toast('Engine installed: ' + ENGINE_NAMES[variant] + ' ' + r.version, 'ok');
    bindPanel(); return true;
  } catch (err) { if (progressEl) progressEl.textContent = '⚠ ' + cleanErr(err); toast(cleanErr(err), 'err'); return false; }
}
function renderSettings() {
  const s = S.settings; const win = S.sys.platform === 'win32';
  const f = (key, label, type = 'text', extra = '') => `<div class="set-row"><span>${label}</span><input data-k="${key}" type="${type}" value="${esc(s[key])}" ${extra}></div>`;
  $('#settings-page').innerHTML = `<h2>⚙ Settings</h2>
  <div class="set-sec"><h3>🧠 AI engine (llama.cpp)</h3>
    <p class="muted">Runs GGUF models on your PC. One-time download (~30–600 MB), then everything works offline.</p>
    <div class="set-row"><span>Installed engine</span><code>${esc(s.enginePath ? `${s.engineVariant} — ${s.enginePath}` : 'not installed')}</code></div>
    <div class="gpu-card"><span class="muted">Detected GPU:</span> ${S.gpu && S.gpu.gpus.length ? S.gpu.gpus.map((g) => `<b>${esc(g.name)}</b>${g.vramGB ? ` (${g.vramGB.toFixed(0)} GB)` : ''}`).join(', ') : '<span class="muted">none / unknown — CPU will be used</span>'}
      ${S.gpu ? `<span class="cap tools">Recommended: ${esc(ENGINE_NAMES[S.gpu.recommended])}</span>` : ''}</div>
    <div class="row gap wrap">${['cuda12', 'cuda13', 'vulkan', 'hip', 'cpu'].map((v) => `<button class="${S.gpu && S.gpu.recommended === v ? 'primary' : ''}" data-eng="${v}">Install ${esc(ENGINE_NAMES[v])}</button>`).join('')}<button id="eng-pick">Use existing llama-server.exe…</button></div>
    <p class="muted small">NVIDIA: use CUDA (CUDA 13 needs a recent driver, CUDA 12 works on older drivers). AMD/Intel: Vulkan (or HIP/ROCm for supported Radeon cards). Set how much of the model goes to the GPU with the <b>GPU offload</b> slider in the Chat side panel.</p>
    <p id="engine-progress" class="muted"></p>
    <details><summary class="muted">Engine log</summary><pre id="engine-log"></pre></details>
    ${f('port', 'Engine port', 'number')}
  </div>
  <div class="set-sec"><h3>📁 Folders</h3>
    <div class="set-row"><span>Models folder</span><div class="row gap"><input data-k="modelsDir" value="${esc(s.modelsDir)}"><button data-pick="modelsDir">Browse</button></div></div>
    <div class="set-row"><span>Projects folder (Code &amp; Games)</span><div class="row gap"><input data-k="workspace" value="${esc(s.workspace)}"><button data-pick="workspace">Browse</button></div></div>
  </div>
  <div class="set-sec"><h3>🦙 Ollama (optional)</h3>${f('ollamaUrl', 'Ollama URL')}<p class="muted small">If Ollama is running, its models appear in the model picker automatically.</p></div>
  <div class="set-sec"><h3>🌐 Online / OpenAI-compatible API (optional)</h3>
    <p class="muted small">Works with OpenAI, OpenRouter, Groq, Together, LM Studio server, KoboldCpp, text-generation-webui, vLLM… anything OpenAI-compatible.</p>
    ${f('onlineUrl', 'Base URL')}${f('onlineKey', 'API key', 'password')}${f('onlineModel', 'Model name')}
  </div>
  <div class="set-sec"><h3>🤗 Hugging Face</h3>${f('hfToken', 'Access token (only for gated models)', 'password')}</div>
  <div class="set-sec"><h3>🎨 App</h3>
    <div class="set-row"><span>Theme</span><select data-k="theme"><option value="dark">Dark</option><option value="light">Light</option></select></div>
    <div class="set-row"><span>Auto-approve risky tool actions (run commands, delete, write outside projects)</span><input type="checkbox" data-k="autoApprove" ${s.autoApprove ? 'checked' : ''}></div>
    <div class="set-row"><span>Minimize this app while the AI controls the PC</span><input type="checkbox" data-k="minimizeOnControl" ${s.minimizeOnControl ? 'checked' : ''}></div>
    <p class="muted small">Data folder: ${esc(S.sys.dataDir)} · version ${esc(S.sys.version)}</p>
  </div>`;
  $('[data-k=theme]').value = s.theme;
  api.invoke('engine:logs').then((l) => { const el = $('#engine-log'); if (el) el.textContent = l; });
}
$('#settings-page').onchange = async (e) => {
  const k = e.target.dataset.k; if (!k) return;
  const v = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'number' ? Number(e.target.value) : e.target.value;
  await setSetting({ [k]: v });
  if (k === 'theme') document.body.classList.toggle('light', v === 'light');
  if (['onlineUrl', 'onlineKey', 'onlineModel', 'ollamaUrl', 'modelsDir'].includes(k)) refreshModels();
  bindPanel(); toast('Saved', 'ok');
};
$('#settings-page').onclick = async (e) => {
  const t = e.target;
  if (t.dataset.pick) { const d = await api.invoke('dialog:pickDir', 'Choose folder'); if (d) { await setSetting({ [t.dataset.pick]: d }); renderSettings(); refreshModels(); } }
  if (t.id === 'eng-pick') { const p = await api.invoke('dialog:pickFile', 'Select llama-server executable', S.sys.platform === 'win32' ? [{ name: 'llama-server', extensions: ['exe'] }] : undefined); if (p) { await setSetting({ enginePath: p, engineVariant: 'custom' }); renderSettings(); } }
  if (t.dataset.eng) {
    $$('[data-eng]').forEach((b) => (b.disabled = true));
    $('#engine-progress').textContent = 'Contacting GitHub…';
    if (await installEngine(t.dataset.eng, $('#engine-progress'))) renderSettings(); else $$('[data-eng]').forEach((b) => (b.disabled = false));
  }
};

// ---------------------------------------------------------------- SKILLS
S.skills = [];
async function loadSkills() { S.skills = await api.invoke('skills:list').catch(() => []); }
function skillsInText(text) {
  const names = new Set();
  String(text).replace(/(^|\s)\/([a-z0-9][a-z0-9-]*)/gi, (m, a, n) => { if (S.skills.some((s) => s.name === n.toLowerCase())) names.add(n.toLowerCase()); return m; });
  return [...names];
}
async function skillsPrompt(conv, withCatalog) {
  let s = '';
  for (const n of conv.skills || []) { const t = await api.invoke('skills:text', n).catch(() => null); if (t) s += '\n\n' + t; }
  if (s) s = '\n\n=== ACTIVE SKILLS — the user turned these on; follow their instructions carefully ===' + s + '\n=== END OF SKILLS ===';
  const rest = S.skills.filter((k) => !(conv.skills || []).includes(k.name));
  if (withCatalog && rest.length) s += '\n\nOther installed skills (call use_skill to load one when the task matches):\n' + rest.map((k) => `- ${k.name}: ${k.description}`).join('\n');
  return s;
}
function renderSkillChips(el, conv, rerender) {
  const list = (conv && conv.skills) || [];
  el.innerHTML = list.map((n) => `<span class="chip skill" title="Skill active in this conversation">🧩 ${esc(n)} <b data-unskill="${esc(n)}" style="cursor:pointer">✕</b></span>`).join('');
  el.onclick = (e) => { const b = e.target.closest('[data-unskill]'); if (b && conv) { conv.skills = conv.skills.filter((x) => x !== b.dataset.unskill); rerender(); } };
}
function addSkillsFrom(conv, text) { const used = skillsInText(text); if (used.length) conv.skills = [...new Set([...(conv.skills || []), ...used])]; return used; }

// "/" picker in the message boxes
const slash = { el: null, items: [], sel: 0, start: 0 };
function slashClose() { $('#slash-menu').classList.add('hidden'); slash.el = null; }
function slashOpen(ta) {
  const caret = ta.selectionStart; const before = ta.value.slice(0, caret);
  const m = before.match(/(^|\s)\/([\w-]*)$/);
  if (!m) return slashClose();
  const q = m[2].toLowerCase();
  slash.items = S.skills.filter((s) => s.name.includes(q) || s.description.toLowerCase().includes(q)).slice(0, 30);
  slash.el = ta; slash.start = caret - m[2].length - 1; slash.sel = Math.min(slash.sel, Math.max(0, slash.items.length - 1));
  const menu = $('#slash-menu');
  menu.innerHTML = slash.items.length
    ? slash.items.map((s, i) => `<div class="opt ${i === slash.sel ? 'sel' : ''}" data-i="${i}"><b>/${esc(s.name)}</b><div>${esc(s.description)}</div></div>`).join('')
    : `<div class="opt" data-manage="1"><b>🧩 ${S.skills.length ? 'No matching skill' : 'No skills installed yet'}</b><div>Click to install or create skills</div></div>`;
  const r = ta.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(r.left, innerWidth - 430)) + 'px';
  menu.style.bottom = (innerHeight - r.top + 6) + 'px';
  menu.classList.remove('hidden');
}
function slashPick(i) {
  const s = slash.items[i]; const ta = slash.el; if (!s || !ta) return;
  const caret = ta.selectionStart;
  ta.value = ta.value.slice(0, slash.start) + '/' + s.name + ' ' + ta.value.slice(caret);
  const pos = slash.start + s.name.length + 2; ta.setSelectionRange(pos, pos); ta.focus(); slashClose();
}
$('#slash-menu').onmousedown = (e) => {
  e.preventDefault();
  if (e.target.closest('[data-manage]')) { slashClose(); return openSkills(); }
  const o = e.target.closest('[data-i]'); if (o) slashPick(+o.dataset.i);
};
for (const id of ['#chat-input', '#code-input']) {
  const ta = $(id);
  ta.addEventListener('input', () => slashOpen(ta));
  ta.addEventListener('blur', () => setTimeout(() => { if (slash.el === ta) slashClose(); }, 150));
  ta.addEventListener('keydown', (e) => {
    if (slash.el !== ta || $('#slash-menu').classList.contains('hidden')) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); slash.sel = (slash.sel + (e.key === 'ArrowDown' ? 1 : -1) + slash.items.length) % Math.max(1, slash.items.length); slashOpen(ta); }
    else if ((e.key === 'Enter' || e.key === 'Tab') && slash.items.length) { e.preventDefault(); e.stopImmediatePropagation(); slashPick(slash.sel); }
    else if (e.key === 'Escape') { e.preventDefault(); slashClose(); }
  }, true);
}

// Skills manager
async function openSkills() {
  await loadSkills();
  const target = S.view === 'code' ? '#code-input' : '#chat-input';
  modal(`<h2>🧩 Skills</h2>
    <p class="muted">Skills are instruction packs (a <code>SKILL.md</code> file, optionally with templates, scripts or examples) that teach the AI how to do a task. Type <b>/</b> in a message box to use one. With tools on, the AI can also load a matching skill by itself.</p>
    <div class="row gap wrap"><button class="primary" id="sk-files">⬆ Upload skill files…</button><button id="sk-folder">Upload a skill folder…</button><button id="sk-new">＋ Create skill</button><button id="sk-open">Open skills folder</button></div>
    <div id="sk-drop" class="dropzone">Drop <b>SKILL.md</b>, <b>.md</b>, <b>.txt</b>, <b>.zip</b> or <b>.skill</b> files (or skill folders) here to install them</div>
    <div id="sk-list">${S.skills.length ? S.skills.map((s) => `<div class="skill-row"><div class="grow"><b>/${esc(s.name)}</b><div class="muted small">${esc(s.description)}</div>${s.files.length ? `<div class="muted small">+ ${s.files.length} file(s)</div>` : ''}</div>
      <button class="primary small" data-use="${esc(s.name)}">Use</button><button class="small" data-view="${esc(s.id)}">Files</button><button class="small" data-del="${esc(s.id)}">Delete</button></div>`).join('') : '<p class="muted">No skills installed yet.</p>'}</div>
    <div class="row" style="justify-content:flex-end"><button data-close="">Close</button></div>`, (close) => {
    const after = async (res) => {
      res.filter((r) => r.ok).forEach((r) => toast('Installed skill: ' + r.id, 'ok'));
      res.filter((r) => !r.ok).forEach((r) => toast(`${baseName(r.src)}: ${r.error}`, 'err'));
      if (res.length) openSkills();
    };
    $('#sk-files').onclick = async () => after(await api.invoke('skills:installDialog', false));
    $('#sk-folder').onclick = async () => after(await api.invoke('skills:installDialog', true));
    $('#sk-open').onclick = () => api.invoke('skills:openFolder');
    const dz = $('#sk-drop');
    dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('over'); };
    dz.ondragleave = () => dz.classList.remove('over');
    dz.ondrop = async (e) => { e.preventDefault(); after(await api.invoke('skills:installPaths', [...e.dataTransfer.files].map((f) => api.pathForFile(f)))); };
    $('#sk-list').onclick = async (e) => {
      const t = e.target;
      if (t.dataset.use) { close(); const ta = $(target); ta.value = `/${t.dataset.use} ` + ta.value; ta.focus(); }
      if (t.dataset.view) api.invoke('skills:openFolder', t.dataset.view);
      if (t.dataset.del && confirm('Delete this skill?')) { await api.invoke('skills:delete', t.dataset.del); openSkills(); }
    };
    $('#sk-new').onclick = () => modal(`<h3>＋ Create a skill</h3>
      <label class="muted small">Name (used as /name)</label><input id="skn" placeholder="e.g. godot-platformer">
      <label class="muted small">Description (when should it be used?)</label><input id="skd" placeholder="e.g. Build 2D platformer games in Godot 4">
      <label class="muted small">Instructions (markdown)</label><textarea id="skb" rows="12" placeholder="Step-by-step instructions, rules, templates, examples…"></textarea>
      <div class="row gap" style="justify-content:flex-end;margin-top:10px"><button data-close="">Cancel</button><button class="primary" id="sk-save">Save skill</button></div>`, (c2) => {
      $('#sk-save').onclick = async () => {
        const n = $('#skn').value.trim(); if (!n || !$('#skb').value.trim()) return toast('Name and instructions are required', 'err');
        await api.invoke('skills:create', n, $('#skd').value.trim(), $('#skb').value); c2(); toast('Skill created', 'ok'); openSkills();
      };
    });
  });
}
$$('.skills-btn').forEach((b) => (b.onclick = openSkills));

// ---------------------------------------------------------------- init
(async function init() {
  S.settings = await api.invoke('settings:get');
  S.sys = await api.invoke('sys:info');
  S.engine = await api.invoke('engine:state');
  document.body.classList.toggle('light', S.settings.theme === 'light');
  S.chats = await api.invoke('chats:load');
  S.chatId = S.chats[0] && S.chats[0].id;
  bindPanel(); renderChatList(); renderChat(); renderDownloads();
  S.code.mode = localStorage.getItem('code.mode') || 'code'; $('#code-mode').value = S.code.mode;
  const dir = localStorage.getItem('code.dir'); if (dir) openWorkspace(dir); else renderCodeConv();
  show('chat');
  await refreshModels();
  fillOpenWith();
  await loadSkills();
  S.gpu = await api.invoke('gpu:detect').catch(() => null);
  bindPanel();
  if (!S.settings.enginePath) {
    const rec = (S.gpu && S.gpu.recommended) || 'vulkan';
    const g = S.gpu && S.gpu.gpus[0];
    modal(`<h2>👋 Welcome to Local LLM Studio</h2><p>Run AI models privately on your own PC — chat, control your computer and apps, vibe-code and make games, all offline.</p>
      <p>${g ? `Detected GPU: <b>${esc(g.name)}</b>${g.vramGB ? ` (${g.vramGB.toFixed(0)} GB)` : ''}. ` : ''}Recommended engine: <b>${esc(ENGINE_NAMES[rec])}</b> (one-time download, then it works offline).</p>
      <p id="welcome-progress" class="muted"></p>
      <div class="row gap" style="justify-content:flex-end"><button data-close="">Later</button><button class="primary" id="welcome-go">Install ${esc(ENGINE_NAMES[rec])}</button></div>`, (close) => {
      $('#welcome-go').onclick = async () => {
        $('#welcome-go').disabled = true; $('#welcome-progress').textContent = 'Downloading…';
        if (await installEngine(rec, $('#welcome-progress'))) { close(); if (!S.models.length) { show('discover'); toast('Now pick a model from the Catalog and download it ⬇', 'ok'); } }
        else $('#welcome-go').disabled = false;
      };
    });
  }
})();
