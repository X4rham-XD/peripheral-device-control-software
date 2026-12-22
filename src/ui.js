// Small DOM helpers, widgets and device drawings.

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

function svg(markup, cls = 'ico') {
  const wrap = document.createElement('span');
  wrap.innerHTML = `<svg class="${cls}" viewBox="0 0 24 24">${markup}</svg>`;
  return wrap.firstChild;
}

// Line icons (24px grid, stroke drawn).
const I = {
  home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v10h13V10"/>',
  mouse: '<rect x="6" y="3" width="12" height="18" rx="6"/><path d="M12 7v3"/>',
  keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M6 10h.01M9.5 10h.01M13 10h.01M16.5 10h.01M7.5 14h9"/>',
  headset: '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="13.5" width="4.5" height="7" rx="2"/><rect x="16.5" y="13.5" width="4.5" height="7" rx="2"/>',
  usb: '<path d="M12 3v14"/><circle cx="12" cy="19" r="2"/><path d="m9 6 3-3 3 3"/><path d="M8 9v3l4 2.5M16 8v3l-4 2.5"/>',
  macro: '<path d="M4 6h10M4 12h7M4 18h10"/><path d="m16 10 4 2-4 2z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2.5 12h3M18.5 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  sliders: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  wave: '<path d="M2 12h3l2-6 4 12 3-9 2 3h6"/>',
  cycle: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16" fill="currentColor" opacity=".35"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4"/><circle cx="12" cy="12" r="2.5"/>',
  off: '<circle cx="12" cy="12" r="8"/><path d="m6.5 6.5 11 11"/>',
  bars: '<path d="M5 20v-6M10 20V8M15 20v-9M20 20V4"/>',
  vol: '<path d="M4 9.5v5h3.5L12 19V5L7.5 9.5z"/><path d="M15.5 9a4 4 0 0 1 0 6"/>',
  volHi: '<path d="M4 9.5v5h3.5L12 19V5L7.5 9.5z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
  ear: '<path d="M7 10a5 5 0 0 1 10 0c0 3-3 4-3 7a3 3 0 0 1-6 0"/><path d="M10 10a2 2 0 0 1 4 0"/>',
  head: '<circle cx="12" cy="9" r="4"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  target: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M9 4v3M15 4v3M9 17v3M15 17v3M4 9h3M4 15h3M17 9h3M17 15h3"/>',
  record: '<circle cx="12" cy="12" r="6" fill="currentColor"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor"/>',
  play: '<path d="M8 5v14l11-7z" fill="currentColor"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  download: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 20V9M7 13.5l5-5 5 5M5 4h14"/>',
};

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), 2300);
}

function toggle(on, onChange) {
  const el = h('button', { class: 'toggle' + (on ? ' on' : ''), role: 'switch', 'aria-checked': String(!!on) });
  el.addEventListener('click', () => {
    const v = !el.classList.contains('on');
    el.classList.toggle('on', v);
    el.setAttribute('aria-checked', String(v));
    onChange(v);
  });
  return el;
}

function range({ min = 0, max = 100, step = 1, value, onInput }) {
  const el = h('input', { type: 'range', class: 'range', min, max, step, value });
  const paint = () => el.style.setProperty('--p', `${((el.value - min) / (max - min)) * 100}%`);
  el.addEventListener('input', () => { paint(); onInput(Number(el.value)); });
  paint();
  return el;
}

function rangeRow({ label, value, fmt = (v) => v, ticks, ...rest }) {
  const out = h('b', { class: 'tnum' }, fmt(value));
  const r = range({ value, ...rest, onInput: (v) => { out.textContent = fmt(v); rest.onInput(v); } });
  return h('div', { class: 'range-row' },
    h('div', { class: 'top' }, h('span', null, label), out),
    r,
    ticks && h('div', { class: 'ticks' }, ticks.map((t) => h('span', null, t))));
}

