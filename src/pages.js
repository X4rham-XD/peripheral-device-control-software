// Page renderers. Each returns a DOM element. `ctx` = { device, cfg, save, refresh, go }.

const NOT_WRITTEN_NOTE = {
  mouse: 'DPI stages and acceleration work through Windows. Lighting works through OpenRGB on supported models. Polling rate, lift-off and buttons are saved here; sending them into the mouse needs its maker\'s protocol.',
  keyboard: 'Lighting works through OpenRGB on supported models. Key assignments are saved here; sending them into the keyboard needs its maker\'s protocol.',
  headset: 'The EQ preview plays inside this app. Lighting works through OpenRGB on supported models. Sending EQ and surround into the headset needs its maker\'s protocol.',
  other: 'Saved in Bloody Control.',
};

function head(title, sub, right) {
  return h('div', { class: 'page-head' + (right ? ' row' : '') },
    h('div', null, h('h1', null, title), sub && h('p', null, sub)),
    right || null);
}

function tabs(list, cur, onPick) {
  return h('div', { class: 'tabs' }, list.map((t) =>
    h('button', { class: 'tab' + (t.id === cur ? ' active' : ''), onclick: () => onPick(t.id) }, t.label)));
}

function footNote(type) {
  return h('p', { class: 'faint', style: { fontSize: '11.5px', margin: '16px 2px 0' } }, NOT_WRITTEN_NOTE[type] || NOT_WRITTEN_NOTE.other);
}

function brandTag(d) {
  return d.brandName ? h('span', { class: `brand-tag ${d.brand}` }, d.brandName) : h('span', { class: 'brand-tag' }, d.type === 'other' ? 'Device' : d.type);
}

function assignSelect(value, defaults, onChange) {
  const sel = h('select', { onchange: () => onChange(sel.value) });
  const g1 = h('optgroup', { label: 'Functions' }, defaults.map((f) => h('option', { value: f, selected: f === value }, f)));
  const macros = Store.state.macros;
  const g2 = h('optgroup', { label: 'Macros' }, macros.length
    ? macros.map((m) => h('option', { value: `macro:${m.id}`, selected: value === `macro:${m.id}` }, `Macro: ${m.name}`))
    : h('option', { disabled: true }, 'No macros yet'));
  sel.append(g1, g2);
  return sel;
}

function labelOf(value) {
  if (value && value.startsWith('macro:')) {
    const m = Store.state.macros.find((x) => `macro:${x.id}` === value);
    return m ? `Macro: ${m.name}` : 'Missing macro';
  }
  return value;
}

/* ================= Overview ================= */
const Pages = {};

Pages.overview = (ctx) => {
  const { ours, possible, scan } = App.devices();
  const el = h('div', null, head('Your gear', scanLine(scan)));

  if (!ours.length) {
    el.append(h('div', { class: 'card empty' },
      h('h3', null, scan.supported ? 'No mouse, keyboard or headset found yet' : 'Device detection runs in the Windows app'),
      h('p', null, scan.supported
        ? 'Plug one in and it shows up here within a few seconds. Gear on a 3.5 mm jack can be added by hand.'
        : 'Open Bloody Control on Windows to detect your devices, or add one by hand.'),
      h('div', { class: 'row', style: { justifyContent: 'center', marginTop: '14px' } },
        h('button', { class: 'btn primary', onclick: () => ctx.go({ page: 'devices' }) }, 'Add a device manually'))));
  } else {
    el.append(h('div', { class: 'grid g3' }, ours.map((d) => {
      const c = Store.config(d);
      const card = h('button', { class: 'card dev-card', onclick: () => ctx.go({ page: 'device', key: d.key }) },
        h('div', { class: 'row between' }, brandTag(d), h('span', { class: 'status' + (d.online ? '' : ' off') }, d.online ? (d.bus === 'bluetooth' ? 'Bluetooth' : 'USB') : 'Not connected')),
        h('div', { class: 'dev-art', html: artFor(d.type), style: { '--c': c.light.effect === 'Off' ? '#2a0b0b' : c.light.color } }),
        h('div', null,
          h('div', { style: { fontWeight: 600, fontSize: '14px' } }, d.name),
          h('div', { class: 'muted', style: { fontSize: '12px' } }, summary(d, c))));
      return card;
    })));
  }

  if (possible.length) {
    el.append(h('div', { class: 'card', style: { marginTop: '14px' } },
      h('div', { class: 'card-head' }, h('h2', null, 'Which brand is this?'), h('span', { class: 'note' }, 'Guessed from the chip inside, not from the name')),
      h('div', { class: 'list' }, possible.map((d) => h('div', { class: 'list-row' },
        svg(typeIcon(d.type)),
        h('div', null, h('div', { class: 'nm' }, d.name), h('div', { class: 'meta' }, `Might be ${BRAND_NAMES[d.guess]} · ${d.hint || ''} · ${d.vid}:${d.pid}`)),
        h('div', { class: 'row' },
          h('button', { class: 'btn small', onclick: () => { App.override(d.key, { brand: null }); toast('Brand cleared'); } }, `Not ${BRAND_NAMES[d.guess]}`),
          h('button', { class: 'btn small primary', onclick: () => { App.override(d.key, { brand: d.guess }); toast(`${d.name}: ${BRAND_NAMES[d.guess]}`); } }, `Yes, it's ${BRAND_NAMES[d.guess]}`)))))));
  }
  return el;
};

