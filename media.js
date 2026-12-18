// Offline image creation (stable-diffusion.cpp running Ideogram 4.6 Dev or any supported model)
// and voice creation (qwen-tts.exe running Qwen3-TTS GGUF voices).
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const { spawn } = require('child_process');

const IS_WIN = process.platform === 'win32';
const UA = 'LocalLLMStudio/1.0';
const HF = process.env.LLM_HF_BASE || 'https://huggingface.co'; // overridable for offline tests
let D = null; // deps from main: { dataDir, settings(), save(patch), send, download, extractZip, findFile }
function init(deps) { D = deps; }

const S = () => D.settings();
const mediaDir = () => S().mediaDir || path.join(os.homedir(), 'Pictures', 'LocalLLMStudio');
const exists = (p) => { try { return !!p && fs.existsSync(p); } catch { return false; } };


// ---------------------------------------------------------------- engines
async function latestRelease(repo) {
  const r = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers: { 'User-Agent': UA, Accept: 'application/vnd.github+json' } });
  if (!r.ok) throw new Error(`GitHub (${repo}): HTTP ${r.status}`);
  return r.json();
}
// newest release that already has the main file (new releases upload their files one by one)
async function releaseWith(repo, pat) {
  const r = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=10`, { headers: { 'User-Agent': UA, Accept: 'application/vnd.github+json' } });
  if (r.status === 403 || r.status === 429) throw new Error('GitHub is rate-limiting downloads from your internet address right now. Wait a few minutes and try again.');
  if (!r.ok) throw new Error(`GitHub (${repo}): HTTP ${r.status}`);
  const rels = (await r.json()).filter((x) => !x.draft);
  return rels.find((x) => (x.assets || []).some((a) => pat.test(a.name) && !/^cudart/i.test(a.name))) || rels[0] || (() => { throw new Error(`No releases found in ${repo}`); })();
}
async function installFromRelease(repo, patterns, dirName, exeNames, idPrefix) {
  const rel = await releaseWith(repo, patterns[0]);
  const dir = path.join(D.dataDir, 'engine', dirName);
  await fsp.rm(dir, { recursive: true, force: true });
  let got = 0;
  for (const [i, pat] of patterns.entries()) {
    const asset = rel.assets.find((a) => pat.test(a.name) && !(i === 0 && /^cudart/i.test(a.name)));
    if (!asset) { if (i === 0) throw new Error(`No matching Windows build in ${repo} release ${rel.tag_name}. Files: ${rel.assets.map((a) => a.name).join(', ')}`); continue; }
    const zip = path.join(D.dataDir, 'engine', asset.name);
    await D.download(asset.browser_download_url, zip, idPrefix + asset.name, {}, { size: asset.size, sha256: (asset.digest || '').startsWith('sha256:') ? asset.digest : '' });
    await D.extractZip(zip, dir); await fsp.rm(zip, { force: true }); got++;
  }
  for (const n of exeNames) { const exe = await D.findFile(dir, n); if (exe) return { exe, version: rel.tag_name, got }; }
  throw new Error(`${exeNames.join(' / ')} not found in the downloaded archive`);
}
async function installImageEngine(variant) {
  const pats = {
    cuda12: [/win.*cuda.*x64\.zip$/i, /^cudart.*win.*cu.*12.*\.zip$/i],
    vulkan: [/win.*vulkan.*x64\.zip$/i],
    rocm: [/win.*(rocm|hip).*x64\.zip$/i],
    cpu: [/win.*avx2.*x64\.zip$/i],
  }[variant];
  if (!pats) throw new Error('Unknown image engine variant ' + variant);
  const r = await installFromRelease('leejet/stable-diffusion.cpp', pats, 'sd-' + variant, ['sd-cli.exe', 'sd.exe'], 'engine:');
  D.save({ sdPath: r.exe, sdVariant: `${variant} (${r.version})` });
  return r;
}
async function installVoiceEngine() {
  // qwentts.cpp publishes no binaries; this is a portable Vulkan build of the unmodified upstream source.
  const r = await installFromRelease('Haywire1337/qwentts-windows', [/qwentts.*win.*x64.*\.zip$/i], 'qwentts', ['qwen-tts.exe'], 'engine:');
  D.save({ ttsPath: r.exe, ttsVariant: `Vulkan (${r.version})` });
  return r;
}

// ---------------------------------------------------------------- model setup (Hugging Face)
const hfMeta = new Map(); // repo/file -> { size, sha256 } for verified downloads
async function hfList(repo) {
  const out = [];
  async function tree(p) {
    const r = await D.hfFetch(`${HF}/api/models/${repo}/tree/main${p ? '/' + p : ''}`);
    if (r.status === 401 || r.status === 403) throw new Error(`${repo} is gated: open https://huggingface.co/${repo}, accept the terms, and sign in to Hugging Face in the app (Discover → 🤗 Sign in) or put a token in Settings.`);
    if (!r.ok) throw new Error(`Hugging Face ${repo}: HTTP ${r.status}`);
    for (const f of await r.json()) { if (f.type === 'directory') await tree(f.path); else { const it = { path: f.path, size: (f.lfs && f.lfs.size) || f.size, sha256: (f.lfs && f.lfs.oid) || '' }; out.push(it); hfMeta.set(repo + '/' + f.path, it); } }
  }
  await tree('');
  return out;
}
async function hfGet(repo, file, sub, flatDir) {
  const dest = flatDir ? path.join(flatDir, path.basename(file)) : path.join(S().modelsDir, sub, repo.replace('/', '__'), ...file.split('/'));
  const url = `${HF}/${repo}/resolve/main/${file.split('/').map(encodeURIComponent).join('/')}?download=true`;
  const m = hfMeta.get(repo + '/' + file) || {};
  return D.download(url, dest, `${repo}/${file}`, {}, { size: m.size, sha256: m.sha256 });
}
const pickQuant = (files, prefs) => { for (const q of prefs) { const f = files.find((x) => x.path.toUpperCase().includes(q)); if (f) return f; } return files[0]; };