function setting(title, desc, control) {
  return h('div', { class: 'setting' },
    h('div', null, h('div', { class: 't' }, title), desc && h('div', { class: 'd' }, desc)),
    control);
}

function chips(options, value, onChange, icons) {
  const wrap = h('div', { class: 'chips' });
  const render = (cur) => {
    wrap.replaceChildren(...options.map((o) => {
      const label = typeof o === 'object' ? o.label : o;
      const val = typeof o === 'object' ? o.value : o;
      return h('button', {
        class: 'chip' + (val === cur ? ' active' : ''),
        onclick: () => { render(val); onChange(val); },
      }, icons && icons[val] ? svg(icons[val]) : null, label);
    }));
  };
  render(value);
  return wrap;
}

// Tall glass slider (screenshot 1: Brightness / Animation Speed).
function vbar({ label, value, min = 0, max = 100, fmt = (v) => `${v}%`, onInput }) {
  const fill = h('div', { class: 'fill' });
  const knob = h('div', { class: 'knob' });
  const val = h('div', { class: 'val tnum' });
  const rail = h('div', { class: 'rail' }, fill, knob);
  const track = h('div', { class: 'track', tabindex: 0 }, val, rail);
  let cur = value;
  const paint = () => {
    const p = (cur - min) / (max - min);
    fill.style.height = `${p * 100}%`;
    knob.style.bottom = `${p * 100}%`;
    val.textContent = fmt(cur);
  };
  const setFromY = (y) => {
    const r = rail.getBoundingClientRect();
    const p = Math.min(1, Math.max(0, (r.bottom - y) / r.height));
    const v = Math.round(min + p * (max - min));
    if (v !== cur) { cur = v; paint(); onInput(cur); }
  };
  track.addEventListener('pointerdown', (e) => {
    track.setPointerCapture(e.pointerId);
    setFromY(e.clientY);
    const move = (ev) => setFromY(ev.clientY);
    const up = () => { track.removeEventListener('pointermove', move); track.removeEventListener('pointerup', up); };
    track.addEventListener('pointermove', move);
    track.addEventListener('pointerup', up);
  });
  track.addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    cur = Math.min(max, Math.max(min, cur + d * Math.max(1, Math.round((max - min) / 20))));
    paint(); onInput(cur);
  });
  paint();
  return h('div', { class: 'vbar' }, track, h('div', { class: 'cap' }, label));
}