function scanLine(scan) {
  if (!scan.supported) return 'Detection needs the Windows app';
  if (scan.error) return scan.error;
  if (!scan.at) return 'Scanning for devices…';
  return `Watching USB and Bluetooth · last scan ${new Date(scan.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
}

function summary(d, c) {
  if (d.type === 'mouse') {
    const s = c.dpi.stages[c.dpi.active];
    return `${s.v} DPI · ${c.poll} Hz`;
  }
  if (d.type === 'keyboard') {
    const n = Object.keys(c.remap).length;
    return n ? `${n} key${n > 1 ? 's' : ''} reassigned` : 'Default layout';
  }
  if (d.type === 'headset') return `${c.preset} EQ · ${c.surround === 'Off' ? 'Stereo' : c.surround}`;
  return 'Lighting only';
}

/* ================= Device router ================= */
Pages.device = (ctx) => {
  const d = ctx.device;
  const list = {
    mouse: [{ id: 'performance', label: 'Performance' }, { id: 'buttons', label: 'Buttons' }, { id: 'lighting', label: 'Lighting' }],
    keyboard: [{ id: 'keys', label: 'Key Assign' }, { id: 'lighting', label: 'Lighting' }],
    headset: [{ id: 'equalizer', label: 'Equalizer' }, { id: 'audio', label: 'Audio & Surround' }, { id: 'lighting', label: 'Lighting' }],
    other: [{ id: 'lighting', label: 'Lighting' }],
  }[d.type].filter((t) => t.id !== 'lighting' || d.lights.has);
  if (!list.length) list.push({ id: 'about', label: 'About' });
  const tab = list.some((t) => t.id === ctx.tab) ? ctx.tab : list[0].id;
  const body = (DeviceTabs[tab])(ctx);
  // Name and type can be corrected here when Windows only gives a generic one.
  const typeSel = h('select', { title: 'What this device is', onchange: () => {
    App.override(d.key, { type: typeSel.value });
    toast(`${d.name} is now shown as a ${typeSel.value}`);
  } }, [['mouse', 'Mouse'], ['keyboard', 'Keyboard'], ['headset', 'Headset'], ['other', 'Other']].map(([v, l]) => h('option', { value: v, selected: v === d.type }, l)));
  const rename = h('button', { class: 'btn small', onclick: async () => {
    const n = await App.ask('Device name', d.name);
    if (n && n !== d.name) { App.override(d.key, { name: n }); toast('Renamed'); }
  } }, 'Rename');
  // Lights: found automatically, or set by hand when the guess is wrong.
  const o = Store.state.overrides[d.key] || {};
  const lightSel = h('select', { title: 'Does this device have RGB lights?', onchange: () => {
    const v = lightSel.value;
    App.override(d.key, { lights: v === 'yes' ? true : v === 'no' ? false : undefined });
    toast(v === 'auto' ? 'Lights: detected automatically' : v === 'yes' ? 'Lighting tab turned on' : 'Lighting tab turned off');
  } }, [['auto', `Auto (${d.lights.known ? 'has lights' : 'none found'})`], ['yes', 'Has lights'], ['no', 'No lights']]
    .map(([v, l]) => h('option', { value: v, selected: v === (o.lights === true ? 'yes' : o.lights === false ? 'no' : 'auto') }, l)));
  // The brand's own app, for lights OpenRGB can't change.
  const vendor = d.lights.live ? null : App.vendorAppsFor(d).fit[0];
  const info = [
    d.model && d.model === d.name && d.modelSource ? `Model from ${d.modelSource}` : d.model && d.model !== d.name ? `Model: ${d.model}` : null,
    d.originalName && d.originalName !== d.name ? `Windows name: ${d.originalName}` : null,
    d.models && d.models.length > 1 ? `Same USB ID as: ${d.models.slice(1, 4).join(', ')}` : null,
  ].filter(Boolean);
  return h('div', null,
    h('div', { class: 'row between wrap', style: { marginBottom: '16px', gap: '10px' } },
      h('div', { style: { marginBottom: '-16px' } }, tabs(list, tab, (t) => ctx.go({ page: 'device', key: d.key, tab: t }))),
      h('div', { class: 'row wrap', style: { gap: '8px' } },
        info.length ? h('span', { class: 'faint', style: { fontSize: '11.5px', maxWidth: '360px', textAlign: 'right' } }, info.join(' · ')) : null,
        d.manual ? null : rename,
        vendor ? h('button', { class: 'btn small', title: `Opens ${vendor.name}, installed on this PC`, onclick: () => openVendor(vendor) }, `Open ${vendor.name}`) : null,
        h('span', { class: 'row' }, h('span', { class: 'muted' }, 'Lights'), lightSel),
        d.manual ? null : h('span', { class: 'row' }, h('span', { class: 'muted' }, 'Type'), typeSel))),
    body, footNote(d.type));
};

const DeviceTabs = {};

DeviceTabs.about = (ctx) => {
  const d = ctx.device;
  return h('div', null, head(d.name, 'Nothing to set up on this device yet'),
    h('div', { class: 'card' }, h('div', { class: 'note' }, 'If it has RGB lights, set Lights to "Has lights" above.')));
};

/* ---------- Mouse: performance ---------- */
// Applies the active DPI stage through the Windows pointer speed. Debounced: each call
// starts PowerShell, so only the last change of a quick slider drag is sent.
const MouseSpeed = {
  state: null,      // { speed, accel } as Windows reports it
  _t: null,
  async read() {
    if (!window.host || !window.host.mouseGet) return null;
    const r = await window.host.mouseGet();
    if (r && !r.error) this.state = r;
    return this.state;
  },
  apply(cfg, opts = {}) {
    if (!window.host || !window.host.mouseSet || !cfg.windowsSpeed) return;
    clearTimeout(this._t);
    this._t = setTimeout(async () => {
      const st = cfg.dpi.stages[cfg.dpi.active];
      const m = speedForDpi(st.v, cfg.baseDpi);
      const r = await window.host.mouseSet({ speed: m.speed });
      if (!r || r.error) { toast(`Could not change pointer speed: ${(r && r.error) || 'no answer'}`); return; }
      this.state = r;
      if (!opts.quiet) toast(`${st.v} DPI · Windows pointer speed ${r.speed}/20`);
      if (opts.after) opts.after(r);
    }, opts.now ? 0 : 350);
  },
};

DeviceTabs.performance = (ctx) => {
  const c = ctx.cfg;
  const host = !!(window.host && window.host.mouseSet);
  const big = h('div', { class: 'dpi-big tnum' });
  const sub = h('div', { class: 'muted', style: { fontSize: '12px', lineHeight: 1.5, whiteSpace: 'nowrap' } });
  const winNow = h('b', { class: 'tnum' }, '…');
  const paintBig = () => {
    const st = c.dpi.stages[c.dpi.active];
    const m = speedForDpi(st.v, c.baseDpi);
    big.replaceChildren(String(st.v), h('small', null, 'DPI'));
    sub.replaceChildren(
      `Stage ${c.dpi.active + 1} · ${c.dpi.stages.filter((x) => x.on).length} stages on`, h('br'),
      c.windowsSpeed ? `Windows speed ${m.speed}/20 (×${m.factor.toFixed(2).replace(/0$/, '')})${m.effective !== st.v ? ` ≈ ${m.effective} DPI` : ''}` : 'Not applied to Windows');
  };
  const paintWin = () => { winNow.textContent = MouseSpeed.state ? `${MouseSpeed.state.speed} / 20` : host ? '…' : 'Windows app only'; };
  const changed = (applyNow) => { paintBig(); ctx.save(); ctx.refresh(); if (applyNow) MouseSpeed.apply(c, { after: paintWin }); };

  const stageList = h('div', { class: 'stack', style: { gap: '4px' } });
  const renderStages = () => {
    stageList.replaceChildren(...c.dpi.stages.map((s, i) => {
      const isCur = i === c.dpi.active;
      const num = h('input', { class: 'num tnum ms', type: 'number', min: 100, max: 26000, step: 50, value: s.v, title: 'Type an exact DPI' });
      const slider = range({ min: 100, max: 16000, step: 50, value: Math.min(s.v, 16000), onInput: (v) => {
        s.v = v; num.value = v; changed(i === c.dpi.active);
      } });
      num.addEventListener('change', () => {
        const v = Math.max(100, Math.min(26000, Math.round((Number(num.value) || s.v) / 50) * 50));
        s.v = v; num.value = v;
        slider.value = Math.min(v, 16000);
        slider.style.setProperty('--p', `${((Math.min(v, 16000) - 100) / 15900) * 100}%`);
        changed(i === c.dpi.active);
      });
      return h('div', { class: 'stage' + (isCur ? ' current' : '') + (s.on ? '' : ' disabled') },
        h('button', { class: 'radio' + (isCur ? ' on' : ''), title: 'Use this stage', onclick: () => {
          if (!s.on) return toast('Turn this stage on first');
          c.dpi.active = i; renderStages(); changed(true);
        } }),
        h('div', { class: 'color-dot', style: { background: s.c }, title: 'Stage colour' },
          h('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(s.c) ? s.c : '#ff3b30', oninput: (e) => { s.c = e.target.value; e.target.parentElement.style.background = s.c; ctx.save(); } })),
        slider,
        num,
        toggle(s.on, (v) => {
          if (!v && c.dpi.stages.filter((x) => x.on).length === 1) { toast('Keep at least one stage on'); renderStages(); return; }
          s.on = v;
          const moved = !v && i === c.dpi.active;
          if (moved) c.dpi.active = c.dpi.stages.findIndex((x) => x.on);
          renderStages(); changed(moved);
        }));
    }));
  };
  renderStages();

  const baseIn = h('input', { class: 'input tnum', type: 'number', min: 100, max: 26000, step: 50, value: c.baseDpi, style: { width: '96px', textAlign: 'right' } });
  baseIn.addEventListener('change', () => {
    c.baseDpi = Math.max(100, Math.min(26000, Number(baseIn.value) || 1600)); baseIn.value = c.baseDpi;
    changed(true);
  });
  const accelT = toggle(c.accel, async (v) => {
    c.accel = v; ctx.save();
    if (!host) return;
    const r = await window.host.mouseSet({ accel: v });
    if (!r || r.error) toast(`Could not change acceleration: ${(r && r.error) || 'no answer'}`);
    else { MouseSpeed.state = r; toast(`Enhance pointer precision ${r.accel ? 'on' : 'off'}`); }
  });
  if (host) {
    MouseSpeed.read().then((st) => {
      paintWin();
      if (st) { c.accel = st.accel; accelT.classList.toggle('on', st.accel); ctx.save(); }
    });
  }
  paintBig(); paintWin();

  return h('div', null,
    head('Performance', 'DPI stages, polling rate and sensor behaviour'),
    h('div', { class: 'grid', style: { gridTemplateColumns: 'minmax(0, 1.5fr) minmax(0, 1fr)' } },
      h('div', { class: 'card' },
        h('div', { class: 'card-head' }, h('div', { class: 'dpi-hero' }, big, sub)),
        stageList,
        h('div', { class: 'note', style: { marginTop: '10px' } }, 'Pick a stage to switch to it. Drag the slider or type a number to set its DPI.')),
      h('div', { class: 'stack' },
        h('div', { class: 'card stack' },
          h('div', { class: 'card-head', style: { marginBottom: 0 } }, h('h2', null, 'Sensitivity'), h('span', { class: 'note' }, 'Now in Windows: ', winNow)),
          setting('Apply DPI to Windows', 'Changes the Windows pointer speed to match the stage', toggle(c.windowsSpeed, (v) => { c.windowsSpeed = v; changed(v); })),
          setting('Your mouse\'s own DPI', 'What the mouse is set to now (see its box or the DPI light)', baseIn),
          setting('Enhance pointer precision', 'Windows mouse acceleration', accelT),
          h('div', { class: 'row' },
            h('button', { class: 'btn small', disabled: !host, onclick: async () => {
              const r = await window.host.mouseSet({ speed: 10 });
              if (r && !r.error) { MouseSpeed.state = r; paintWin(); toast('Windows pointer speed back to default (10)'); }
            } }, 'Restore Windows default'))),
        h('div', { class: 'card stack' },
          h('div', { class: 'card-head', style: { marginBottom: 0 } }, h('h2', null, 'Polling rate'), h('span', { class: 'note' }, 'Saved for the mouse')),
          chips([125, 250, 500, 1000].map((v) => ({ label: `${v} Hz`, value: v })), c.poll, (v) => { c.poll = v; ctx.save(); ctx.refresh(); })),
        h('div', { class: 'card stack' },
          h('div', { class: 'card-head', style: { marginBottom: 0 } }, h('h2', null, 'Lift-off distance'), h('span', { class: 'note' }, 'Saved for the mouse')),
          chips(['1 mm', '2 mm', '3 mm'], c.liftoff, (v) => { c.liftoff = v; ctx.save(); }),
          setting('Angle snapping', 'Straightens slightly shaky lines', toggle(c.angleSnap, (v) => { c.angleSnap = v; ctx.save(); }))))));
};

/* ---------- Mouse: buttons ---------- */
DeviceTabs.buttons = (ctx) => {
  const c = ctx.cfg;
  let sel = ctx.sub || 'left';
  const POS = { left: [33, 44], right: [87, 44], middle: [60, 14], back: [4, 108], forward: [4, 136], dpiUp: [76, 62], dpiDown: [76, 78] };
  const art = h('div');
  const rows = h('div', { class: 'stack', style: { gap: '2px' } });
  const render = () => {
    const hot = MOUSE_BUTTONS.map((b) => {
      const [x, y] = POS[b.id];
      return `<g class="hot${b.id === sel ? ' sel' : ''}" data-id="${b.id}"><circle cx="${x}" cy="${y}" r="9"/><text x="${x}" y="${y}">${b.n}</text></g>`;
    }).join('');
    art.innerHTML = artFor('mouse', { hotspots: hot });
    art.firstChild.style.height = '330px';
    art.firstChild.style.setProperty('--c', c.light.color);
    art.querySelectorAll('.hot').forEach((g) => g.addEventListener('click', () => { sel = g.dataset.id; render(); }));
    rows.replaceChildren(...MOUSE_BUTTONS.map((b) => {
      const v = c.buttons[b.id] || b.def;
      return h('div', { class: 'btn-row' + (b.id === sel ? ' sel' : ''), onclick: () => { if (sel !== b.id) { sel = b.id; render(); } } },
        h('span', { class: 'badge' }, b.n),
        h('div', null, h('div', { style: { fontWeight: 550 } }, b.label), v !== b.def && h('div', { class: 'faint', style: { fontSize: '11px' } }, `Default: ${b.def}`)),
        assignSelect(v, MOUSE_FUNCTIONS, (nv) => {
          if (nv === b.def) delete c.buttons[b.id]; else c.buttons[b.id] = nv;
          ctx.save(); toast(`${b.label} → ${labelOf(nv)}`); render();
        }));
    }));
  };
  render();
  return h('div', null,
    head('Buttons', 'Pick a button on the mouse, then choose what it does', h('button', { class: 'btn', onclick: () => { c.buttons = {}; ctx.save(); render(); toast('Buttons reset to default'); } }, 'Reset buttons')),
    h('div', { class: 'card mouse-map' }, art, rows));
};

/* ---------- Keyboard: key assign ---------- */
const KB_LAYOUT = [
  [['Escape', 'Esc'], 1, ['F1'], ['F2'], ['F3'], ['F4'], .5, ['F5'], ['F6'], ['F7'], ['F8'], .5, ['F9'], ['F10'], ['F11'], ['F12'], .25, ['PrintScreen', 'PrtSc'], ['ScrollLock', 'ScrLk'], ['Pause']],
  'gap',
  [['Backquote', '`'], ['Digit1', '1'], ['Digit2', '2'], ['Digit3', '3'], ['Digit4', '4'], ['Digit5', '5'], ['Digit6', '6'], ['Digit7', '7'], ['Digit8', '8'], ['Digit9', '9'], ['Digit0', '0'], ['Minus', '-'], ['Equal', '='], ['Backspace', 'Backspace', 2], .25, ['Insert', 'Ins'], ['Home'], ['PageUp', 'PgUp']],
  [['Tab', 'Tab', 1.5], ['KeyQ', 'Q'], ['KeyW', 'W'], ['KeyE', 'E'], ['KeyR', 'R'], ['KeyT', 'T'], ['KeyY', 'Y'], ['KeyU', 'U'], ['KeyI', 'I'], ['KeyO', 'O'], ['KeyP', 'P'], ['BracketLeft', '['], ['BracketRight', ']'], ['Backslash', '\\', 1.5], .25, ['Delete', 'Del'], ['End'], ['PageDown', 'PgDn']],
  [['CapsLock', 'Caps', 1.75], ['KeyA', 'A'], ['KeyS', 'S'], ['KeyD', 'D'], ['KeyF', 'F'], ['KeyG', 'G'], ['KeyH', 'H'], ['KeyJ', 'J'], ['KeyK', 'K'], ['KeyL', 'L'], ['Semicolon', ';'], ['Quote', "'"], ['Enter', 'Enter', 2.25]],
  [['ShiftLeft', 'Shift', 2.25], ['KeyZ', 'Z'], ['KeyX', 'X'], ['KeyC', 'C'], ['KeyV', 'V'], ['KeyB', 'B'], ['KeyN', 'N'], ['KeyM', 'M'], ['Comma', ','], ['Period', '.'], ['Slash', '/'], ['ShiftRight', 'Shift', 2.75], 1.25, ['ArrowUp', '↑']],
  [['ControlLeft', 'Ctrl', 1.25], ['MetaLeft', 'Win', 1.25], ['AltLeft', 'Alt', 1.25], ['Space', '', 6.25], ['AltRight', 'Alt', 1.25], ['Fn', 'Fn', 1.25], ['ContextMenu', 'Menu', 1.25], ['ControlRight', 'Ctrl', 1.25], .25, ['ArrowLeft', '←'], ['ArrowDown', '↓'], ['ArrowRight', '→']],
];
const KEY_LABEL = {};
KB_LAYOUT.forEach((r) => Array.isArray(r) && r.forEach((k) => { if (Array.isArray(k)) KEY_LABEL[k[0]] = k[1] ?? k[0]; }));

