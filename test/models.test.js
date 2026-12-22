const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Models, parseUsbIds, isGeneric } = require('../lib/models.js');

const IDS = `# comment
09da  A4Tech Co., Ltd.
\t000e  X-F710F Optical Mouse 3xFire Gaming Mouse
\t9090  USB Gaming Mouse
3554  CX
\tf58a  E9 Gaming Mouse
C 00  (Defined at Interface level)
`;
const ids = parseUsbIds(IDS);
assert.strictEqual(ids.vendors['09DA'], 'A4Tech Co., Ltd.');
assert.strictEqual(ids.products['09DA:000E'], 'X-F710F Optical Mouse 3xFire Gaming Mouse');
assert.ok(!('00' in ids.vendors), 'class section is not read as vendors');

for (const n of ['2.4G Wireless Receiver', 'USB Gaming Mouse', 'HID Keyboard Device', 'USB PnP Sound Device', 'Wireless Microphone', '']) assert.ok(isGeneric(n), n);
for (const n of ['Bloody W70 Max', 'EWEADN E9', 'Redragon K552', 'Optical Mouse WOP-35']) assert.ok(!isGeneric(n), n);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-models-'));
const bundled = path.join(dir, 'bundled.json');
fs.writeFileSync(bundled, JSON.stringify({ built: '2026-01-01', models: {
  '09DA:79EF': { names: ['Bloody W70 Max'], type: 'mouse', rgb: true },
  '258A:0049': { names: ['Redragon K552', 'Redragon K556'], type: 'keyboard', rgb: true },
} }));

(async () => {
  const fetched = [];
  const m = new Models({ cacheDir: path.join(dir, 'cache'), bundled, fetchText: async (url) => {
    fetched.push(url);
    if (url.endsWith('usb.ids')) return IDS.replace('C 00', `ffff  Filler vendor\n${Array.from({ length: 1200 }, (_, i) => `\t${(0xa000 + i).toString(16)}  Filler ${i}`).join('\n')}\nC 00`);
    return JSON.stringify({ built: '2026-12-01', models: { '09DA:79EF': { names: ['Bloody W70 Max'], type: 'mouse', rgb: true }, '25A7:FA70': { names: ['Redragon K618'], type: 'keyboard', rgb: true } } });
  } });
  // Offline: bundled list only.
  assert.strictEqual(m.lookup('258A:0049').model, 'Redragon K552');
  assert.deepStrictEqual(m.lookup('258A:0049').models, ['Redragon K552', 'Redragon K556']);
  assert.strictEqual(m.lookup('25A7:FA70'), null);
  assert.strictEqual(m.lookup('bt:Something'), null);

  const r = await m.refresh();
  assert.strictEqual(fetched.length, 2);
  assert.deepStrictEqual(r.failed, []);
  assert.strictEqual(m.lookup('25A7:FA70').model, 'Redragon K618', 'newer online list is used');
  const w = m.lookup('09DA:000E');
  assert.deepStrictEqual([w.model, w.source, w.vendor], ['X-F710F Optical Mouse 3xFire Gaming Mouse', 'USB ID database', 'A4Tech Co., Ltd.']);
  assert.strictEqual(m.lookup('09DA:9090').model, null, 'generic usb.ids names are not shown as a model');
  assert.strictEqual(m.lookup('3554:F58A').model, 'E9 Gaming Mouse');

  // Second start: cached copies load without network, and fresh caches are not re-fetched.
  const m2 = new Models({ cacheDir: path.join(dir, 'cache'), bundled, fetchText: async () => { throw new Error('offline'); } });
  assert.strictEqual(m2.lookup('25A7:FA70').model, 'Redragon K618');
  const r2 = await m2.refresh();
  assert.strictEqual(r2.updated + r2.failed.length, 0, 'cache is fresh, nothing fetched');
  // Network failures are reported, not thrown, and keep what we had.
  const r3 = await m2.refresh(true);
  assert.strictEqual(r3.failed.length, 2);
  assert.strictEqual(m2.lookup('25A7:FA70').model, 'Redragon K618');
  // Bad data is rejected.
  const m3 = new Models({ cacheDir: path.join(dir, 'cache3'), bundled, fetchText: async () => '<html>rate limited</html>' });
  const r4 = await m3.refresh();
  assert.strictEqual(r4.failed.length, 2);
  assert.strictEqual(m3.lookup('258A:0049').model, 'Redragon K552');

  // The real bundled list has the brands we care about.
  const real = new Models({ cacheDir: path.join(dir, 'none'), bundled: path.join(__dirname, '..', 'data', 'models.json'), fetchText: async () => { throw new Error('x'); } });
  assert.strictEqual(real.lookup('09DA:79EF').model, 'Bloody W70 Max');
  assert.strictEqual(real.lookup('04D9:FC30').model, 'Redragon M711 Cobra');
  console.log('all model lookup tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
