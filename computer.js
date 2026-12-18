// Windows computer control, GPU detection and GGUF model-capability detection.
const { desktopCapturer, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const { spawn } = require('child_process');

const IS_WIN = process.platform === 'win32' || process.env.LLM_FAKE_WIN === '1'; // env flag only used by tests

// ---------------------------------------------------------------- PowerShell + Win32 helper
const CS_SRC = `
using System; using System.Runtime.InteropServices; using System.Text; using System.Threading;
public static class LlmW {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, int d, UIntPtr e);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte sc, uint f, UIntPtr e);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  public static void Click(int x, int y, string b, bool dbl) {
    SetCursorPos(x, y); Thread.Sleep(40);
    uint d = b == "right" ? 8u : b == "middle" ? 0x20u : 2u; uint u = d * 2;
    for (int i = 0; i < (dbl ? 2 : 1); i++) { mouse_event(d, 0, 0, 0, UIntPtr.Zero); mouse_event(u, 0, 0, 0, UIntPtr.Zero); Thread.Sleep(60); }
  }
  public static void Scroll(int amount) { mouse_event(0x0800, 0, 0, amount * 120, UIntPtr.Zero); }
  public static void Drag(int x1, int y1, int x2, int y2) {
    SetCursorPos(x1, y1); mouse_event(2, 0, 0, 0, UIntPtr.Zero);
    for (int i = 1; i <= 25; i++) { SetCursorPos(x1 + (x2 - x1) * i / 25, y1 + (y2 - y1) * i / 25); Thread.Sleep(12); }
    mouse_event(4, 0, 0, 0, UIntPtr.Zero);
  }
  static bool Ext(byte k) { return (k >= 0x21 && k <= 0x2E) || k == 0x5B; }
  public static void Keys(byte[] vks) {
    foreach (var k in vks) { keybd_event(k, 0, Ext(k) ? 1u : 0u, UIntPtr.Zero); Thread.Sleep(15); }
    for (int i = vks.Length - 1; i >= 0; i--) { keybd_event(vks[i], 0, (Ext(vks[i]) ? 1u : 0u) | 2u, UIntPtr.Zero); Thread.Sleep(15); }
  }
  public static string Fg() { var sb = new StringBuilder(512); GetWindowText(GetForegroundWindow(), sb, 512); return sb.ToString(); }
  public static void Focus(IntPtr h) {
    if (IsIconic(h)) ShowWindow(h, 9);
    keybd_event(0x12, 0, 0, UIntPtr.Zero); SetForegroundWindow(h); keybd_event(0x12, 0, 2, UIntPtr.Zero);
  }
}`;

let dataDir = '';
function init(dir) {
  dataDir = dir;
  try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'llmw.cs'), CS_SRC); } catch {}
}
function prelude() {
  const cs = path.join(dataDir, 'llmw.cs').replace(/'/g, "''");
  const dll = path.join(dataDir, 'llmw-v1.dll').replace(/'/g, "''");
  return `$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'
if (-not ('LlmW' -as [type])) { if (-not (Test-Path '${dll}')) { Add-Type -Path '${cs}' -OutputAssembly '${dll}' -OutputType Library }; Add-Type -Path '${dll}' }
[LlmW]::SetProcessDPIAware() | Out-Null
Add-Type -AssemblyName System.Windows.Forms
`;
}
function ps(script, timeoutMs = 60000) {
  return new Promise((resolve) => {
    if (!IS_WIN) return resolve({ code: 1, out: 'Computer control is only available on Windows.' });
    const enc = Buffer.from(prelude() + script, 'utf16le').toString('base64');
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc], { windowsHide: true });
    let out = '';
    const t = setTimeout(() => { out += '\n[timed out]'; try { p.kill(); } catch {} }, timeoutMs);
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (out += d));
    p.on('error', (e) => (out += e.message));
    p.on('close', (code) => { clearTimeout(t); resolve({ code, out: out.trim() }); });
  });
}
const q = (s) => "'" + String(s ?? '').replace(/'/g, "''") + "'";

// ---------------------------------------------------------------- screen geometry
// The model works in screenshot coordinates; we map them to physical screen pixels.
let shot = { w: 0, h: 0, scale: 1 };
function physSize() {
  const d = screen.getPrimaryDisplay();
  return { w: Math.round(d.size.width * d.scaleFactor), h: Math.round(d.size.height * d.scaleFactor) };
}
function toPhys(x, y) {
  if (!shot.w) { const p = physSize(); shot = { w: Math.min(1366, p.w), h: 0, scale: p.w / Math.min(1366, p.w) }; }
  return [Math.round(Number(x) * shot.scale), Math.round(Number(y) * shot.scale)];
}
async function screenshot() {
  const p = physSize();
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: p.w, height: p.h } });
  if (!sources.length) throw new Error('No screen available');
  let img = sources[0].thumbnail;
  const width = Math.min(1366, img.getSize().width);
  img = img.resize({ width, quality: 'good' });
  const s = img.getSize();
  shot = { w: s.width, h: s.height, scale: p.w / s.width };
  return { image: 'data:image/jpeg;base64,' + img.toJPEG(70).toString('base64'), w: s.width, h: s.height };
}