// Draws the keyboard grid. onKey(code, el, event) fires on pointerdown and pointerenter.
function buildKeyboard(onKey) {
  const U = 32, G = 5;
  const keyEls = {};
  const el = h('div', { class: 'kb', style: { touchAction: 'none' } });
  KB_LAYOUT.forEach((row) => {
    if (row === 'gap') return el.append(h('div', { class: 'kb-gap' }));
    const r = h('div', { class: 'kb-row' });
    row.forEach((k) => {
      if (typeof k === 'number') return r.append(h('div', { class: 'key-spacer', style: { width: `${k * U + (k - 1) * G + G}px`, marginLeft: `-${G}px` } }));
      const [code, label = code, w = 1] = k;
      const key = h('button', { class: 'key', style: { width: `${w * U + (w - 1) * G}px` }, title: code }, label);
      key.addEventListener('pointerdown', (e) => { e.preventDefault(); key.releasePointerCapture && key.releasePointerCapture(e.pointerId); onKey(code, key, e); });
      key.addEventListener('pointerenter', (e) => onKey(code, key, e));
      keyEls[code] = key;
      r.append(key);
    });
    el.append(r);
  });
  return { el, keyEls };
}

DeviceTabs.keys = (ctx) => {
  const c = ctx.cfg;
  const U = 32, G = 5;
  let sel = null;
  const keyEls = {};
  const kb = h('div', { class: 'kb' });
  KB_LAYOUT.forEach((row) => {
    if (row === 'gap') return kb.append(h('div', { class: 'kb-gap' }));
    const r = h('div', { class: 'kb-row' });
    row.forEach((k) => {
      if (typeof k === 'number') return r.append(h('div', { class: 'key-spacer', style: { width: `${k * U + (k - 1) * G + G}px`, marginLeft: `-${G}px` } }));
      const [code, label = code, w = 1] = k;
      const el = h('button', { class: 'key', style: { width: `${w * U + (w - 1) * G}px` }, title: code, onclick: () => pick(code) }, label);
      keyEls[code] = el;
      r.append(el);
    });
    kb.append(r);
  });

  const inspector = h('div', { class: 'card stack' });
  const paintKeys = () => {
    for (const [code, el] of Object.entries(keyEls)) {
      el.classList.toggle('mapped', !!c.remap[code]);
      el.classList.toggle('sel', code === sel);
    }
  };
  const pick = (code) => {
    sel = code;
    paintKeys();
    const label = KEY_LABEL[code] || code;
    const v = c.remap[code] || 'Default';
    inspector.replaceChildren(
      h('div', { class: 'card-head', style: { marginBottom: 0 } }, h('h2', null, `Key: ${label || 'Space'}`), h('span', { class: 'mono faint' }, code)),
      assignSelect(v, ['Default', ...KEY_FUNCTIONS], (nv) => {
        if (nv === 'Default') delete c.remap[code]; else c.remap[code] = nv;
        ctx.save(); paintKeys(); toast(`${label || 'Space'} → ${labelOf(nv)}`);
      }),
      h('div', { class: 'note' }, 'Tip: press any key on your keyboard to find it here.'));
  };
  inspector.append(h('h2', null, 'Pick a key'), h('div', { class: 'note' }, 'Click a key, or press it on your keyboard, then choose what it should do. Keys with a red outline are reassigned.'));

  // Live key test: pressing a real key lights it up and selects it.
  const onDown = (e) => {
    if (!document.body.contains(kb)) return window.removeEventListener('keydown', onDown);
    if (e.target.matches('input, select, textarea')) return;
    const el = keyEls[e.code];
    if (!el) return;
    e.preventDefault();
    el.classList.add('down');
    setTimeout(() => el.classList.remove('down'), 160);
    pick(e.code);
  };
  window.addEventListener('keydown', onDown);
  paintKeys();

  return h('div', null,
    head('Key Assign', 'Remap keys, or put a macro on any key', h('button', { class: 'btn', onclick: () => { c.remap = {}; ctx.save(); paintKeys(); toast('Layout reset'); } }, 'Reset layout')),
    h('div', { class: 'stack' },
      h('div', { style: { overflowX: 'auto' } }, kb),
      h('div', { class: 'grid g2' },
        inspector,
        h('div', { class: 'card stack' },
          setting('Windows key lock', 'Stops the Win key opening Start while gaming', toggle(c.winLock, (v) => { c.winLock = v; ctx.save(); })),
          setting('N-key rollover', 'Every key registers, however many are held', toggle(c.nkro, (v) => { c.nkro = v; ctx.save(); }))))));
};