// --- colour helpers ---
function hexToHsl(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  let hh = 0; const l = (mx + mn) / 2;
  const d = mx - mn;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (d) {
    if (mx === r) hh = ((g - b) / d) % 6;
    else if (mx === g) hh = (b - r) / d + 2;
    else hh = (r - g) / d + 4;
    hh *= 60; if (hh < 0) hh += 360;
  }
  return { h: hh, s: s * 100, l: l * 100 };
}
function hslToHex(hh, s, l) {
  l /= 100;
  const a = (s * Math.min(l, 1 - l)) / 100;
  const f = (n) => {
    const k = (n + hh / 30) % 12;
    const c = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * c).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`.toUpperCase();
}

// Hue ring with a knob (screenshot 1).
function colorWheel({ color, onChange }) {
  const knob = h('div', { class: 'knob' });
  const sw = h('div', { class: 'swatch' });
  const el = h('div', { class: 'wheel' }, h('div', { class: 'ring' }), h('div', { class: 'hole' }, sw), knob);
  const SWATCHES = ['#FF3B30', '#FFB020', '#FF7A00', '#FFFFFF', '#2EA8FF', '#B44CFF'];
  const swRow = h('div', { class: 'swatches' });
  let cur = color;
  const paint = () => {
    const { h: hue, s } = hexToHsl(cur);
    const ang = ((hue - 90) * Math.PI) / 180; // 0° hue at the right, matching the conic start
    const R = 84 - 12;
    knob.style.left = `${84 + Math.cos(ang + Math.PI / 2) * R}px`;
    knob.style.top = `${84 + Math.sin(ang + Math.PI / 2) * R}px`;
    knob.style.background = s < 5 ? '#fff' : hslToHex(hue, 100, 50);
    sw.style.setProperty('--c', cur);
    swRow.querySelectorAll('.sw').forEach((b) => b.classList.toggle('active', b.dataset.c === cur));
  };
  const set = (c) => { cur = c.toUpperCase(); paint(); onChange(cur); };
  const fromPoint = (x, y) => {
    const r = el.getBoundingClientRect();
    const dx = x - (r.left + r.width / 2), dy = y - (r.top + r.height / 2);
    let deg = (Math.atan2(dy, dx) * 180) / Math.PI; // 0 = right
    if (deg < 0) deg += 360;
    set(hslToHex(deg, 100, 50));
  };
  el.addEventListener('pointerdown', (e) => {
    el.setPointerCapture(e.pointerId);
    fromPoint(e.clientX, e.clientY);
    const move = (ev) => fromPoint(ev.clientX, ev.clientY);
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  });
  SWATCHES.forEach((c) => swRow.append(h('button', { class: 'sw', 'data-c': c, style: { background: c, '--c': c }, title: c, onclick: () => set(c) })));
  paint();
  return h('div', null, el, swRow);
}

// --- device drawings (LED parts use class "led" and fill with --c) ---
let artId = 0;
const Art = {
  mouse(opts = {}) {
    const id = `m${artId++}`;
    const hot = opts.hotspots || '';
    return `<svg viewBox="-14 0 148 206" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="${id}b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3a3a40"/><stop offset=".55" stop-color="#17171b"/><stop offset="1" stop-color="#0b0b0d"/></linearGradient>
        <radialGradient id="${id}s" cx=".35" cy=".25" r=".7"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
      </defs>
      <path d="M60 6C30 6 14 30 14 72v66c0 38 20 60 46 60s46-22 46-60V72C106 30 90 6 60 6z" fill="url(#${id}b)" stroke="#000" stroke-opacity=".6"/>
      <path class="led" d="M16 96c-2 18-2 36 0 52" stroke="var(--c)" stroke-width="3" stroke-linecap="round" fill="none" style="filter:drop-shadow(0 0 4px var(--c))"/>
      <path class="led" d="M104 96c2 18 2 36 0 52" stroke="var(--c)" stroke-width="3" stroke-linecap="round" fill="none" style="filter:drop-shadow(0 0 4px var(--c))"/>
      <path d="M60 7v66M16 78q44 14 88 0" stroke="#000" stroke-opacity=".7" stroke-width="1.6" fill="none"/>
      <path d="M60 6C30 6 14 30 14 72v66c0 38 20 60 46 60s46-22 46-60V72C106 30 90 6 60 6z" fill="url(#${id}s)"/>
      <rect x="54" y="24" width="12" height="28" rx="6" fill="#0a0a0a" stroke="#444"/>
      <rect class="led" x="57" y="28" width="6" height="20" rx="3" fill="var(--c)" style="filter:drop-shadow(0 0 4px var(--c))"/>
      <rect x="56" y="58" width="8" height="7" rx="2" fill="#26262b"/><rect x="56" y="68" width="8" height="7" rx="2" fill="#26262b"/>
      <path class="led" d="M60 140l-11 18h22z" fill="var(--c)" style="filter:drop-shadow(0 0 6px var(--c))"/>
      ${hot}
    </svg>`;
  },
  keyboard() {
    const id = `k${artId++}`;
    let keys = '';
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 15; c++) {
        const w = r === 4 && c > 4 && c < 10 ? 0 : 15;
        if (!w) continue;
        keys += `<rect x="${14 + c * 18.2}" y="${16 + r * 18}" width="${w}" height="14" rx="2.5" fill="#1b1b1f" stroke="#000"/>`;
        keys += `<rect class="led" x="${15 + c * 18.2}" y="${28 + r * 18}" width="${w - 2}" height="1.6" rx=".8" fill="var(--c)"/>`;
      }
    }
    keys += `<rect x="${14 + 5 * 18.2}" y="${16 + 4 * 18}" width="${18.2 * 5 - 3}" height="14" rx="2.5" fill="#1b1b1f" stroke="#000"/>`;
    return `<svg viewBox="0 0 300 130" xmlns="http://www.w3.org/2000/svg">
      <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#34343a"/><stop offset="1" stop-color="#0d0d10"/></linearGradient></defs>
      <rect class="led" x="8" y="108" width="284" height="8" rx="4" fill="var(--c)" style="filter:blur(6px)"/>
      <rect x="4" y="6" width="292" height="106" rx="10" fill="url(#${id})" stroke="#000"/>
      ${keys}
    </svg>`;
  },
  headset() {
    const id = `h${artId++}`;
    return `<svg viewBox="0 0 200 210" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="${id}a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3c3c42"/><stop offset="1" stop-color="#101013"/></linearGradient>
        <radialGradient id="${id}c" cx=".4" cy=".35" r=".7"><stop offset="0" stop-color="#3a3a40"/><stop offset="1" stop-color="#0b0b0d"/></radialGradient>
      </defs>
      <path d="M34 120V96a66 66 0 0 1 132 0v24" fill="none" stroke="url(#${id}a)" stroke-width="15" stroke-linecap="round"/>
      <path d="M44 98a56 56 0 0 1 112 0" fill="none" stroke="#000" stroke-opacity=".5" stroke-width="2"/>
      <rect x="24" y="104" width="22" height="26" rx="6" fill="#1a1a1e"/><rect x="154" y="104" width="22" height="26" rx="6" fill="#1a1a1e"/>
      <ellipse cx="40" cy="150" rx="30" ry="42" fill="url(#${id}c)" stroke="#000"/>
      <ellipse cx="160" cy="150" rx="30" ry="42" fill="url(#${id}c)" stroke="#000"/>
      <ellipse class="led" cx="40" cy="150" rx="20" ry="30" fill="none" stroke="var(--c)" stroke-width="4" style="filter:drop-shadow(0 0 6px var(--c))"/>
      <ellipse class="led" cx="160" cy="150" rx="20" ry="30" fill="none" stroke="var(--c)" stroke-width="4" style="filter:drop-shadow(0 0 6px var(--c))"/>
      <ellipse cx="40" cy="150" rx="13" ry="21" fill="#0d0d10"/><ellipse cx="160" cy="150" rx="13" ry="21" fill="#0d0d10"/>
      <path d="M22 176c-8 14 4 26 26 26" fill="none" stroke="#222" stroke-width="4" stroke-linecap="round"/>
      <circle class="led" cx="50" cy="202" r="4" fill="var(--c)" style="filter:drop-shadow(0 0 4px var(--c))"/>
    </svg>`;
  },
  other() {
    return `<svg viewBox="0 0 120 120"><rect x="20" y="30" width="80" height="60" rx="12" fill="#1a1a1e" stroke="#000"/><circle class="led" cx="60" cy="60" r="10" fill="var(--c)"/></svg>`;
  },
};

function artFor(type, opts) {
  return (Art[type] || Art.other)(opts);
}

function typeIcon(type) {
  return I[type] || I.usb;
}

// Animated app logo, redrawn from the app icon so each part can move:
// earcup rings pulse, a light runs along the headband, the eyes blink and the ghost floats.
let logoId = 0;
function logoSvg(cls = '') {
  const p = `lg${logoId++}`;
  const cup = (cx, cushion, ring, flip) => `
    <g>
      <rect x="${flip ? cx - 8 : cx - 24}" y="214" width="32" height="18" rx="4" fill="#E0000F"/>
      <ellipse cx="${cushion}" cy="284" rx="22" ry="58" fill="#141417"/>
      <ellipse cx="${cx}" cy="284" rx="44" ry="66" fill="url(#${p}cup)" stroke="#050506" stroke-width="4"/>
      <ellipse class="lg-ring${flip ? ' lg-ring-r' : ''}" cx="${ring}" cy="284" rx="26" ry="46" fill="none" stroke="#FF3B30" stroke-width="6"/>
      <ellipse cx="${ring}" cy="284" rx="17" ry="36" fill="#0c0c0e"/>
      <ellipse cx="${cx - (flip ? -14 : 14)}" cy="248" rx="10" ry="14" fill="#fff" opacity=".08"/>
    </g>`;
  return `<svg class="logo ${cls}" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg" aria-label="Bloody Control">
    <defs>
      <radialGradient id="${p}tile" cx=".3" cy=".25" r=".95"><stop offset="0" stop-color="#FF3A2E"/><stop offset=".55" stop-color="#DD0010"/><stop offset="1" stop-color="#860008"/></radialGradient>
      <radialGradient id="${p}glow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#FF6A5C" stop-opacity=".9"/><stop offset="1" stop-color="#FF3B30" stop-opacity="0"/></radialGradient>
      <linearGradient id="${p}ghost" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#F2E2E2"/></linearGradient>
      <linearGradient id="${p}cup" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3A3A40"/><stop offset=".6" stop-color="#151518"/><stop offset="1" stop-color="#08080A"/></linearGradient>
      <linearGradient id="${p}band" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3C3C43"/><stop offset="1" stop-color="#121215"/></linearGradient>
    </defs>
    <rect x="16" y="16" width="480" height="480" rx="104" fill="url(#${p}tile)"/>
    <rect x="17.5" y="17.5" width="477" height="477" rx="102.5" fill="none" stroke="#fff" stroke-opacity=".16" stroke-width="3"/>
    <circle class="lg-glow" cx="256" cy="270" r="170" fill="url(#${p}glow)"/>
    <g class="lg-float">
      <path d="M256 432C236 402 160 330 147 290A112 112 0 1 1 365 290C352 330 276 402 256 432Z" fill="url(#${p}ghost)"/>
      <g class="lg-eyes" fill="#2A0606" stroke="#B5000A" stroke-opacity=".55" stroke-width="3">
        <path d="M204 232C219 241 235 250 247 257C243 273 232 283 218 283C204 283 196 271 197 256C198 246 200 238 204 232Z"/>
        <path d="M308 232C293 241 277 250 265 257C269 273 280 283 294 283C308 283 316 271 315 256C314 246 312 238 308 232Z"/>
      </g>
      <path d="M104 238A152 152 0 0 1 408 238" fill="none" stroke="#050506" stroke-width="36" stroke-linecap="round"/>
      <path d="M104 238A152 152 0 0 1 408 238" fill="none" stroke="url(#${p}band)" stroke-width="28" stroke-linecap="round"/>
      <path d="M126 222A134 134 0 0 1 386 222" fill="none" stroke="#FF3B30" stroke-opacity=".5" stroke-width="6" stroke-linecap="round"/>
      <path class="lg-band" d="M126 222A134 134 0 0 1 386 222" fill="none" stroke="#FFD2CC" stroke-width="7" stroke-linecap="round"/>
      ${cup(102, 128, 92, false)}
      ${cup(410, 384, 420, true)}
    </g>
  </svg>`;
}

// Launch animation; click to skip. Skipped entirely for people who turn animations off.
function playSplash() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const el = h('div', { class: 'splash', html: `${logoSvg('splash-logo')}<div class="splash-name">Bloody Control</div><div class="splash-sub">Mouse · Keyboard · Headset</div>` });
  const done = () => { el.classList.add('out'); setTimeout(() => el.remove(), 500); };
  el.addEventListener('click', done);
  document.body.append(el);
  setTimeout(done, 1900);
}
