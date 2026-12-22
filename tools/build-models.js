// Builds data/models.json: USB ID -> model name, type, and whether OpenRGB can
// drive its lighting. Source: the device detectors in OpenRGB's code
// (https://github.com/CalcProgrammer1/OpenRGB, GPL-2.0; only names and IDs are taken).
//
//   node tools/build-models.js <path to OpenRGB checkout> [out file]
const fs = require('fs');
const path = require('path');

const root = process.argv[2];
const out = process.argv[3] || path.join(__dirname, '..', 'data', 'models.json');
if (!root) { console.error('usage: node tools/build-models.js <OpenRGB checkout> [out]'); process.exit(1); }
const ctl = path.join(root, 'Controllers');

const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p); else if (/\.(h|hpp|cpp)$/.test(e.name)) files.push(p);
  }
})(ctl);

// #define NAME 0x1234  (collected globally; names are unique enough in practice)
const defs = {};
for (const f of files) {
  const s = fs.readFileSync(f, 'utf8');
  for (const m of s.matchAll(/^\s*#define\s+([A-Z0-9_]+)\s+\(?\s*(0x[0-9A-Fa-f]{1,4})\b/gm)) {
    if (!(m[1] in defs)) defs[m[1]] = m[2];
  }
}
const val = (t) => {
  t = t.trim();
  if (/^0x[0-9a-f]+$/i.test(t)) return t;
  return defs[t];
};
const hex4 = (v) => Number.parseInt(v, 16).toString(16).toUpperCase().padStart(4, '0');

const TYPE_RULES = [
  ['headset', /headset|headphone|earbud|cloud\b|virtuoso|void\b|arctis|kraken|barracuda/i],
  ['keyboard', /keyboard|keypad|bloody b\d{3}|\bk\d{2,4}|\bkb\b|keys|tkl|numpad|mechanical|devarajas|kumara/i],
  ['mouse', /mouse|mice|\bm\d{3,4}\b|\bw\d{2}\b|\bmp\s?\d|\bg\d{3}\b|cobra|dagger|griffin|impact|storm|sniper|taipan|reaping|azzinoth|perdition|inquisitor/i],
  ['mousepad', /mouse ?pad|mousemat|\bmat\b/i],
];
const typeOf = (name, dir) => {
  const hay = `${name} ${dir}`;
  for (const [t, re] of TYPE_RULES) if (re.test(name)) return t;
  for (const [t, re] of TYPE_RULES) if (re.test(hay)) return t;
  return 'other';
};

// Device types declared by the RGBController classes under each top-level controller folder.
const TYPE_MAP = { KEYBOARD: 'keyboard', KEYPAD: 'keyboard', MOUSE: 'mouse', HEADSET: 'headset', MICROPHONE: 'headset', SPEAKER: 'speaker', MOUSEMAT: 'mousepad', HEADSET_STAND: 'other', GAMEPAD: 'other' };
const dirTypes = {};
for (const f of files.filter((p) => /\.cpp$/.test(p))) {
  const top = path.relative(ctl, f).split(path.sep)[0];
  const s = fs.readFileSync(f, 'utf8');
  for (const m of s.matchAll(/\btype\s*=\s*DEVICE_TYPE_([A-Z_]+)/g)) (dirTypes[top] || (dirTypes[top] = new Set())).add(TYPE_MAP[m[1]] || 'other');
}
const pickType = (name, top) => {
  const declared = [...(dirTypes[top] || [])];
  if (declared.length === 1) return declared[0];
  const byName = typeOf(name, '');
  if (byName !== 'other' && (!declared.length || declared.includes(byName))) return byName;
  const periph = declared.filter((t) => ['keyboard', 'mouse', 'headset', 'mousepad', 'speaker'].includes(t));
  return periph.length === 1 && declared.length === 1 ? periph[0] : byName;
};

const models = {};
let skipped = 0;
for (const f of files.filter((p) => /\.cpp$/.test(p))) {
  const s = fs.readFileSync(f, 'utf8');
  const top = path.relative(ctl, f).split(path.sep)[0];
  for (const m of s.matchAll(/REGISTER_HID_DETECTOR\w*\s*\(\s*"([^"]+)"\s*,\s*\w+\s*,\s*([A-Za-z0-9_]+)\s*,\s*([A-Za-z0-9_]+)/g)) {
    const vid = val(m[2]); const pid = val(m[3]);
    if (!vid || !pid) { skipped++; continue; }
    const key = `${hex4(vid)}:${hex4(pid)}`;
    const name = m[1].trim();
    const e = models[key] || (models[key] = { names: [], type: pickType(name, top), rgb: true });
    if (!e.names.includes(name)) e.names.push(name);
  }
}

const sorted = Object.fromEntries(Object.keys(models).sort().map((k) => [k, models[k]]));
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({
  version: 1,
  source: 'OpenRGB device detectors (github.com/CalcProgrammer1/OpenRGB)',
  built: new Date().toISOString().slice(0, 10),
  models: sorted,
}) + '\n');
console.log(`${Object.keys(sorted).length} USB IDs written to ${out} (${skipped} detector lines without a resolvable ID)`);