/* ---------- Headset: equalizer ---------- */
DeviceTabs.equalizer = (ctx) => {
  const c = ctx.cfg;
  const MAXDB = 12;
  const eq = h('div', { class: 'eq' });
  const grid = h('div', { class: 'eq-grid' });
  [12, 8, 4, 0, -4, -8, -12].forEach((db) => {
    const top = `${((MAXDB - db) / (MAXDB * 2)) * 100}%`;
    grid.append(h('div', { class: 'gl' + (db === 0 ? ' zero' : ''), style: { top } }), h('div', { class: 'lab', style: { top } }, `${db > 0 ? '+' : ''}${db}dB`));
  });
  const curveWrap = h('div', { class: 'eq-curve' });
  const bands = h('div', { class: 'eq-bands' });
  eq.append(grid, curveWrap, bands);

  const presetBox = h('div');
  const renderPresets = () => presetBox.replaceChildren(chips([...Object.keys(EQ_PRESETS), 'Custom'], c.preset, (p) => {
    if (p === 'Custom') { c.preset = 'Custom'; ctx.save(); return; }
    c.eq = EQ_PRESETS[p].slice(); c.preset = p; ctx.save(); paint(); Preview.update(c); ctx.refresh();
  }));

  const knobs = [];
  EQ_BANDS.forEach((f, i) => {
    const kn = h('div', { class: 'kn' });
    const bub = h('div', { class: 'bub tnum' });
    const tr = h('div', { class: 'tr' });
    const band = h('div', { class: 'band' }, tr, bub, kn, h('div', { class: 'f' }, f >= 1000 ? `${f / 1000}kHz` : `${f}Hz`));
    const setFromY = (y) => {
      const r = tr.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, (y - r.top) / r.height));
      const v = Math.round((MAXDB - p * MAXDB * 2) * 2) / 2;
      if (v !== c.eq[i]) {
        c.eq[i] = v;
        if (c.preset !== 'Custom') { c.preset = 'Custom'; renderPresets(); ctx.refresh(); }
        paint(); Preview.update(c); ctx.save();
      }
    };
    tr.addEventListener('pointerdown', (e) => {
      tr.setPointerCapture(e.pointerId); setFromY(e.clientY);
      const mv = (ev) => setFromY(ev.clientY);
      const up = () => { tr.removeEventListener('pointermove', mv); tr.removeEventListener('pointerup', up); };
      tr.addEventListener('pointermove', mv); tr.addEventListener('pointerup', up);
    });
    knobs.push({ kn, bub, band });
    bands.append(band);
  });

  function paint() {
    const H = eq.clientHeight || 300;
    const inner = H - 60;
    const pts = [];
    knobs.forEach(({ kn, bub, band }, i) => {
      const y = 30 + ((MAXDB - c.eq[i]) / (MAXDB * 2)) * inner;
      kn.style.top = `${y}px`;
      bub.style.top = `${y}px`;
      bub.textContent = `${c.eq[i] > 0 ? '+' : ''}${c.eq[i]}dB`;
      pts.push([band.offsetLeft + band.offsetWidth / 2, y - 30]);
    });
    const W = curveWrap.clientWidth || 600;
    if (!pts.length || !pts[0][0]) { requestAnimationFrame(paint); return; }
    // Smooth curve through the knobs (Catmull-Rom -> cubic Bezier), flat tails to the edges.
    const all = [[0, pts[0][1]], ...pts, [W, pts[pts.length - 1][1]]];
    let d = `M${all[0][0]},${all[0][1]}`;
    for (let i = 0; i < all.length - 1; i++) {
      const p0 = all[i - 1] || all[i], p1 = all[i], p2 = all[i + 1], p3 = all[i + 2] || p2;
      d += ` C${p1[0] + (p2[0] - p0[0]) / 6},${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6},${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`;
    }
    const zero = inner / 2;
    curveWrap.innerHTML = `<svg width="100%" height="100%" viewBox="0 0 ${W} ${inner}" preserveAspectRatio="none" style="overflow:visible">
      <defs><linearGradient id="eqfill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FF3B30" stop-opacity=".38"/><stop offset="1" stop-color="#FF3B30" stop-opacity="0"/></linearGradient></defs>
      <path d="${d} L${W},${inner} L0,${inner}Z" fill="url(#eqfill)"/>
      <path d="${d}" fill="none" stroke="#FF453A" stroke-width="3" style="filter:drop-shadow(0 0 6px rgba(255,59,48,.9))"/>
      <line x1="0" x2="${W}" y1="${zero}" y2="${zero}" stroke="transparent"/></svg>`;
  }
  renderPresets();
  requestAnimationFrame(paint);
  const ro = new ResizeObserver(() => paint());
  ro.observe(eq);

  const playBtn = h('button', { class: 'btn' + (Preview.playing ? ' primary' : ''), onclick: async () => {
    await Preview.toggle(c);
    playBtn.className = 'btn' + (Preview.playing ? ' primary' : '');
    playBtn.lastChild.textContent = Preview.playing ? 'Stop preview' : 'Preview sound';
  } }, svg(Preview.playing ? I.stop : I.play), Preview.playing ? 'Stop preview' : 'Preview sound');

  return h('div', null,
    head('Equalizer', 'Drag the points to shape the sound, or start from a preset', playBtn),
    h('div', { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', null, 'Acoustic Equalizer'), h('span', { class: 'note' }, 'Preview plays a test loop through this EQ so you can hear it')),
      eq,
      h('div', { style: { marginTop: '14px' } }, presetBox)),
    h('div', { class: 'grid g2', style: { marginTop: '14px' } },
      h('div', { class: 'card stack' },
        h('h2', null, 'Bass'),
        rangeRow({ label: 'Bass boost', value: c.bass, fmt: (v) => `${v}%`, onInput: (v) => { c.bass = v; Preview.update(c); ctx.save(); } }),
        rangeRow({ label: 'Treble', min: -6, max: 6, value: c.treble, fmt: (v) => `${v > 0 ? '+' : ''}${v} dB`, onInput: (v) => { c.treble = v; Preview.update(c); ctx.save(); } })),
      h('div', { class: 'card stack' },
        h('h2', null, 'Voice'),
        setting('Voice clarity', 'Lifts dialogue and teammates over the mix', toggle(c.clarity, (v) => { c.clarity = v; Preview.update(c); ctx.save(); })))));
};

/* ---------- Headset: audio & surround ---------- */
DeviceTabs.audio = (ctx) => {
  const c = ctx.cfg;
  const SPK = { C: [120, 30], L: [52, 62], R: [188, 62], SL: [36, 160], SR: [204, 160], SUB: [120, 214] };
  const NAMES = { C: 'C', L: 'L', R: 'R', SL: 'L-Surround', SR: 'R-Surround', SUB: 'Sub' };
  const radar = h('div', { class: 'radar' });
  const chip = h('div', { class: 'chips', style: { justifyContent: 'center', margin: '8px 0 14px' } });
  const renderRadar = () => {
    const on = c.surround !== 'Off';
    radar.style.opacity = on ? 1 : .45;
    radar.innerHTML = `<svg viewBox="0 0 240 240">
      ${[100, 72, 44].map((r) => `<circle cx="120" cy="120" r="${r}" fill="none" stroke="rgba(255,255,255,.13)"/>`).join('')}
      <circle cx="120" cy="120" r="100" fill="none" stroke="#FF3B30" stroke-opacity="${on ? 0.55 : 0.15}" stroke-width="2" stroke-dasharray="${(c.room / 100) * 628} 628" transform="rotate(-90 120 120)"/>
      <g transform="translate(96 96) scale(2)" fill="none" stroke="rgba(255,240,238,.85)" stroke-width="1.4" stroke-linecap="round">${I.head}</g>
      ${Object.entries(SPK).map(([k, [x, y]]) => `<g class="spk${c.speakers[k] ? '' : ' off'}" data-k="${k}"><circle class="dot" cx="${x}" cy="${y}" r="6"/><text x="${x + (x < 120 ? -10 : x > 120 ? 10 : 0)}" y="${y + (y > 200 ? 0 : y < 40 ? -12 : -11)}" text-anchor="${x < 110 ? 'end' : x > 130 ? 'start' : 'middle'}">${NAMES[k]}</text></g>`).join('')}
    </svg>`;
    radar.querySelectorAll('.spk').forEach((g) => g.addEventListener('click', () => {
      const k = g.dataset.k; c.speakers[k] = !c.speakers[k]; ctx.save(); renderRadar();
      toast(`${NAMES[k]} channel ${c.speakers[k] ? 'on' : 'off'}`);
    }));
    chip.replaceChildren(h('span', { class: 'chip', style: { cursor: 'default' } }, 'Surround: ', h('b', { style: { color: '#FF8A82', marginLeft: '4px' } }, c.surround === 'Off' ? 'Off (stereo)' : c.surround)));
  };
  const tiles = h('div', { class: 'mode-tiles' });
  const renderTiles = () => tiles.replaceChildren(...[['Off', I.off], ['Fixed', I.target], ['Virtual 7.1', I.headset]].map(([m, ic]) =>
    h('button', { class: 'tile' + (c.surround === m ? ' active' : ''), onclick: () => { c.surround = m; ctx.save(); renderTiles(); renderRadar(); ctx.refresh(); } }, svg(ic), m)));
  renderRadar(); renderTiles();

  return h('div', null,
    head('Audio & Surround', 'Virtual surround, microphone and monitoring'),
    h('div', { class: 'grid g2' },
      h('div', { class: 'card' },
        h('div', { class: 'card-head' }, h('h2', null, 'Spatial Audio'), h('span', { class: 'note' }, 'Click a speaker to mute it')),
        radar, chip, tiles,
        h('div', { class: 'stack', style: { marginTop: '16px' } },
          rangeRow({ label: 'Room size', value: c.room, fmt: (v) => (v < 34 ? 'Small room' : v < 67 ? 'Studio' : 'Concert hall'), ticks: ['Small room', 'Studio', 'Concert hall'], onInput: (v) => { c.room = v; ctx.save(); renderRadar(); } }),
          rangeRow({ label: 'Immersion depth', value: c.depth, fmt: (v) => `${v}%`, onInput: (v) => { c.depth = v; ctx.save(); } }))),
      h('div', { class: 'stack' },
        h('div', { class: 'card stack' },
          h('h2', null, 'Output'),
          rangeRow({ label: 'Headset volume', value: c.volume, fmt: (v) => `${v}%`, onInput: (v) => { c.volume = v; ctx.save(); ctx.refresh(); } })),
        h('div', { class: 'card stack' },
          h('h2', null, 'Microphone'),
          rangeRow({ label: 'Mic level', value: c.mic, fmt: (v) => `${v}%`, onInput: (v) => { c.mic = v; ctx.save(); } }),
          rangeRow({ label: 'Sidetone (hear yourself)', value: c.sidetone, fmt: (v) => (v ? `${v}%` : 'Off'), onInput: (v) => { c.sidetone = v; ctx.save(); } })))));
};

