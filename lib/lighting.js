// Real RGB control through OpenRGB (https://openrgb.org, GPL-2.0), which knows the
// lighting protocols of many Redragon, Bloody and other devices.
//
// The app talks to OpenRGB's SDK server on 127.0.0.1:6742. If you already run
// OpenRGB with its SDK server on, that one is used. Otherwise, when you ask for it,
// the app downloads the official Windows build into its own folder and starts it
// in the background with --server (no window).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');

const PORT = 6742;
const OPENRGB = {
  version: '1.1',
  url: 'https://codeberg.org/OpenRGB/OpenRGB/releases/download/release_1.1/OpenRGB_1.1_Windows_64_8e16de2.zip',
  page: 'https://openrgb.org/releases.html',
};

// OpenRGB device types -> ours.
const TYPES = { 5: 'keyboard', 18: 'keyboard', 6: 'mouse', 7: 'mousepad', 8: 'headset', 16: 'headset', 12: 'speaker' };

// Our key codes (KeyboardEvent.code) -> OpenRGB LED names ("Key: ...").
const KEY_NAMES = {
  Escape: 'Escape', PrintScreen: 'Print Screen', ScrollLock: 'Scroll Lock', Pause: 'Pause/Break',
  Backquote: '`', Minus: '-', Equal: '=', Backspace: 'Backspace', Insert: 'Insert', Home: 'Home', PageUp: 'Page Up',
  Tab: 'Tab', BracketLeft: '[', BracketRight: ']', Backslash: ['\\ (ANSI)', '\\'], Delete: 'Delete', End: 'End', PageDown: 'Page Down',
  CapsLock: 'Caps Lock', Semicolon: ';', Quote: "'", Enter: ['Enter', 'Enter (ISO)'],
  ShiftLeft: 'Left Shift', Comma: ',', Period: '.', Slash: '/', ShiftRight: 'Right Shift', ArrowUp: 'Up Arrow',
  ControlLeft: 'Left Control', MetaLeft: 'Left Windows', AltLeft: 'Left Alt', Space: 'Space', AltRight: 'Right Alt',
  Fn: ['Right Fn', 'Left Fn'], ContextMenu: 'Menu', ControlRight: 'Right Control',
  ArrowLeft: 'Left Arrow', ArrowDown: 'Down Arrow', ArrowRight: 'Right Arrow',
};
for (let i = 1; i <= 12; i++) KEY_NAMES[`F${i}`] = `F${i}`;
for (let i = 0; i <= 9; i++) KEY_NAMES[`Digit${i}`] = String(i);
for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') KEY_NAMES[`Key${c}`] = c;

// LED name -> our key code
const LED_TO_CODE = {};
for (const [code, n] of Object.entries(KEY_NAMES)) for (const x of [].concat(n)) LED_TO_CODE[`Key: ${x}`] = code;

const MODE_MATCH = {
  Static: /^static$/i,
  Breathing: /breath/i,
  Spectrum: /spectrum|colou?r ?(cycle|shift)|^cycle/i,
  Wave: /wave|rainbow/i,
  Reactive: /reactive|ripple|react/i,
  Off: /^off$/i,
};

const findMode = (dev, re) => dev.modes.findIndex((m) => re.test(m.name.trim()));
const directIndex = (dev) => dev.modes.findIndex((m) => /^(direct|custom)$/i.test(m.name.trim()));

// USB ID from OpenRGB's location string, e.g. "HID: \\?\HID#VID_09DA&PID_79EF&MI_02#..."
function usbKey(location) {
  const m = /VID_([0-9A-F]{4}).{0,8}?PID_([0-9A-F]{4})/i.exec(location || '') || /\b([0-9A-F]{4}):([0-9A-F]{4})\b/i.exec(location || '');
  return m ? `${m[1].toUpperCase()}:${m[2].toUpperCase()}` : null;
}