async function setupIdeogram({ quality = 'auto' } = {}) {
  const vram = Number(S().gpuVramGB || 0);
  const log = (m) => D.send('media-log', m);
  // 1) diffusion model (GGUF quantized by the stable-diffusion.cpp author)
  log('Finding Ideogram 4.6 Dev model files…');
  const dm = (await hfList('leejet/Ideogram-4.6-dev-GGUF')).filter((f) => /\.gguf$/i.test(f.path));
  if (!dm.length) throw new Error('No GGUF files found in leejet/Ideogram-4.6-dev-GGUF');
  const prefs = quality === 'high' || (quality === 'auto' && vram >= 16) ? ['Q8_0', 'Q6_K', 'Q5_K', 'Q4_K', 'Q4_0'] : ['Q4_K_M', 'Q4_K', 'Q4_0', 'Q5_K', 'Q3_K', 'Q8_0'];
  const dFile = pickQuant(dm, prefs);
  // 2) text encoder Qwen3-VL-8B-Instruct (GGUF, not the vision projector)
  const te = (await hfList('unsloth/Qwen3-VL-8B-Instruct-GGUF')).filter((f) => /\.gguf$/i.test(f.path) && !/mmproj/i.test(f.path));
  const tFile = pickQuant(te, ['Q4_K_M', 'Q4_K_S', 'Q5_K_M', 'Q8_0']);
  // 3) VAE: try ungated sources first, then the official (gated) repos
  let vae = null;
  const vaeSources = [
    ['leejet/Ideogram-4.6-dev-GGUF', /(^|\/)(flux2_ae|ae|vae.*)\.(safetensors|gguf)$/i],
    ['ideogram-ai/Ideogram-4.6-dev', /^vae\/diffusion_pytorch_model\.safetensors$/i],
    ['black-forest-labs/FLUX.2-dev', /(^|\/)(flux2_ae|ae)\.safetensors$/i],
  ];
  const vaeErrors = [];
  for (const [repo, re] of vaeSources) {
    try { const f = (await hfList(repo)).find((x) => re.test(x.path)); if (f) { vae = [repo, f]; break; } } catch (e) { vaeErrors.push(e.message); }
  }
  if (!vae) throw new Error('Could not get the FLUX.2 VAE. ' + vaeErrors.join(' '));
  log(`Downloading: ${dFile.path}, ${tFile.path}, ${vae[1].path}`);
  const [d, t, v] = await Promise.all([hfGet('leejet/Ideogram-4.6-dev-GGUF', dFile.path, 'image'), hfGet('unsloth/Qwen3-VL-8B-Instruct-GGUF', tFile.path, 'image'), hfGet(vae[0], vae[1].path, 'image')]);
  const image = { ...(S().image || {}), preset: 'ideogram46', diffusion: d, llm: t, vae: v, model: '', steps: 12, cfg: 1 };
  D.save({ image });
  return image;
}
async function setupVoice({ size = '1.7b', mode = 'customvoice' } = {}) {
  const files = (await hfList('Serveurperso/Qwen3-TTS-GGUF')).filter((f) => /\.gguf$/i.test(f.path));
  const talkers = files.filter((f) => new RegExp(`talker-${size.replace('.', '\\.')}-${mode}`, 'i').test(f.path));
  if (!talkers.length) throw new Error(`No ${size} ${mode} voice model found. Files: ${files.map((f) => f.path).join(', ')}`);
  const talker = pickQuant(talkers, ['Q8_0', 'Q4_K_M']);
  const codec = pickQuant(files.filter((f) => /tokenizer/i.test(f.path)), ['Q8_0', 'F32', 'F16']);
  const [t, c] = await Promise.all([hfGet('Serveurperso/Qwen3-TTS-GGUF', talker.path, 'voice'), hfGet('Serveurperso/Qwen3-TTS-GGUF', codec.path, 'voice')]);
  const voice = { ...(S().voice || {}), talker: t, codec: c, mode };
  D.save({ voice });
  return voice;
}