/* ---------- Lighting (all devices) ---------- */
// Sends lighting to the device through OpenRGB. Debounced so a slider drag sends
// its last value, and only the newest setting per device is ever sent.
const RgbSend = {
  timers: {}, last: {},
  send(d, L, { now = false, quiet = false } = {}) {
    const live = d.lights && d.lights.live;
    if (!live || !window.host || !window.host.rgbApply) return false;
    clearTimeout(this.timers[d.key]);
    const go = async () => {
      const spec = { effect: L.effect, color: L.color, brightness: L.brightness, speed: L.speed, keys: L.keys || {}, zones: L.zones || {} };
      const r = await window.host.rgbApply(live.index, spec);
      if (r && r.error) toast(`Lighting: ${r.error}`);
      else if (!quiet) this.last[d.key] = Date.now();
    };
    if (now) go(); else this.timers[d.key] = setTimeout(go, 120);
    return true;
  },
};

// Explains what happens to lighting changes, and turns on the lighting engine.
async function openVendor(app) {
  toast(`Opening ${app.name}…`);
  const r = await window.host.vendorOpen(app.id);
  if (r && r.error) toast(r.error);
}

// For lights OpenRGB can't change: the brand's own app, if it is installed here.
function vendorCard(d) {
  if (!window.host || !window.host.vendorApps || !App.vendors.length) return null;
  const { fit, other } = App.vendorAppsFor(d);
  const brand = d.brandName || BRAND_NAMES[d.guess] || null;
  let title, text, apps;
  if (fit.length) {
    apps = [...fit, ...other];
    title = `Change these lights with ${fit[0].name}`;
    text = `${brand || 'The maker'}'s own app for this model is installed on this PC. Open it to change the lights on ${d.name}. Changes made on this page are only saved in Bloody Control.`;
  } else if (other.length) {
    apps = other;
    title = `${brand} apps on this PC`;
    text = `None of them names ${d.model || d.name}, but one may still work with it. Open one to try changing the lights there.`;
  } else {
    if (d.brand || d.guess) return null;
    apps = App.vendors;
    title = 'Lighting apps on this PC';
    text = `This device's maker isn't known. If one of these apps is for ${d.name}, open it to change the lights.`;
  }
  return h('div', { class: 'card', style: { marginBottom: '14px' } },
    h('div', { class: 'row between wrap', style: { gap: '12px' } },
      h('div', { style: { flex: 1, minWidth: '240px' } }, h('h2', null, title), h('div', { class: 'note', style: { marginTop: '4px' } }, text)),
      h('div', { class: 'row wrap', style: { gap: '8px' } },
        ...apps.slice(0, 4).map((a, i) => h('button', { class: i === 0 && fit.length ? 'btn primary' : 'btn', onclick: () => openVendor(a) }, `Open ${a.name}`)))));
}

function lightingStatus(d) {
  const engine = lightingEngineStatus(d);
  if (d.lights.live) return engine;
  const vendor = vendorCard(d);
  if (!vendor) return engine;
  // OpenRGB first for models it supports; the maker's app first otherwise.
  return h('div', null, ...(d.lights.listed ? [engine, vendor] : [vendor, engine]));
}

function lightingEngineStatus(d) {
  const st = App.rgb || {};
  const live = d.lights.live;
  const card = (title, text, ...actions) => h('div', { class: 'card', style: { marginBottom: '14px' } },
    h('div', { class: 'row between wrap', style: { gap: '12px' } },
      h('div', { style: { flex: 1, minWidth: '240px' } }, h('h2', null, title), h('div', { class: 'note', style: { marginTop: '4px' } }, text)),
      h('div', { class: 'row' }, ...actions)));
  if (live) {
    return h('div', { class: 'row', style: { gap: '8px', margin: '-4px 0 14px' } },
      h('span', { class: 'live-dot' }), h('span', { class: 'muted', style: { fontSize: '12.5px' } }, `Live: changes go straight to the ${d.type === 'other' ? 'device' : d.type}, through OpenRGB (${live.name})`));
  }
  if (!window.host || !window.host.rgbStatus) return card('Preview only', 'Lighting control runs in the Windows app.');
  if (st.state === 'installing') return card('Setting up the lighting engine…', st.progress || 'Downloading OpenRGB in the background.');
  if (st.state === 'connecting') return card('Connecting to the lighting engine…', 'OpenRGB is looking for your devices. This can take half a minute the first time.');
  const turnOn = h('button', { class: 'btn primary', onclick: async () => {
    turnOn.disabled = true;
    toast(st.installed ? 'Starting the lighting engine…' : 'Downloading OpenRGB…');
    App.onRgb({ ...st, state: st.installed ? 'connecting' : 'installing', progress: 'Downloading OpenRGB…' });
    const r = await (st.installed ? window.host.rgbConnect({ start: true }) : window.host.rgbInstall());
    App.onRgb(r);
    if (r.error) toast(r.error);
    else if (r.state === 'connected') toast(App.byKey(d.key) && App.byKey(d.key).lights.live ? 'Lighting is live' : `OpenRGB found ${r.devices.length} device${r.devices.length === 1 ? '' : 's'}, not this one`);
  } }, st.installed ? 'Start lighting engine' : 'Turn on real lighting');
  if (st.state === 'connected') {
    const rescan = h('button', { class: 'btn', onclick: async () => { rescan.disabled = true; toast('Looking again…'); App.onRgb(await window.host.rgbRescan()); } }, 'Look again');
    return card('This model is not controlled by OpenRGB',
      `OpenRGB is running but does not control ${d.name}, so changes here are only saved. ${st.devices.length ? `It controls: ${st.devices.map((x) => x.name).join(', ')}.` : 'It found no lighting devices.'}`, rescan);
  }
  const why = d.lights.listed
    ? `OpenRGB supports ${d.model || 'this model'}. Turn it on to change the lights for real. The app downloads the official OpenRGB build and runs it in the background, with no window.`
    : `${d.model || d.name} is not in OpenRGB's list of supported devices, so the app probably cannot change its lights. You can still try: OpenRGB downloads in the background and runs with no window.`;
  return card(st.state === 'error' ? 'The lighting engine did not start' : 'Changes are saved, not sent yet', st.state === 'error' && st.error ? `${st.error}` : why, turnOn);
}

