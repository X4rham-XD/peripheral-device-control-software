// App state, defaults and saving. Everything the user sets is kept in localStorage.

const STORE_KEY = 'bloody-control/v1';

const EQ_BANDS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const EQ_PRESETS = {
  'Flat':       [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  'Bass Boost': [7, 6, 4, 2, 0, 0, 0, 0, 1, 1],
  'FPS':        [-3, -2, 0, 1, 2, 4, 5, 4, 2, 0],
  'Vocal':      [-2, -1, 0, 2, 4, 4, 3, 1, 0, -1],
  'Music':      [4, 3, 1, 0, -1, 0, 1, 2, 3, 3],
  'Cinema':     [5, 4, 2, 0, -1, 1, 2, 3, 2, 1],
};

const LIGHT_EFFECTS = ['Static', 'Breathing', 'Spectrum', 'Wave', 'Reactive', 'Off'];
const LIGHT_ZONES = {
  mouse: ['Logo', 'Scroll wheel', 'Side strip'],
  keyboard: ['Keys', 'Side glow'],
  headset: ['Left earcup', 'Right earcup', 'Mic tip'],
  other: ['Main'],
};

const MOUSE_BUTTONS = [
  { id: 'left', n: 1, label: 'Left button', def: 'Left click' },
  { id: 'right', n: 2, label: 'Right button', def: 'Right click' },
  { id: 'middle', n: 3, label: 'Wheel click', def: 'Middle click' },
  { id: 'back', n: 4, label: 'Side back', def: 'Back' },
  { id: 'forward', n: 5, label: 'Side forward', def: 'Forward' },
  { id: 'dpiUp', n: 6, label: 'DPI +', def: 'DPI up' },
  { id: 'dpiDown', n: 7, label: 'DPI −', def: 'DPI down' },
];
const MOUSE_FUNCTIONS = [
  'Left click', 'Right click', 'Middle click', 'Back', 'Forward', 'DPI up', 'DPI down', 'DPI cycle',
  'Double click', 'Scroll up', 'Scroll down', 'Sniper (hold for stage 1)', 'Copy', 'Paste', 'Undo',
  'Play / Pause', 'Next track', 'Volume up', 'Volume down', 'Mute', 'Disabled',
];
const KEY_FUNCTIONS = [
  'Disabled', 'Play / Pause', 'Next track', 'Previous track', 'Volume up', 'Volume down', 'Mute',
  'Open calculator', 'Open browser', 'Copy', 'Paste', 'Undo', 'Screenshot', 'Lock PC',
];

function lightDefault() {
  return { effect: 'Static', color: '#FF3B30', brightness: 100, speed: 50, zones: {} };
}

// Windows pointer speed 1..20 and the scaling each one applies (10 = 1x, no scaling).
const WIN_SPEEDS = [1 / 32, 1 / 16, 1 / 8, 2 / 8, 3 / 8, 4 / 8, 5 / 8, 6 / 8, 7 / 8, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.25, 3.5];

// Pointer speed that best matches wanted DPI on a mouse whose sensor runs at baseDpi.
function speedForDpi(dpi, baseDpi) {
  const want = dpi / baseDpi;
  let best = 0;
  WIN_SPEEDS.forEach((m, i) => { if (Math.abs(Math.log(m / want)) < Math.abs(Math.log(WIN_SPEEDS[best] / want))) best = i; });
  return { speed: best + 1, factor: WIN_SPEEDS[best], effective: Math.round(baseDpi * WIN_SPEEDS[best]) };
}

function defaultConfig(type) {
  if (type === 'mouse') {
    return {
      dpi: {
        stages: [
          { v: 400, c: '#FF3B30', on: true },
          { v: 800, c: '#FF9F0A', on: true },
          { v: 1600, c: '#FFFFFF', on: true },
          { v: 3200, c: '#FF453A', on: true },
          { v: 6400, c: '#D70015', on: false },
        ],
        active: 2,
      },
      // The DPI the mouse itself runs at. Stages are applied by scaling the Windows
      // pointer speed relative to this, so a stage equal to it means "no scaling".
      baseDpi: 1600,
      windowsSpeed: true,
      poll: 1000,
      liftoff: '2 mm',
      angleSnap: false,
      accel: false,
      buttons: {},
      light: lightDefault(),
    };
  }
  if (type === 'keyboard') {
    return { remap: {}, winLock: false, nkro: true, light: { ...lightDefault(), keys: {} } };
  }
  if (type === 'headset') {
    return {
      eq: EQ_PRESETS['Flat'].slice(),
      preset: 'Flat',
      bass: 30,
      treble: 0,
      clarity: false,
      surround: 'Fixed',
      room: 40,
      depth: 68,
      speakers: { L: true, C: true, R: true, SL: true, SR: true, SUB: true },
      volume: 70,
      mic: 75,
      sidetone: 20,
      light: lightDefault(),
    };
  }
  return { light: lightDefault() };
}

function defaultState() {
  return {
    profiles: [{ name: 'Default', config: {} }],
    activeProfile: 0,
    overrides: {},   // deviceKey -> { brand, type, name, hidden }
    manual: [],      // devices the user added by hand
    known: {},       // deviceKey -> last seen info, so settings show for unplugged gear
    macros: [
      {
        id: 'm1',
        name: 'Quick copy-paste',
        repeat: 'Once',
        steps: [
          { t: 'down', code: 'ControlLeft', label: 'Ctrl' }, { t: 'delay', ms: 30 },
          { t: 'down', code: 'KeyC', label: 'C' }, { t: 'delay', ms: 40 },
          { t: 'up', code: 'KeyC', label: 'C' }, { t: 'delay', ms: 20 },
          { t: 'up', code: 'ControlLeft', label: 'Ctrl' },
        ],
      },
    ],
    settings: { lowBattery: 20, notify: true, onlyBrands: false },
  };
}

const Store = {
  state: null,
  load() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch { saved = null; }
    const base = defaultState();
    this.state = saved ? { ...base, ...saved, settings: { ...base.settings, ...(saved.settings || {}) } } : base;
    return this.state;
  },
  save() {
    clearTimeout(this._t);
    this._t = setTimeout(() => this.flush(), 150);
  },
  // Writes a pending save now (before the window closes).
  flush() {
    clearTimeout(this._t);
    this._t = null;
    if (this.state) localStorage.setItem(STORE_KEY, JSON.stringify(this.state));
  },
  profile() {
    return this.state.profiles[this.state.activeProfile] || this.state.profiles[0];
  },
  config(device) {
    const p = this.profile();
    const cur = p.config[device.key];
    if (!cur || cur.__type !== device.type) {
      p.config[device.key] = { __type: device.type, ...defaultConfig(device.type) };
    } else {
      // Fill in settings added in newer versions without touching what the user set.
      const def = defaultConfig(device.type);
      for (const [k, v] of Object.entries(def)) if (!(k in cur)) cur[k] = v;
      if (def.light && cur.light) for (const [k, v] of Object.entries(def.light)) if (!(k in cur.light)) cur.light[k] = v;
    }
    return p.config[device.key];
  },
  reset() {
    localStorage.removeItem(STORE_KEY);
    this.state = defaultState();
  },
};