// ---------------------------------------------------------------- run helpers
let current = new Set();
function run(exe, args, { stdin, onLine, timeoutMs = 60 * 60 * 1000 } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(exe, args, { cwd: path.dirname(exe), windowsHide: true });
    current.add(p);
    let out = '';
    const t = setTimeout(() => { try { p.kill(); } catch {} }, timeoutMs);
    const feed = (d) => { const s = String(d); out = (out + s).slice(-20000); s.split(/[\r\n]+/).filter(Boolean).forEach((l) => onLine && onLine(l)); };
    p.stdout.on('data', feed); p.stderr.on('data', feed);
    p.on('error', (e) => { clearTimeout(t); current.delete(p); reject(e); });
    p.on('close', (code) => { clearTimeout(t); current.delete(p); code === 0 ? resolve(out) : reject(new Error(`${path.basename(exe)} failed (exit ${code}):\n${out.split('\n').slice(-12).join('\n')}`)); });
    if (stdin != null) { p.stdin.write(stdin); p.stdin.end(); }
  });
}
function cancel() { for (const p of current) { try { p.kill(); } catch {} if (IS_WIN && p.pid) spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true }).on('error', () => {}); } current.clear(); return true; }
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const safeName = (s) => String(s).replace(/[^\w\- ]+/g, '').trim().slice(0, 40).replace(/\s+/g, '_') || 'image';