DeviceTabs.lighting = (ctx) => {
  const d = ctx.device, L = ctx.cfg.light;
  const live = d.lights.live;
  const stage = h('div', { class: 'stage-art' }, h('div', { class: 'halo' }));
  const artBox = h('div', { html: artFor(d.type), style: { display: 'contents' } });
  stage.append(artBox);
  let cycle = null;
  const apply = (send = true) => {
    clearInterval(cycle);
    stage.className = 'stage-art fx-' + L.effect.toLowerCase();
    stage.style.setProperty('--b', (L.brightness / 100).toFixed(2));
    stage.style.setProperty('--dur', `${(5.5 - (L.speed / 100) * 4.6).toFixed(2)}s`);
    stage.style.setProperty('--c', L.color);
    if (L.effect === 'Spectrum') {
      let hue = hexToHsl(L.color).h;
      cycle = setInterval(() => {
        if (!document.body.contains(stage)) return clearInterval(cycle);
        hue = (hue + 1 + L.speed / 25) % 360;
        stage.style.setProperty('--c', hslToHex(hue, 100, 55));
      }, 40);
    }
    stage.querySelectorAll('.led').forEach((n) => { n.style.opacity = L.effect === 'Static' || L.effect === 'Spectrum' ? L.brightness / 100 : ''; });
    if (send) RgbSend.send(d, L);
  };
  // On a live device, only the effects it really has are offered.
  const baseEffects = d.type === 'keyboard' ? ['Static', 'Per-key', ...LIGHT_EFFECTS.slice(1)] : LIGHT_EFFECTS;
  const effects = live ? baseEffects.filter((e) => live.effects.includes(e)) : baseEffects;
  if (!effects.includes(L.effect)) { L.effect = effects[0]; ctx.save(); }
  apply(false);

  const zones = live && live.zones.length ? live.zones : LIGHT_ZONES[d.type] || LIGHT_ZONES.other;
  const fxBox = h('div');
  const renderFx = () => fxBox.replaceChildren(chips(effects, L.effect, (e) => { L.effect = e; ctx.save(); apply(); ctx.refresh(); if (paintKeys) paintKeys(); },
    { Static: I.sun, 'Per-key': I.keyboard, Breathing: I.wave, Spectrum: I.cycle, Wave: I.bars, Reactive: I.spark, Off: I.off }));
  renderFx();

  // Per-key colours (keyboards): paint keys with the colour picked on the wheel.
  let paintKeys = null;
  let perKey = null;
  if (d.type === 'keyboard' && effects.includes('Per-key')) {
    if (!L.keys) L.keys = {};
    let mode = 'Paint';
    let dragging = false;
    const kb = buildKeyboard((code, el, ev) => {
      if (ev.type === 'pointerdown') dragging = true;
      else if (!dragging) return;
      if (mode === 'Erase') delete L.keys[code]; else L.keys[code] = L.color;
      if (L.effect !== 'Per-key') { L.effect = 'Per-key'; renderFx(); ctx.refresh(); }
      ctx.save(); paintKeys(); apply();
    });
    const stopDrag = () => { dragging = false; if (!document.body.contains(kb.el)) window.removeEventListener('pointerup', stopDrag); };
    window.addEventListener('pointerup', stopDrag);
    kb.el.addEventListener('pointerleave', stopDrag);
    paintKeys = () => {
      const on = L.effect === 'Per-key';
      for (const [code, el] of Object.entries(kb.keyEls)) {
        const col = L.keys[code];
        if (col) {
          el.style.background = `linear-gradient(180deg, ${col}66, ${col}26)`;
          el.style.boxShadow = `0 2px 0 rgba(0,0,0,.35), inset 0 0 0 1.5px ${col}, 0 0 ${on ? 12 : 4}px ${col}${on ? '99' : '44'}`;
          el.style.color = '#fff';
        } else {
          el.style.background = ''; el.style.boxShadow = ''; el.style.color = '';
        }
        el.style.opacity = on || col ? '' : '.75';
      }
    };
    const PRESETS = {
      'All keys': () => Object.keys(kb.keyEls),
      'WASD': () => ['KeyW', 'KeyA', 'KeyS', 'KeyD'],
      'Arrows': () => ['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight'],
      'Number row': () => Object.keys(kb.keyEls).filter((k) => /^Digit\d$/.test(k)),
      'F-keys': () => Object.keys(kb.keyEls).filter((k) => /^F\d+$/.test(k)),
    };
    perKey = h('div', { class: 'card', style: { marginTop: '14px' } },
      h('div', { class: 'card-head' }, h('h2', null, 'Per-key colours'),
        h('span', { class: 'note' }, 'Pick a colour on the wheel, then click or drag across keys')),
      h('div', { class: 'row wrap', style: { marginBottom: '12px' } },
        chips(['Paint', 'Erase'], mode, (m) => { mode = m; }),
        h('span', { style: { flex: 1 } }),
        ...Object.entries(PRESETS).map(([nm, keys]) => h('button', { class: 'btn small', onclick: () => {
          for (const k of keys()) L.keys[k] = L.color;
          L.effect = 'Per-key'; renderFx(); apply(); ctx.save(); ctx.refresh(); paintKeys(); toast(`${nm} → ${L.color}`);
        } }, nm)),
        h('button', { class: 'btn small ghost', onclick: () => { L.keys = {}; ctx.save(); paintKeys(); apply(); toast('Per-key colours cleared'); } }, 'Clear')),
      h('div', { style: { overflowX: 'auto' } }, kb.el));
    paintKeys();
  }

  return h('div', null,
    head('RGB Lighting Studio', `Colours, effects and brightness for your ${d.type === 'other' ? 'device' : d.type}`),
    lightingStatus(d),
    h('div', { class: 'card studio' },
      h('div', null, colorWheel({ color: L.color, onChange: (col) => { L.color = col; if (L.effect === 'Off') { L.effect = 'Static'; renderFx(); } ctx.save(); apply(); ctx.refresh(); } })),
      stage,
      h('div', { class: 'sliders-pair' },
        vbar({ label: 'Brightness', value: L.brightness, min: 5, onInput: (v) => { L.brightness = v; ctx.save(); apply(); } }),
        vbar({ label: 'Animation\nSpeed', value: L.speed, onInput: (v) => { L.speed = v; ctx.save(); apply(); } }))),
    h('div', { class: 'row', style: { justifyContent: 'center', margin: '14px 0' } },
      h('div', { class: 'card', style: { padding: '6px', borderRadius: '999px' } }, fxBox)),
    perKey,
    h('div', { class: 'card', style: { marginTop: perKey ? '14px' : 0 } },
      h('div', { class: 'card-head' }, h('h2', null, 'Lighting zones')),
      h('div', { class: 'row wrap', style: { gap: '22px' } }, zones.map((z) =>
        h('div', { class: 'row' }, h('span', null, z), toggle(L.zones[z] !== false, (v) => { L.zones[z] = v; ctx.save(); apply(); }))))));
};

/* ================= Macros ================= */
Pages.macros = (ctx) => {
  const S = Store.state;
  let curId = ctx.sub && S.macros.some((m) => m.id === ctx.sub) ? ctx.sub : (S.macros[0] && S.macros[0].id);
  const listBox = h('div', { class: 'stack', style: { gap: '2px' } });
  const editor = h('div', { class: 'card' });
  let rec = null;

  const renderList = () => listBox.replaceChildren(...S.macros.map((m) =>
    h('button', { class: 'macro-item' + (m.id === curId ? ' active' : ''), onclick: () => { stopRec(); curId = m.id; renderList(); renderEditor(); } },
      h('span', null, m.name), h('span', { class: 'c' }, `${m.steps.filter((s) => s.t === 'down').length} keys`))));

  function usedBy(m) {
    const out = [];
    const p = Store.profile();
    for (const [key, cfg] of Object.entries(p.config)) {
      const dev = App.byKey(key);
      const nm = dev ? dev.name : 'a device';
      for (const [b, v] of Object.entries(cfg.buttons || {})) if (v === `macro:${m.id}`) out.push(`${nm}: ${(MOUSE_BUTTONS.find((x) => x.id === b) || {}).label || b}`);
      for (const [k, v] of Object.entries(cfg.remap || {})) if (v === `macro:${m.id}`) out.push(`${nm}: key ${KEY_LABEL[k] || k}`);
    }
    return out;
  }

  function stopRec() {
    if (!rec) return;
    window.removeEventListener('keydown', rec.kd, true);
    window.removeEventListener('keyup', rec.ku, true);
    rec = null;
  }

  function renderEditor() {
    const m = S.macros.find((x) => x.id === curId);
    if (!m) {
      editor.replaceChildren(h('div', { class: 'empty' }, h('h3', null, 'No macro selected'), h('p', null, 'Create one on the left.')));
      return;
    }
    const steps = h('div', { class: 'steps' });
    const renderSteps = () => {
      steps.replaceChildren(...(m.steps.length ? m.steps.map((s, i) => {
        const del = h('button', { class: 'x', title: 'Remove step', onclick: () => { m.steps.splice(i, 1); Store.save(); renderSteps(); renderList(); } }, svg(I.x));
        if (s.t === 'delay') {
          return h('div', { class: 'step delay' }, h('span', { class: 'i' }, i + 1), h('span', { class: 'arrow' }, svg(I.clock)),
            h('div', { class: 'row' }, h('input', { class: 'ms tnum', type: 'number', min: 0, max: 60000, value: s.ms, onchange: (e) => { s.ms = Math.max(0, Number(e.target.value) || 0); Store.save(); } }), h('span', { class: 'faint' }, 'ms wait')), del);
        }
        return h('div', { class: `step ${s.t}` }, h('span', { class: 'i' }, i + 1), h('span', { class: 'arrow' }, s.t === 'down' ? '↓' : '↑'),
          h('div', null, h('b', null, s.label), h('span', { class: 'faint' }, s.t === 'down' ? '  press' : '  release')), del);
      }) : [h('div', { class: 'faint', style: { padding: '12px' } }, 'No steps yet. Press Record and type.')]));
    };
    renderSteps();

    const hint = h('div', { class: 'capture-hint', tabindex: 0 }, 'Press Record, then type or click inside this box. Press Stop when done.');
    const recBtn = h('button', { class: 'btn rec' }, svg(I.record), 'Record');
    const setRecUi = (on) => {
      recBtn.className = 'btn rec' + (on ? ' live' : '');
      recBtn.replaceChildren(svg(on ? I.stop : I.record), on ? 'Stop' : 'Record');
      hint.classList.toggle('live', on);
      hint.textContent = on ? 'Recording… keys and clicks in this box are captured' : 'Press Record, then type or click inside this box. Press Stop when done.';
    };
    const push = (t, code, label) => {
      const now = performance.now();
      if (rec.last != null) m.steps.push({ t: 'delay', ms: rec.fixed != null ? rec.fixed : Math.round(now - rec.last) });
      rec.last = now;
      m.steps.push({ t, code, label });
      Store.save(); renderSteps(); renderList();
      steps.scrollTop = steps.scrollHeight;
    };
    recBtn.addEventListener('click', () => {
      if (rec) { stopRec(); setRecUi(false); toast(`Saved "${m.name}"`); return; }
      if (m.steps.length && !confirm('Replace the current steps with a new recording?')) return;
      m.steps = [];
      rec = { last: null, fixed: fixedOn.classList.contains('on') ? Number(fixedMs.value) || 0 : null };
      rec.kd = (e) => { if (e.target.matches('input')) return; e.preventDefault(); e.stopPropagation(); if (!e.repeat) push('down', e.code, KEY_LABEL[e.code] || e.key.toUpperCase()); };
      rec.ku = (e) => { if (e.target.matches('input')) return; e.preventDefault(); e.stopPropagation(); push('up', e.code, KEY_LABEL[e.code] || e.key.toUpperCase()); };
      window.addEventListener('keydown', rec.kd, true);
      window.addEventListener('keyup', rec.ku, true);
      setRecUi(true); renderSteps(); hint.focus();
    });
    const MB = ['Left click', 'Middle click', 'Right click', 'Back', 'Forward'];
    hint.addEventListener('mousedown', (e) => { if (rec) { e.preventDefault(); push('down', `Mouse${e.button}`, MB[e.button] || `Mouse ${e.button}`); } });
    hint.addEventListener('mouseup', (e) => { if (rec) push('up', `Mouse${e.button}`, MB[e.button] || `Mouse ${e.button}`); });
    hint.addEventListener('contextmenu', (e) => e.preventDefault());

    const fixedMs = h('input', { class: 'ms input tnum', type: 'number', min: 0, value: 20, style: { width: '70px' } });
    const fixedOn = toggle(false, () => {});

    const play = h('button', { class: 'btn' }, svg(I.play), 'Preview timing');
    play.addEventListener('click', async () => {
      if (play.disabled) return;
      play.disabled = true;
      const rows = steps.querySelectorAll('.step');
      for (let i = 0; i < m.steps.length; i++) {
        rows[i] && rows[i].classList.add('playing');
        await new Promise((r) => setTimeout(r, m.steps[i].t === 'delay' ? Math.min(m.steps[i].ms, 2000) : 60));
        rows[i] && rows[i].classList.remove('playing');
      }
      play.disabled = false;
    });

    const used = usedBy(m);
    const nameIn = h('input', { class: 'input', value: m.name, style: { fontWeight: 600, fontSize: '15px', flex: 1 }, oninput: (e) => { m.name = e.target.value || 'Untitled'; Store.save(); renderList(); } });
    editor.replaceChildren(
      h('div', { class: 'row', style: { marginBottom: '14px' } }, nameIn,
        h('button', { class: 'btn ghost', onclick: () => {
          if (!confirm(`Delete "${m.name}"?`)) return;
          stopRec(); S.macros = S.macros.filter((x) => x.id !== m.id); curId = S.macros[0] && S.macros[0].id; Store.save(); renderList(); renderEditor();
        } }, 'Delete')),
      h('div', { class: 'row wrap', style: { marginBottom: '12px' } }, recBtn, play,
        h('button', { class: 'btn', onclick: () => { m.steps.push({ t: 'delay', ms: 50 }); Store.save(); renderSteps(); } }, svg(I.clock), 'Add wait'),
        h('span', { class: 'row', style: { marginLeft: 'auto', whiteSpace: 'nowrap' } },
          h('span', { class: 'muted' }, 'Record with fixed wait'), fixedOn, fixedMs, h('span', { class: 'faint' }, 'ms'))),
      hint,
      h('div', { style: { margin: '12px 0 8px' }, class: 'row between' }, h('h2', { style: { fontSize: '13px', margin: 0 } }, `Steps (${m.steps.length})`), h('span', { class: 'note' }, used.length ? `Used by ${used.join(', ')}` : 'Not assigned yet. Assign it under a mouse button or keyboard key.')),
      steps,
      h('div', { class: 'row', style: { marginTop: '14px' } }, h('span', { class: 'muted' }, 'When triggered'),
        chips(['Once', 'Repeat while held', 'Toggle on / off'], m.repeat, (v) => { m.repeat = v; Store.save(); })));
  }

  renderList(); renderEditor();
  return h('div', null,
    head('Macros', 'Record key sequences once, then put them on any mouse button or key'),
    h('div', { class: 'macro-layout' },
      h('div', { class: 'card', style: { padding: '10px' } },
        h('button', { class: 'btn primary', style: { width: '100%', justifyContent: 'center', marginBottom: '10px' }, onclick: () => {
          stopRec();
          const id = 'm' + Date.now().toString(36);
          S.macros.push({ id, name: `Macro ${S.macros.length + 1}`, repeat: 'Once', steps: [] });
          curId = id; Store.save(); renderList(); renderEditor();
        } }, svg(I.plus), 'New macro'),
        listBox),
      editor));
};

