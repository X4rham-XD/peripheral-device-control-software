// Navigation, device list, right-hand panel and live scan handling.

const BRAND_NAMES = { bloody: 'Bloody', redragon: 'Redragon', ewadn: 'Ewadn' };
const BRAND_RE = { bloody: /bloody|a4\s?tech/i, redragon: /redragon/i, ewadn: /e-?we?-?adn/i };
const brandIn = (text) => Object.keys(BRAND_RE).find((b) => BRAND_RE[b].test(text || '')) || null;
const TYPE_WORDS = {
  mouse: 'dpi sensitivity polling buttons macro lighting rgb',
  keyboard: 'keys remap assign macro lighting rgb',
  headset: 'equalizer eq bass treble surround 7.1 spatial mic microphone volume lighting rgb',
  other: 'lighting rgb',
};

const App = {
  view: { page: 'overview' },
  scan: { supported: !!window.host, devices: [], error: null, at: 0 },
  seenOnline: null,     // keys online at the last scan, for connect / disconnect alerts
  lowAlerted: {},
  models: {},          // USB ID -> model found online / in the model list
  rgb: { state: 'idle', devices: [] }, // the OpenRGB lighting engine

  init() {
    Store.load();
    document.getElementById('brand').innerHTML = `${logoSvg()}<div><div class="nm">Bloody Control</div><div class="tag">Control Center</div></div>`;
    playSplash();
    document.getElementById('win-close').onclick = () => window.host && window.host.close();
    document.getElementById('win-min').onclick = () => window.host && window.host.minimize();
    document.getElementById('win-max').onclick = () => window.host && window.host.maximize();
    document.getElementById('apply-btn').onclick = () => this.rescan(true);
    document.getElementById('search').addEventListener('input', () => this.renderNav());
    document.getElementById('profile-select').addEventListener('change', (e) => {
      Store.state.activeProfile = Number(e.target.value); Store.save();
      toast(`Profile: ${Store.profile().name}`); this.render(); this.syncLights(true);
    });
    document.getElementById('profile-add').onclick = async () => {
      const name = await this.ask('New profile name', `Profile ${Store.state.profiles.length + 1}`);
      if (!name) return;
      Store.state.profiles.push({ name, config: JSON.parse(JSON.stringify(Store.profile().config)) });
      Store.state.activeProfile = Store.state.profiles.length - 1;
      Store.save(); toast(`Created "${name}" from the current settings`); this.render();
    };
    if (window.host) {
      window.host.onDevices((scan) => this.onScan(scan));
      window.host.lastScan().then((s) => s && s.at && this.onScan(s));
      if (window.host.onModels) window.host.onModels(() => { this.models = {}; this.lookupModels(); });
      this.loadVendors();
      if (window.host.rgbStatus) {
        window.host.onRgb((st) => this.onRgb(st));
        window.host.rgbStatus().then((st) => this.onRgb(st));
      }
    }
    this.render();
  },

  // Exact model names for the USB IDs seen, looked up in the background.
  async lookupModels() {
    if (!window.host || !window.host.lookupModels) return;
    const keys = [...new Set((this.scan.devices || []).map((d) => d.key))].filter((k) => /^[0-9A-F]{4}:[0-9A-F]{4}$/.test(k) && !(k in this.models));
    if (!keys.length) return;
    const found = await window.host.lookupModels(keys);
    for (const k of keys) this.models[k] = found[k] || null;
    this.refreshLive();
  },

  onRgb(st) {
    if (!st) return;
    this.rgb = st;
    this.refreshLive();
    this.syncLights();
  },

  // Sends the saved lighting to devices that just became controllable (and after a profile switch).
  syncedLights: {},
  syncLights(all = false) {
    if (typeof RgbSend === 'undefined') return;
    for (const d of this.devices().ours) {
      const live = d.lights.live;
      if (!live) continue;
      const tag = `${live.index}:${live.name}`;
      if (!all && this.syncedLights[d.key] === tag) continue;
      this.syncedLights[d.key] = tag;
      const L = Store.config(d).light;
      if (live.effects.includes(L.effect)) RgbSend.send(d, L, { now: true, quiet: true });
    }
  },

  // Re-draws what depends on device names / lighting, without leaving the page.
  refreshLive() {
    this.renderNav(); this.renderCC(); this.renderTitle();
    if (this.view.page !== 'device' || !(document.activeElement && document.activeElement.closest && document.activeElement.closest('#page input, #page select'))) this.renderPage();
  },

  // The OpenRGB device that is this Windows device: same USB ID, else same model name.
  rgbFor(d, model, taken) {
    const list = (this.rgb && this.rgb.devices) || [];
    const free = list.filter((x) => !taken.has(x.index));
    let hit = free.find((x) => x.key && x.key === d.key);
    if (!hit && model) hit = free.find((x) => !x.key && model.models.some((n) => n.toLowerCase() === x.name.toLowerCase()));
    if (hit) taken.add(hit.index);
    return hit || null;
  },

  onScan(scan) {
    this.scan = scan;
    this.lookupModels();
    const { ours } = this.devices();
    const online = new Set(ours.filter((d) => d.online).map((d) => d.key));
    const S = Store.state;
    for (const d of ours) if (d.online && !d.manual) S.known[d.key] = { name: d.name, type: d.type, brand: d.brand, lights: d.lights.has };
    if (this.seenOnline) {
      for (const d of ours) {
        if (d.online && !this.seenOnline.has(d.key)) this.alert(`${d.name} connected`, `${[d.brandName, d.type === 'other' ? 'device' : d.type].filter(Boolean).join(' ')} is ready.`);
        if (!d.online && this.seenOnline.has(d.key)) this.alert(`${d.name} disconnected`, 'Settings are kept for when it comes back.');
      }
    }
    for (const d of ours) {
      if (d.battery == null) continue;
      if (d.battery <= S.settings.lowBattery && !this.lowAlerted[d.key]) {
        this.lowAlerted[d.key] = true;
        this.alert(`${d.name} battery low`, `${d.battery}% left. Time to charge.`);
      }
      if (d.battery > S.settings.lowBattery + 5) this.lowAlerted[d.key] = false;
    }
    this.seenOnline = online;
    Store.save();
    // Re-draw the live parts; only re-draw the page itself where it lists devices.
    this.renderNav(); this.renderCC(); this.renderTitle();
    if (this.view.page === 'overview' || this.view.page === 'devices') this.renderPage();
    if (this.view.page === 'device' && !this.byKey(this.view.key)) this.go({ page: 'overview' });
  },

  alert(title, body) {
    toast(title);
    if (Store.state.settings.notify && window.host) window.host.notify(title, body);
  },

  // The brands' own lighting apps installed on this PC (E-HUB, Redragon, Bloody).
  vendors: [],
  async loadVendors() {
    if (!window.host || !window.host.vendorApps) return;
    const list = await window.host.vendorApps();
    const changed = JSON.stringify(list) !== JSON.stringify(this.vendors);
    this.vendors = Array.isArray(list) ? list : [];
    if (changed) this.render();
  },
  // The installed apps for a device's brand: `fit` are for this device (they name
  // its model, e.g. "K673", or are the brand's general app); `other` are for other models.
  vendorAppsFor(d) {
    const brand = d.brand || d.guess;
    if (!brand) return { fit: [], other: [] };
    const words = `${d.model || ''} ${d.name || ''} ${d.originalName || ''}`.toUpperCase().match(/[A-Z]*\d+[A-Z0-9]*/g) || [];
    const fits = (a) => words.some((w) => w.length >= 3 && /[A-Z]/.test(w) && a.name.toUpperCase().replace(/[^A-Z0-9]/g, '').includes(w));
    // An app naming no model (EWEADN E-HUB, Bloody7) covers the brand's mice and keyboards.
    const generic = (a) => !/[A-Z]+\d{2,}/i.test(a.name) && (d.type === 'mouse' || d.type === 'keyboard');
    const mine = this.vendors.filter((a) => a.brand === brand);
    const ok = (a) => fits(a) || generic(a);
    return { fit: mine.filter(ok), other: mine.filter((a) => !ok(a)) };
  },

  async rescan(manual) {
    if (!window.host) { if (manual) toast('Device detection runs in the Windows app'); return; }
    if (manual) { toast('Scanning…'); this.loadVendors(); }
    const s = await window.host.scanDevices();
    this.onScan(s);
    if (manual) {
      const n = this.devices().ours.filter((d) => d.online).length;
      toast(n ? `${n} device${n > 1 ? 's' : ''} connected` : 'No Bloody, Redragon or Ewadn device found');
    }
  },

  // Applies the user's corrections and splits devices into "ours" and "possible".
  devices() {
    const S = Store.state;
    const onlyBrands = !!S.settings.onlyBrands;
    const PERIPHERAL = new Set(['mouse', 'keyboard', 'headset']);
    const taken = new Set();
    const scanned = (this.scan.devices || []).map((d) => {
      const o = S.overrides[d.key] || null;
      const m = this.models[d.key] || null;
      const live = this.rgbFor(d, m, taken);
      // Exact model: what the lighting engine reports, else the model list / USB ID database.
      const model = (live && live.name) || (m && m.model) || null;
      const modelBrand = brandIn(`${model || ''} ${live ? live.vendor : ''}`);
      const sure = d.confidence === 'confirmed' || !!modelBrand;
      // A brand guessed only from the chip maker is not shown as fact until the user confirms it.
      const brand = o && 'brand' in o ? o.brand : d.confidence === 'confirmed' ? d.brand : modelBrand || null;
      const fallbackType = d.type === 'other' && m && m.type ? m.type : d.type;
      // Lights: on when the lighting engine controls it or the model list says it has RGB.
      const knownLights = live ? live.effects.length > 0 : !!(m && m.rgb);
      const hasLights = o && typeof o.lights === 'boolean' ? o.lights : knownLights;
      return {
        ...d,
        guess: !sure && !(o && 'brand' in o) ? d.brand : null,
        brand,
        brandName: BRAND_NAMES[brand] || null,
        type: (o && o.type) || (live && live.type !== 'other' ? live.type : fallbackType),
        name: (o && o.name) || model || d.name,
        model,
        models: live ? [live.name] : m ? m.models : [],
        modelSource: live ? 'OpenRGB' : m && m.model ? m.source : null,
        vendorName: (live && live.vendor) || (m && m.vendor) || null,
        originalName: d.name,
        lights: { has: hasLights, known: knownLights, live: live && live.effects.length ? live : null, listed: !!(m && m.rgb) },
        overridden: !!o,
        hidden: !!(o && o.hidden),
        online: true,
      };
    });
    const manual = S.manual.map((m) => {
      const o = S.overrides[m.key] || {};
      return { ...m, brandName: BRAND_NAMES[m.brand], manual: true, online: true, bus: 'manual', battery: null, confidence: 'confirmed',
        lights: { has: o.lights === true, known: false, live: null, listed: false } };
    });
    const all = [...scanned, ...manual];
    const shown = (d) => {
      if (d.hidden) return false;
      if (S.overrides[d.key] && S.overrides[d.key].hidden === false) return true;
      if (d.manual) return true;
      if (onlyBrands) return !!d.brand;
      return PERIPHERAL.has(d.type) || !!d.brand;
    };
    const ours = all.filter(shown);
    // Gear seen before but unplugged now stays in the list, greyed out.
    if (this.scan.supported && this.scan.at) {
      for (const [key, k] of Object.entries(S.known)) {
        if (ours.some((d) => d.key === key)) continue;
        const o = S.overrides[key] || {};
        if (o.hidden || (onlyBrands && !k.brand)) continue;
        ours.push({ key, ...k, name: o.name || k.name, type: o.type || k.type, brandName: BRAND_NAMES[k.brand], online: false, bus: 'usb', battery: null,
          lights: { has: typeof o.lights === 'boolean' ? o.lights : !!k.lights, known: false, live: null, listed: false } });
      }
    }
    const order = { mouse: 0, keyboard: 1, headset: 2, other: 3 };
    ours.sort((a, b) => (b.online - a.online) || (order[a.type] - order[b.type]) || a.name.localeCompare(b.name));
    const possible = scanned.filter((d) => d.guess && !d.hidden);
    return { ours, possible, all, scan: this.scan };
  },

  byKey(key) {
    return this.devices().ours.find((d) => d.key === key) || null;
  },

  override(key, patch) {
    const S = Store.state;
    S.overrides[key] = { ...(S.overrides[key] || {}), ...patch };
    if (patch.hidden) delete S.known[key];
    Store.save(); this.render();
  },

  go(view) {
    if (typeof Preview !== 'undefined' && Preview.playing && !(view.page === 'device' && view.tab === 'equalizer')) Preview.stop();
    this.view = view;
    this.render();
  },

  render() {
    this.renderNav(); this.renderTitle(); this.renderPage(); this.renderCC(); this.renderProfiles();
  },

  renderProfiles() {
    const sel = document.getElementById('profile-select');
    sel.replaceChildren(...Store.state.profiles.map((p, i) => h('option', { value: i, selected: i === Store.state.activeProfile }, p.name)));
  },

  renderNav() {
    const q = document.getElementById('search').value.trim().toLowerCase();
    const nav = document.getElementById('nav');
    const { ours, possible } = this.devices();
    const v = this.view;
    const match = (label, words = '') => !q || `${label} ${words}`.toLowerCase().includes(q);
    const item = (icon, label, view, extra, active) => h('button', {
      class: 'nav-item' + (active ? ' active' : ''), onclick: () => this.go(view),
    }, svg(icon), h('span', { class: 'label' }, label), extra || null);

    const kids = [];
    if (match('overview your gear battery')) kids.push(item(I.home, 'Overview', { page: 'overview' }, possible.length ? h('span', { class: 'sub', title: 'Possible matches to check' }, `${possible.length} to check`) : null, v.page === 'overview'));
    const devs = ours.filter((d) => match(`${d.name} ${d.brandName} ${d.type}`, TYPE_WORDS[d.type]));
    kids.push(h('div', { class: 'nav-group' }, 'My devices'));
    if (devs.length) {
      for (const d of devs) {
        kids.push(item(typeIcon(d.type), d.name, { page: 'device', key: d.key },
          d.online ? h('span', { class: 'dot', title: 'Connected' }) : h('span', { class: 'sub' }, 'off'),
          v.page === 'device' && v.key === d.key));
      }
    } else {
      kids.push(h('div', { class: 'nav-empty' }, q ? 'No match' : 'None detected yet'));
    }
    const tools = [
      [I.macro, 'Macros', { page: 'macros' }, 'macro record keys'],
      [I.usb, 'All devices', { page: 'devices' }, 'usb bluetooth add manual detect'],
      [I.gear, 'Settings', { page: 'settings' }, 'startup profile export import alerts'],
    ].filter(([, l, , w]) => match(l, w));
    if (tools.length) kids.push(h('div', { class: 'nav-group' }, 'Tools'));
    for (const [ic, l, view] of tools) kids.push(item(ic, l, view, null, v.page === view.page));
    nav.replaceChildren(...kids);
  },

  renderTitle() {
    const v = this.view;
    const crumbs = document.getElementById('crumbs');
    const conn = document.getElementById('conn-line');
    const names = { overview: 'Overview', macros: 'Macros', devices: 'All devices', settings: 'Settings' };
    if (v.page === 'device') {
      const d = this.byKey(v.key);
      crumbs.replaceChildren(h('span', { class: 'prev' }, 'Bloody Control'), h('span', { class: 'sep' }, '/'), d ? d.name : 'Device');
      conn.textContent = d
        ? [d.brandName, d.online ? (d.manual ? 'Added by hand' : d.bus === 'bluetooth' ? 'Connected over Bluetooth' : 'Connected over USB') : 'Not connected', d.battery != null ? `${d.battery}%` : null].filter(Boolean).join(' · ')
        : '';
    } else {
      crumbs.replaceChildren(h('span', { class: 'prev' }, 'Bloody Control'), h('span', { class: 'sep' }, '/'), names[v.page] || '');
      const n = this.devices().ours.filter((d) => d.online).length;
      conn.textContent = this.scan.supported ? `${n} device${n === 1 ? '' : 's'} connected` : 'Preview mode, detection runs in the Windows app';
    }
  },

  ctx() {
    const v = this.view;
    const device = v.page === 'device' ? this.byKey(v.key) : null;
    return {
      device,
      cfg: device ? Store.config(device) : null,
      tab: v.tab,
      sub: v.sub,
      save: () => Store.save(),
      refresh: () => { this.renderCC(); this.renderNav(); },
      go: (view) => this.go(view),
    };
  },

  renderPage() {
    const page = document.getElementById('page');
    const ctx = this.ctx();
    if (this.view.page === 'device' && !ctx.device) this.view = { page: 'overview' };
    const fn = Pages[this.view.page] || Pages.overview;
    const keepScroll = page.dataset.view === JSON.stringify(this.view) ? page.scrollTop : 0;
    page.replaceChildren(fn(ctx));
    page.dataset.view = JSON.stringify(this.view);
    page.scrollTop = keepScroll;
  },

  renderCC() {
    const cc = document.getElementById('cc');
    const { ours } = this.devices();
    const S = Store.state;
    const cur = this.view.page === 'device' ? this.byKey(this.view.key) : ours[0];
    const firstOf = (t) => ours.find((d) => d.type === t && d.online) || ours.find((d) => d.type === t);
    const kids = [];

    const bell = h('button', { class: 'icon-btn' + (S.settings.notify ? ' on' : ''), title: 'Device alerts', onclick: () => {
      S.settings.notify = !S.settings.notify; Store.save(); this.renderCC(); toast(S.settings.notify ? 'Alerts on' : 'Alerts off');
    } }, svg(I.bell));
    const hs = firstOf('headset');
    kids.push(h('div', { class: 'cc-box cc-icons' },
      h('button', { class: 'icon-btn', title: 'Scan for devices', onclick: () => this.rescan(true) }, svg(I.refresh)),
      h('button', { class: 'icon-btn', title: 'Equalizer', onclick: () => hs ? this.go({ page: 'device', key: hs.key, tab: 'equalizer' }) : toast('No headset found') }, svg(I.sliders)),
      bell,
      h('button', { class: 'icon-btn', title: 'Settings', onclick: () => this.go({ page: 'settings' }) }, svg(I.gear))));

    if (cur && cur.lights && cur.lights.has) {
      const L = Store.config(cur).light;
      const col = L.effect === 'Off' ? '#4a1a1a' : L.color;
      kids.push(h('button', { class: 'cc-box active-mode', style: { '--c': col, textAlign: 'left' }, onclick: () => this.go({ page: 'device', key: cur.key, tab: 'lighting' }) },
        h('span', { class: 'sun' }, svg(I.sun)),
        h('div', { style: { flex: 1, minWidth: 0 } }, h('div', { class: 't' }, `${cur.name} lighting`), h('div', { class: 'v' }, L.effect === 'Off' ? 'Off' : `${L.effect} · ${L.color}`)),
        h('span', { class: 'faint' }, '›')));
    }

    // Battery side panel
    const box = h('div', { class: 'cc-box' }, h('div', { class: 'cc-title' }, 'Battery'));
    if (!ours.length) box.append(h('div', { class: 'faint', style: { fontSize: '12px' } }, 'Your devices show here once detected.'));
    for (const d of ours) {
      const known = d.battery != null;
      const low = known && d.battery <= S.settings.lowBattery;
      const receiver = /receiver|dongle|2\.4\s?g/i.test(`${d.originalName || ''} ${d.name}`);
      const sub = !d.online ? 'Not connected'
        : known ? (low ? 'Low, charge soon' : d.bus === 'bluetooth' ? 'Bluetooth' : 'Wireless')
          : d.manual ? 'Added by hand'
            : d.bus === 'bluetooth' ? 'Device does not report it'
              : receiver ? 'Receiver does not share battery' : 'Not reported to Windows';
      box.append(h('div', { class: 'bat' + (low ? ' low' : '') },
        h('span', { class: 'ic' }, svg(typeIcon(d.type))),
        h('div', { style: { minWidth: 0 } }, h('div', { class: 'nm' }, d.name), h('div', { class: 'sub' }, sub)),
        h('div', { class: 'pct tnum' }, known ? `${d.battery}%` : '—'),
        known ? h('div', { class: 'bar' }, h('i', { style: { width: `${d.battery}%` } })) : null));
    }
    kids.push(box);

    const mouse = firstOf('mouse');
    if (mouse) {
      const c = Store.config(mouse);
      kids.push(h('div', { class: 'cc-box' },
        h('div', { class: 'cc-title' }, `DPI · ${mouse.name}`),
        h('div', { class: 'mini-dpi' }, c.dpi.stages.map((s, i) => s.on ? h('button', {
          class: i === c.dpi.active ? 'active' : '', title: `Stage ${i + 1}`,
          onclick: () => {
            c.dpi.active = i; Store.save(); this.renderCC();
            if (this.view.key === mouse.key) this.renderPage();
            if (window.host && window.host.mouseSet && c.windowsSpeed) MouseSpeed.apply(c, { now: true }); else toast(`${s.v} DPI`);
          },
        }, s.v >= 1000 ? `${(s.v / 1000).toFixed(s.v % 1000 ? 1 : 0)}k` : s.v) : null))));
    }

    if (hs) {
      const c = Store.config(hs);
      kids.push(h('div', { class: 'cc-box stack', style: { gap: '8px' } },
        h('div', { class: 'cc-title', style: { margin: 0 } }, hs.name),
        h('div', { class: 'cc-row' }, svg(I.vol), range({ value: c.volume, onInput: (v) => { c.volume = v; Store.save(); } }), svg(I.volHi)),
        h('div', { class: 'cc-row' }, svg(I.mic), range({ value: c.mic, onInput: (v) => { c.mic = v; Store.save(); } }), svg(I.headset)),
        h('div', { class: 'mini-dpi' }, ['Flat', 'Bass Boost', 'FPS', 'Music'].map((p) => h('button', {
          class: c.preset === p ? 'active' : '',
          onclick: () => {
            c.eq = EQ_PRESETS[p].slice(); c.preset = p; Store.save(); Preview.update(c); this.renderCC();
            if (this.view.key === hs.key) this.renderPage();
            toast(`EQ: ${p}`);
          },
        }, p === 'Bass Boost' ? 'Bass' : p)))));
    }
    cc.replaceChildren(...kids);
  },

  // Text prompt (Electron has no window.prompt).
  ask(title, value = '') {
    return new Promise((resolve) => {
      const input = h('input', { class: 'input', value, style: { width: '100%' } });
      const close = (v) => { wrap.remove(); resolve(v); };
      const wrap = h('div', { style: { position: 'fixed', inset: 0, zIndex: 60, display: 'grid', placeItems: 'center', background: 'rgba(20,2,2,.45)' }, onclick: (e) => { if (e.target === wrap) close(null); } },
        h('div', { class: 'cc-box stack', style: { width: '340px', padding: '18px' } },
          h('h2', { style: { margin: 0, fontSize: '15px' } }, title),
          input,
          h('div', { class: 'row', style: { justifyContent: 'flex-end' } },
            h('button', { class: 'btn', onclick: () => close(null) }, 'Cancel'),
            h('button', { class: 'btn primary', onclick: () => close(input.value.trim() || null) }, 'OK'))));
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') close(input.value.trim() || null); if (e.key === 'Escape') close(null); });
      document.body.append(wrap);
      input.focus(); input.select();
    });
  },
};

App.init();
