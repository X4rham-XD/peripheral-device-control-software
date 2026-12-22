const assert = require('assert');
const { classify } = require('../src/detect.js');
const sample = [
  // Bloody mouse (A4Tech vendor id) with mouse + keyboard interfaces
  { id: 'USB\\VID_09DA&PID_F613\\5&1A2B', name: 'USB Composite Device', cls: 'USB', mfr: '(Standard USB Host Controller)', desc: 'Bloody W70 Max' },
  { id: 'HID\\VID_09DA&PID_F613&MI_00\\7&AA', name: 'HID-compliant mouse', cls: 'Mouse', mfr: 'Microsoft' },
  { id: 'HID\\VID_09DA&PID_F613&MI_01\\7&AB', name: 'HID Keyboard Device', cls: 'Keyboard', mfr: '(Standard keyboards)' },
  // Redragon keyboard on a SinoWealth chip, product string names it
  { id: 'USB\\VID_258A&PID_0049\\5&CC', name: 'USB Input Device', cls: 'HIDClass', desc: 'Redragon K552' },
  { id: 'HID\\VID_258A&PID_0049&MI_00\\7&CD', name: 'HID Keyboard Device', cls: 'Keyboard' },
  // Unnamed device on a chip Redragon uses -> only "possible"
  { id: 'HID\\VID_25A7&PID_FA70&MI_00\\7&EE', name: 'HID-compliant mouse', cls: 'Mouse' },
  // C-Media headset (CM108B)
  { id: 'USB\\VID_0D8C&PID_0014&MI_00\\6&F1', name: 'USB Audio Device', cls: 'MEDIA', desc: 'USB PnP Sound Device' },
  // Ewadn Bluetooth headset with battery
  { id: 'BTHENUM\\{0000111E-0000-1000-8000-00805F9B34FB}_VID&0002A1B2_PID&0001\\8&99', name: 'EWADN X3 Hands-Free', cls: 'MEDIA', bat: 64 },
  // Logitech mouse, nothing to do with us
  { id: 'HID\\VID_046D&PID_C52B&MI_00\\7&10', name: 'HID-compliant mouse', cls: 'Mouse', desc: 'USB Receiver' },
  { id: 'USB\\ROOT_HUB30\\4&1', name: 'USB Root Hub (USB 3.0)', cls: 'USB' },
];
const r = classify(sample);
const by = (k) => r.find((d) => d.key === k);
console.table(r.map(({ key, name, type, brandName, confidence, bus, battery }) => ({ key, name, type, brandName, confidence, bus, battery })));
assert.deepStrictEqual([by('09DA:F613').name, by('09DA:F613').type, by('09DA:F613').brand, by('09DA:F613').confidence], ['Bloody W70 Max', 'mouse', 'bloody', 'confirmed']);
assert.deepStrictEqual([by('258A:0049').type, by('258A:0049').brand, by('258A:0049').confidence], ['keyboard', 'redragon', 'confirmed']);
assert.deepStrictEqual([by('25A7:FA70').type, by('25A7:FA70').brand, by('25A7:FA70').confidence], ['mouse', 'redragon', 'possible']);
assert.deepStrictEqual([by('0D8C:0014').type, by('0D8C:0014').brand, by('0D8C:0014').confidence], ['headset', 'bloody', 'possible']);
assert.deepStrictEqual([by('A1B2:0001').type, by('A1B2:0001').brand, by('A1B2:0001').battery, by('A1B2:0001').bus], ['headset', 'ewadn', 64, 'bluetooth']);
assert.strictEqual(by('046D:C52B').brand, null);
assert.strictEqual(r.length, 6);
console.log('all detection tests passed');

// --- Regressions from real hardware (v0.1.0) ---

// Battery: devices that report nothing must show no battery, never 0%.
{
  const r = classify([
    { id: 'USB\\VID_25A7&PID_FA70\\5&3', name: 'USB Composite Device', cls: 'USB', desc: '2.4G Wireless Receiver', bat: null },
    { id: 'HID\\VID_25A7&PID_FA70&MI_00\\7&1', name: 'HID Keyboard Device', cls: 'Keyboard', bat: null },
    { id: 'HID\\VID_25A7&PID_FA70&MI_01&COL01\\7&2', name: 'HID-compliant mouse', cls: 'Mouse' },
    { id: 'BTHENUM\\{0000111E}_VID&0002AAAA_PID&0002\\8&1', name: 'BT Headset', cls: 'MEDIA', bat: '' },
    { id: 'BTHLE\\Dev_001122334455\\8&2', name: 'Ewadn E9', cls: 'Bluetooth', bat: 0 },
  ]);
  const rx = r.find((d) => d.key === '25A7:FA70');
  assert.strictEqual(rx.battery, null, 'receiver battery must be unknown');
  assert.strictEqual(r.find((d) => d.key === 'AAAA:0002').battery, null, 'empty string battery must be unknown');
  assert.strictEqual(r.find((d) => d.key === 'bt:Ewadn E9').battery, 0, 'a real 0 from Windows stays 0');
  // Type from the main interface (MI_00 keyboard on a receiver = keyboard).
  assert.strictEqual(rx.type, 'keyboard');
  assert.deepStrictEqual(rx.kinds.sort(), ['keyboard', 'mouse']);
  assert.strictEqual(rx.name, '2.4G Wireless Receiver');
}

// A mouse receiver: pointer on MI_00, macro keys on MI_01 -> mouse.
{
  const [d] = classify([
    { id: 'HID\\VID_09DA&PID_1234&MI_01\\7&2', name: 'HID Keyboard Device', cls: 'Keyboard' },
    { id: 'HID\\VID_09DA&PID_1234&MI_00\\7&1', name: 'HID-compliant mouse', cls: 'Mouse' },
  ]);
  assert.strictEqual(d.type, 'mouse');
}

// Device Manager's own name wins over the USB descriptor when it is not generic.
{
  const [d] = classify([
    { id: 'USB\\VID_0D8C&PID_0014&MI_00\\6&F1', name: 'Bloody G575 Gaming Headset', cls: 'MEDIA', desc: 'USB PnP Sound Device' },
  ]);
  assert.strictEqual(d.name, 'Bloody G575 Gaming Headset');
  assert.strictEqual(d.type, 'headset');
  assert.strictEqual(d.brand, 'bloody');
  assert.strictEqual(d.confidence, 'confirmed');
}

// "EWEADN" spelling is recognised as Ewadn; a USB microphone is an audio device.
{
  const r = classify([
    { id: 'HID\\VID_3554&PID_F58A&MI_00\\7&1', name: 'HID-compliant mouse', cls: 'Mouse', desc: 'EWEADN E9' },
    { id: 'USB\\VID_3554&PID_F58A\\5&1', name: 'USB Composite Device', cls: 'USB', desc: 'EWEADN E9' },
    { id: 'USB\\VID_1234&PID_5678&MI_00\\6&1', name: 'Wireless Microphone', cls: 'MEDIA' },
  ]);
  const e = r.find((d) => d.key === '3554:F58A');
  assert.deepStrictEqual([e.name, e.type, e.brand, e.confidence], ['EWEADN E9', 'mouse', 'ewadn', 'confirmed']);
  assert.strictEqual(r.find((d) => d.key === '1234:5678').type, 'headset');
}

console.log('all regression tests passed');