/* ================= All devices ================= */
Pages.devices = (ctx) => {
  const { all, scan } = App.devices();
  const BR = [['', 'No brand'], ['bloody', 'Bloody'], ['redragon', 'Redragon'], ['ewadn', 'Ewadn']];
  const TY = [['mouse', 'Mouse'], ['keyboard', 'Keyboard'], ['headset', 'Headset'], ['other', 'Other']];
  const sel = (opts, v, fn) => { const s = h('select', { onchange: () => fn(s.value) }, opts.map(([val, l]) => h('option', { value: val, selected: val === (v || '') }, l))); return s; };
  const shownKeys = new Set(App.devices().ours.map((d) => d.key));

  const rows = all.filter((d) => !d.manual).map((d) => {
    const meta = [
      `${d.vid || '—'}:${d.pid || '—'}`,
      d.bus === 'bluetooth' ? 'Bluetooth' : 'USB',
      d.battery != null ? `battery ${d.battery}%` : null,
      d.kinds && d.kinds.length > 1 ? `has ${d.kinds.join(' + ')} parts` : null,
      d.names && d.names.length > 1 ? `also called ${d.names.filter((n) => n !== d.name).join(', ')}` : null,
    ].filter(Boolean).join(' · ');
    return h('div', { class: 'list-row', style: { gridTemplateColumns: '26px minmax(0,1fr) auto auto auto' } },
      svg(typeIcon(d.type)),
      h('div', null, h('div', { class: 'nm' }, d.name), h('div', { class: 'meta' }, meta)),
      sel(BR, d.brand, (v) => { App.override(d.key, { brand: v || null }); toast('Saved'); }),
      sel(TY, d.type, (v) => { App.override(d.key, { type: v }); toast('Saved'); }),
      h('span', { class: 'row', title: 'Show in My devices' }, h('span', { class: 'faint', style: { fontSize: '11.5px' } }, 'Show'),
        toggle(shownKeys.has(d.key), (v) => { App.override(d.key, v ? { hidden: false, ...(d.type === 'other' ? { type: d.kinds[0] || 'other' } : {}) } : { hidden: true }); })));
  });

  let mName, mType, mBrand;
  const manualRows = Store.state.manual.map((m) => h('div', { class: 'list-row' }, svg(typeIcon(m.type)),
    h('div', null, h('div', { class: 'nm' }, m.name), h('div', { class: 'meta' }, `Added by hand · ${m.brand}`)),
    h('button', { class: 'btn small', onclick: () => { Store.state.manual = Store.state.manual.filter((x) => x.key !== m.key); Store.save(); App.render(); } }, 'Remove')));

  return h('div', null,
    head('All USB & Bluetooth devices', scan.supported ? 'Everything Windows reports. Set the brand if a device of yours was not recognised.' : 'Detection needs the Windows app. You can still add devices by hand.',
      h('button', { class: 'btn', onclick: () => App.rescan(true) }, svg(I.refresh), 'Scan now')),
    h('div', { class: 'card' },
      rows.length ? h('div', { class: 'list' }, rows) : h('div', { class: 'faint' }, scan.supported ? 'Nothing found yet.' : 'No scan results in this window.')),
    h('div', { class: 'card', style: { marginTop: '14px' } },
      h('div', { class: 'card-head' }, h('h2', null, 'Add a device by hand'), h('span', { class: 'note' }, 'For gear that is not detected')),
      h('div', { class: 'row wrap' },
        mName = h('input', { class: 'input', placeholder: 'Name, e.g. Ewadn X3', style: { flex: 1, minWidth: '180px' } }),
        mType = sel(TY, 'mouse', () => {}),
        mBrand = sel(BR.slice(1), 'bloody', () => {}),
        h('button', { class: 'btn primary', onclick: () => {
          const name = mName.value.trim();
          if (!name) { mName.focus(); return toast('Give it a name'); }
          Store.state.manual.push({ key: 'manual:' + Date.now().toString(36), name, type: mType.value, brand: mBrand.value });
          Store.save(); toast(`${name} added`); App.render();
        } }, 'Add')),
      manualRows.length ? h('div', { class: 'list', style: { marginTop: '10px' } }, manualRows) : null));
};

