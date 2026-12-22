const assert = require('assert');
const { Lighting, plan, capabilities, summarize, usbKey, LED_TO_CODE } = require('../lib/lighting.js');

const mode = (id, name, o = {}) => ({ id, name, value: id, flags: 0, speedMin: 0, speedMax: 0, colorMin: 0, colorMax: 0, speed: 0, direction: 0, colorMode: 0, colors: [], flagList: [], ...o });
const keyNames = ['Key: Escape', 'Key: W', 'Key: A', 'Key: S', 'Key: D', 'Key: Space', 'Key: \\ (ANSI)', 'Key: Enter', 'Key: Right Fn'];
const keyboard = {
  type: 5, name: 'Redragon K552', vendor: 'Redragon', description: '', serial: '',
  location: 'HID: \\\\?\\HID#VID_0C45&PID_5204&MI_01#8&2a6b&0&0000#{4d1e55b2}',
  modes: [mode(0, 'Direct', { flagList: ['perLedColor'] }), mode(1, 'Static', { colorMin: 1, colorMax: 1, colors: [{ red: 0, green: 0, blue: 0 }], flagList: ['modeSpecificColor'] }),
    mode(2, 'Breathing', { speedMin: 1, speedMax: 5, colorMin: 1, colorMax: 1, colors: [{ red: 0, green: 0, blue: 0 }], flagList: ['speed', 'modeSpecificColor'], brightnessMin: 0, brightnessMax: 4 }),
    mode(3, 'Rainbow Wave', { speedMin: 5, speedMax: 1, flagList: ['speed', 'direction'] }), mode(4, 'Off')],
  zones: [{ name: 'Keyboard', ledsCount: 8 }, { name: 'Logo', ledsCount: 1 }],
  leds: [...keyNames.slice(0, 8), 'Logo'].map((name, value) => ({ name, value })),
};
const mouse = {
  type: 6, name: 'Bloody W70 Max', vendor: 'A4Tech', location: 'HID: \\\\?\\HID#VID_09DA&PID_79EF&MI_02&Col01#',
  modes: [mode(0, 'Direct'), mode(1, 'Spectrum Cycle', { speedMin: 0, speedMax: 100, flagList: ['speed'] })],
  zones: [{ name: 'Wheel', ledsCount: 1 }, { name: 'Body', ledsCount: 2 }], leds: [{ name: 'Wheel' }, { name: 'Body 1' }, { name: 'Body 2' }],
};
const noDirect = {
  type: 6, name: 'Redragon M711 Cobra', location: 'HID: /dev/hidraw3',
  modes: [mode(0, 'Static', { colorMin: 1, colorMax: 1, colors: [{ red: 1, green: 1, blue: 1 }], flagList: ['modeSpecificColor', 'brightness'], brightnessMin: 0, brightnessMax: 255 }),
    mode(1, 'Breathing', { speedMin: 0, speedMax: 2, flagList: ['speed', 'modeSpecificColor'], colorMin: 1, colorMax: 1, colors: [{ red: 0, green: 0, blue: 0 }] })],
  zones: [{ name: 'Mouse', ledsCount: 1 }], leds: [{ name: 'Logo' }],
};
const plain = { type: 5, name: 'Office keyboard', location: '', modes: [], zones: [], leds: [] };

// USB IDs from OpenRGB locations
assert.strictEqual(usbKey(keyboard.location), '0C45:5204');
assert.strictEqual(usbKey(mouse.location), '09DA:79EF');
assert.strictEqual(usbKey('HID: /dev/hidraw3'), null);

// Only effects the device really has are offered.
assert.deepStrictEqual(capabilities(keyboard).effects, ['Static', 'Per-key', 'Breathing', 'Wave', 'Off']);
assert.deepStrictEqual(capabilities(mouse).effects, ['Static', 'Spectrum', 'Off']);
assert.deepStrictEqual(capabilities(noDirect).effects, ['Static', 'Breathing', 'Off']);
assert.deepStrictEqual(capabilities(plain).effects, [], 'a keyboard without lights gets no lighting');
assert.deepStrictEqual(summarize(keyboard, 3).zones, ['Keyboard', 'Logo']);
assert.strictEqual(summarize(keyboard, 3).type, 'keyboard');
assert.strictEqual(LED_TO_CODE['Key: \\ (ANSI)'], 'Backslash');