// Which of our effects a device can really show.
function capabilities(dev) {
  const direct = directIndex(dev) >= 0;
  const type = TYPES[dev.type] || 'other';
  const effects = [];
  if (direct || findMode(dev, MODE_MATCH.Static) >= 0) effects.push('Static');
  if (direct && dev.leds.some((l) => LED_TO_CODE[l.name])) effects.push('Per-key');
  for (const e of ['Breathing', 'Spectrum', 'Wave', 'Reactive']) if (findMode(dev, MODE_MATCH[e]) >= 0) effects.push(e);
  if (effects.length) effects.push('Off');
  return { type, effects, direct, zones: dev.zones.map((z) => z.name) };
}

function summarize(dev, index) {
  const cap = capabilities(dev);
  return {
    index, name: dev.name, vendor: dev.vendor || '', description: dev.description || '',
    key: usbKey(dev.location), serial: dev.serial || '', location: dev.location || '',
    type: cap.type, effects: cap.effects, zones: cap.zones, leds: dev.leds.length,
    modes: dev.modes.map((m) => m.name),
  };
}

const hexRgb = (hex, k = 1) => {
  const n = Number.parseInt(String(hex || '#000000').replace('#', '').padEnd(6, '0').slice(0, 6), 16) || 0;
  const f = (v) => Math.max(0, Math.min(255, Math.round(v * k)));
  return { red: f((n >> 16) & 255), green: f((n >> 8) & 255), blue: f(n & 255) };
};
const BLACK = { red: 0, green: 0, blue: 0 };

// Maps 0..100 onto a mode's own range (which may run backwards: some devices use
// a lower number for faster). Never returns 0 when the range allows 1, because a
// zero is ignored by the SDK client.
function scale(pct, a, b) {
  if (a === undefined || b === undefined || a === b) return undefined;
  const v = Math.round(a + (b - a) * Math.max(0, Math.min(100, pct)) / 100);
  return v === 0 && Math.max(a, b) >= 1 ? 1 : v;
}

// What to send for one lighting setting. spec: { effect, color, brightness, speed, keys, zones }
// Returns { ops: [...] } or { error }.
function plan(dev, spec) {
  const cap = capabilities(dev);
  const effect = spec.effect || 'Static';
  const b = Math.max(0, Math.min(100, spec.brightness ?? 100));
  if (!cap.effects.includes(effect)) return { error: `${dev.name} has no ${effect} effect` };

  // LED colours for Direct mode, with switched-off zones dark.
  const ledColors = (fn) => {
    const out = []; let i = 0;
    dev.zones.forEach((z) => {
      const off = spec.zones && spec.zones[z.name] === false;
      for (let n = 0; n < z.ledsCount; n++, i++) out.push(off ? BLACK : fn(dev.leds[i], i));
    });
    while (out.length < dev.leds.length) out.push(fn(dev.leds[out.length], out.length));
    return out;
  };
  const direct = directIndex(dev);

  if (effect === 'Per-key') {
    const keys = spec.keys || {};
    return { ops: [{ op: 'mode', id: direct }, { op: 'leds', colors: ledColors((led) => {
      const code = led && LED_TO_CODE[led.name];
      return code && keys[code] ? hexRgb(keys[code], b / 100) : BLACK;
    }) }] };
  }
  if (effect === 'Static' && direct >= 0) {
    const c = hexRgb(spec.color, b / 100);
    return { ops: [{ op: 'mode', id: direct }, { op: 'leds', colors: ledColors(() => c) }] };
  }
  if (effect === 'Off') {
    const off = findMode(dev, MODE_MATCH.Off);
    if (off >= 0) return { ops: [{ op: 'mode', id: off }] };
    if (direct >= 0) return { ops: [{ op: 'mode', id: direct }, { op: 'leds', colors: ledColors(() => BLACK) }] };
    const st = findMode(dev, MODE_MATCH.Static);
    return { ops: [{ op: 'mode', id: st, colors: Array.from({ length: Math.max(dev.modes[st].colors.length, 1) }, () => BLACK) }] };
  }
  // A hardware effect (or Static without Direct).
  const id = findMode(dev, MODE_MATCH[effect]);
  const m = dev.modes[id];
  const hasBrightness = m.brightnessMax !== undefined && m.brightnessMin !== m.brightnessMax;
  const op = { op: 'mode', id };
  const sp = scale(spec.speed ?? 50, m.speedMin, m.speedMax);
  if (sp !== undefined && m.flagList && m.flagList.includes('speed')) op.speed = sp;
  if (hasBrightness) op.brightness = scale(b, m.brightnessMin, m.brightnessMax);
  if (m.colorMax > 0 || m.colors.length) {
    const n = Math.max(m.colors.length, m.colorMin || 0, 1);
    op.colors = Array.from({ length: n }, () => hexRgb(spec.color, hasBrightness ? 1 : b / 100));
    if (m.flagList && m.flagList.includes('modeSpecificColor')) op.colorMode = 2;
  }
  return { ops: [op] };
}

