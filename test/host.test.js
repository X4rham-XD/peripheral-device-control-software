// window.host (src/host.js) against a stand-in for Tauri. The command names and
// argument names are checked against the Rust commands in src-tauri/src/lib.rs,
// so the two sides cannot drift apart unnoticed.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
// Values made inside the sandbox have its own prototypes, so compare their contents.
const same = (a, b, m) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a ?? null)), JSON.parse(JSON.stringify(b ?? null)), m);

const root = path.join(__dirname, '..');
const rust = fs.readFileSync(path.join(root, 'src-tauri/src/lib.rs'), 'utf8');
const commands = {};
for (const m of rust.matchAll(/#\[tauri::command\]\s*(?:async\s+)?fn\s+(\w+)\s*\(([^)]*)\)/g)) {
  commands[m[1]] = m[2].replace(/<[^>]*>/g, '').split(',').map((a) => a.trim()).filter(Boolean)
    .filter((a) => !/:\s*(State|AppHandle|tauri::WebviewWindow)\s*$/.test(a)).map((a) => a.split(':')[0].trim());
}
const registered = rust.match(/generate_handler!\[([^\]]*)\]/)[1].split(',').map((s) => s.trim()).filter(Boolean);
assert.deepStrictEqual(registered.sort(), Object.keys(commands).sort(), 'every command is registered');

const calls = [];
const listeners = {};
let fail = null;
const answers = {
  devices_scan: { supported: true, error: null, at: 5, entries: [{ id: 'HID\\VID_09DA&PID_79EF&MI_00\\8&1', name: 'HID-compliant mouse', cls: 'Mouse', mfr: 'A4Tech' }] },
  devices_last: { supported: true, error: null, at: 0, entries: [] },
  mouse_get: { speed: 10, accel: true },
  models_lookup: { '09DA:79EF': { model: 'Bloody W70 Max' } },
  rgb_status: { state: 'idle', devices: [] },
  vendor_apps: [{ id: 'C:\\E-HUB.exe', name: 'EWEADN E-HUB', brand: 'ewadn' }],
};
const sandbox = {
  window: {},
  __TAURI__: {
    core: {
      invoke: async (cmd, args) => {
        calls.push([cmd, args]);
        assert.ok(cmd in commands, `no Rust command "${cmd}"`);
        assert.deepStrictEqual(Object.keys(args || {}).sort(), [...commands[cmd]].sort(), `arguments of ${cmd}`);
        if (fail === cmd) throw 'Windows refused the pointer speed';
        return answers[cmd];
      },
    },
    event: { listen: async (name, fn) => { listeners[name] = fn; } },
  },
};
sandbox.window = sandbox;
vm.createContext(sandbox);
for (const f of ['detect.js', 'host.js']) vm.runInContext(fs.readFileSync(path.join(root, 'src', f), 'utf8'), sandbox, { filename: f });
const host = sandbox.host;

const preloadApi = ['minimize', 'maximize', 'close', 'scanDevices', 'lastScan', 'onDevices', 'mouseGet', 'mouseSet', 'setLoginItem',
  'getLoginItem', 'notify', 'saveExport', 'lookupModels', 'refreshModels', 'onModels', 'rgbStatus', 'rgbConnect', 'rgbRescan', 'rgbInstall', 'rgbApply', 'onRgb', 'vendorApps', 'vendorOpen'];
assert.deepStrictEqual(Object.keys(host).sort(), preloadApi.sort(), 'same API the page used under Electron');

(async () => {
  const s = await host.scanDevices();
  assert.strictEqual(s.devices.length, 1);
  assert.strictEqual(s.devices[0].type, 'mouse');
  assert.strictEqual(s.devices[0].key, '09DA:79EF');
  same((await host.lastScan()).devices, []);

  let pushed = null;
  host.onDevices((x) => { pushed = x; });
  listeners['devices:update']({ payload: answers.devices_scan });
  assert.strictEqual(pushed.devices[0].brand, 'bloody', 'pushed scans are classified too');

  same(await host.mouseGet(), { speed: 10, accel: true });
  fail = 'mouse_set';
  same(await host.mouseSet({ speed: 12 }), { error: 'Windows refused the pointer speed' }, 'errors come back as { error }');
  fail = null;
  await host.mouseSet({ speed: 12 });
  same(calls.at(-1), ['mouse_set', { change: { speed: 12 } }]);

  await host.rgbApply(2, { effect: 'Static' });
  await host.rgbApply(2, { effect: 'Off' });
  const [a, b] = calls.filter((c) => c[0] === 'rgb_apply').map((c) => c[1]);
  assert.strictEqual(a.index, 2);
  assert.ok(b.spec.seq > a.spec.seq, 'later settings carry a higher number');
  same(await host.rgbApply(0, {}), { ok: true });

  await host.rgbConnect({ start: true });
  await host.rgbConnect();
  await host.rgbConnect({ start: false });
  same(calls.filter((c) => c[0] === 'rgb_connect').map((c) => c[1].start), [true, true, false]);

  same(await host.lookupModels(['09DA:79EF']), answers.models_lookup);
  fail = 'models_refresh';
  same(await host.refreshModels(), { updated: 0, failed: ['Windows refused the pointer speed'] });
  fail = null;
  await host.setLoginItem(1);
  same(calls.at(-1), ['set_login_item', { on: true }]);
  await host.notify('Battery low', undefined);
  same(calls.at(-1), ['notify', { title: 'Battery low', body: '' }]);
  same(await host.vendorApps(), answers.vendor_apps);
  same(await host.vendorOpen('C:\\E-HUB.exe'), { ok: true });
  same(calls.at(-1), ['vendor_open', { id: 'C:\\E-HUB.exe' }]);
  await host.saveExport('Default.bloody.json', '{}');
  same(calls.at(-1), ['save_export', { name: 'Default.bloody.json', text: '{}' }]);
  for (const f of ['minimize', 'maximize', 'close', 'getLoginItem', 'rgbStatus', 'rgbRescan', 'rgbInstall']) await host[f]();

  let got = 0;
  host.onModels(() => got++); host.onRgb((st) => { got += st.n; });
  listeners['models:updated']({ payload: null }); listeners['rgb:update']({ payload: { n: 10 } });
  assert.strictEqual(got, 11);

  const used = new Set(calls.map((c) => c[0]));
  same(Object.keys(commands).filter((c) => !used.has(c)), [], 'every Rust command is used by the page');
  console.log(`host bridge: ${calls.length} calls, all ${Object.keys(commands).length} commands match`);
})().catch((e) => { console.error(e); process.exit(1); });