/* ================= Settings ================= */
Pages.settings = (ctx) => {
  const S = Store.state;
  const startup = toggle(false, async (v) => { if (window.host) { const r = await window.host.setLoginItem(v); toast(r ? 'Starts with Windows' : 'Will not start with Windows'); } });
  if (window.host) window.host.getLoginItem().then((on) => startup.classList.toggle('on', !!on));
  else startup.disabled = true;

  const fileIn = h('input', { type: 'file', accept: '.json', style: { display: 'none' }, onchange: async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!data || !data.config) throw new Error('not a profile file');
      S.profiles.push({ name: data.name || 'Imported', config: data.config });
      S.activeProfile = S.profiles.length - 1;
      if (Array.isArray(data.macros)) for (const m of data.macros) if (!S.macros.some((x) => x.id === m.id)) S.macros.push(m);
      Store.save(); toast('Profile imported'); App.render();
    } catch (err) { toast(`Could not import: ${err.message}`); }
  } });

  return h('div', null,
    head('Settings', 'App behaviour, alerts and profiles'),
    h('div', { class: 'grid g2' },
      h('div', { class: 'card stack' },
        h('h2', null, 'App'),
        setting('Start with Windows', 'Open Bloody Control when you sign in', startup),
        setting('Device alerts', 'Notify when gear connects, disconnects or runs low', toggle(S.settings.notify, (v) => { S.settings.notify = v; Store.save(); })),
        rangeRow({ label: 'Low battery warning', min: 5, max: 50, step: 5, value: S.settings.lowBattery, fmt: (v) => `${v}%`, onInput: (v) => { S.settings.lowBattery = v; Store.save(); } })),
      h('div', { class: 'card stack' },
        h('h2', null, 'Detection'),
        setting('Only Bloody, Redragon and Ewadn', 'Off: every mouse, keyboard and headset Windows finds is listed', toggle(S.settings.onlyBrands, (v) => { S.settings.onlyBrands = v; Store.save(); App.render(); })),
        h('div', { class: 'note' }, 'Exact models are looked up in the background from OpenRGB\'s device list and the public USB ID database, refreshed weekly. Otherwise the name comes from Device Manager or the device itself. Rename any device from its page.'),
        h('div', null, h('button', { class: 'btn small', disabled: !(window.host && window.host.refreshModels), onclick: async (e) => {
          e.target.disabled = true; toast('Updating model lists…');
          const r = await window.host.refreshModels();
          e.target.disabled = false;
          toast(r.failed.length ? `Could not update: ${r.failed[0]}` : 'Model lists updated');
        } }, 'Update model lists now')))),
    lightingEngineCard(),
    h('div', { class: 'card', style: { marginTop: '14px' } },
      h('div', { class: 'card-head' }, h('h2', null, `Profile: ${Store.profile().name}`)),
      h('div', { class: 'row wrap' },
        h('button', { class: 'btn', onclick: async () => {
          const n = await App.ask('Rename profile', Store.profile().name); if (n) { Store.profile().name = n; Store.save(); App.render(); }
        } }, 'Rename'),
        h('button', { class: 'btn', onclick: async () => {
          const p = Store.profile();
          const text = JSON.stringify({ name: p.name, config: p.config, macros: S.macros }, null, 2);
          const file = `${p.name.replace(/[^\w-]+/g, '_')}.bloody.json`;
          if (window.host && window.host.saveExport) {
            try { toast(`Saved to ${await window.host.saveExport(file, text)}`); } catch (e) { toast(`Export failed: ${e.message || e}`); }
            return;
          }
          const blob = new Blob([text], { type: 'application/json' });
          const a = h('a', { href: URL.createObjectURL(blob), download: file });
          document.body.append(a); a.click(); a.remove();
        } }, svg(I.download), 'Export'),
        h('button', { class: 'btn', onclick: () => fileIn.click() }, svg(I.upload), 'Import'), fileIn,
        h('button', { class: 'btn ghost', disabled: S.profiles.length < 2, onclick: () => {
          if (S.profiles.length < 2 || !confirm(`Delete profile "${Store.profile().name}"?`)) return;
          S.profiles.splice(S.activeProfile, 1); S.activeProfile = 0; Store.save(); App.render();
        } }, 'Delete profile'),
        h('span', { style: { flex: 1 } }),
        h('button', { class: 'btn ghost', onclick: () => { if (confirm('Reset every setting, profile and macro?')) { Store.reset(); App.render(); toast('Everything reset'); } } }, 'Reset everything'))));
};

function lightingEngineCard() {
  const st = App.rgb || {};
  const ok = st.state === 'connected';
  const label = { connected: 'Running', connecting: 'Starting…', installing: 'Installing…', error: 'Did not start', idle: st.installed ? 'Installed, not running' : 'Not installed' }[st.state] || 'Not installed';
  const btn = (text, fn, cls = 'btn small') => h('button', { class: cls, disabled: !(window.host && window.host.rgbStatus), onclick: async (e) => {
    e.target.disabled = true; App.onRgb(await fn()); } }, text);
  return h('div', { class: 'card', style: { marginTop: '14px' } },
    h('div', { class: 'card-head' }, h('h2', null, 'Lighting engine (OpenRGB)'), h('span', { class: 'note' }, label)),
    h('div', { class: 'note', style: { marginBottom: '10px' } },
      'Real RGB control goes through OpenRGB, the open-source lighting tool that knows the protocols of many Redragon, Bloody and other devices. ',
      'If OpenRGB is already running with its SDK server on, the app uses it. Otherwise "Install" downloads the official Windows build from codeberg.org and runs it in the background with no window.'),
    ok ? h('div', { class: 'note', style: { marginBottom: '10px' } }, st.devices.length ? `Controls: ${st.devices.map((x) => x.name).join(', ')}` : 'No lighting devices found.') : null,
    st.error ? h('div', { class: 'note', style: { marginBottom: '10px', color: '#ffb4ad' } }, st.error) : null,
    st.sha256 ? h('div', { class: 'faint', style: { fontSize: '11px', marginBottom: '10px', wordBreak: 'break-all' } }, `OpenRGB ${st.version} · SHA-256 ${st.sha256}`) : null,
    h('div', { class: 'row wrap' },
      ok ? btn('Look for devices again', () => window.host.rgbRescan())
        : st.installed ? btn('Start', () => window.host.rgbConnect({ start: true }), 'btn small primary')
          : btn('Install OpenRGB', () => { App.onRgb({ ...st, state: 'installing', progress: 'Downloading OpenRGB…' }); return window.host.rgbInstall(); }, 'btn small primary'),
      !ok && !st.installed ? btn('Connect to my OpenRGB', () => window.host.rgbConnect({ start: false })) : null));
}

/* ================= EQ preview audio ================= */
// Plays a short generated loop (kick, bass, hats) through the current EQ.
const Preview = {
  playing: false,
  ctx: null, src: null, nodes: null,
  async build() {
    const sr = 44100, secs = 4;
    const off = new OfflineAudioContext(2, sr * secs, sr);
    const beat = 0.5;
    for (let t = 0; t < secs; t += beat) {           // kick
      const o = off.createOscillator(), g = off.createGain();
      o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.18);
      g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      o.connect(g).connect(off.destination); o.start(t); o.stop(t + 0.4);
    }
    const notes = [55, 55, 65.4, 49];                 // bass line
    notes.forEach((f, i) => {
      const o = off.createOscillator(), lp = off.createBiquadFilter(), g = off.createGain();
      o.type = 'sawtooth'; o.frequency.value = f; lp.type = 'lowpass'; lp.frequency.value = 420;
      const t = i * 1;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.22, t + 0.03); g.gain.setValueAtTime(0.22, t + 0.8); g.gain.linearRampToValueAtTime(0, t + 0.98);
      o.connect(lp).connect(g).connect(off.destination); o.start(t); o.stop(t + 1);
    });
    const nb = off.createBuffer(1, sr * 0.06, sr); const nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = (Math.random() * 2 - 1) * (1 - i / nd.length);
    for (let t = 0.25; t < secs; t += beat) {         // hats
      const s = off.createBufferSource(), hp = off.createBiquadFilter(), g = off.createGain();
      s.buffer = nb; hp.type = 'highpass'; hp.frequency.value = 7000; g.gain.value = 0.25;
      s.connect(hp).connect(g).connect(off.destination); s.start(t);
    }
    [523, 659, 784].forEach((f) => {                  // soft chord for the mids
      const o = off.createOscillator(), g = off.createGain();
      o.type = 'triangle'; o.frequency.value = f; g.gain.value = 0.035;
      o.connect(g).connect(off.destination); o.start(0); o.stop(secs);
    });
    return off.startRendering();
  },
  async toggle(c) {
    if (this.playing) return this.stop();
    this.ctx = this.ctx || new AudioContext();
    if (!this.buffer) this.buffer = await this.build();
    const ac = this.ctx;
    const peaks = EQ_BANDS.map((f) => { const b = ac.createBiquadFilter(); b.type = 'peaking'; b.frequency.value = f; b.Q.value = 1.3; return b; });
    const bass = ac.createBiquadFilter(); bass.type = 'lowshelf'; bass.frequency.value = 110;
    const treble = ac.createBiquadFilter(); treble.type = 'highshelf'; treble.frequency.value = 6000;
    const voice = ac.createBiquadFilter(); voice.type = 'peaking'; voice.frequency.value = 2500; voice.Q.value = 0.9;
    const out = ac.createGain(); out.gain.value = 0.5;
    const src = ac.createBufferSource(); src.buffer = this.buffer; src.loop = true;
    [src, ...peaks, bass, treble, voice, out].reduce((a, b) => a.connect(b));
    out.connect(ac.destination);
    this.nodes = { peaks, bass, treble, voice };
    this.src = src; this.playing = true;
    this.update(c);
    src.start();
  },
  update(c) {
    if (!this.nodes) return;
    const t = this.ctx.currentTime;
    this.nodes.peaks.forEach((b, i) => b.gain.setTargetAtTime(c.eq[i], t, 0.03));
    this.nodes.bass.gain.setTargetAtTime((c.bass / 100) * 10, t, 0.03);
    this.nodes.treble.gain.setTargetAtTime(c.treble, t, 0.03);
    this.nodes.voice.gain.setTargetAtTime(c.clarity ? 4 : 0, t, 0.03);
  },
  stop() {
    if (this.src) { try { this.src.stop(); } catch {} }
    this.src = null; this.nodes = null; this.playing = false;
  },
};