const RED = { red: 255, green: 59, blue: 48 };
// Static on a Direct device: every LED set, with brightness, and an off zone dark.
{
  const p = plan(keyboard, { effect: 'Static', color: '#FF3B30', brightness: 50, zones: { Logo: false } });
  assert.deepStrictEqual(p.ops[0], { op: 'mode', id: 0 });
  assert.strictEqual(p.ops[1].colors.length, 9);
  assert.deepStrictEqual(p.ops[1].colors[0], { red: 128, green: 30, blue: 24 });
  assert.deepStrictEqual(p.ops[1].colors[8], { red: 0, green: 0, blue: 0 });
}
// Per-key: painted keys get their colour, the rest are dark.
{
  const p = plan(keyboard, { effect: 'Per-key', brightness: 100, keys: { KeyW: '#FF3B30', Backslash: '#00FF00', Fn: '#0000FF' } });
  const c = p.ops[1].colors;
  assert.deepStrictEqual(c[1], RED);
  assert.deepStrictEqual(c[0], { red: 0, green: 0, blue: 0 });
  assert.deepStrictEqual(c[6], { red: 0, green: 255, blue: 0 });
}
// Hardware effect: speed mapped into the device's range (even when it runs backwards), colour and brightness.
{
  const p = plan(keyboard, { effect: 'Breathing', color: '#FF3B30', brightness: 100, speed: 100 });
  assert.deepStrictEqual(p.ops, [{ op: 'mode', id: 2, speed: 5, brightness: 4, colors: [RED], colorMode: 2 }]);
  const w = plan(keyboard, { effect: 'Wave', speed: 100 });
  assert.deepStrictEqual(w.ops, [{ op: 'mode', id: 3, speed: 1 }]);
  const w0 = plan(keyboard, { effect: 'Wave', speed: 0 });
  assert.strictEqual(w0.ops[0].speed, 5);
}
// Zero would be ignored by the SDK, so the slowest setting uses 1.
assert.strictEqual(plan(noDirect, { effect: 'Breathing', speed: 0 }).ops[0].speed, 1);
// Static without Direct uses the Static mode with its own brightness.
assert.deepStrictEqual(plan(noDirect, { effect: 'Static', color: '#FF3B30', brightness: 100 }).ops, [{ op: 'mode', id: 0, brightness: 255, colors: [RED], colorMode: 2 }]);
// Off: the Off mode when there is one, else dark LEDs, else a black Static.
assert.deepStrictEqual(plan(keyboard, { effect: 'Off' }).ops, [{ op: 'mode', id: 4 }]);
assert.deepStrictEqual(plan(mouse, { effect: 'Off' }).ops[1].colors, [0, 0, 0].map(() => ({ red: 0, green: 0, blue: 0 })));
assert.deepStrictEqual(plan(noDirect, { effect: 'Off' }).ops, [{ op: 'mode', id: 0, colors: [{ red: 0, green: 0, blue: 0 }] }]);
// Unsupported effects are refused with a reason instead of silently doing nothing.
assert.match(plan(mouse, { effect: 'Reactive' }).error, /has no Reactive/);
assert.match(plan(plain, { effect: 'Static' }).error, /has no Static/);

// Lighting.apply sends the planned calls through the SDK client, in order.
(async () => {
  const calls = [];
  class FakeClient {
    constructor() { this.isConnected = false; }
    async connect() { this.isConnected = true; }
    on() {}
    async getControllerCount() { return 2; }
    async getControllerData(i) { return JSON.parse(JSON.stringify([keyboard, mouse][i])); }
    setCustomMode(i) { calls.push(['custom', i]); }
    updateLeds(i, c) { calls.push(['leds', i, c.length]); }
    async updateMode(i, m) { calls.push(['mode', i, m]); }
    disconnect() {}
  }
  const L = new Lighting({ dir: '/nonexistent', fetchBuffer: async () => Buffer.alloc(0), Client: FakeClient });
  const st = await L.connect({ start: false });
  assert.strictEqual(st.state, 'connected');
  assert.deepStrictEqual(st.devices.map((d) => [d.index, d.name, d.key]), [[0, 'Redragon K552', '0C45:5204'], [1, 'Bloody W70 Max', '09DA:79EF']]);
  await Promise.all([
    L.apply(0, { effect: 'Static', color: '#FF3B30' }),
    L.apply(0, { effect: 'Breathing', color: '#FF3B30', speed: 50 }),
    L.apply(1, { effect: 'Spectrum', speed: 30 }),
  ]);
  assert.deepStrictEqual(calls, [['custom', 0], ['leds', 0, 9], ['mode', 0, { id: 2, speed: 3, brightness: 4, colors: [RED], colorMode: 2 }], ['mode', 1, { id: 1, speed: 30 }]]);
  await assert.rejects(L.apply(1, { effect: 'Wave' }), /has no Wave/);
  // A failed call does not block the ones after it.
  await L.apply(1, { effect: 'Off' });
  assert.deepStrictEqual(calls.slice(-2), [['custom', 1], ['leds', 1, 3]]);

  // Not connected and not installed: reports idle, does not throw.
  class Refuse { async connect() { throw new Error('ECONNREFUSED'); } on() {} }
  const L2 = new Lighting({ dir: '/nonexistent', fetchBuffer: async () => Buffer.alloc(0), Client: Refuse });
  assert.strictEqual((await L2.connect()).state, 'idle');
  await assert.rejects(L2.apply(0, { effect: 'Static' }), /not connected/);
  console.log('all lighting tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
