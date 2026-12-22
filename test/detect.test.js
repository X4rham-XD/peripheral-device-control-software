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
