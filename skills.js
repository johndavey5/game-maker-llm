// Skills: reusable instruction packs (SKILL.md + optional extra files) the AI can follow.
// Supported uploads: SKILL.md / any .md or .txt file, a folder containing SKILL.md, or a .zip / .skill archive.
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const { spawn } = require('child_process');

let ROOT = '';
const IS_WIN = process.platform === 'win32';
function init(dir) { ROOT = dir; fs.mkdirSync(ROOT, { recursive: true }); }

function parseFrontmatter(text) {
  const m = text.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: text };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([\w-]+)\s*:\s*(.*)$/);
    if (kv) meta[kv[1].toLowerCase()] = kv[2].trim().replace(/^["']|["']$/g, '');
  }
  return { meta, body: m[2] };
}
const slug = (s) => String(s).toLowerCase().replace(/\.(md|txt|zip|skill)$/i, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'skill';

async function findSkillMd(dir, depth = 0) {
  let ents; try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch { return null; }
  const hit = ents.find((e) => e.isFile() && /^skill\.md$/i.test(e.name));
  if (hit) return path.join(dir, hit.name);
  if (depth > 3) return null;
  for (const e of ents) if (e.isDirectory()) { const r = await findSkillMd(path.join(dir, e.name), depth + 1); if (r) return r; }
  return null;
}
function extract(zip, dest) {
  return new Promise((res, rej) => {
    const [cmd, args] = IS_WIN
      ? ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$z='${zip.replace(/'/g, "''")}'; $t=Join-Path $env:TEMP ([guid]::NewGuid().ToString()+'.zip'); Copy-Item -LiteralPath $z $t; Expand-Archive -LiteralPath $t -DestinationPath '${dest.replace(/'/g, "''")}' -Force; Remove-Item $t`]]
      : ['unzip', ['-o', zip, '-d', dest]];
    const p = spawn(cmd, args, { windowsHide: true });
    let err = ''; p.stderr.on('data', (d) => (err += d));
    p.on('error', rej); p.on('close', (c) => (c === 0 ? res() : rej(new Error('Could not unpack ' + path.basename(zip) + ': ' + err))));
  });
}
async function copyDir(src, dest) {
  await fsp.mkdir(dest, { recursive: true });
  for (const e of await fsp.readdir(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dest, e.name);
    if (e.isDirectory()) await copyDir(s, d); else await fsp.copyFile(s, d);
  }
}
async function uniqueDir(name) {
  let id = slug(name), n = 1;
  while (fs.existsSync(path.join(ROOT, id))) id = slug(name) + '-' + ++n;
  return id;
}

async function installOne(src) {
  const st = await fsp.stat(src);
  const tmp = path.join(ROOT, '.tmp-' + Date.now());
  try {
    let skillDir;
    if (st.isDirectory()) skillDir = src;
    else if (/\.(zip|skill)$/i.test(src)) { await extract(src, tmp); const md = await findSkillMd(tmp); skillDir = md ? path.dirname(md) : tmp; }
    else if (/\.(md|markdown|txt)$/i.test(src)) {
      // a single instructions file becomes a skill folder with SKILL.md
      let text = await fsp.readFile(src, 'utf8');
      const { meta, body } = parseFrontmatter(text);
      if (!meta.name) {
        const base = /^skill\.md$/i.test(path.basename(src)) ? path.basename(path.dirname(src)) : path.basename(src).replace(/\.\w+$/, '');
        const firstLine = (body.split('\n').find((l) => l.trim()) || '').replace(/^#+\s*/, '').slice(0, 160);
        text = `---\nname: ${slug(base)}\ndescription: ${meta.description || firstLine}\n---\n${body}`;
      }
      await fsp.mkdir(tmp, { recursive: true });
      await fsp.writeFile(path.join(tmp, 'SKILL.md'), text);
      // a SKILL.md next to other files: bring its folder's files along
      if (/^skill\.md$/i.test(path.basename(src))) for (const e of await fsp.readdir(path.dirname(src), { withFileTypes: true })) {
        if (!/^skill\.md$/i.test(e.name)) { const s = path.join(path.dirname(src), e.name); e.isDirectory() ? await copyDir(s, path.join(tmp, e.name)) : await fsp.copyFile(s, path.join(tmp, e.name)); }
      }
      skillDir = tmp;
    } else throw new Error('Unsupported file type. Use SKILL.md, .md, .txt, .zip or .skill');

    let md = await findSkillMd(skillDir);
    if (!md) { // folder/zip without SKILL.md: use the first markdown file
      const any = (await fsp.readdir(skillDir)).find((f) => /\.(md|txt)$/i.test(f));
      if (!any) throw new Error('No SKILL.md (or other .md file) found in ' + path.basename(src));
      md = path.join(skillDir, any);
    }
    const { meta } = parseFrontmatter(await fsp.readFile(md, 'utf8'));
    const id = slug(meta.name || path.basename(src)); // same name = update the installed skill
    const dest = path.join(ROOT, id);
    await fsp.rm(dest, { recursive: true, force: true });
    await copyDir(path.dirname(md), dest);
    if (path.basename(md) !== 'SKILL.md') await fsp.rename(path.join(dest, path.basename(md)), path.join(dest, 'SKILL.md'));
    return { ok: true, id, src };
  } finally { await fsp.rm(tmp, { recursive: true, force: true }); }
}
async function install(paths) {
  const out = [];
  for (const p of paths) { try { out.push(await installOne(p)); } catch (e) { out.push({ ok: false, src: p, error: e.message }); } }
  return out;
}

async function list() {
  const out = [];
  for (const e of await fsp.readdir(ROOT, { withFileTypes: true })) {
    if (!e.isDirectory() || e.name.startsWith('.')) continue;
    const dir = path.join(ROOT, e.name);
    try {
      const { meta, body } = parseFrontmatter(await fsp.readFile(path.join(dir, 'SKILL.md'), 'utf8'));
      const files = [];
      const walk = async (d, rel = '') => { for (const f of await fsp.readdir(d, { withFileTypes: true })) { const r = rel ? rel + '/' + f.name : f.name; f.isDirectory() ? await walk(path.join(d, f.name), r) : r !== 'SKILL.md' && files.push(r); } };
      await walk(dir);
      out.push({ id: e.name, name: slug(meta.name || e.name), description: meta.description || (body.split('\n').find((l) => l.trim()) || '').replace(/^#+\s*/, '').slice(0, 200), dir, files, size: body.length });
    } catch {}
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
async function get(nameOrId) {
  const all = await list();
  const s = all.find((x) => x.id === nameOrId || x.name === slug(nameOrId)) || all.find((x) => x.name.includes(slug(nameOrId)));
  if (!s) return null;
  const { body } = parseFrontmatter(await fsp.readFile(path.join(s.dir, 'SKILL.md'), 'utf8'));
  return { ...s, body };
}
async function remove(id) { await fsp.rm(path.join(ROOT, path.basename(id)), { recursive: true, force: true }); return true; }
async function create(name, description, body) {
  const id = await uniqueDir(name);
  await fsp.mkdir(path.join(ROOT, id), { recursive: true });
  await fsp.writeFile(path.join(ROOT, id, 'SKILL.md'), `---\nname: ${slug(name)}\ndescription: ${String(description).replace(/\n/g, ' ')}\n---\n${body}`);
  return id;
}
function skillText(s) {
  return `# Skill: ${s.name}\n${s.description ? s.description + '\n' : ''}Skill folder: ${s.dir}\n${s.files.length ? 'Extra files in this skill (read them with read_file using the full path if needed):\n' + s.files.map((f) => '- ' + path.join(s.dir, f)).join('\n') + '\n' : ''}\n${s.body}`;
}

module.exports = { init, install, list, get, remove, create, skillText, ROOT: () => ROOT };
