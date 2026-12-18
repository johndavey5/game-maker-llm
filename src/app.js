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
  plug: '<path d="M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0zM12 18v4"/>',
  brush: '<path d="M14 4l6 6-8 8H6v-6zM4 20h5"/><circle cx="17" cy="7" r="0.5"/>',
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
  if (view === 'create') renderCreate();
  if (view === 'apps') renderApps();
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
  const lines = text.split('\n'); let html = ''; let list = null; let para = []; let table = null;
  const cells = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
  const flushT = () => { if (table) { html += `<table class="md-table"><thead><tr>${table.head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${table.rows.map((r) => `<tr>${table.head.map((_, i) => `<td>${inline(r[i] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table>`; table = null; } };
  const flushP = () => { if (para.length) { html += `<p>${para.map(inline).join('<br>')}</p>`; para = []; } };
  const flushL = () => { if (list) { html += `<${list.t}>${list.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${list.t}>`; list = null; } };
  for (let k = 0; k < lines.length; k++) {
    const l = lines[k]; let m;
    if (table && /^\s*\|.*\|\s*$/.test(l)) { table.rows.push(cells(l)); continue; }
    flushT();
    if (/^\s*\|.*\|\s*$/.test(l) && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(lines[k + 1] || '')) { flushP(); flushL(); table = { head: cells(l), rows: [] }; k++; continue; }
    if ((m = l.match(/^(#{1,6})\s+(.*)/))) { flushP(); flushL(); const n = Math.min(m[1].length + 1, 6); html += `<h${n}>${inline(m[2])}</h${n}>`; }
    else if ((m = l.match(/^\s*([-*+]|\d+[.)])\s+(.*)/))) { flushP(); const t = /\d/.test(m[1]) ? 'ol' : 'ul'; if (!list || list.t !== t) { flushL(); list = { t, items: [] }; } list.items.push(m[2]); }
    else if (/^\s*(---|\*\*\*)\s*$/.test(l)) { flushP(); flushL(); html += '<hr>'; }
    else if ((m = l.match(/^>\s?(.*)/))) { flushP(); flushL(); html += `<blockquote>${inline(m[1])}</blockquote>`; }
    else if (!l.trim()) { flushP(); flushL(); }
    else { flushL(); para.push(l); }
  }
  flushP(); flushL(); flushT();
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
    el.innerHTML = m.auto ? `<div class="who">📸 Image the AI looked at</div>${imgs}` : `<div class="who">You</div><div class="bubble">${esc(txt)}${imgs}</div>`;
  } else if (m.role === 'assistant') {
    const [think, body] = splitThink(m.content);
    const reasoning = (m.reasoning || '') + (think || '');
    const si = body.trim() && !m.streaming ? speakStore.push(body) - 1 : -1;
    let h = `<div class="who">Assistant ${m.model ? `<span class="muted">· ${esc(m.model)}</span>` : ''}${si >= 0 ? `<button class="speak-btn" data-speak="${si}" title="Read aloud (Qwen voice)">🔊</button>` : ''}</div>`;
    if (reasoning) h += `<details${m.streaming && !body ? ' open' : ''}><summary>💭 Thinking${m.streaming && !body ? '…' : ''}</summary><pre>${esc(reasoning)}</pre></details>`;
    h += `<div class="body ${m.streaming ? 'cursor' : ''}">${md(body)}</div>`;
    for (const tc of m.tool_calls || []) {
      const res = conv.messages.slice(idx + 1).find((x) => x.role === 'tool' && x.tool_call_id === tc.id);
      if (tc.function.name === 'update_plan') { let st = []; try { st = JSON.parse(tc.function.arguments).steps || []; } catch {} h += planHtml(st); continue; }
      if (tc.function.name === 'run_subagent' && !res && conv.subNow) { h += `<div class="subagent">🤖 Helper agent #${conv.subNow.n} working: ${esc(conv.subNow.task)} <span class="muted">· ${conv.subNow.steps} actions</span></div>`; continue; }
      let args = tc.function.arguments; try { args = JSON.stringify(JSON.parse(args), null, 2); } catch {}
      h += `<details class="tool"${res && res.image ? ' open' : ''}><summary>🛠 ${esc(tc.function.name)} ${res ? '✓' : '<span class="muted">running…</span>'}</summary><pre>${esc(args)}</pre>${res ? `<pre>${esc(res.content)}</pre>` : ''}${res && res.image ? `<img class="gen" src="${res.image}">` : ''}</details>`;
    }
    if (m.error) h += `<div class="err">⚠ ${esc(m.error)}</div>`;
    if (m.stats) h += `<div class="stats">${esc(m.stats)}</div>`;
    el.innerHTML = h;
  } else return null;
  return el;
}
// Chat view: follows new text only while you're at the bottom. Scroll up and it stays put
// (with a "Jump to latest" button); only messages that changed are redrawn, so long chats stay smooth.
function setupFollow(container) {
  if (container._followSetup) return; container._followSetup = true; container._follow = true;
  const wrap = document.createElement('div'); wrap.className = 'jump-wrap';
  wrap.innerHTML = '<button class="jump-latest hidden" title="Scroll to the newest text">↓ Jump to latest</button>';
  container.after(wrap); container._jump = wrap.firstChild;
  const nearBottom = () => container.scrollHeight - container.scrollTop - container.clientHeight < 40;
  const update = () => container._jump.classList.toggle('hidden', container._follow || nearBottom());
  container._updateJump = update;
  container.addEventListener('scroll', () => {
    if (container._autoScrolling) { container._autoScrolling = false; return; }
    container._follow = nearBottom(); update();
  }, { passive: true });
  // wheel / touch / keys up = the user wants to read: stop following straight away (even mid-stream)
  container.addEventListener('wheel', (e) => { if (e.deltaY < 0) { container._follow = false; update(); } }, { passive: true });
  container.addEventListener('touchmove', () => { container._follow = nearBottom(); update(); }, { passive: true });
  container.addEventListener('mousedown', (e) => { if (e.offsetX > container.clientWidth) { container._follow = false; } }); // dragging the scrollbar
  container._jump.onclick = () => { container._follow = true; scrollToEnd(container); update(); };
}
function scrollToEnd(container) {
  if (container.scrollHeight - container.scrollTop - container.clientHeight < 2) return;
  container._autoScrolling = true; container.scrollTop = container.scrollHeight;
}
const PLAN_ICON = { pending: '⬜', in_progress: '⏳', done: '✅', failed: '❌' };
function planHtml(steps) {
  if (!steps.length) return '';
  const d = steps.filter((x) => x.status === 'done').length;
  return `<div class="plan"><div class="plan-h">📋 Plan <span class="muted">${d}/${steps.length} done</span></div>${steps.map((x) => `<div class="plan-s ${esc(x.status || 'pending')}">${PLAN_ICON[x.status] || '⬜'} ${esc(x.step || x.text || '')}</div>`).join('')}</div>`;
}
function renderConv(container, conv, emptyHtml) {
  setupFollow(container);
  const key = conv ? conv.id || conv : null;
  if (!conv || !conv.messages.length) { container.innerHTML = emptyHtml || ''; container._key = key; container._count = 0; container._follow = true; container._updateJump(); return; }
  if (container._key !== key || !container.querySelector(':scope > .msg')) { container.innerHTML = ''; container._key = key; container._count = 0; container._follow = true; }
  // you just sent something: follow the answer
  if (conv.messages.length > (container._count || 0) && conv.messages.slice(container._count || 0).some((m) => m.role === 'user')) container._follow = true;
  container._count = conv.messages.length;
  const els = []; conv.messages.forEach((m, i) => { const el = renderMsg(m, conv, i); if (el) els.push(el); });
  const old = [...container.children].filter((c) => c.classList.contains('msg'));
  if (old.length !== container.children.length) { container.innerHTML = ''; old.length = 0; }
  els.forEach((el, i) => {
    const o = old[i];
    if (!o) { container.appendChild(el); return; }
    if (o.className === el.className && o.innerHTML === el.innerHTML) return; // unchanged
    // keep <details> the user opened or closed (thinking, tool calls) as they were
    const oD = o.querySelectorAll('details'), nD = el.querySelectorAll('details');
    if (oD.length === nD.length) oD.forEach((d, j) => { if (d._userToggled) { nD[j].open = d.open; nD[j]._userToggled = true; } });
    o.replaceWith(el);
  });
  for (let i = els.length; i < old.length; i++) old[i].remove();
  if (container._follow) scrollToEnd(container);
  container._updateJump();
}
document.addEventListener('click', (e) => { const sm = e.target.closest('summary'); if (sm && sm.parentElement.tagName === 'DETAILS') sm.parentElement._userToggled = true; }, true);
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
    for (let step = 0; step < (o.maxSteps || 40); step++) {
      let tools = o.tools && o.tools.length ? await api.invoke('tools:schemas', o.tools) : null;
      if (tools && !tools.length) tools = null;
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
        if (result === undefined && name === 'update_plan') { conv.plan = (args.steps || []).map((x) => ({ step: String(x.step || x.text || x), status: x.status || 'pending' })); result = 'Plan updated. Now carry on with the next step.'; }
        if (result === undefined && name === 'run_subagent') result = await runSubagent(conv, args, o);
        if (result === undefined) result = await api.invoke('tools:run', name, args, ctx);
        let shown;
        if (result && typeof result === 'object' && result.show) { shown = result.image; if (result.see && canSee()) images.push(result.image); result = result.text; }
        if (result && typeof result === 'object') {
          if (canSee()) images.push(result.image);
          else result.text += '\n(The current model cannot see images. Use ui_elements and list_windows to read the screen instead, or load a vision model.)';
          result = result.text;
        }
        if (CONTROL_TOOLS.includes(name)) usedControl = true;
        conv.messages.push({ role: 'tool', tool_call_id: tc.id, name, content: String(result), ...(shown ? { image: shown } : {}) });
        render();
        if (conv.stopped) break;
      }
      for (const img of images) conv.messages.push({ role: 'user', auto: true, content: [{ type: 'text', text: 'Here is the image from the tool you just used (screenshot / game snapshot). Look at it and decide your next action.' }, { type: 'image_url', image_url: { url: img } }] });
      if (images.length) render();
      if (conv.stopped) break;
    }
  } finally {
    if (usedControl) api.invoke('win:restore');
    conv.busy = false; o.onBusy && o.onBusy(false); render(); o.done && o.done();
  }
}
// a helper agent: its own short conversation with the same tools; returns its final report
async function runSubagent(parent, args, o) {
  const sub = { id: uid(), messages: [{ role: 'user', content: String(args.task || '') + (args.context ? '\n\nContext:\n' + args.context : '') }] };
  const n = (parent.subs = (parent.subs || 0) + 1);
  parent.subNow = { n, task: String(args.task || '').slice(0, 120), steps: 0 }; o.render();
  const watch = setInterval(() => { if (parent.stopped) stopConv(sub); }, 300);
  try {
    await runAgent(sub, {
      tools: (o.tools || []).filter((t) => !['run_subagent', 'update_plan'].includes(t)), cwd: o.cwd, maxSteps: 60,
      system: async () => (await o.system()) + '\n\nYou are a helper agent working for the main agent. Do exactly the task you are given, using your tools, without asking questions. Finish with a short report: what you did, the result, and any file paths.',
      render: () => { if (parent.subNow) parent.subNow.steps = sub.messages.filter((m) => m.role === 'tool').length; o.render(); },
    });
  } finally { clearInterval(watch); parent.subNow = null; o.render(); }
  const last = [...sub.messages].reverse().find((m) => m.role === 'assistant' && splitThink(m.content || '')[1].trim());
  const did = sub.messages.filter((m) => m.role === 'tool').map((m) => m.name);
  return `Helper agent #${n} report${did.length ? ` (used: ${[...new Set(did)].join(', ')})` : ''}:\n` + (last ? splitThink(last.content)[1].trim() : '(no report)');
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
api.on('engine-log', (l) => { if (/instead.$/.test(l)) { const w = $('#engine-progress') || $('#welcome-progress'); if (w) w.textContent = l; } const el = $('#engine-log'); if (el) { el.textContent += l + '\n'; el.scrollTop = el.scrollHeight; } });

// ---------------------------------------------------------------- CHAT view
const curChat = () => S.chats.find((c) => c.id === S.chatId);
let saveT = null;
const saveChats = () => { clearTimeout(saveT); saveT = setTimeout(() => api.invoke('chats:save', S.chats.map((c) => ({ ...c, busy: false, reqId: null }))), 500); };
function newChat() {
  const c = { id: uid(), title: 'New chat', messages: [], created: Date.now(), pc: $('#tg-pc').checked, ctl: $('#tg-ctl').checked, web: $('#tg-web').checked, agent: $('#tg-agent').checked, apps: $('#tg-apps').checked };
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
  if (c) { $('#tg-pc').checked = !!c.pc; $('#tg-ctl').checked = !!c.ctl; $('#tg-web').checked = c.web !== false; $('#tg-agent').checked = !!c.agent; $('#tg-apps').checked = c.apps !== false; }
  renderSkillChips($('#chat-skills'), c, () => { renderChat(); saveChats(); });
  const busy = !!(c && c.busy);
  $('#chat-send').classList.toggle('hidden', busy); $('#chat-stop').classList.toggle('hidden', !busy);
}
$('#chat-msgs').onclick = (e) => { const b = e.target.closest('[data-sug]'); if (b) { if (b.dataset.pc) $('#tg-pc').checked = true; $('#chat-input').value = b.dataset.sug; sendChat(); } };
$('#tg-pc').onchange = $('#tg-web').onchange = $('#tg-ctl').onchange = $('#tg-agent').onchange = $('#tg-apps').onchange = () => { const c = curChat(); if (c) { c.pc = $('#tg-pc').checked; c.ctl = $('#tg-ctl').checked; c.web = $('#tg-web').checked; c.agent = $('#tg-agent').checked; c.apps = $('#tg-apps').checked; saveChats(); } };

const PC_TOOLS = ['find_software', 'search_files', 'list_apps', 'open_app', 'open_path', 'list_dir', 'read_file', 'write_file', 'edit_file', 'make_dir', 'delete_path', 'run_command', 'system_info', 'find_game_engines', 'create_game_project', 'open_in_game_engine', 'preview_html'];
const WEB_TOOLS = ['web_search', 'fetch_url'];
const CONTROL_TOOLS = ['screenshot', 'list_windows', 'focus_window', 'ui_elements', 'click_element', 'set_text', 'mouse_click', 'mouse_move', 'mouse_drag', 'scroll', 'type_text', 'press_keys', 'wait'];
const MEDIA_TOOLS = ['generate_image', 'generate_speech', 'generate_music', 'generate_sfx', 'game_snapshot', 'make_video', 'send_assets_to_engine', 'run_engine_script'];
const CREATIVE_NOTE = `
Creative studio (all offline): generate_image (Ideogram 4.6 Dev: characters, sprites, backgrounds, storyboards), generate_speech (Qwen3-TTS: character voices, narration), generate_music (ACE-Step: songs and soundtracks in any genre), generate_sfx (instant game sound effects: coin, jump, laser, explosion, hit, powerup, footstep, UI clicks...), make_video (scenes of image + voice + background music into an MP4), game_snapshot (a picture of the game you are making: renders HTML5 games, runs Godot/pygame games, or captures any editor/game window).
When the user asks for a cartoon, animation, game, trailer or story — especially while connected to Unreal Engine, Unity, Godot, Blender or another editor — USE THESE TOOLS YOURSELF, do not just describe what to do:
1. Plan briefly (story/scenes or game design, art style, characters, voices).
2. Make the art with generate_image (keep one consistent style; reuse the same character description, or pass an earlier image in ref_images for consistency). Save into the project (e.g. assets/art/...).
3. Make each line of dialogue/narration with generate_speech (one WAV per line, a fitting speaker per character).
4. Make music with generate_music (instrumental for background/level music; use .wav when the target is Unreal) and sound effects with generate_sfx (save them into the project, e.g. assets/sfx/jump.wav, and hook them up in the code).
5. Cartoon/video: call make_video with the scenes (image + its voice line) and the music. Game: write the code/scenes and call send_assets_to_engine to put the assets into the engine project (Unreal Content/AI_Assets, Unity Assets/AI_Assets, Godot res://ai_assets), then use run_engine_script (Unreal/Blender Python, Godot GDScript) or the editor UI (screen control) to place them in levels/scenes.
6. When the user asks to see the game (or after big changes), call game_snapshot to show a picture of it.
7. Finish with a list of the files you made and where they are.`;
const OFFICE_TOOLS = ['create_spreadsheet', 'read_spreadsheet', 'create_document', 'create_presentation'];
const AGENT_TOOLS = ['update_plan', 'run_subagent'];
const AGENT_NOTE = `You are in AGENT MODE: you work on your own until the user's task is completely done, like a capable assistant using this computer.
1. First call update_plan with all the steps. Update it as each step starts (in_progress) and finishes (done / failed).
2. To make something (art, 3D, video, music, documents, games, apps), call find_software to see which editors are installed and use the best one through its command line or scripting (see "how to use"), a connector, or by operating its window. If no suitable app is installed, create the result yourself: write the files directly (SVG, HTML/JS, Python, MusicXML/MIDI, .docx/.xlsx/.pptx, OBJ…) or use generate_image / generate_music / generate_sfx / make_video.
3. Do the steps with your tools. Prefer the most direct way: app connectors (tools named mcp_…) and file / command / office tools first; operate apps with the screen tools (ui_elements, click_element, type_text…) when there is no other way.
4. After important actions check the result (read the file back, ui_elements, screenshot) and fix problems yourself.
5. Give independent sub-tasks (research, writing one file, checking something) to helper agents with run_subagent.
6. Only ask the user if you are truly blocked or before something irreversible. End with a short summary of what you did and where the results are.

`;
const appsOn = () => (S.mcp || []).some((x) => x.status === 'connected');
function appsNote() {
  const on = (S.mcp || []).filter((x) => x.status === 'connected');
  return on.length ? `\n\nConnected apps (use their mcp_… tools directly; they are faster and more reliable than clicking): ${on.map((x) => `${x.name} (${x.tools.length} tools)`).join(', ')}.` : '';
}
const CODE_TOOLS = ['find_software', 'list_dir', 'read_file', 'write_file', 'edit_file', 'make_dir', 'delete_path', 'search_in_files', 'run_command', 'preview_html', 'open_path', 'open_app', 'list_apps', 'search_files', 'find_game_engines', 'open_in_game_engine', 'system_info'];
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
  const agent = $('#tg-agent').checked;
  const tools = agent ? [...new Set([...PC_TOOLS, ...CODE_TOOLS, ...CONTROL_TOOLS, ...WEB_TOOLS, ...MEDIA_TOOLS, ...OFFICE_TOOLS, ...AGENT_TOOLS, '@mcp'])]
    : [...(c.pc || c.ctl ? [...PC_TOOLS, 'game_snapshot', ...OFFICE_TOOLS] : []), ...(c.ctl ? CONTROL_TOOLS : []), ...(c.web ? WEB_TOOLS : []), ...($('#tg-apps').checked && appsOn() ? ['@mcp'] : [])];
  if (!agent && $('#tg-media').checked) tools.push(...MEDIA_TOOLS.filter((t) => !tools.includes(t)));
  if (tools.length && S.skills.length) tools.push('use_skill');
  await runAgent(c, {
    tools, maxSteps: agent ? 200 : 40,
    system: async () => (agent ? AGENT_NOTE : '') + S.settings.systemPrompt + (await skillsPrompt(c, tools.includes('use_skill'))) + (tools.length ? envNote() + '\nYou have tools to act on the computer' + (c.web ? ' and the internet (web_search needs no API key — use it for anything current or that you are unsure about)' : '') + '. Use them whenever they help; never invent file paths or results.' + (c.ctl || agent ? CONTROL_NOTE : '') + (tools.includes('generate_music') ? CREATIVE_NOTE : '') + (tools.includes('@mcp') ? appsNote() : '') : ''),
    render: () => { if (S.chatId === c.id) renderChat(); },
    done: () => {
      saveChats();
      const last = [...c.messages].reverse().find((m) => m.role === 'assistant' && splitThink(m.content)[1].trim());
      if ($('#tg-speak').checked && last && !c.stopped) speakText(splitThink(last.content)[1]);
    },
  });
}
$('#chat-send').onclick = sendChat;
$('#chat-stop').onclick = () => { stopConv(curChat()); stopSpeaking(); };
$('#tg-speak').checked = !!S.settings.autoSpeak;
$('#tg-speak').onchange = (e) => { setSetting({ autoSpeak: e.target.checked }); if (!e.target.checked) stopSpeaking(); };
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
    `\nRules:\n- Use tools to look at and change files. Use relative paths inside the project.\n- When creating or rewriting a file, call write_file with the COMPLETE file content — never leave placeholders like "rest of code here". Use edit_file for small changes.\n- Make code that runs without extra setup when possible.\n- For web/HTML projects, call preview_html to show the result. Use run_command (${S.sys.platform === 'win32' ? 'PowerShell' : 'shell'}) to run scripts, install packages or build.\n- You can create game art and images offline with generate_image (save them into the project, e.g. assets/), and voice lines / narration with generate_speech (WAV files), music with generate_music, sound effects with generate_sfx (WAV, instant), and videos with make_video.
- When the user asks to see the game, or to check your work after changes, call game_snapshot (HTML5: path to index.html, optionally keys to press first; Godot/pygame: the project folder; or window: an editor/game window title). The picture is shown to the user.
- You have full access to this PC: you may open and operate other apps (editors, game engines, browsers, terminals) when the user asks or when it helps.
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
    tools: [...CODE_TOOLS, ...MEDIA_TOOLS, ...OFFICE_TOOLS, ...($('#code-apps').checked && appsOn() ? ['@mcp'] : []), ...(S.skills.length ? ['use_skill'] : []), ...($('#code-ctl').checked ? CONTROL_TOOLS : []), ...($('#code-web').checked ? WEB_TOOLS : []), ...(S.code.mode === 'game' ? ['create_game_project'] : [])],
    cwd: () => dir, system: async () => codeSystem() + ($('#code-apps').checked ? appsNote() : '') + (await skillsPrompt(conv, S.skills.length > 0)),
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
S.dz = { tab: 'catalog', caps: new Set(), results: [], localCaps: {}, searched: false, all: [], allNext: '', allLoaded: false, allBusy: false, allKey: '' };
// where a downloaded model belongs: chat models in the models folder, others in the 🎨 Create folders
function kindOf(pipeline, repo = '') {
  if (pipeline === 'text-to-image' || /stable-diffusion|sdxl|flux|ideogram|sd3|hidream|qwen-image|z-image|wan2|chroma/i.test(repo) && !/vl|instruct|chat/i.test(repo)) return 'image';
  if (/ace-?step|music|song/i.test(repo) || (pipeline === 'text-to-audio' && !/tts|speech|voice/i.test(repo))) return 'music';
  if (pipeline === 'text-to-speech' || /tts|outetts|orpheus|kokoro/i.test(repo)) return 'voice';
  return '';
}
const PIPE_LABEL = { 'text-generation': '💬 Text', 'image-text-to-text': '👁 Vision', 'text-to-image': '🖼 Image gen', 'text-to-speech': '🗣 TTS', 'automatic-speech-recognition': '🎙 Speech-to-text', 'text-to-audio': '🎵 Audio', 'feature-extraction': '🔢 Embeddings', 'sentence-similarity': '🔢 Embeddings', 'image-to-image': '🖼 Image edit', 'any-to-any': '✨ Multimodal' };
async function loadAll(more) {
  const key = [$('#hf-q').value.trim(), $('#all-type').value, $('#hf-sort').value].join('|');
  if (!more && S.dz.allKey === key && S.dz.allLoaded) return;
  if (S.dz.allBusy) return;
  if (!more) { S.dz.all = []; S.dz.allNext = ''; S.dz.allKey = key; }
  S.dz.allBusy = true; S.dz.allLoaded = true; renderAllList();
  try {
    const r = await api.invoke('hf:browse', more && S.dz.allNext ? { next: S.dz.allNext } : { q: $('#hf-q').value.trim(), pipeline: $('#all-type').value, sort: $('#hf-sort').value });
    const seen = new Set(S.dz.all.map((m) => m.id));
    S.dz.all.push(...r.items.filter((m) => !seen.has(m.id)).map((m) => ({ ...m, caps: guessCaps(m.id, m.tags, m.pipeline) })));
    S.dz.allNext = r.next; S.dz.allErr = '';
  } catch (e) { S.dz.allErr = cleanErr(e); if (!more) S.dz.allLoaded = false; }
  S.dz.allBusy = false;
  if (S.dz.tab === 'all') renderAllList();
}
function renderAllList() {
  const box = $('#hf-results'); if (S.dz.tab !== 'all') return;
  const list = S.dz.all.filter((m) => passCaps(m.caps));
  box.innerHTML = `<div class="muted small" style="padding:2px 4px 6px">${S.dz.all.length.toLocaleString()} models shown${S.dz.allNext ? ' · more load as you scroll' : S.dz.all.length ? ' · that is all of them' : ''}${S.dz.caps.size ? ` · ${list.length} match your filters` : ''}</div>`
    + list.map((m) => dzItem(m.id, m.caps, `${PIPE_LABEL[m.pipeline] || '📦 GGUF'} · ⬇ ${(m.downloads || 0).toLocaleString()} · ♥ ${m.likes || 0}`)).join('')
    + (S.dz.allErr ? `<div class="err">${esc(S.dz.allErr)}<br><span class="muted">Browsing needs an internet connection.</span></div>` : '')
    + (S.dz.allBusy ? '<div class="muted" style="padding:8px">Loading models from Hugging Face… (no account or API key needed)</div>' : S.dz.allNext ? '<button id="all-more" class="ghost" style="width:100%;margin:6px 0">Load more models ⬇</button>' : '');
}
$('#hf-results').addEventListener('scroll', (e) => { const el = e.target; if (S.dz.tab === 'all' && S.dz.allNext && !S.dz.allBusy && el.scrollTop + el.clientHeight > el.scrollHeight - 400) loadAll(true); });
$('#hf-results').addEventListener('click', (e) => { if (e.target.id === 'all-more') { e.stopPropagation(); loadAll(true); } }, true);
$('#all-type').onchange = () => loadAll(false);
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
  $('#hf-sort').classList.toggle('hidden', S.dz.tab !== 'search' && S.dz.tab !== 'all');
  $('#all-type').classList.toggle('hidden', S.dz.tab !== 'all');
  if (S.dz.tab === 'all') { renderAllList(); return loadAll(false); }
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
$('#cap-chips').onclick = (e) => { const c = e.target.closest('[data-cap]'); if (!c) return; S.dz.caps.has(c.dataset.cap) ? S.dz.caps.delete(c.dataset.cap) : S.dz.caps.add(c.dataset.cap); if (S.dz.tab === 'search' && !$('#hf-q').value.trim()) hfSearch(); else if (S.dz.tab === 'all') renderAllList(); else renderDz(); };
$('#hf-chips').innerHTML = ['qwen3', 'llama', 'gemma', 'mistral', 'deepseek', 'phi', 'abliterated', 'uncensored', 'coder', 'bartowski', 'unsloth'].map((q) => `<span class="chip" data-q="${q}">${q}</span>`).join('');
$('#hf-chips').onclick = (e) => { const c = e.target.closest('[data-q]'); if (c) { $('#hf-q').value = c.dataset.q; S.dz.tab === 'all' ? loadAll(false) : hfSearch(); } };
$('#hf-go').onclick = () => (S.dz.tab === 'all' ? loadAll(false) : hfSearch());
$('#hf-q').onkeydown = (e) => { if (e.key === 'Enter' && S.dz.tab === 'all') return loadAll(false); if (e.key === 'Enter') { S.dz.tab === 'search' || !e.target.value.trim() ? hfSearch() : (S.dz.tab === 'catalog' ? hfSearch() : renderDz()); } };
$('#hf-q').oninput = () => { if (S.dz.tab !== 'search' && S.dz.tab !== 'all') renderDz(); };
$('#hf-sort').onchange = () => (S.dz.tab === 'all' ? loadAll(false) : hfSearch());

$('#hf-results').onclick = async (e) => {
  const it = e.target.closest('[data-repo],[data-local]'); if (!it) return;
  $$('#hf-results .item').forEach((x) => x.classList.toggle('active', x === it));
  const d = $('#hf-detail');
  if (it.dataset.local) return showLocalDetail(it.dataset.local);
  const repo = it.dataset.repo;
  const cat = CATALOG.find((m) => m.repo === repo); const sr = S.dz.results.find((m) => m.id === repo) || S.dz.all.find((m) => m.id === repo);
  let caps = (cat && cat.caps) || (sr && sr.caps) || guessCaps(repo);
  d.innerHTML = `<h2>${esc(repo)}</h2><div class="muted">Loading files…</div>`;
  try {
    const { files, readme, gated, access } = await api.invoke('hf:files', repo);
    const mmprojs = files.filter((f) => /mmproj/i.test(f.path));
    if (mmprojs.length) caps = { ...caps, vision: 1 };
    if (/<think>|reasoning/i.test(readme)) caps = { ...caps, thinking: caps.thinking || 0 };
    const ram = S.sys.ramGB; const vram = (S.gpu && S.gpu.gpus && S.gpu.gpus[0] && S.gpu.gpus[0].vramGB) || 0;
    const local = new Set(S.models.map((m) => m.name.toLowerCase()));
    const shown = files.filter((f) => !/-0000[2-9]-of-|-000[1-9]\d-of-/i.test(f.path));
    d.innerHTML = `<h2>${esc(repo)}</h2><div style="margin:6px 0 10px">${capBadges(caps)}</div>${cat ? `<p>${esc(cat.desc)}</p>` : ''}${kindOf(sr && sr.pipeline, repo) ? `<p class="muted small">This is a${kindOf(sr && sr.pipeline, repo) === 'image' ? 'n image' : kindOf(sr && sr.pipeline, repo) === 'voice' ? ' voice' : ' music'} model: it downloads into <code>models\\${kindOf(sr && sr.pipeline, repo)}</code>. Use it from 🎨 Create → Setup → Browse….</p>` : ''}
      <div class="row gap"><button data-open="https://huggingface.co/${esc(repo)}">Open on Hugging Face ↗</button></div>
      ${gated ? gatedBanner(repo, access) : ''}
      <table class="table"><thead><tr><th>File (quantization)</th><th>Size</th><th>Fits your PC?</th><th></th></tr></thead><tbody>
      ${shown.map((f) => {
        const parts = files.filter((x) => /-\d{5}-of-\d{5}/.test(f.path) && x.path.replace(/-\d{5}-of-\d{5}/, '') === f.path.replace(/-\d{5}-of-\d{5}/, ''));
        const size = parts.length ? parts.reduce((a, b) => a + (b.size || 0), 0) : f.size || 0;
        const need = size / 1e9 * 1.15 + 1;
        let fit = need < vram * 0.95 ? ['good', '✓ Full GPU offload'] : need < (vram + ram) * 0.6 ? ['good', 'Yes (GPU + RAM)'] : need < (vram + ram) * 0.85 ? ['maybe', 'Tight'] : ['bad', 'Too big'];
        if (/mmproj/i.test(f.path)) fit = ['good', '👁 vision add-on'];
        const have = local.has(baseName(f.path).toLowerCase());
        return `<tr><td>${esc(f.path)}${parts.length > 1 ? ` <span class="muted">(${parts.length} parts)</span>` : ''}</td><td>${size ? fmtSize(size) : '?'}</td><td><span class="fit ${fit[0]}">${fit[1]}</span></td>
          <td>${have ? '<span class="cap have">✓ Downloaded</span>' : `<button class="primary dl-btn" data-repo="${esc(repo)}" data-dl='${esc(JSON.stringify(parts.length ? parts.map((p) => p.path) : [f.path]))}'>⬇ Download</button>`}</td></tr>`;
      }).join('')}</tbody></table>
      <p class="muted small">Tip: <b>Q4_K_M</b> is the best size/quality balance; Q5/Q6/Q8 are better but bigger. ${mmprojs.length ? '👁 The vision add-on (mmproj) is downloaded automatically with the model.' : ''} Your PC: ${ram.toFixed(0)} GB RAM${vram ? `, ${vram.toFixed(0)} GB VRAM` : ''}.</p>
      ${readme ? `<h3>Model card</h3><div class="readme">${esc(readme.replace(/^---[\s\S]*?---/, '').trim())}</div>` : ''}`;
    updateDlButtons();
    d.onclick = async (ev) => {
      const b = ev.target.closest('[data-dl]'); const o = ev.target.closest('[data-open]');
      if (o) api.invoke('shell:open', o.dataset.open);
      if (!b) return;
      const list = JSON.parse(b.dataset.dl);
      if (mmprojs.length && !list.some((p) => /mmproj/i.test(p))) {
        const mm = mmprojs.find((m) => /f16/i.test(m.path)) || mmprojs.find((m) => /q8/i.test(m.path)) || mmprojs[0];
        const st = S.downloads[`${repo}/${mm.path}`];
        if (!local.has(baseName(mm.path).toLowerCase()) && !(st && st.state !== 'error')) list.push(mm.path);
      }
      const kind = kindOf(sr && sr.pipeline, repo);
      if (b.dataset.retryall) { for (const p of list) { const st = S.downloads[`${repo}/${p}`]; if (st && ['error', 'cancelled'].includes(st.state)) await api.invoke('dl:retry', `${repo}/${p}`).catch(() => api.invoke('hf:download', repo, p, { ...(files.find((f) => f.path === p) || {}), kind })); } return; }
      for (const p of list) { const f = files.find((x) => x.path === p) || {}; const id = await api.invoke('hf:download', repo, p, { size: f.size, sha256: f.sha256, kind }); S.downloads[id] = { state: 'starting', done: 0, total: f.size || 0 }; }
      renderDownloads(); toast(kind ? `Download started — saved for 🎨 Create (${kind})` : 'Download started');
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
const fmtEta = (s) => !s || !isFinite(s) ? '' : s < 60 ? `${Math.ceil(s)}s left` : s < 3600 ? `${Math.floor(s / 60)}m ${Math.round(s % 60)}s left` : `${Math.floor(s / 3600)}h ${Math.round((s % 3600) / 60)}m left`;
const DL_ACTIVE = ['starting', 'downloading', 'retrying', 'verifying'];
function dlLine(d) {
  const pct = d.total ? Math.min(100, d.done / d.total * 100) : 0;
  switch (d.state) {
    case 'downloading': return `${pct.toFixed(1)}% · ${fmtSize(d.done)} / ${d.total ? fmtSize(d.total) : '?'} · ${fmtSize(d.speed || 0)}/s${d.eta ? ' · ' + fmtEta(d.eta) : ''}${d.attempt > 1 ? ` · try ${d.attempt}` : ''}`;
    case 'verifying': return `🔒 Checking the file is complete and undamaged… ${pct.toFixed(0)}%`;
    case 'retrying': return `⟳ Connection problem (${d.error}) — resuming in ${d.wait}s (try ${d.attempt + 1}/10)`;
    case 'starting': return 'Starting…';
    case 'done': return `✓ Complete${d.verified ? ' · checksum verified' : ''} · ${fmtSize(d.total || d.done || 0)}`;
    case 'cancelled': return `⏸ ${d.error || 'Paused'}`;
    case 'error': return `⚠ ${d.error}`;
    default: return d.state || '';
  }
}
function renderDownloads() {
  const ids = Object.keys(S.downloads).filter((i) => !i.startsWith('engine:'));
  const el = $('#dl-list');
  if (el) el.innerHTML = ids.length ? ids.map((id) => {
    const d = S.downloads[id]; const pct = d.state === 'done' ? 100 : d.total ? Math.min(100, d.done / d.total * 100) : 0;
    const active = DL_ACTIVE.includes(d.state);
    return `<div class="dl ${d.state}"><div class="name" title="${esc(id)}">${esc(baseName(id))}</div><div class="bar ${d.state === 'verifying' ? 'verify' : ''}"><div style="width:${pct.toFixed(1)}%"></div></div>
      <div class="row gap"><span class="muted">${esc(dlLine(d))}</span><div class="spacer"></div>
      ${active ? `<button class="small ghost" data-cancel="${esc(id)}">Pause</button>` : ''}
      ${d.state === 'error' && /permission|HTTP 40[13]/i.test(d.error || '') ? `${hfUser() ? '' : '<button class="small primary" data-hfsignin="1">🤗 Sign in</button>'}<button class="small" data-hfopen="${esc(id.split('/').slice(0, 2).join('/'))}">Accept terms</button>` : ''}
      ${['error', 'cancelled'].includes(d.state) ? `<button class="small" data-retry="${esc(id)}">${d.state === 'cancelled' ? 'Resume' : 'Retry'}</button>` : ''}
      ${d.state === 'done' && d.dest ? `<button class="small ghost" data-revealdl="${esc(d.dest)}">Show</button>` : ''}
      ${!active ? `<button class="small ghost" data-clear="${esc(id)}" title="Remove from list">✕</button>` : ''}</div></div>`;
  }).join('') : '<div class="muted small">No downloads yet.</div>';
  const act = ids.filter((i) => DL_ACTIVE.includes(S.downloads[i].state));
  $('#dl-badge').textContent = act.length; $('#dl-badge').classList.toggle('hidden', !act.length);
  const cd = $('#dl-clear-done'); if (cd) cd.classList.toggle('hidden', !ids.some((i) => !DL_ACTIVE.includes(S.downloads[i].state)));
  // overall progress pill in the top bar (visible on every page)
  const tot = act.reduce((a, i) => a + (S.downloads[i].total || 0), 0), dn = act.reduce((a, i) => a + Math.min(S.downloads[i].done || 0, S.downloads[i].total || 0), 0);
  const sp = act.reduce((a, i) => a + (S.downloads[i].state === 'downloading' ? S.downloads[i].speed || 0 : 0), 0);
  $('#dl-pill').classList.toggle('hidden', !act.length);
  if (act.length) {
    $('#dl-pill-text').textContent = `⬇ ${act.length} · ${tot ? (dn / tot * 100).toFixed(0) + '%' : '…'}${sp ? ' · ' + fmtSize(sp) + '/s' : ''}`;
    $('#dl-pill-bar').style.width = (tot ? dn / tot * 100 : 0).toFixed(1) + '%';
  }
  updateDlButtons();
}
// live progress on the Download buttons in the model detail view
function updateDlButtons() {
  $$('#hf-detail [data-dl]').forEach((b) => {
    const files = JSON.parse(b.dataset.dl); const repo = b.dataset.repo;
    const ds = files.map((f) => S.downloads[`${repo}/${f}`]).filter(Boolean);
    if (!ds.length) return;
    if (ds.length === files.length && ds.every((d) => d.state === 'done')) { b.outerHTML = '<span class="cap have">✓ Downloaded</span>'; return; }
    const bad = ds.find((d) => ['error', 'cancelled'].includes(d.state));
    if (bad) { b.disabled = false; b.innerHTML = bad.state === 'cancelled' ? '⏸ Resume' : '⟳ Retry'; b.dataset.retryall = '1'; return; }
    const tot = ds.reduce((a, d) => a + (d.total || 0), 0), dn = ds.reduce((a, d) => a + (d.state === 'done' ? d.total || 0 : Math.min(d.done || 0, d.total || 0)), 0);
    b.disabled = true; b.removeAttribute('data-retryall');
    b.innerHTML = `<span class="btn-bar" style="width:${tot ? (dn / tot * 100).toFixed(1) : 0}%"></span><span style="position:relative">${ds.some((d) => d.state === 'verifying') ? '🔒 Verifying' : ds.some((d) => d.state === 'retrying') ? '⟳ Reconnecting' : '⬇ ' + (tot ? (dn / tot * 100).toFixed(0) + '%' : '…')}</span>`;
  });
}
// ---- Hugging Face account (sign in on the real huggingface.co page; used for gated / permission-only files)
const hfUser = () => S.settings && S.settings.hfUser;
function hfAcctHtml() {
  const u = hfUser();
  return u ? `<div class="row gap">${u.avatar ? `<img class="hf-av" src="${esc(u.avatar)}" alt="">` : '🤗'}<div><b>${esc(u.fullname || u.name)}</b><div class="muted small">Signed in to Hugging Face${u.via === 'token' ? ' (token)' : ''}</div></div><div class="spacer"></div><button class="small ghost" data-hfsignout="1">Sign out</button></div>`
    : `<div class="row gap"><span>🤗</span><div class="muted small">Sign in to download models that need permission</div><div class="spacer"></div><button class="small primary" data-hfsignin="1">Sign in</button></div>`;
}
function renderHfAcct() { ['#hf-acct', '#set-hf'].forEach((q) => { const el = $(q); if (el) el.innerHTML = hfAcctHtml(); }); renderDownloads(); }
function gatedBanner(repo, access) {
  if (access) return `<div class="gated ok">🔓 This model needs permission — ✓ you have access${hfUser() ? ' as <b>' + esc(hfUser().name) + '</b>' : ''}.</div>`;
  return `<div class="gated">🔒 <b>This model needs permission.</b> ${hfUser() ? `You're signed in as <b>${esc(hfUser().name)}</b>, but haven't been given access yet: open the model page, accept the terms (or request access), then check again.` : 'Sign in to Hugging Face, accept the model’s terms on its page, then download.'}
    <div class="row gap" style="margin-top:8px">${hfUser() ? '' : '<button class="primary small" data-hfsignin="1">🤗 Sign in to Hugging Face</button>'}<button class="small" data-hfopen="${esc(repo)}">Open page to accept terms</button><button class="small ghost" data-hfrecheck="1">⟳ Check again</button></div></div>`;
}
const reopenDetail = () => { const a = $('#hf-results .item.active'); if (a) a.click(); };
async function hfSignIn() {
  toast('Sign in on the Hugging Face page that opened…');
  try {
    const u = await api.invoke('hf:login');
    S.settings.hfUser = u; renderHfAcct();
    if (u) { toast('Signed in to Hugging Face as ' + u.name, 'ok'); reopenDetail(); } else toast('Not signed in', 'err');
  } catch (err) { toast(cleanErr(err), 'err'); }
}
document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-hfsignin],[data-hfsignout],[data-hfopen],[data-hfrecheck]'); if (!t) return;
  e.stopPropagation();
  if (t.dataset.hfsignin) return hfSignIn();
  if (t.dataset.hfsignout) { await api.invoke('hf:logout'); S.settings = await api.invoke('settings:get'); S.settings.hfUser = null; renderHfAcct(); if ($('#set-hf')) renderSettings(); toast('Signed out of Hugging Face'); return; }
  if (t.dataset.hfopen) { toast('Accept the terms on the page, then close it'); await api.invoke('hf:openRepo', t.dataset.hfopen).catch(() => {}); return reopenDetail(); }
  if (t.dataset.hfrecheck) reopenDetail();
}, true);
api.on('hf-user', (u) => { if (S.settings) { S.settings.hfUser = u; renderHfAcct(); } });
function dropDownload(id) { S.downloads = Object.fromEntries(Object.entries(S.downloads).filter(([k]) => k !== id)); }
$('#dl-list').onclick = (e) => {
  const c = e.target.closest('[data-cancel]'); const x = e.target.closest('[data-clear]'); const r = e.target.closest('[data-retry]'); const v = e.target.closest('[data-revealdl]');
  if (c) api.invoke('dl:cancel', c.dataset.cancel);
  if (r) api.invoke('dl:retry', r.dataset.retry).catch((err) => toast(cleanErr(err), 'err'));
  if (v) api.invoke('shell:reveal', v.dataset.revealdl);
  if (x) { dropDownload(x.dataset.clear); renderDownloads(); }
};
$('#dl-clear-done').onclick = () => { S.downloads = Object.fromEntries(Object.entries(S.downloads).filter(([, d]) => DL_ACTIVE.includes(d.state))); renderDownloads(); };
$('#dl-pill').onclick = () => show('discover');
let dlRenderT = 0;
api.on('dl-progress', (d) => {
  if (d.id.startsWith('engine:')) {
    const el = $('#engine-progress') || $('#welcome-progress');
    if (el) {
      const pct = d.total ? Math.min(100, d.done / d.total * 100) : 0;
      el.innerHTML = `<div class="bar"><div style="width:${d.state === 'done' ? 100 : pct.toFixed(1)}%"></div></div><span>${esc(d.state === 'downloading' ? `Downloading ${baseName(d.id.slice(7))} — ` + dlLine(d) : d.state === 'done' ? 'Downloaded ✓ — extracting…' : dlLine(d))}</span>`;
    }
    return;
  }
  const prev = S.downloads[d.id] || {};
  S.downloads[d.id] = { ...prev, ...d };
  if (d.state === 'done' && prev.state !== 'done') { toast('Downloaded ' + baseName(d.id) + ' ✓' + (d.verified ? ' (verified)' : ''), 'ok'); refreshModels(); }
  if (d.state === 'error') toast('Download failed: ' + d.error, 'err');
  // throttle repaints while bytes stream in
  if (d.state === 'downloading' || d.state === 'verifying') { const now = Date.now(); if (now - dlRenderT < 250) return; dlRenderT = now; }
  renderDownloads();
});
api.invoke('dl:active').then((ids) => { for (const id of ids) S.downloads[id] = S.downloads[id] || { state: 'downloading', done: 0, total: 0 }; renderDownloads(); }).catch(() => {});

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
    S.settings = await api.invoke('settings:get'); toast(r.fellBack ? `${ENGINE_NAMES[variant]} isn't in the recent llama.cpp releases, so ${ENGINE_NAMES[r.variant]} (${r.version}) was installed instead. It works the same way.` : 'Engine installed: ' + ENGINE_NAMES[r.variant || variant] + ' ' + r.version, 'ok');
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
  <div class="set-sec"><h3>🤗 Hugging Face</h3>
    <p class="muted small">Some models (Llama, Gemma, some image and voice models…) need permission: sign in with your Hugging Face account, accept the model's terms once, and the app downloads them like any other. Your password is typed on huggingface.co's own page — the app never sees it.</p>
    <div id="set-hf" class="hf-acct"></div>
    ${f('hfToken', 'Or paste an access token (huggingface.co → Settings → Access Tokens)', 'password')}</div>
  <div class="set-sec"><h3>🎨 App</h3>
    <div class="set-row"><span>Theme</span><select data-k="theme"><option value="dark">Dark</option><option value="light">Light</option></select></div>
    <div class="set-row"><span>Auto-approve risky tool actions (run commands, delete, write outside projects)</span><input type="checkbox" data-k="autoApprove" ${s.autoApprove ? 'checked' : ''}></div>
    <div class="set-row"><span>Minimize this app while the AI controls the PC</span><input type="checkbox" data-k="minimizeOnControl" ${s.minimizeOnControl ? 'checked' : ''}></div>
    <p class="muted small">Data folder: ${esc(S.sys.dataDir)} · version ${esc(S.sys.version)}</p>
  </div>`;
  $('[data-k=theme]').value = s.theme;
  api.invoke('engine:logs').then((l) => { const el = $('#engine-log'); if (el) el.textContent = l; });
  renderHfAcct();
}
$('#settings-page').onchange = async (e) => {
  const k = e.target.dataset.k; if (!k) return;
  const v = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'number' ? Number(e.target.value) : e.target.value;
  await setSetting({ [k]: v });
  if (k === 'theme') document.body.classList.toggle('light', v === 'light');
  if (['onlineUrl', 'onlineKey', 'onlineModel', 'ollamaUrl', 'modelsDir'].includes(k)) refreshModels();
  if (k === 'hfToken') api.invoke('hf:whoami').catch(() => {});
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
  ta.addEventListener('blur', () => setTimeout(() => { if (slash.el === ta && document.activeElement !== ta) slashClose(); }, 150));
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

// ---------------------------------------------------------------- SPEECH PLAYER (Qwen voice)
const speech = { queue: [], playing: null, gen: 0 };
function speakable(md) {
  return String(md || '').replace(/^\s*<think>[\s\S]*?(<\/think>|$)/, '').replace(/```[\s\S]*?(```|$)/g, ' (code omitted) ')
    .replace(/`([^`]+)`/g, '$1').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#+\s*/gm, '').replace(/[*_~>|]+/g, '').replace(/^\s*[-+]\s+/gm, '').replace(/\n{2,}/g, '\n').trim();
}
function chunkText(t, max = 400) {
  const parts = t.match(/[^.!?。！？\n]+[.!?。！？]*\s*|\n/g) || [t]; const out = []; let cur = '';
  for (const p of parts) { if ((cur + p).length > max && cur.trim()) { out.push(cur.trim()); cur = ''; } cur += p; }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
function stopSpeaking() { speech.gen++; speech.queue = []; if (speech.playing) { speech.playing.pause(); speech.playing = null; } }
function playUrl(url) {
  return new Promise((res) => { const a = new Audio(url); speech.playing = a; a.onended = a.onerror = () => { if (speech.playing === a) speech.playing = null; res(); }; a.play().catch(res); });
}
async function speakText(text, opts = {}) {
  stopSpeaking(); const my = ++speech.gen;
  const chunks = chunkText(speakable(text)); if (!chunks.length) return;
  let next = api.invoke('media:speak', { text: chunks[0], ...opts });
  for (let i = 0; i < chunks.length; i++) {
    let r; try { r = await next; } catch (e) { if (my === speech.gen) toast('Voice: ' + cleanErr(e), 'err'); return; }
    if (my !== speech.gen) return;
    if (i + 1 < chunks.length) next = api.invoke('media:speak', { text: chunks[i + 1], ...opts }); // make the next part while this one plays
    await playUrl(r.url);
    if (my !== speech.gen) return;
  }
}
api.on('play-audio', (url) => { playUrl(url); });
const speakStore = [];
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-speak]'); if (!b) return;
  if (b.dataset.speaking) { stopSpeaking(); delete b.dataset.speaking; b.textContent = '🔊'; return; }
  b.dataset.speaking = '1'; b.textContent = '⏹';
  speakText(speakStore[+b.dataset.speak]).finally(() => { delete b.dataset.speaking; b.textContent = '🔊'; });
});