// ---------------------------------------------------------------- image generation
let imgBusy = false;
async function generateImage(o = {}) {
  const exe = S().sdPath;
  if (!exists(exe)) throw new Error('The image engine is not installed. Open 🎨 Create → Image → Setup and click Install.');
  const im = S().image || {};
  if (!exists(im.diffusion) && !exists(im.model)) throw new Error('No image model set up. Open 🎨 Create → Image → Setup and download Ideogram 4.6 Dev (or choose a model file).');
  if (imgBusy) throw new Error('An image is already being generated. Wait for it to finish.');
  const prompt = String(o.prompt || '').trim(); if (!prompt) throw new Error('Empty prompt');
  const w = Math.max(256, Math.round((Number(o.width) || im.width || 1024) / 16) * 16);
  const h = Math.max(256, Math.round((Number(o.height) || im.height || 1024) / 16) * 16);
  let out = o.path ? path.resolve(o.cwd || mediaDir(), o.path) : path.join(mediaDir(), `${stamp()}_${safeName(prompt)}.png`);
  if (!/\.(png|jpe?g)$/i.test(out)) out += '.png';
  await fsp.mkdir(path.dirname(out), { recursive: true });
  const args = [];
  if (exists(im.diffusion)) {
    args.push('--diffusion-model', im.diffusion);
    if (exists(im.uncond)) args.push('--uncond-diffusion-model', im.uncond);
    if (exists(im.llm)) args.push('--llm', im.llm);
    if (exists(im.clip)) args.push('--clip_l', im.clip);
    if (exists(im.t5)) args.push('--t5xxl', im.t5);
  } else args.push('-m', im.model);
  if (exists(im.vae)) args.push('--vae', im.vae);
  args.push('-p', prompt);
  if (o.negative) args.push('-n', String(o.negative));
  args.push('--steps', String(Number(o.steps) || im.steps || 12), '--cfg-scale', String(Number(o.cfg) || im.cfg || (im.preset === 'ideogram46' ? 1 : 7)));
  args.push('-W', String(w), '-H', String(h), '-s', String(o.seed != null && o.seed !== '' ? Number(o.seed) : -1), '-o', out);
  for (const r of o.refImages || []) if (exists(r)) args.push('--ref-image', r);
  if (im.offload !== false) args.push('--offload-to-cpu');
  if (im.extra) args.push(...String(im.extra).match(/"[^"]*"|\S+/g).map((x) => x.replace(/^"|"$/g, '')));
  imgBusy = true;
  const t0 = Date.now();
  D.send('media-progress', { kind: 'image', state: 'start', text: 'Loading models…' });
  try {
    await run(exe, args, {
      onLine: (l) => {
        const m = l.match(/(\d+)\/(\d+)\s*-\s*([\d.]+)\s*(s\/it|it\/s)/);
        if (m) D.send('media-progress', { kind: 'image', state: 'step', step: +m[1], total: +m[2], text: `Step ${m[1]}/${m[2]} · ${m[3]} ${m[4]}` });
        else if (/load|decod|vae|encod|sampling/i.test(l)) D.send('media-progress', { kind: 'image', state: 'info', text: l.replace(/^\[\w+\s*\]\s*/, '').slice(0, 120) });
      },
    });
  } finally { imgBusy = false; }
  if (!exists(out)) throw new Error('The engine finished but no image was written.');
  D.send('media-progress', { kind: 'image', state: 'done', text: `Done in ${((Date.now() - t0) / 1000).toFixed(0)}s`, path: out });
  return { path: out, seconds: (Date.now() - t0) / 1000, width: w, height: h };
}

// ---------------------------------------------------------------- speech
const SPEAKERS = ['serena', 'vivian', 'uncle_fu', 'ryan', 'aiden', 'ono_anna', 'sohee', 'eric', 'dylan'];
const LANGS = ['English', 'Chinese', 'Japanese', 'Korean', 'German', 'French', 'Russian', 'Portuguese', 'Spanish', 'Italian'];
async function speak(o = {}) {
  const exe = S().ttsPath;
  if (!exists(exe)) throw new Error('The voice engine is not installed. Open 🎨 Create → Voice → Setup and click Install.');
  const v = S().voice || {};
  if (!exists(v.talker) || !exists(v.codec)) throw new Error('No voice model set up. Open 🎨 Create → Voice → Setup and download a Qwen3-TTS voice.');
  const text = String(o.text || '').trim(); if (!text) throw new Error('Nothing to say');
  let out = o.path ? path.resolve(o.cwd || mediaDir(), o.path) : path.join(D.dataDir, 'speech', `${stamp()}-${Math.random().toString(36).slice(2, 6)}.wav`);
  if (!/\.wav$/i.test(out)) out += '.wav';
  await fsp.mkdir(path.dirname(out), { recursive: true });
  const args = ['--model', v.talker, '--codec', v.codec, '--lang', o.language || v.lang || 'English', '-o', out];
  const mode = v.mode || (/voicedesign/i.test(v.talker) ? 'voicedesign' : /customvoice/i.test(v.talker) ? 'customvoice' : 'base');
  if (mode === 'customvoice') args.push('--speaker', o.speaker || v.speaker || 'vivian');
  if (mode === 'voicedesign') args.push('--instruct', o.instruct || v.instruct || 'female, young adult, warm and friendly');
  if (mode === 'base' && exists(o.refWav || v.refWav)) args.push('--ref-wav', o.refWav || v.refWav, '--ref-text', o.refText || v.refText || '');
  await run(exe, args, { stdin: text, timeoutMs: 10 * 60 * 1000 });
  if (!exists(out)) throw new Error('The voice engine finished but no audio was written.');
  return { path: out };
}
// keep the speech cache small
async function cleanSpeech() {
  const dir = path.join(D.dataDir, 'speech');
  try { const files = (await fsp.readdir(dir)).sort(); for (const f of files.slice(0, Math.max(0, files.length - 60))) await fsp.rm(path.join(dir, f), { force: true }); } catch {}
}

// ---------------------------------------------------------------- music (ACE-Step 1.5 via acestep.cpp)
const ACE_WIN_URL = 'https://www.serveurperso.com/temp/acestep.cpp-win64/';
const musicModelsDir = () => path.join(S().modelsDir, 'music', 'ace-step');
function links(html, base) {
  const out = [];
  for (const m of String(html).matchAll(/href\s*=\s*["']([^"'#?]+)["']/gi)) {
    const u = new URL(m[1], base).href;
    if (u.startsWith(base) && u !== base && !out.includes(u)) out.push(u);
  }
  return out;
}
const VARIANT_RE = { cuda: /cuda|cu1\d|nvidia/i, vulkan: /vulkan|vk/i, cpu: /cpu|avx/i, all: /all|full|multi/i };
const ARCHIVE_RE = /\.(zip|7z|tar\.gz|tgz)$/i;
// crawl the author's binaries page (and its sub-folders) for Windows archives or loose exe/dll files
async function crawlAce(base, depth = 3) {
  const get = async (u) => { const r = await fetch(u, { headers: { 'User-Agent': UA } }); if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`); return r.text(); };
  const archives = [], loose = {}, seen = new Set();
  async function walk(u, d) {
    if (seen.has(u) || seen.size > 60) return; seen.add(u);
    let ls; try { ls = links(await get(u), u); } catch (e) { if (u === base) throw e; return; }
    const here = [];
    for (const l of ls) {
      if (ARCHIVE_RE.test(l)) archives.push({ name: decodeURIComponent(l.split('/').pop()), url: l, path: decodeURIComponent(l.slice(base.length)), ver: 'prebuilt' });
      else if (/\.(exe|dll)$/i.test(l)) here.push(l);
    }
    if (here.some((l) => /ace-lm\.exe$/i.test(l))) loose[u] = here;
    if (d > 0) for (const l of ls) if (l.endsWith('/') && l.length > u.length && l.startsWith(u)) await walk(l, d - 1);
  }
  await walk(base, depth);
  return { archives, loose };
}
// best match for the chosen GPU type; builds marked "all" load CUDA / Vulkan / CPU at runtime
function pickAce(items, variant, key) {
  const k = (x) => key(x);
  const notOther = (x) => !Object.entries(VARIANT_RE).some(([v, re]) => v !== variant && v !== 'all' && re.test(k(x)) && !(VARIANT_RE[variant] || /$^/).test(k(x)));
  return items.find((x) => VARIANT_RE[variant] && VARIANT_RE[variant].test(k(x)))
    || items.find((x) => VARIANT_RE.all.test(k(x)))
    || items.find(notOther)
    || (variant === 'cpu' ? null : items.find((x) => VARIANT_RE.vulkan.test(k(x))))
    || items[0];
}
// the CUDA backend needs NVIDIA's runtime DLLs (cudart / cublas); pre-built ACE-Step archives
// often leave them out, so take them from the matching llama.cpp "cudart" package
async function addCudaRuntime(dir, log) {
  const files = await fsp.readdir(dir);
  const cudaDll = files.find((f) => /^ggml-cuda.*\.dll$/i.test(f)) || files.find((f) => /^ace-lm\.exe$/i.test(f));
  if (!cudaDll) return 'no CUDA backend in this build';
  const bytes = (await fsp.readFile(path.join(dir, cudaDll))).toString('latin1');
  const m = bytes.match(/cudart64_(\d\d)\.dll/i) || bytes.match(/cublas64_(\d\d)\.dll/i);
  if (!m) return files.some((f) => /^ggml-cuda/i.test(f)) ? 'CUDA backend found' : 'no CUDA backend in this build';
  const need = [`cudart64_${m[1]}.dll`, `cublas64_${m[1]}.dll`, `cublasLt64_${m[1]}.dll`];
  if (need.every((n) => files.some((f) => f.toLowerCase() === n.toLowerCase()))) return `CUDA ${m[1]} runtime included`;
  log(`Adding the NVIDIA CUDA ${m[1]} runtime…`);
  // the CUDA chat engine (llama.cpp) already ships these DLLs: reuse them when the version matches
  const engDir = S().enginePath ? path.dirname(S().enginePath) : '';
  if (engDir && exists(engDir)) {
    const have = (await fsp.readdir(engDir)).filter((f) => need.some((n) => n.toLowerCase() === f.toLowerCase()));
    if (have.length === need.length) { for (const f of have) await fsp.copyFile(path.join(engDir, f), path.join(dir, f)); return `CUDA ${m[1]} runtime copied from the chat engine`; }
  }
  const found = await D.findEngineRelease([new RegExp(`^cudart-.*win-cuda-${m[1]}[.\\d]*-x64\\.zip$`, 'i')]);
  if (!found) return `CUDA ${m[1]} runtime not found — install the NVIDIA CUDA ${m[1]} toolkit, or the music engine will use Vulkan/CPU`;
  const a = found.assets[0]; const zip = path.join(D.dataDir, 'engine', a.name);
  await D.download(a.browser_download_url, zip, 'engine:' + a.name, {}, { size: a.size, sha256: (a.digest || '').startsWith('sha256:') ? a.digest : '' });
  const tmp = path.join(D.dataDir, 'engine', 'cudart-tmp'); await fsp.rm(tmp, { recursive: true, force: true });
  await D.extractZip(zip, tmp); await fsp.rm(zip, { force: true });
  const walk = async (d) => { for (const e of await fsp.readdir(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) await walk(f); else if (/\.dll$/i.test(e.name)) await fsp.copyFile(f, path.join(dir, e.name)); } };
  await walk(tmp); await fsp.rm(tmp, { recursive: true, force: true });
  return `CUDA ${m[1]} runtime added`;
}
async function installMusicEngine(variant = 'cuda', log = () => {}) {
  const dir = path.join(D.dataDir, 'engine', 'acestep');
  let zips = [], loose = {}, why = [];
  // 1) GitHub releases (the project's CI uploads acestep-windows-x64.zip there once it makes releases)
  try {
    const r = await fetch('https://api.github.com/repos/ServeurpersoCom/acestep.cpp/releases?per_page=10', { headers: { 'User-Agent': UA, Accept: 'application/vnd.github+json' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    for (const rel of (await r.json()).filter((x) => !x.draft)) {
      const as = (rel.assets || []).filter((a) => /win/i.test(a.name) && ARCHIVE_RE.test(a.name));
      if (as.length) { zips = as.map((a) => ({ name: a.name, url: a.browser_download_url, path: a.name, ver: rel.tag_name, size: a.size, digest: a.digest })); break; }
    }
    if (!zips.length) why.push('GitHub: no Windows files in the releases yet');
  } catch (e) { why.push('GitHub: ' + e.message); }
  // 2) the author's pre-built Windows binaries page (and its sub-folders)
  if (!zips.length) {
    log('Looking for the pre-built Windows engine…');
    try { const c = await crawlAce(ACE_WIN_URL); zips = c.archives; loose = c.loose; if (!zips.length && !Object.keys(loose).length) why.push(`${ACE_WIN_URL}: no .zip/.7z or ace-lm.exe found`); }
    catch (e) { why.push(e.message); }
  }
  let version = 'prebuilt';
  if (zips.length) {
    const z = pickAce(zips, variant, (x) => x.path);
    await fsp.rm(dir, { recursive: true, force: true }); await fsp.mkdir(dir, { recursive: true });
    const zip = path.join(D.dataDir, 'engine', z.name);
    log('Downloading ' + z.name + '…');
    await D.download(z.url, zip, 'engine:' + z.name, {}, { size: z.size, sha256: (z.digest || '').startsWith('sha256:') ? z.digest : '' });
    await D.extractZip(zip, dir); await fsp.rm(zip, { force: true }); version = `${z.name} (${z.ver})`;
  } else if (Object.keys(loose).length) {
    const folder = pickAce(Object.keys(loose), variant, (x) => x);
    await fsp.rm(dir, { recursive: true, force: true }); await fsp.mkdir(dir, { recursive: true });
    // one build holds every backend (CUDA, Vulkan, CPU loaded at runtime): skip test tools and backends that weren't asked for
    const skip = (u) => /\/(test-[^/]*|vulkan-shaders-gen)\.exe$/i.test(u) || (variant !== 'cuda' && /ggml-cuda[^/]*\.dll$/i.test(u)) || (variant === 'cpu' && /ggml-vulkan[^/]*\.dll$/i.test(u));
    const list = loose[folder].filter((u) => !skip(u));
    for (const [i, u] of list.entries()) { log(`Downloading the music engine (${i + 1}/${list.length}): ${decodeURIComponent(u.split('/').pop())}`); await D.download(u, path.join(dir, decodeURIComponent(u.split('/').pop())), 'engine:' + u.split('/').pop()); }
    version = decodeURIComponent(folder.slice(ACE_WIN_URL.length)) || 'prebuilt';
  } else throw new Error(`No pre-built Windows music engine could be found (${why.join('; ')}). You can build acestep.cpp yourself (buildcuda.cmd) and use "Choose folder…" to point at ace-lm.exe.`);
  const lm = await D.findFile(dir, 'ace-lm.exe');
  if (!lm) throw new Error('ace-lm.exe not found in the downloaded music engine');
  let cuda = '';
  if (variant === 'cuda') { try { cuda = await addCudaRuntime(path.dirname(lm), log); } catch (e) { cuda = 'CUDA runtime: ' + e.message; } }
  const r = useMusicEngine(lm, `${variant} – ${version}`);
  return { ...r, note: cuda };
}
function useMusicEngine(lmExe, label) {
  if (!exists(lmExe)) throw new Error('ace-lm.exe not found');
  const synth = path.join(path.dirname(lmExe), 'ace-synth.exe');
  if (!exists(synth)) throw new Error('ace-synth.exe not found next to ace-lm.exe');
  D.save({ aceDir: path.dirname(lmExe), aceVariant: label || 'custom' });
  return { exe: lmExe, version: label };
}

// classify the GGUF files of Serveurperso/ACE-Step-1.5-GGUF by role
function aceRole(f) {
  const n = path.basename(f).toLowerCase();
  if (/vae/.test(n)) return 'vae';
  if (/embed|text[-_]?enc|qwen3-0\.6b-emb|umt5|t5/.test(n)) return 'text';
  if (/(^|[-_])lm[-_]|5hz|[-_]lm\b|acestep-5hz/.test(n)) return 'lm';
  if (/dit|turbo|sft|base|v1\.?5/.test(n)) return 'dit';
  return 'other';
}
async function setupMusic({ lm = 'auto', dit = 'turbo' } = {}) {
  const vram = Number(S().gpuVramGB || 0);
  const repo = 'Serveurperso/ACE-Step-1.5-GGUF';
  const log = (m) => D.send('media-log', m);
  log('Finding ACE-Step 1.5 model files…');
  const files = (await hfList(repo)).filter((f) => /\.gguf$/i.test(f.path));
  const by = (role) => files.filter((f) => aceRole(f.path) === role);
  const size = lm === 'auto' ? (vram >= 16 ? '4b' : vram >= 8 ? '1.7b' : '0.6b') : lm;
  const lms = by('lm'); const lmSized = lms.filter((f) => f.path.toLowerCase().includes(size));
  const pick = {
    lm: pickQuant(lmSized.length ? lmSized : lms, ['Q8_0', 'Q6_K', 'Q5_K', 'Q4_K_M', 'BF16', 'F16']),
    text: pickQuant(by('text'), ['Q8_0', 'BF16', 'F16', 'F32']),
    dit: (() => { const d = by('dit'); const t = d.filter((f) => f.path.toLowerCase().includes(dit)); return pickQuant(t.length ? t : d, vram && vram < 8 ? ['Q4_K_M', 'Q5_K', 'Q8_0'] : ['Q8_0', 'Q6_K', 'BF16', 'Q4_K_M']); })(),
    vae: pickQuant(by('vae'), ['BF16', 'F16', 'F32', 'Q8_0']),
  };
  const missing = Object.entries(pick).filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) throw new Error(`Could not find the ${missing.join(', ')} model in ${repo}. Files: ${files.map((f) => f.path).join(', ')}`);
  const dir = musicModelsDir();
  log('Downloading: ' + Object.values(pick).map((f) => f.path).join(', '));
  await Promise.all(Object.values(pick).map((f) => hfGet(repo, f.path, 'music', dir)));
  const music = { ...(S().music || {}), models: dir, lm: size, dit };
  D.save({ music });
  return music;
}

let musicBusy = false;
async function generateMusic(o = {}) {
  const dir = S().aceDir;
  const lmExe = dir && path.join(dir, 'ace-lm.exe'), synthExe = dir && path.join(dir, 'ace-synth.exe');
  if (!exists(lmExe) || !exists(synthExe)) throw new Error('The music engine is not installed. Open 🎨 Create → Music → Setup and click Install.');
  const mu = S().music || {};
  const models = mu.models || musicModelsDir();
  if (!exists(models) || !(await fsp.readdir(models)).some((f) => /\.gguf$/i.test(f))) throw new Error('No music model set up. Open 🎨 Create → Music → Setup and download ACE-Step 1.5.');
  if (musicBusy) throw new Error('Music is already being generated. Wait for it to finish.');
  const caption = String(o.prompt || o.caption || '').trim(); if (!caption) throw new Error('Empty music description');
  const fmt = /wav/i.test(o.format || '') || /\.wav$/i.test(o.path || '') ? 'wav16' : 'mp3';
  const ext = fmt === 'mp3' ? '.mp3' : '.wav';
  let out = o.path ? path.resolve(o.cwd || mediaDir(), o.path) : path.join(mediaDir(), 'music', `${stamp()}_${safeName(caption)}${ext}`);
  if (!/\.(mp3|wav)$/i.test(out)) out += ext;
  await fsp.mkdir(path.dirname(out), { recursive: true });
  const work = path.join(D.dataDir, 'music-work', stamp() + '-' + Math.random().toString(36).slice(2, 6));
  await fsp.mkdir(work, { recursive: true });
  const req = { caption, lyrics: o.instrumental ? '[Instrumental]' : String(o.lyrics || ''), output_format: fmt, seed: o.seed != null && o.seed !== '' ? Number(o.seed) : -1 };
  if (Number(o.duration) > 0) req.duration = Math.min(600, Number(o.duration));
  if (Number(o.bpm) > 0) req.bpm = Number(o.bpm);
  if (o.key) req.keyscale = String(o.key);
  if (o.language) req.vocal_language = String(o.language);
  if (Number(o.steps) > 0) req.inference_steps = Number(o.steps);
  const reqFile = path.join(work, 'request.json');
  await fsp.writeFile(reqFile, JSON.stringify(req, null, 2));
  musicBusy = true; const t0 = Date.now();
  const prog = (text, extra = {}) => D.send('media-progress', { kind: 'music', state: 'info', text, ...extra });
  const onLine = (l) => {
    const m = l.match(/(\d+)\s*\/\s*(\d+)/);
    if (m && /step|it\/s|s\/it|\[/.test(l) && +m[2] > 1 && +m[2] < 5000) prog(l.slice(0, 120), { state: 'step', step: +m[1], total: +m[2] });
    else if (/load|token|lyrics|decod|vae|dit|synth|encod/i.test(l)) prog(l.slice(0, 120));
  };
  D.send('media-progress', { kind: 'music', state: 'start', text: 'Writing lyrics and composing…' });
  try {
    await run(lmExe, ['--models', models, '--request', reqFile], { onLine, timeoutMs: 60 * 60 * 1000 });
    const req0 = path.join(work, 'request0.json');
    if (!exists(req0)) throw new Error('ace-lm did not write request0.json');
    prog('Rendering audio…');
    await run(synthExe, ['--models', models, '--request', req0], { onLine, timeoutMs: 60 * 60 * 1000 });
    const audio = (await fsp.readdir(work)).filter((f) => /\.(mp3|wav)$/i.test(f)).sort()[0];
    if (!audio) throw new Error('The music engine finished but no audio was written.');
    await fsp.copyFile(path.join(work, audio), out);
    let meta = {}; try { meta = JSON.parse(await fsp.readFile(req0, 'utf8')); } catch {}
    D.send('media-progress', { kind: 'music', state: 'done', text: `Done in ${((Date.now() - t0) / 1000).toFixed(0)}s`, path: out });
    return { path: out, seconds: (Date.now() - t0) / 1000, lyrics: meta.lyrics || req.lyrics, bpm: meta.bpm, duration: meta.duration, keyscale: meta.keyscale };
  } finally { musicBusy = false; fsp.rm(work, { recursive: true, force: true }).catch(() => {}); }
}

// ---------------------------------------------------------------- video (ffmpeg) for cartoons / trailers / cutscenes
async function installFfmpeg() {
  const r = await installFromRelease('BtbN/FFmpeg-Builds', [/^ffmpeg-master-latest-win64-gpl\.zip$/i], 'ffmpeg', ['ffmpeg.exe'], 'engine:');
  D.save({ ffmpegPath: r.exe });
  return r;
}
const ffmpegExe = () => (exists(S().ffmpegPath) ? S().ffmpegPath : null);
async function makeVideo(o = {}) {
  const exe = ffmpegExe();
  if (!exe) throw new Error('ffmpeg is not installed. Open 🎨 Create → Music → Setup and click "Install ffmpeg" (needed to make videos).');
  const scenes = (o.scenes || []).filter((s) => s && s.image);
  if (!scenes.length) throw new Error('Give at least one scene with an image');
  const W = Math.round((Number(o.width) || 1280) / 2) * 2, H = Math.round((Number(o.height) || 720) / 2) * 2, fps = Number(o.fps) || 30;
  let out = path.resolve(o.cwd || mediaDir(), o.path || path.join(mediaDir(), 'video', `${stamp()}_${safeName(o.title || 'cartoon')}.mp4`));
  if (!/\.(mp4|mkv|webm|mov)$/i.test(out)) out += '.mp4';
  await fsp.mkdir(path.dirname(out), { recursive: true });
  const work = path.join(D.dataDir, 'video-work', stamp()); await fsp.mkdir(work, { recursive: true });
  const r = (p) => path.resolve(o.cwd || mediaDir(), p);
  const vf = `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,format=yuv420p`;
  const venc = ['-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'stillimage', '-r', String(fps), '-pix_fmt', 'yuv420p'];
  const aenc = ['-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2'];
  const t0 = Date.now();
  try {
    const list = [];
    for (const [i, s] of scenes.entries()) {
      const img = r(s.image); if (!exists(img)) throw new Error('Scene image not found: ' + img);
      const clip = path.join(work, `scene${String(i).padStart(3, '0')}.mp4`);
      const args = ['-y', '-loop', '1', '-framerate', String(fps), '-i', img];
      const aud = s.audio && r(s.audio);
      if (aud && !exists(aud)) throw new Error('Scene audio not found: ' + aud);
      if (aud) {
        args.push('-i', aud, '-vf', vf, '-af', `apad=pad_dur=${Number(s.pause ?? 0.6)}`, ...venc, ...aenc, '-shortest');
        if (Number(s.duration) > 0) args.push('-t', String(s.duration));
      } else {
        args.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-vf', vf, ...venc, ...aenc, '-t', String(Number(s.duration) || 4));
      }
      args.push(clip);
      D.send('media-progress', { kind: 'video', state: 'step', step: i + 1, total: scenes.length + 1, text: `Scene ${i + 1}/${scenes.length}` });
      await run(exe, args, { timeoutMs: 20 * 60 * 1000 });
      list.push(`file '${clip.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`);
    }
    const listFile = path.join(work, 'list.txt'); await fsp.writeFile(listFile, list.join('\n'));
    const music = o.music && r(o.music);
    if (music && !exists(music)) throw new Error('Music file not found: ' + music);
    const joined = music ? path.join(work, 'joined.mp4') : out;
    D.send('media-progress', { kind: 'video', state: 'step', step: scenes.length + 1, total: scenes.length + 1, text: 'Joining scenes…' });
    await run(exe, ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', joined], { timeoutMs: 20 * 60 * 1000 });
    if (music) {
      const vol = Math.max(0, Math.min(2, Number(o.music_volume ?? 0.3)));
      await run(exe, ['-y', '-i', joined, '-stream_loop', '-1', '-i', music, '-filter_complex', `[1:a]volume=${vol}[m];[0:a][m]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[a]`,
        '-map', '0:v', '-map', '[a]', '-c:v', 'copy', ...aenc, '-shortest', out], { timeoutMs: 20 * 60 * 1000 });
    }
  } finally { fsp.rm(work, { recursive: true, force: true }).catch(() => {}); }
  if (!exists(out)) throw new Error('ffmpeg finished but no video was written.');
  D.send('media-progress', { kind: 'video', state: 'done', text: `Video ready in ${((Date.now() - t0) / 1000).toFixed(0)}s`, path: out });
  return { path: out, seconds: (Date.now() - t0) / 1000 };
}

async function gallery() {
  const dir = mediaDir(); const out = [];
  try { for (const f of await fsp.readdir(dir)) if (/\.(png|jpe?g|webp)$/i.test(f)) { const p = path.join(dir, f); out.push({ path: p, mtime: (await fsp.stat(p)).mtimeMs }); } } catch {}
  return out.sort((a, b) => b.mtime - a.mtime).slice(0, 60);
}

module.exports = { init, installMusicEngine, useMusicEngine, setupMusic, generateMusic, installFfmpeg, makeVideo, musicModelsDir, installImageEngine, installVoiceEngine, setupIdeogram, setupVoice, generateImage, speak, cancel, cleanSpeech, gallery, mediaDir, SPEAKERS, LANGS };