class Lighting {
  constructor({ dir, fetchBuffer, Client, log = () => {}, onChange = () => {} }) {
    this.dir = dir; // where OpenRGB is installed (app data)
    this.fetchBuffer = fetchBuffer;
    this.Client = Client;
    this.log = log;
    this.onChange = onChange;
    this.client = null;
    this.child = null;
    this.devices = [];
    this.raw = [];
    this.state = 'idle'; // idle | connecting | connected | installing | error
    this.error = null;
    this.progress = null;
    this.busy = Promise.resolve();
  }

  metaFile() { return path.join(this.dir, 'install.json'); }
  meta() { try { return JSON.parse(fs.readFileSync(this.metaFile(), 'utf8')); } catch { return null; } }
  installed() { const m = this.meta(); return !!(m && m.exe && fs.existsSync(m.exe)); }

  status() {
    const m = this.meta();
    return {
      state: this.state, error: this.error, progress: this.progress,
      installed: this.installed(), version: m && m.version, sha256: m && m.sha256,
      ownServer: !!this.child, devices: this.devices, source: OPENRGB.url, page: OPENRGB.page,
    };
  }

  // Connect to a running OpenRGB server, starting ours first if it is installed.
  async connect({ start = true } = {}) {
    if (this.client && this.client.isConnected) return this.status();
    this.state = 'connecting'; this.error = null;
    try {
      await this.tryConnect(1500);
    } catch {
      if (!start || !this.installed()) { this.state = 'idle'; return this.status(); }
      this.startServer();
      const until = Date.now() + 45000; // first start scans every USB device; give it time
      for (;;) {
        try { await this.tryConnect(1500); break; } catch (e) {
          if (Date.now() > until || !this.child) { this.state = 'error'; this.error = 'OpenRGB did not start. Open it once by hand to check it works.'; return this.status(); }
          await sleep(1200);
        }
      }
    }
    await this.loadDevices();
    this.state = 'connected';
    return this.status();
  }

  async tryConnect(timeout) {
    const c = new this.Client('Bloody Control', PORT, '127.0.0.1');
    await c.connect(timeout);
    c.on('disconnect', () => { if (this.client === c) { this.client = null; this.state = 'idle'; this.devices = []; this.onChange(this.status()); } });
    // OpenRGB tells clients when devices are plugged in or removed.
    c.on('deviceListUpdated', () => { if (this.client === c) this.loadDevices().then(() => this.onChange(this.status()), () => {}); });
    c.on('error', () => {});
    this.client = c;
  }

  async loadDevices() {
    const n = await this.client.getControllerCount();
    const raw = [];
    for (let i = 0; i < n; i++) raw.push(await this.client.getControllerData(i));
    this.raw = raw;
    this.devices = raw.map((d, i) => summarize(d, i));
    return this.devices;
  }