// ---------------------------------------------------------------- CREATE (images + voices)
S.create = { tab: 'image', refs: [], last: null, progress: '', busy: false, voiceLast: null };
const IMG_SIZES = [['1024x1024', 'Square 1024'], ['1344x768', 'Wide 16:9'], ['768x1344', 'Tall 9:16'], ['1152x896', 'Landscape 4:3'], ['896x1152', 'Portrait 3:4'], ['1536x640', 'Banner'], ['512x512', 'Small 512 (fast)']];
const fileOk = (p) => p ? `<code class="ok-txt" title="${esc(p)}">✓ ${esc(baseName(p))}</code>` : '<span class="bad-txt">not set</span>';
async function renderCreate() {
  const s = S.settings; const im = s.image || {}; const v = s.voice || {};
  const sp = await api.invoke('media:speakers');
  const imgReady = s.sdPath && (im.diffusion || im.model); const voiceReady = s.ttsPath && v.talker && v.codec;
  const rec = S.gpu && S.gpu.gpus.some((g) => g.vendor === 'nvidia') ? 'cuda12' : S.gpu && S.gpu.gpus.some((g) => g.vendor === 'amd') ? 'vulkan' : 'vulkan';
  const engBtns = [['cuda12', 'NVIDIA CUDA'], ['vulkan', 'Vulkan (any GPU)'], ['rocm', 'AMD ROCm'], ['cpu', 'CPU only']].map(([k, l]) => `<button class="small ${k === rec ? 'primary' : ''}" data-sd="${k}">Install ${l}</button>`).join('');
  $('#create-page').innerHTML = `<h2>🎨 Create</h2><p class="muted">Make images with <b>Ideogram 4.6 Dev</b>, speech with the <b>Qwen3 voice</b>, songs/soundtracks with <b>ACE-Step 1.5</b> and game sound effects — fully offline on your PC. The AI can use these too (🎨 Media in Chat, and automatically in Code for game art and voice lines).</p>
  <div class="tabs" style="max-width:600px;margin-bottom:14px"><button data-ctab="image" class="${S.create.tab === 'image' ? 'active' : ''}">🖼 Image</button><button data-ctab="voice" class="${S.create.tab === 'voice' ? 'active' : ''}">🗣 Voice</button><button data-ctab="music" class="${S.create.tab === 'music' ? 'active' : ''}">🎵 Music</button><button data-ctab="sfx" class="${S.create.tab === 'sfx' ? 'active' : ''}">💥 SFX</button></div>
  ${S.create.tab === 'sfx' ? sfxHtml() : S.create.tab === 'music' ? musicHtml(s) : S.create.tab === 'image' ? `
  <div class="create-grid">
    <div class="card">
      <label>Prompt (plain text or a JSON caption)</label><textarea id="ci-prompt" rows="6" placeholder="A cozy pixel-art tavern interior at night, warm candle light, detailed, game background">${esc(S.create.prompt || '')}</textarea>
      <div class="row gap"><div style="flex:1"><label>Size</label><select id="ci-size">${IMG_SIZES.map(([k, l]) => `<option value="${k}" ${k === (S.create.size || '1024x1024') ? 'selected' : ''}>${l} (${k})</option>`).join('')}</select></div>
        <div style="width:90px"><label>Steps</label><input id="ci-steps" type="number" min="1" max="100" value="${im.steps || 12}"></div>
        <div style="width:110px"><label>Seed (-1 random)</label><input id="ci-seed" type="number" value="-1"></div></div>
      <label>Reference images (to edit / restyle — optional)</label>
      <div class="attachments">${S.create.refs.map((r, i) => `<span class="chip">🖼 ${esc(baseName(r))} <b data-rmref="${i}" style="cursor:pointer">✕</b></span>`).join('')}<button class="small ghost" id="ci-addref">＋ Add image</button></div>
      <div class="row gap"><button class="primary" id="ci-go" ${S.create.busy ? 'disabled' : ''}>✨ Generate</button><button id="ci-cancel" class="${S.create.busy ? '' : 'hidden'}">■ Cancel</button><div class="spacer"></div><button class="ghost small" id="ci-folder">📂 Images folder</button></div>
      <div class="bar"><div id="ci-bar" style="width:0"></div></div><div id="ci-status" class="muted small">${esc(S.create.progress)}</div>
      ${imgReady ? '' : '<div class="err">Set up the image engine and model below first.</div>'}
    </div>
    <div id="ci-preview">${S.create.last ? `<img class="preview-img" src="${S.create.last.url}"><div class="row gap" style="justify-content:center;margin-top:8px"><button class="small" data-reveal="${esc(S.create.last.path)}">Show file</button><button class="small" id="ci-useref">Edit this image</button></div>` : '<div class="empty" style="margin-top:6vh">Your image appears here.</div>'}</div>
  </div>
  <details class="set-sec" style="margin-top:16px" ${imgReady ? '' : 'open'}><summary><b>⚙ Image setup</b> — ${imgReady ? '<span class="ok-txt">ready</span>' : '<span class="bad-txt">needs setup</span>'}</summary>
    <p class="muted small">Engine: <b>stable-diffusion.cpp</b> ${s.sdPath ? `<span class="ok-txt">✓ ${esc(s.sdVariant || '')}</span>` : '<span class="bad-txt">not installed</span>'}</p>
    <div class="row gap wrap">${engBtns}<button class="small" id="ci-pickexe">Use existing sd-cli.exe…</button></div>
    <h4>Model — Ideogram 4.6 Dev</h4>
    <p class="muted small">Downloads 3 files (~10–20 GB total): the Ideogram 4.6 Dev model (GGUF), the Qwen3-VL-8B text encoder and the FLUX.2 VAE. If the VAE is gated, accept its terms on Hugging Face and add your token in Settings. Licence: free for personal use and businesses under US$1M revenue.</p>
    <div class="row gap wrap"><button class="primary small" data-ideo="auto">⬇ Download Ideogram 4.6 Dev (best for my GPU)</button><button class="small" data-ideo="small">Smaller (8–12 GB GPUs)</button><button class="small" data-ideo="high">Higher quality (16 GB+)</button></div>
    <div class="slot"><span>Diffusion model</span>${fileOk(im.diffusion)}<button class="small" data-slot="diffusion">Browse…</button></div>
    <div class="slot"><span>Text encoder (--llm)</span>${fileOk(im.llm)}<button class="small" data-slot="llm">Browse…</button></div>
    <div class="slot"><span>VAE</span>${fileOk(im.vae)}<button class="small" data-slot="vae">Browse…</button></div>
    <div class="slot"><span>Or one-file model (SD 1.5 / SDXL…)</span>${fileOk(im.model)}<button class="small" data-slot="model">Browse…</button></div>
    <div class="row gap"><label class="row gap"><input type="checkbox" id="ci-offload" ${im.offload !== false ? 'checked' : ''}> Offload to CPU RAM when VRAM is low</label></div>
    <div class="slot"><span>Extra engine options</span><input id="ci-extra" value="${esc(im.extra || '')}" placeholder="e.g. --diffusion-fa --sampling-method euler"><span></span></div>
    <p id="ci-setup" class="muted small"></p>
  </details>
  <h3>Gallery</h3><div class="gallery" id="ci-gallery"><span class="muted">Loading…</span></div>` : `
  <div class="create-grid">
    <div class="card">
      <label>Text to speak</label><textarea id="cv-text" rows="7" placeholder="Welcome, traveler! The tavern is warm and the stew is hot.">${esc(S.create.vtext || '')}</textarea>
      <div class="row gap"><div style="flex:1"><label>Voice</label><select id="cv-speaker" ${v.mode === 'voicedesign' ? 'disabled' : ''}>${sp.speakers.map((x) => `<option ${x === (v.speaker || 'vivian') ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
        <div style="flex:1"><label>Language</label><select id="cv-lang">${sp.langs.map((x) => `<option ${x === (v.lang || 'English') ? 'selected' : ''}>${x}</option>`).join('')}</select></div></div>
      <label>Voice style (VoiceDesign model only)</label><input id="cv-instruct" value="${esc(v.instruct || '')}" placeholder="e.g. old wizard, deep, slow, mysterious" ${v.mode === 'voicedesign' ? '' : 'disabled'}>
      <div class="row gap"><button class="primary" id="cv-go">🔊 Speak</button><button id="cv-stop">■ Stop</button><button id="cv-save" ${S.create.voiceLast ? '' : 'disabled'}>💾 Save WAV…</button></div>
      <div id="cv-status" class="muted small"></div>
      ${voiceReady ? '' : '<div class="err">Set up the voice engine and a voice model below first.</div>'}
    </div>
    <div class="card"><b>Tips</b><ul class="muted small"><li>Turn on <b>🔊 Read aloud</b> in Chat to hear every reply, or click 🔊 on any reply.</li><li>In Code / Game dev mode the AI can make voice lines with <code>generate_speech</code> and save them into your game.</li><li>CustomVoice voices: serena, vivian, uncle_fu, ryan, aiden, ono_anna, sohee, eric, dylan. VoiceDesign lets you describe any voice.</li></ul></div>
  </div>
  <details class="set-sec" style="margin-top:16px" ${voiceReady ? '' : 'open'}><summary><b>⚙ Voice setup</b> — ${voiceReady ? '<span class="ok-txt">ready</span>' : '<span class="bad-txt">needs setup</span>'}</summary>
    <p class="muted small">Engine: <b>qwentts.cpp</b> (portable Windows Vulkan build) ${s.ttsPath ? `<span class="ok-txt">✓ ${esc(s.ttsVariant || '')}</span>` : '<span class="bad-txt">not installed</span>'}</p>
    <div class="row gap wrap"><button class="small primary" id="cv-eng">Install voice engine (~18 MB)</button><button class="small" id="cv-pickexe">Use existing qwen-tts.exe…</button></div>
    <h4>Voice model — Qwen3-TTS</h4>
    <div class="row gap wrap"><button class="small primary" data-vm="1.7b|customvoice">⬇ Named voices 1.7B (best)</button><button class="small" data-vm="0.6b|customvoice">⬇ Named voices 0.6B (fast)</button><button class="small" data-vm="1.7b|voicedesign">⬇ VoiceDesign 1.7B (describe any voice)</button></div>
    <div class="slot"><span>Talker model</span>${fileOk(v.talker)}<button class="small" data-vslot="talker">Browse…</button></div>
    <div class="slot"><span>Codec / tokenizer</span>${fileOk(v.codec)}<button class="small" data-vslot="codec">Browse…</button></div>
    <p id="cv-setup" class="muted small"></p>
  </details>`}`;
  if (S.create.tab === 'image') loadGallery();
  if (S.create.tab === 'music') loadMusicList();
}
async function loadGallery() {
  const g = await api.invoke('media:gallery'); const el = $('#ci-gallery'); if (!el) return;
  if (!g.length) { el.innerHTML = '<span class="muted">No images yet.</span>'; return; }
  el.innerHTML = '';
  for (const it of g.slice(0, 40)) { const url = await api.invoke('fs:readDataUrl', it.path).catch(() => null); if (!url || !$('#ci-gallery')) continue; const img = document.createElement('img'); img.src = url; img.title = baseName(it.path); img.onclick = () => { S.create.last = { path: it.path, url }; renderCreate(); }; el.appendChild(img); }
}
const setupMsg = (id, t) => { const el = $(id); if (el) el.textContent = t; };
$('#view-create').addEventListener('click', async (e) => {
  const t = e.target.closest('button,[data-rmref]'); if (!t) return;
  const s = S.settings;
  if (t.dataset.ctab) { S.create.tab = t.dataset.ctab; return renderCreate(); }
  if (t.dataset.reveal) return api.invoke('shell:reveal', t.dataset.reveal);
  if (t.dataset.rmref) { S.create.refs.splice(+t.dataset.rmref, 1); return renderCreate(); }
  if (t.id === 'ci-folder') return api.invoke('shell:open', await api.invoke('media:dir'));
  if (t.id === 'ci-addref') { const p = await api.invoke('dialog:pickFile', 'Reference image', [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]); if (p) { S.create.prompt = $('#ci-prompt').value; S.create.refs.push(p); renderCreate(); } return; }
  if (t.id === 'ci-useref' && S.create.last) { S.create.prompt = $('#ci-prompt').value; S.create.refs = [S.create.last.path]; return renderCreate(); }
  if (t.id === 'ci-cancel') return api.invoke('media:cancel');
  if (t.id === 'ci-go') {
    const prompt = $('#ci-prompt').value.trim(); if (!prompt) return toast('Write a prompt first', 'err');
    const [w, h] = $('#ci-size').value.split('x').map(Number);
    Object.assign(S.create, { prompt, size: $('#ci-size').value, busy: true, progress: 'Starting…' }); renderCreate();
    try {
      const r = await api.invoke('media:image', { prompt, width: w, height: h, steps: Number($('#ci-steps').value), seed: Number($('#ci-seed').value), refImages: S.create.refs });
      S.create.last = { path: r.path, url: await api.invoke('fs:readDataUrl', r.path) }; S.create.progress = `Done in ${r.seconds.toFixed(0)}s — saved to ${r.path}`;
    } catch (err) { S.create.progress = '⚠ ' + cleanErr(err); toast(cleanErr(err), 'err'); }
    S.create.busy = false; return renderCreate();
  }
  if (t.dataset.sd) { setupMsg('#ci-setup', 'Downloading the image engine…'); try { await api.invoke('media:installImage', t.dataset.sd); S.settings = await api.invoke('settings:get'); toast('Image engine installed', 'ok'); renderCreate(); } catch (err) { setupMsg('#ci-setup', '⚠ ' + cleanErr(err)); } return; }
  if (t.id === 'ci-pickexe') { const p = await api.invoke('dialog:pickFile', 'Select sd-cli.exe', [{ name: 'sd-cli', extensions: ['exe'] }]); if (p) { await setSetting({ sdPath: p, sdVariant: 'custom' }); renderCreate(); } return; }
  if (t.dataset.ideo) {
    setupMsg('#ci-setup', 'Finding files on Hugging Face… downloads show in Discover → Downloads.'); $$('[data-ideo]').forEach((b) => (b.disabled = true));
    try { await api.invoke('media:setupIdeogram', { quality: t.dataset.ideo }); S.settings = await api.invoke('settings:get'); toast('Ideogram 4.6 Dev is ready ✓', 'ok'); renderCreate(); }
    catch (err) { setupMsg('#ci-setup', '⚠ ' + cleanErr(err)); $$('[data-ideo]').forEach((b) => (b.disabled = false)); }
    return;
  }
  if (t.dataset.slot) { const p = await api.invoke('dialog:pickFile', 'Choose model file', [{ name: 'Models', extensions: ['gguf', 'safetensors', 'ckpt', 'json'] }]); if (p) { await setSetting({ image: { ...(s.image || {}), [t.dataset.slot]: p, ...(t.dataset.slot === 'model' ? { diffusion: '', preset: '' } : {}) } }); renderCreate(); } return; }
  // voice
  if (t.id === 'cv-go') {
    const text = $('#cv-text').value.trim(); if (!text) return toast('Type something to say', 'err');
    S.create.vtext = text; await saveVoiceOpts(); setupMsg('#cv-status', 'Generating speech…');
    try { const r = await api.invoke('media:speak', { text }); S.create.voiceLast = r.path; $('#cv-save').disabled = false; setupMsg('#cv-status', 'Playing…'); await playUrl(r.url); setupMsg('#cv-status', 'Done.'); }
    catch (err) { setupMsg('#cv-status', '⚠ ' + cleanErr(err)); }
    return;
  }
  if (t.id === 'cv-stop') return stopSpeaking();
  if (t.id === 'cv-save' && S.create.voiceLast) { const p = await api.invoke('dialog:saveFile', 'Save speech', 'speech.wav', [{ name: 'WAV audio', extensions: ['wav'] }]); if (p) { await api.invoke('fs:copy', S.create.voiceLast, p); toast('Saved ' + p, 'ok'); } return; }
  if (t.id === 'cv-eng') { setupMsg('#cv-setup', 'Downloading the voice engine…'); try { await api.invoke('media:installVoice'); S.settings = await api.invoke('settings:get'); toast('Voice engine installed', 'ok'); renderCreate(); } catch (err) { setupMsg('#cv-setup', '⚠ ' + cleanErr(err)); } return; }
  if (t.id === 'cv-pickexe') { const p = await api.invoke('dialog:pickFile', 'Select qwen-tts.exe', [{ name: 'qwen-tts', extensions: ['exe'] }]); if (p) { await setSetting({ ttsPath: p, ttsVariant: 'custom' }); renderCreate(); } return; }
  if (t.dataset.vm) {
    const [size, mode] = t.dataset.vm.split('|'); setupMsg('#cv-setup', 'Downloading the voice model… (see Discover → Downloads)'); $$('[data-vm]').forEach((b) => (b.disabled = true));
    try { await api.invoke('media:setupVoice', { size, mode }); S.settings = await api.invoke('settings:get'); toast('Qwen voice ready ✓', 'ok'); renderCreate(); }
    catch (err) { setupMsg('#cv-setup', '⚠ ' + cleanErr(err)); $$('[data-vm]').forEach((b) => (b.disabled = false)); }
    return;
  }
  if (t.dataset.vslot) { const p = await api.invoke('dialog:pickFile', 'Choose voice model file', [{ name: 'GGUF', extensions: ['gguf'] }]); if (p) { await setSetting({ voice: { ...(s.voice || {}), [t.dataset.vslot]: p, ...(t.dataset.vslot === 'talker' ? { mode: /voicedesign/i.test(p) ? 'voicedesign' : /customvoice/i.test(p) ? 'customvoice' : 'base' } : {}) } }); renderCreate(); } }
});

const SFX_ICONS = { coin: '🪙', pickup: '💎', powerup: '⭐', jump: '🦘', laser: '🔫', shoot: '💥', explosion: '💣', hit: '👊', hurt: '🤕', footstep: '👣', whoosh: '💨', door: '🚪', thunder: '⛈', magic: '✨', bounce: '🏀', blip: '💬', click: '🖱', select: '✅', error: '❌', win: '🏆', lose: '💀' };
S.create.sfx = { type: 'coin', pitch: 1, length: 1, history: [] };
function sfxHtml() {
  const x = S.create.sfx;
  return `<div class="create-grid">
    <div class="card">
      <p class="muted small">Instant retro / arcade sound effects for games, made right here on your PC — no model or download needed. Click a sound to hear a new variation; click again for another.</p>
      <div class="sfx-grid">${Object.keys(SFX_ICONS).map((k) => `<button class="sfx-btn ${k === x.type ? 'on' : ''}" data-sfx="${k}"><span>${SFX_ICONS[k]}</span>${k}</button>`).join('')}</div>
      <div class="row gap" style="margin-top:10px"><div style="flex:1"><label>Pitch <b id="sfx-pv">${x.pitch.toFixed(2)}×</b> (lower = bigger)</label><input type="range" id="sfx-pitch" min="0.4" max="2.5" step="0.05" value="${x.pitch}"></div>
        <div style="flex:1"><label>Length <b id="sfx-lv">${x.length.toFixed(2)}×</b></label><input type="range" id="sfx-len" min="0.4" max="3" step="0.05" value="${x.length}"></div></div>
      <div class="row gap"><button class="primary" id="sfx-again">🔁 Play again</button><button id="sfx-new">🎲 New variation</button><button id="sfx-save" ${x.last ? '' : 'disabled'}>💾 Save to project…</button><div class="spacer"></div><button class="ghost small" id="sfx-folder">📂 SFX folder</button></div>
      <div id="sfx-status" class="muted small">${x.last ? esc(`${x.last.type} · seed ${x.last.seed} · ${x.last.seconds.toFixed(2)}s · ${x.last.path}`) : ''}</div>
    </div>
    <div class="card"><b>Recent sounds</b>${x.history.length ? x.history.map((h, i) => `<div class="row gap" style="padding:5px 0;border-bottom:1px solid var(--bd)"><span style="flex:1">${SFX_ICONS[h.type] || '🔊'} ${esc(h.type)} <span class="muted small">#${h.seed}</span></span><button class="small" data-sfxplay="${i}">▶ Play</button><button class="small ghost" data-reveal="${esc(h.path)}">Show</button></div>`).join('') : '<p class="muted small">Sounds you make appear here.</p>'}
      <p class="muted small">The AI makes these too: with 🎨 Media on in Chat, or in Code/Game mode, ask e.g. “add jump, coin and game-over sounds to my game”. Realistic sounds: ask for style “ai” (uses the 🎵 Music model).</p></div>
  </div>`;
}
async function makeSfx(newSeed) {
  const x = S.create.sfx;
  const r = await api.invoke('sfx:make', { type: x.type, pitch: x.pitch, length: x.length, seed: newSeed || !x.last || x.last.type !== x.type ? undefined : x.last.seed });
  x.last = r; if (!x.history.some((h) => h.path === r.path)) x.history.unshift({ type: r.type, seed: r.seed, path: r.path, url: r.url }); x.history = x.history.slice(0, 12);
  stopSpeaking(); playUrl(r.url); renderCreate();
}
$('#view-create').addEventListener('click', async (e) => {
  const t = e.target.closest('[data-sfx],[data-sfxplay],#sfx-again,#sfx-new,#sfx-save,#sfx-folder'); if (!t) return;
  const x = S.create.sfx;
  try {
    if (t.dataset.sfx) { const same = x.type === t.dataset.sfx; x.type = t.dataset.sfx; return makeSfx(same); }
    if (t.dataset.sfxplay) { stopSpeaking(); return playUrl(x.history[+t.dataset.sfxplay].url); }
    if (t.id === 'sfx-again') return x.last ? (stopSpeaking(), playUrl(x.last.url)) : makeSfx(false);
    if (t.id === 'sfx-new') return makeSfx(true);
    if (t.id === 'sfx-folder') return api.invoke('shell:open', (await api.invoke('media:dir')) + (S.sys.platform === 'win32' ? '\\sfx' : '/sfx'));
    if (t.id === 'sfx-save' && x.last) { const p = await api.invoke('dialog:saveFile', 'Save sound effect', `${x.last.type}.wav`, [{ name: 'WAV audio', extensions: ['wav'] }]); if (p) { await api.invoke('fs:copy', x.last.path, p); toast('Saved ' + p, 'ok'); } }
  } catch (err) { toast(cleanErr(err), 'err'); }
});
$('#view-create').addEventListener('input', (e) => {
  const x = S.create.sfx;
  if (e.target.id === 'sfx-pitch') { x.pitch = Number(e.target.value); $('#sfx-pv').textContent = x.pitch.toFixed(2) + '×'; }
  if (e.target.id === 'sfx-len') { x.length = Number(e.target.value); $('#sfx-lv').textContent = x.length.toFixed(2) + '×'; }
});
$('#view-create').addEventListener('change', (e) => { if ((e.target.id === 'sfx-pitch' || e.target.id === 'sfx-len') && S.create.sfx.last) makeSfx(false); });

const MUSIC_GENRES = ['Pop', 'Rock', 'Hip-hop', 'EDM', 'Lo-fi', 'Jazz', 'Classical / orchestral', 'Epic cinematic', '8-bit chiptune', 'Synthwave', 'Metal', 'Country', 'R&B', 'Reggae', 'Ambient', 'Folk', 'Funk', 'Cartoon / comedy', 'Video-game boss battle', 'Fantasy RPG town'];
function musicHtml(s) {
  const m = s.music || {}; const ready = s.aceDir && m.models;
  const c = S.create;
  return `
  <div class="create-grid">
    <div class="card">
      <label>Style / description</label><textarea id="cm-prompt" rows="4" placeholder="Upbeat 8-bit chiptune for a platformer level, catchy lead melody, fast drums">${esc(c.mprompt || '')}</textarea>
      <div class="attachments">${MUSIC_GENRES.map((g) => `<span class="chip" data-genre="${esc(g)}" style="cursor:pointer">${esc(g)}</span>`).join('')}</div>
      <label class="row gap"><input type="checkbox" id="cm-inst" ${c.minst !== false ? 'checked' : ''}> Instrumental (no vocals)</label>
      <label>Lyrics (empty = the AI writes them; use [Verse] / [Chorus] tags)</label><textarea id="cm-lyrics" rows="5" ${c.minst !== false ? 'disabled' : ''} placeholder="[Verse]&#10;Running through the pixel night...&#10;[Chorus]&#10;...">${esc(c.mlyrics || '')}</textarea>
      <div class="row gap"><div style="width:110px"><label>Seconds (0=auto)</label><input id="cm-dur" type="number" min="0" max="600" value="${c.mdur ?? 60}"></div>
        <div style="width:90px"><label>BPM (0=auto)</label><input id="cm-bpm" type="number" min="0" max="300" value="${c.mbpm ?? 0}"></div>
        <div style="width:90px"><label>Format</label><select id="cm-fmt"><option ${c.mfmt !== 'wav' ? 'selected' : ''}>mp3</option><option ${c.mfmt === 'wav' ? 'selected' : ''}>wav</option></select></div>
        <div style="width:110px"><label>Seed (-1 random)</label><input id="cm-seed" type="number" value="-1"></div></div>
      <div class="row gap"><button class="primary" id="cm-go" ${c.mbusy ? 'disabled' : ''}>🎵 Compose</button><button id="cm-cancel" class="${c.mbusy ? '' : 'hidden'}">■ Cancel</button><button id="cm-stop">⏹ Stop playback</button><div class="spacer"></div><button class="ghost small" id="cm-folder">📂 Music folder</button></div>
      <div class="bar"><div id="cm-bar" style="width:0"></div></div><div id="cm-status" class="muted small">${esc(c.mprogress || '')}</div>
      ${ready ? '' : '<div class="err">Set up the music engine and model below first.</div>'}
    </div>
    <div class="card"><b>Latest</b>${c.mlast ? `<p class="small">${esc(baseName(c.mlast.path))}</p><audio controls src="${c.mlast.url}" style="width:100%"></audio>${c.mlast.lyrics && c.mlast.lyrics !== '[Instrumental]' ? `<pre class="small" style="white-space:pre-wrap;max-height:240px;overflow:auto">${esc(c.mlast.lyrics)}</pre>` : ''}<button class="small" data-reveal="${esc(c.mlast.path)}">Show file</button>` : '<p class="muted small">Your song appears here.</p>'}
      <p class="muted small">The AI can compose too: with 🎨 Media on in Chat, or in Code/Game mode, ask e.g. “make a cartoon about a robot cat with voices and a theme song” or “add boss music to my Unreal project”.</p></div>
  </div>
  <details class="set-sec" style="margin-top:16px" ${ready && s.ffmpegPath ? '' : 'open'}><summary><b>⚙ Music &amp; video setup</b> — ${ready ? '<span class="ok-txt">ready</span>' : '<span class="bad-txt">needs setup</span>'}</summary>
    <p class="muted small">Engine: <b>acestep.cpp</b> (ACE-Step 1.5) ${s.aceDir ? `<span class="ok-txt">✓ ${esc(s.aceVariant || '')}</span>` : '<span class="bad-txt">not installed</span>'}</p>
    <div class="row gap wrap"><button class="small ${S.gpu && S.gpu.gpus.some((g) => g.vendor === 'nvidia') ? 'primary' : ''}" data-ace="cuda">Install NVIDIA CUDA</button><button class="small" data-ace="vulkan">Install Vulkan (any GPU)</button><button class="small" data-ace="cpu">Install CPU only</button><button class="small" id="cm-pickexe">Use existing ace-lm.exe…</button></div>
    <h4>Model — ACE-Step 1.5 (GGUF)</h4>
    <p class="muted small">Downloads the song-writer LM, text encoder, DiT (turbo) and VAE into ${esc(m.models || 'models\\\\music\\\\ace-step')}. Commercial use allowed (MIT licence).</p>
    <div class="row gap wrap"><button class="primary small" data-acem="auto">⬇ Download ACE-Step 1.5 (best for my GPU)</button><button class="small" data-acem="0.6b">Small LM 0.6B (fast, 4–6 GB)</button><button class="small" data-acem="1.7b">LM 1.7B (balanced)</button><button class="small" data-acem="4b">LM 4B (best lyrics, 16 GB+)</button></div>
    <div class="slot"><span>Models folder</span>${fileOk(m.models)}<button class="small" id="cm-pickdir">Browse…</button></div>
    <h4>Video maker — ffmpeg</h4>
    <p class="muted small">Needed for <code>make_video</code> (cartoons, trailers, cutscenes). ${s.ffmpegPath ? `<span class="ok-txt">✓ ${esc(baseName(s.ffmpegPath))}</span>` : '<span class="bad-txt">not installed</span>'}</p>
    <div class="row gap wrap"><button class="small primary" id="cm-ffmpeg">Install ffmpeg (~90 MB)</button><button class="small" id="cm-pickff">Use existing ffmpeg.exe…</button></div>
    <p id="cm-setup" class="muted small"></p>
  </details>
  <h3>Songs</h3><div id="cm-list" class="muted small">Loading…</div>`;
}
async function loadMusicList() {
  const l = await api.invoke('media:musicList'); const el = $('#cm-list'); if (!el) return;
  el.innerHTML = l.length ? l.map((x) => `<div class="slot"><span>${esc(x.name)}</span><button class="small" data-playm="${esc(x.path)}">▶ Play</button><button class="small" data-reveal="${esc(x.path)}">Show</button></div>`).join('') : 'No songs yet.';
}
function saveMusicForm() {
  if (!$('#cm-prompt')) return;
  Object.assign(S.create, { mprompt: $('#cm-prompt').value, minst: $('#cm-inst').checked, mlyrics: $('#cm-lyrics').value, mdur: Number($('#cm-dur').value), mbpm: Number($('#cm-bpm').value), mfmt: $('#cm-fmt').value });
}
$('#view-create').addEventListener('click', async (e) => {
  const t = e.target.closest('button,[data-genre]'); if (!t || !$('#cm-prompt')) return;
  if (t.dataset.genre) { const p = $('#cm-prompt'); p.value = (p.value.trim() ? p.value.trim() + ', ' : '') + t.dataset.genre; return; }
  if (t.dataset.playm) { stopSpeaking(); return playUrl(await api.invoke('media:audioUrl', t.dataset.playm)); }
  if (t.id === 'cm-stop') return stopSpeaking();
  if (t.id === 'cm-cancel') return api.invoke('media:cancel');
  if (t.id === 'cm-folder') return api.invoke('shell:open', (await api.invoke('media:dir')) + (S.sys.platform === 'win32' ? '\\music' : '/music'));
  if (t.id === 'cm-go') {
    saveMusicForm(); const c = S.create;
    if (!c.mprompt.trim()) return toast('Describe the music first', 'err');
    Object.assign(c, { mbusy: true, mprogress: 'Starting…' }); renderCreate();
    try {
      const r = await api.invoke('media:music', { prompt: c.mprompt, instrumental: c.minst, lyrics: c.minst ? '' : c.mlyrics, duration: c.mdur, bpm: c.mbpm, format: c.mfmt, seed: Number($('#cm-seed').value) });
      c.mlast = r; c.mprogress = `Done in ${r.seconds.toFixed(0)}s — saved to ${r.path}`;
    } catch (err) { c.mprogress = '⚠ ' + cleanErr(err); toast(cleanErr(err), 'err'); }
    c.mbusy = false; await renderCreate();
    if (S.create.mlast && $('#view-create audio')) $('#view-create audio').play().catch(() => {});
    return;
  }
  if (t.dataset.ace) { saveMusicForm(); setupMsg('#cm-setup', 'Downloading the music engine…'); try { const r = await api.invoke('media:installMusic', t.dataset.ace); S.settings = await api.invoke('settings:get'); toast('Music engine installed' + (r && r.note ? ' · ' + r.note : ''), 'ok'); renderCreate(); } catch (err) { setupMsg('#cm-setup', '⚠ ' + cleanErr(err)); } return; }
  if (t.id === 'cm-pickexe') { saveMusicForm(); try { if (await api.invoke('media:useMusicEngine')) { S.settings = await api.invoke('settings:get'); renderCreate(); } } catch (err) { setupMsg('#cm-setup', '⚠ ' + cleanErr(err)); } return; }
  if (t.dataset.acem) {
    saveMusicForm(); setupMsg('#cm-setup', 'Finding files on Hugging Face… downloads show in Discover → Downloads.'); $$('[data-acem]').forEach((b) => (b.disabled = true));
    try { await api.invoke('media:setupMusic', { lm: t.dataset.acem }); S.settings = await api.invoke('settings:get'); toast('ACE-Step 1.5 is ready ✓', 'ok'); renderCreate(); }
    catch (err) { setupMsg('#cm-setup', '⚠ ' + cleanErr(err)); $$('[data-acem]').forEach((b) => (b.disabled = false)); }
    return;
  }
  if (t.id === 'cm-pickdir') { saveMusicForm(); const d = await api.invoke('dialog:pickDir', 'Folder with the ACE-Step GGUF files'); if (d) { await setSetting({ music: { ...(S.settings.music || {}), models: d } }); renderCreate(); } return; }
  if (t.id === 'cm-ffmpeg') { saveMusicForm(); setupMsg('#cm-setup', 'Downloading ffmpeg…'); try { await api.invoke('media:installFfmpeg'); S.settings = await api.invoke('settings:get'); toast('ffmpeg installed', 'ok'); renderCreate(); } catch (err) { setupMsg('#cm-setup', '⚠ ' + cleanErr(err)); } return; }
  if (t.id === 'cm-pickff') { saveMusicForm(); const p = await api.invoke('dialog:pickFile', 'Select ffmpeg.exe', [{ name: 'ffmpeg', extensions: ['exe'] }]); if (p) { await setSetting({ ffmpegPath: p }); renderCreate(); } }
});
async function saveVoiceOpts() {
  const v = { ...(S.settings.voice || {}) };
  if ($('#cv-speaker')) v.speaker = $('#cv-speaker').value; if ($('#cv-lang')) v.lang = $('#cv-lang').value; if ($('#cv-instruct')) v.instruct = $('#cv-instruct').value;
  await setSetting({ voice: v });
}
$('#view-create').addEventListener('change', async (e) => {
  if (['cv-speaker', 'cv-lang', 'cv-instruct'].includes(e.target.id)) saveVoiceOpts();
  if (e.target.id === 'ci-offload' || e.target.id === 'ci-extra') await setSetting({ image: { ...(S.settings.image || {}), offload: $('#ci-offload').checked, extra: $('#ci-extra').value } });
  if (e.target.id === 'cm-inst') { $('#cm-lyrics').disabled = e.target.checked; }
  if (e.target.id === 'ci-steps') await setSetting({ image: { ...(S.settings.image || {}), steps: Number(e.target.value) } });
});
api.on('media-progress', (p) => {
  if (p.kind === 'music') {
    S.create.mprogress = p.text || '';
    const st = $('#cm-status'); if (st) st.textContent = S.create.mprogress;
    const bar = $('#cm-bar'); if (bar && p.total) bar.style.width = (p.step / p.total * 100).toFixed(0) + '%';
    if (bar && p.state === 'done') bar.style.width = '100%';
    return;
  }
  if (p.kind !== 'image') return;
  S.create.progress = p.text || '';
  const st = $('#ci-status'); if (st) st.textContent = S.create.progress;
  const bar = $('#ci-bar'); if (bar && p.total) bar.style.width = (p.step / p.total * 100).toFixed(0) + '%';
  if (bar && p.state === 'done') bar.style.width = '100%';
});
api.on('media-log', (m) => { setupMsg('#ci-setup', m); setupMsg('#cm-setup', m); });
api.on('settings-changed', (s) => { S.settings = s; });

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
  { const vr = S.gpu && Math.max(0, ...S.gpu.gpus.map((g) => g.vramGB || 0)); if (vr) setSetting({ gpuVramGB: vr }); }
  $('#tg-speak').checked = !!S.settings.autoSpeak;
  bindPanel();
  renderHfAcct(); if (S.settings.hfUser || S.settings.hfToken) api.invoke('hf:whoami').catch(() => {});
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

// ---------------------------------------------------------------- 🔌 Apps (MCP connectors)
S.mcp = [];
api.invoke('mcp:status').then((x) => { S.mcp = x; }).catch(() => {});
api.on('mcp-status', (x) => { S.mcp = x; if (S.view === 'apps') renderAppsList(); });
api.on('mcp-log', (m) => { const el = $('#apps-log'); if (el) el.textContent = m; });
const MCP_STATUS = { connected: ['ok', '● Connected'], connecting: ['warn', '◌ Starting…'], error: ['err', '⚠ Error'], stopped: ['muted', '○ Stopped'], off: ['muted', '○ Off'] };
async function renderApps() {
  const el = $('#apps-page');
  el.innerHTML = `<h2>🔌 App connectors</h2>
    <p class="muted">Connectors let the AI use apps <b>directly</b> (much faster and more reliable than clicking around the screen). They use the open <b>MCP</b> standard and run on your PC, so they keep working offline after a one-time install. Use them in Chat (🔌 Apps or 🚀 Agent) and in Code.</p>
    <div id="apps-prereq"></div>
    <h3>Your connectors</h3><div id="apps-list" class="apps-list"></div>
    <h3>Add a ready-made connector</h3><div id="apps-presets" class="cards"><div class="muted">Loading…</div></div>
    <p id="apps-log" class="muted small"></p>
    <h3>Add your own</h3>
    <div class="card">
      <div class="row gap wrap"><input id="mcp-name" placeholder="Name (e.g. Unity)" style="max-width:180px"><input id="mcp-cmd" placeholder="Program (e.g. npx, uvx, C:\\tools\\server.exe) — or a local URL like http://127.0.0.1:8080/mcp" style="flex:2"><input id="mcp-args" placeholder="Arguments" style="flex:2"><button class="primary" id="mcp-add">Add</button></div>
      <details><summary>Paste JSON from another AI app (the standard <code>"mcpServers"</code> format)</summary><textarea id="mcp-json" rows="6" placeholder='{"mcpServers": {"unity": {"command": "node", "args": ["C:/path/to/server.js"]}}}'></textarea><button id="mcp-import">Import</button></details>
    </div>`;
  renderAppsList();
  const { presets, prereqs } = await api.invoke('mcp:presets');
  S.mcpPrereqs = prereqs;
  const miss = [!prereqs.npm && ['npm', 'Node.js', 'needed once to install most connectors'], !prereqs.uv && ['uv', 'uv (Python)', 'needed once for the Windows apps, Blender, Git and SQLite connectors']].filter(Boolean);
  $('#apps-prereq').innerHTML = miss.length ? `<div class="gated">${miss.map(([k, n, why]) => `<div class="row gap"><span><b>${n}</b> is not installed — ${why}.</span><div class="spacer"></div><button class="small primary" data-prereq="${k}">Install ${n}</button></div>`).join('')}</div>` : '';
  const have = new Set(S.mcp.map((x) => x.preset || x.id));
  $('#apps-presets').innerHTML = presets.map((p) => `<div class="card"><div class="row gap"><span style="font-size:22px">${p.icon}</span><b>${esc(p.name)}</b><div class="spacer"></div>${have.has(p.id) ? '<span class="cap have">✓ Added</span>' : `<button class="small primary" data-mcpinstall="${p.id}">Install</button>`}</div><div class="muted small">${esc(p.desc)}</div><div class="muted small"><code>${esc(p.pkg)}</code> · ${p.kind === 'npm' ? 'Node.js' : 'Python (uv)'}</div></div>`).join('');
}
function renderAppsList() {
  const el = $('#apps-list'); if (!el) return;
  el.innerHTML = S.mcp.length ? S.mcp.map((x) => {
    const [cls, label] = MCP_STATUS[x.status] || ['muted', x.status];
    return `<div class="card app-conn"><div class="row gap"><span style="font-size:20px">${esc(x.icon)}</span><b>${esc(x.name)}</b><span class="mcp-st ${cls}">${label}</span>${x.status === 'connected' ? `<span class="muted small">${x.tools.length} tools</span>` : ''}<div class="spacer"></div>
      <label class="chip"><input type="checkbox" data-mcpon="${esc(x.id)}" ${x.enabled ? 'checked' : ''}> On</label><button class="small ghost" data-mcpre="${esc(x.id)}" title="Restart">⟳</button><button class="small ghost" data-mcprm="${esc(x.id)}" title="Remove">✕</button></div>
      <div class="muted small"><code>${esc(x.command)}</code></div>
      ${x.error ? `<div class="err small">${esc(x.error)}</div>` : ''}
      ${x.tools.length ? `<details><summary class="small">What it can do</summary><ul class="small">${x.tools.map((t) => `<li><b>${esc(t.name)}</b> <span class="muted">${esc(t.description)}</span></li>`).join('')}</ul></details>` : ''}</div>`;
  }).join('') : '<div class="muted">No connectors yet — install one below.</div>';
}
$('#view-apps').addEventListener('click', async (e) => {
  const t = e.target.closest('button'); if (!t) return;
  const busy = async (fn, msg) => { t.disabled = true; const old = t.textContent; t.textContent = '…'; $('#apps-log').textContent = msg || ''; try { await fn(); } catch (err) { toast(cleanErr(err), 'err'); $('#apps-log').textContent = '⚠ ' + cleanErr(err); } finally { t.disabled = false; t.textContent = old; } };
  if (t.dataset.mcpinstall) return busy(async () => { S.mcp = await api.invoke('mcp:install', t.dataset.mcpinstall); toast('Connector installed', 'ok'); renderApps(); }, 'Installing… (one time, needs internet)');
  if (t.dataset.prereq) return busy(async () => { await api.invoke('mcp:installPrereq', t.dataset.prereq); toast('Installed — restart the app if a connector still says it is missing', 'ok'); renderApps(); });
  if (t.dataset.mcpre) return busy(async () => { S.mcp = await api.invoke('mcp:reconnect', t.dataset.mcpre); renderAppsList(); });
  if (t.dataset.mcprm) { S.mcp = await api.invoke('mcp:remove', t.dataset.mcprm); return renderApps(); }
  if (t.id === 'mcp-add') return busy(async () => {
    const cmd = $('#mcp-cmd').value.trim(); const isUrl = /^https?:\/\//i.test(cmd);
    S.mcp = await api.invoke('mcp:add', { name: $('#mcp-name').value.trim() || cmd.split(/[\\/]/).pop(), ...(isUrl ? { url: cmd } : { command: cmd, args: $('#mcp-args').value }) }); renderApps();
  });
  if (t.id === 'mcp-import') return busy(async () => { S.mcp = await api.invoke('mcp:import', $('#mcp-json').value); renderApps(); });
});
$('#view-apps').addEventListener('change', async (e) => { const c = e.target.dataset.mcpon; if (c) { S.mcp = await api.invoke('mcp:enable', c, e.target.checked); renderAppsList(); } });