const VK = { ctrl: 0x11, control: 0x11, alt: 0x12, shift: 0x10, win: 0x5b, windows: 0x5b, cmd: 0x5b, enter: 0x0d, return: 0x0d, tab: 0x09, esc: 0x1b, escape: 0x1b, space: 0x20, backspace: 0x08, delete: 0x2e, del: 0x2e, insert: 0x2d, up: 0x26, down: 0x28, left: 0x25, right: 0x27, home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22, capslock: 0x14, printscreen: 0x2c, menu: 0x5d };
function vkCodes(combo) {
  return String(combo).toLowerCase().split(/\s*\+\s*/).filter(Boolean).map((k) => {
    if (VK[k]) return VK[k];
    if (/^f([1-9]|1[0-2])$/.test(k)) return 0x6f + Number(k.slice(1));
    if (/^[a-z0-9]$/.test(k)) return k.toUpperCase().charCodeAt(0);
    const punct = { ';': 0xba, '=': 0xbb, ',': 0xbc, '-': 0xbd, '.': 0xbe, '/': 0xbf, '`': 0xc0, '[': 0xdb, '\\': 0xdc, ']': 0xdd, "'": 0xde };
    if (punct[k]) return punct[k];
    throw new Error('Unknown key: ' + k);
  });
}
function sendKeysEscape(text) {
  return String(text).replace(/[+^%~(){}[\]]/g, '{$&}').replace(/\r?\n/g, '{ENTER}').replace(/\t/g, '{TAB}');
}

const UIA = `Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$AE=[System.Windows.Automation.AutomationElement]
function Get-Win($title) {
  if ($title) {
    $p = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like "*$title*" } | Select-Object -First 1
    if (-not $p) { throw "No window matching '$title'" }
    return $AE::FromHandle($p.MainWindowHandle)
  }
  return $AE::FromHandle([LlmW]::GetForegroundWindow())
}
function Find-El($win, $name) {
  $all = $win.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
  $exact = $null; $part = $null
  foreach ($e in $all) { $n = $e.Current.Name; if (-not $n -or $e.Current.IsOffscreen) { continue }
    if ($n -eq $name) { $exact = $e; break }
    if (-not $part -and $n -like "*$name*") { $part = $e } }
  if ($exact) { return $exact }; return $part
}
`;

const P = (props, required = []) => ({ type: 'object', properties: props, required });
const str = (d) => ({ type: 'string', description: d });
const num = (d) => ({ type: 'number', description: d });