  async rescan() {
    if (!this.client) return this.connect();
    this.client.requestRescan();
    await sleep(4000);
    await this.loadDevices();
    return this.status();
  }

  startServer() {
    const m = this.meta();
    if (!m || this.child) return;
    this.log(`starting OpenRGB ${m.version}`);
    this.child = spawn(m.exe, ['--server', '--server-host', '127.0.0.1', '--server-port', String(PORT), '--localconfig', '--noautoconnect'], {
      cwd: path.dirname(m.exe), windowsHide: true, stdio: 'ignore',
    });
    this.child.on('exit', () => { this.child = null; });
    this.child.on('error', (e) => { this.error = e.message; this.child = null; });
  }

  stop() {
    try { if (this.client) this.client.disconnect(); } catch {}
    if (this.child) { try { this.child.kill(); } catch {} this.child = null; }
  }

  // Download the official OpenRGB build for Windows and unpack it into the app's folder.
  async install() {
    this.state = 'installing'; this.error = null; this.progress = 'Downloading OpenRGB…';
    try {
      if (process.platform !== 'win32') throw new Error('Installing OpenRGB from here works on Windows only.');
      const buf = await this.fetchBuffer(OPENRGB.url);
      if (buf.length < 1e6 || buf.readUInt32LE(0) !== 0x04034b50) throw new Error('The download was not a valid OpenRGB package.');
      const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
      fs.mkdirSync(this.dir, { recursive: true });
      const zip = path.join(this.dir, 'openrgb.zip');
      const dest = path.join(this.dir, `OpenRGB-${OPENRGB.version}`);
      fs.writeFileSync(zip, buf);
      this.progress = 'Unpacking…';
      await new Promise((res, rej) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
        `Expand-Archive -LiteralPath '${zip.replace(/'/g, "''")}' -DestinationPath '${dest.replace(/'/g, "''")}' -Force`],
      { windowsHide: true, timeout: 120000 }, (e) => (e ? rej(e) : res())));
      fs.rmSync(zip, { force: true });
      const exe = findFile(dest, /^openrgb\.exe$/i);
      if (!exe) throw new Error('OpenRGB.exe was not in the package.');
      fs.writeFileSync(this.metaFile(), JSON.stringify({ version: OPENRGB.version, url: OPENRGB.url, sha256, exe, at: new Date().toISOString() }, null, 2));
      this.progress = null;
      return this.connect();
    } catch (e) {
      this.state = 'error'; this.error = e.message; this.progress = null;
      throw e;
    }
  }

  // Apply one lighting setting to OpenRGB device `index`. Calls are queued so
  // quick slider moves arrive in order.
  apply(index, spec) {
    const run = async () => {
      if (!this.client || !this.client.isConnected) throw new Error('Lighting engine is not connected');
      const dev = await this.client.getControllerData(index);
      const p = plan(dev, spec);
      if (p.error) throw new Error(p.error);
      for (const op of p.ops) {
        if (op.op === 'mode') {
          if (op.id === directIndex(dev)) { this.client.setCustomMode(index); continue; }
          const mode = { id: op.id };
          for (const k of ['speed', 'brightness', 'colors', 'colorMode']) if (op[k] !== undefined) mode[k] = op[k];
          await this.client.updateMode(index, mode);
        } else if (op.op === 'leds') {
          this.client.updateLeds(index, op.colors);
        }
      }
      return { ok: true };
    };
    const next = this.busy.then(run, run);
    this.busy = next.catch(() => {});
    return next;
  }
}

function findFile(dir, re, depth = 3) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; }
  for (const e of entries) if (e.isFile() && re.test(e.name)) return path.join(dir, e.name);
  if (depth > 0) for (const e of entries) if (e.isDirectory()) { const f = findFile(path.join(dir, e.name), re, depth - 1); if (f) return f; }
  return null;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = { Lighting, plan, capabilities, summarize, usbKey, LED_TO_CODE, KEY_NAMES, OPENRGB, PORT };