function makeTools(hooks) {
  const before = async () => { if (hooks && hooks.beforeControl) await hooks.beforeControl(); };
  return {
    screenshot: { danger: false, description: 'Take a screenshot of the whole screen so you can see what is on it. Coordinates for mouse tools use this screenshot\'s pixel grid.',
      parameters: P({}),
      run: async () => { await before(); await new Promise((r) => setTimeout(r, 350)); const s = await screenshot(); return { text: `Screenshot taken (${s.w}x${s.h}). Use these pixel coordinates with mouse_click.`, image: s.image }; } },
    list_windows: { danger: false, description: 'List the open windows (apps) on the desktop with their titles.',
      parameters: P({}),
      run: async () => (await ps(`Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle } | ForEach-Object { "$($_.ProcessName) | $($_.MainWindowTitle)" }
"Foreground: " + [LlmW]::Fg()`)).out || 'No windows.' },
    focus_window: { danger: false, description: 'Bring a window to the front by (part of) its title or process name, e.g. "Notepad", "Godot", "Chrome".',
      parameters: P({ title: str('Window title or process name') }, ['title']),
      run: async ({ title }) => { await before(); return (await ps(`$t=${q(title)}
$p = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and ($_.MainWindowTitle -like "*$t*" -or $_.ProcessName -like "*$t*") } | Select-Object -First 1
if (-not $p) { "No window matching '$t'"; exit }
[LlmW]::Focus($p.MainWindowHandle); Start-Sleep -Milliseconds 300; "Focused: " + [LlmW]::Fg()`)).out; } },
    mouse_click: { danger: false, description: 'Click the mouse at x,y (screenshot coordinates). button: left|right|middle. double: true for double-click.',
      parameters: P({ x: num('X in screenshot pixels'), y: num('Y in screenshot pixels'), button: { type: 'string', enum: ['left', 'right', 'middle'] }, double: { type: 'boolean' } }, ['x', 'y']),
      run: async ({ x, y, button = 'left', double = false }) => { await before(); const [px, py] = toPhys(x, y); return (await ps(`[LlmW]::Click(${px}, ${py}, ${q(button)}, $${!!double}); "Clicked ${button} at (${x},${y})"`)).out; } },
    mouse_move: { danger: false, description: 'Move the mouse to x,y (screenshot coordinates).',
      parameters: P({ x: num('X'), y: num('Y') }, ['x', 'y']),
      run: async ({ x, y }) => { const [px, py] = toPhys(x, y); return (await ps(`[LlmW]::SetCursorPos(${px}, ${py}) | Out-Null; "Moved"`)).out; } },
    mouse_drag: { danger: false, description: 'Drag with the left mouse button from (x1,y1) to (x2,y2) in screenshot coordinates.',
      parameters: P({ x1: num(''), y1: num(''), x2: num(''), y2: num('') }, ['x1', 'y1', 'x2', 'y2']),
      run: async ({ x1, y1, x2, y2 }) => { await before(); const a = toPhys(x1, y1), b = toPhys(x2, y2); return (await ps(`[LlmW]::Drag(${a[0]},${a[1]},${b[0]},${b[1]}); "Dragged"`)).out; } },
    scroll: { danger: false, description: 'Scroll the mouse wheel. Positive = up, negative = down (in notches). Optionally at x,y.',
      parameters: P({ amount: num('Notches, e.g. -5 scrolls down'), x: num('optional X'), y: num('optional Y') }, ['amount']),
      run: async ({ amount, x, y }) => { await before(); const mv = x != null && y != null ? `[LlmW]::SetCursorPos(${toPhys(x, y).join(',')}) | Out-Null;` : ''; return (await ps(`${mv}[LlmW]::Scroll(${Math.round(amount)}); "Scrolled ${amount}"`)).out; } },
    type_text: { danger: false, description: 'Type text with the keyboard into the focused window/field. Newlines press Enter.',
      parameters: P({ text: str('Text to type') }, ['text']),
      run: async ({ text }) => {
        await before();
        if (String(text).length > 1500) { // long text: paste through the clipboard (command lines are limited on Windows)
          const tmp = path.join(dataDir, 'paste.txt'); await fsp.writeFile(tmp, String(text), 'utf8');
          return (await ps(`Get-Content -Raw -Encoding UTF8 ${q(tmp)} | Set-Clipboard; [LlmW]::Keys([byte[]](0x11,0x56)); "Pasted ${String(text).length} characters into: " + [LlmW]::Fg()`, 120000)).out;
        }
        return (await ps(`[System.Windows.Forms.SendKeys]::SendWait(${q(sendKeysEscape(text))}); "Typed ${String(text).length} characters into: " + [LlmW]::Fg()`, 120000)).out;
      } },
    press_keys: { danger: false, description: 'Press a key or key combination, e.g. "enter", "ctrl+s", "alt+tab", "win+r", "ctrl+shift+esc", "f5".',
      parameters: P({ keys: str('Key combo') }, ['keys']),
      run: async ({ keys }) => { await before(); const codes = vkCodes(keys); return (await ps(`[LlmW]::Keys([byte[]](${codes.join(',')})); Start-Sleep -Milliseconds 200; "Pressed ${keys}. Foreground: " + [LlmW]::Fg()`)).out; } },
    ui_elements: { danger: false, description: 'Read the buttons, text fields, menus and other controls of a window (default: the foreground window) with their positions. Works without vision — use it to understand any app.',
      parameters: P({ window: str('Window title (optional, default foreground window)') }),
      run: async ({ window }) => {
        await before(); if (!shot.w) toPhys(0, 0);
        return (await ps(`${UIA}
$w = Get-Win ${q(window || '')}
"Window: " + $w.Current.Name
$all = $w.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
$n=0
foreach ($e in $all) { $c=$e.Current; if ($c.IsOffscreen) { continue }
  $t = $c.ControlType.ProgrammaticName -replace 'ControlType\\.',''
  if (-not $c.Name -and $t -ne 'Edit') { continue }
  if ($t -in @('Pane','Group','Image','Separator','ScrollBar','Thumb','TitleBar') -and -not $c.Name) { continue }
  $r=$c.BoundingRectangle; if ($r.Width -le 0) { continue }
  $cx=[int](($r.X+$r.Width/2)/${shot.scale}); $cy=[int](($r.Y+$r.Height/2)/${shot.scale})
  $nm = $c.Name; if ($nm.Length -gt 80) { $nm = $nm.Substring(0,80) + '...' }
  "[$t] '$nm' at ($cx,$cy)"; $n++; if ($n -ge 250) { '...more elements not shown'; break } }`, 45000)).out;
      } },
    click_element: { danger: false, description: 'Click/activate a control (button, menu item, link, tab...) in a window by its visible name. Use ui_elements first to see names.',
      parameters: P({ name: str('Control name/text'), window: str('Window title (optional)') }, ['name']),
      run: async ({ name, window }) => { await before(); return (await ps(`${UIA}
$w = Get-Win ${q(window || '')}; $e = Find-El $w ${q(name)}
if (-not $e) { "No control named '${String(name).replace(/'/g, "''")}' found. Use ui_elements to list controls."; exit }
$done=$false
foreach ($pat in @([System.Windows.Automation.InvokePattern]::Pattern, [System.Windows.Automation.SelectionItemPattern]::Pattern, [System.Windows.Automation.TogglePattern]::Pattern, [System.Windows.Automation.ExpandCollapsePattern]::Pattern)) {
  $o=$null; if ($e.TryGetCurrentPattern($pat, [ref]$o)) {
    if ($o -is [System.Windows.Automation.InvokePattern]) { $o.Invoke() } elseif ($o -is [System.Windows.Automation.SelectionItemPattern]) { $o.Select() } elseif ($o -is [System.Windows.Automation.TogglePattern]) { $o.Toggle() } else { $o.Expand() }
    $done=$true; break } }
if (-not $done) { $r=$e.Current.BoundingRectangle; [LlmW]::Click([int]($r.X+$r.Width/2), [int]($r.Y+$r.Height/2), 'left', $false) }
Start-Sleep -Milliseconds 300; "Activated '" + $e.Current.Name + "'"`)).out; } },
    set_text: { danger: false, description: 'Put text into a text field of a window, found by the field\'s name (or the first text field if name is empty).',
      parameters: P({ text: str('Text'), name: str('Field name (optional)'), window: str('Window title (optional)') }, ['text']),
      run: async ({ text, name, window }) => { await before(); return (await ps(`${UIA}
$w = Get-Win ${q(window || '')}
$e = $null; if (${q(name || '')}) { $e = Find-El $w ${q(name || '')} }
if (-not $e) { $cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Edit); $e = $w.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $cond) }
if (-not $e) { "No text field found"; exit }
$o=$null; if ($e.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$o)) { $o.SetValue(${q(text)}); "Text set" } else { $e.SetFocus(); [System.Windows.Forms.SendKeys]::SendWait(${q(sendKeysEscape(text))}); "Typed into field" }`)).out; } },
    wait: { danger: false, description: 'Wait a number of seconds (e.g. for an app to open or load).',
      parameters: P({ seconds: num('Seconds (max 30)') }, ['seconds']),
      run: async ({ seconds }) => { await new Promise((r) => setTimeout(r, Math.min(30, Number(seconds) || 1) * 1000)); return `Waited ${seconds}s`; } },
  };
}

// ---------------------------------------------------------------- GPU detection
async function detectGpus() {
  if (!IS_WIN) return { gpus: [], recommended: 'cpu' };
  const r = await ps(`$n = $null; try { $n = & nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader,nounits 2>$null } catch {}
if ($n) { $n | ForEach-Object { "NV|$_" } }
Get-CimInstance Win32_VideoController | ForEach-Object { "WMI|$($_.Name)|$($_.AdapterRAM)" }`, 20000);
  const gpus = [];
  for (const line of r.out.split(/\r?\n/)) {
    const [k, ...rest] = line.split('|');
    if (k === 'NV') { const [name, mem, drv] = rest.join('|').split(',').map((s) => s.trim()); gpus.push({ name, vendor: 'nvidia', vramGB: Number(mem) / 1024, driver: drv }); }
    if (k === 'WMI') {
      const name = rest[0] || ''; if (/microsoft basic|remote|virtual/i.test(name)) continue;
      if (/nvidia/i.test(name) && gpus.some((g) => g.vendor === 'nvidia')) continue;
      gpus.push({ name, vendor: /nvidia/i.test(name) ? 'nvidia' : /amd|radeon/i.test(name) ? 'amd' : /intel/i.test(name) ? 'intel' : 'other', vramGB: Number(rest[1]) > 0 ? Number(rest[1]) / 1073741824 : null });
    }
  }
  const nv = gpus.find((g) => g.vendor === 'nvidia');
  let recommended = 'cpu';
  if (nv) recommended = nv.driver && parseFloat(nv.driver) >= 580 ? 'cuda13' : 'cuda12';
  else if (gpus.some((g) => g.vendor === 'amd' || (g.vendor === 'intel' && /arc|iris xe/i.test(g.name)))) recommended = 'vulkan';
  return { gpus, recommended };
}

// ---------------------------------------------------------------- GGUF metadata -> capabilities
async function readGgufMeta(file) {
  const fh = await fsp.open(file, 'r');
  const CH = 1 << 20; let buf = Buffer.alloc(0); let pos = 0; let fpos = 0;
  async function need(n) {
    while (buf.length - pos < n) {
      const b = Buffer.alloc(Math.max(CH, n)); const { bytesRead } = await fh.read(b, 0, b.length, fpos);
      if (!bytesRead) throw new Error('EOF'); fpos += bytesRead;
      buf = Buffer.concat([buf.subarray(pos), b.subarray(0, bytesRead)]); pos = 0;
    }
  }
  const u32 = async () => { await need(4); const v = buf.readUInt32LE(pos); pos += 4; return v; };
  const u64 = async () => { await need(8); const v = Number(buf.readBigUInt64LE(pos)); pos += 8; return v; };
  const strg = async () => { const n = await u64(); await need(n); const s = buf.toString('utf8', pos, pos + n); pos += n; return s; };
  const SIZES = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 };
  async function val(t) {
    if (t === 8) return strg();
    if (t === 9) {
      const it = await u32(); const n = await u64();
      if (it === 8) { for (let i = 0; i < n; i++) { const l = await u64(); await need(l); pos += l; } return `[${n} strings]`; }
      const sz = SIZES[it] * n; await need(sz); pos += sz; return `[${n} items]`;
    }
    const sz = SIZES[t]; await need(sz);
    let v; if (t === 4) v = buf.readUInt32LE(pos); else if (t === 5) v = buf.readInt32LE(pos); else if (t === 10) v = Number(buf.readBigUInt64LE(pos)); else if (t === 7) v = !!buf[pos]; else if (t === 6) v = buf.readFloatLE(pos); else v = null;
    pos += sz; return v;
  }
  try {
    await need(4); if (buf.toString('ascii', 0, 4) !== 'GGUF') throw new Error('not gguf'); pos = 4;
    await u32(); await u64(); const kvs = await u64();
    const meta = {};
    for (let i = 0; i < kvs; i++) {
      const k = await strg(); const t = await u32(); const v = await val(t);
      if (/^general\.(architecture|name|size_label|basename)$|^tokenizer\.chat_template$|\.context_length$|\.block_count$/.test(k)) meta[k] = v;
    }
    return meta;
  } finally { await fh.close(); }
}
const capCache = new Map();
async function modelCaps(file) {
  let st; try { st = await fsp.stat(file); } catch { return {}; }
  const key = file + ':' + st.mtimeMs;
  if (capCache.has(key)) return capCache.get(key);
  let meta = {};
  try { meta = await readGgufMeta(file); } catch {}
  const tpl = meta['tokenizer.chat_template'] || '';
  const arch = meta['general.architecture'] || '';
  const name = (meta['general.name'] || '') + ' ' + path.basename(file);
  let mmproj = false;
  try { mmproj = (await fsp.readdir(path.dirname(file))).some((f) => /mmproj.*\.gguf$/i.test(f)); } catch {}
  const caps = {
    arch, name: meta['general.name'], size: meta['general.size_label'],
    ctx: Object.entries(meta).find(([k]) => k.endsWith('.context_length'))?.[1],
    tools: /tools|tool_call|function/i.test(tpl),
    thinking: /<think>|reasoning_content|enable_thinking|thinking/i.test(tpl) || /\b(r1|qwq|thinking|reasoning|magistral|gpt-oss)\b/i.test(name) || arch === 'gpt-oss',
    vision: mmproj, visionCapable: mmproj || /vl|vision|llava|gemma-?3|mistral-small-3|pixtral|minicpm-v|smolvlm/i.test(name),
  };
  capCache.set(key, caps);
  return caps;
}

module.exports = { init, makeTools, detectGpus, modelCaps, screenshot, IS_WIN };
