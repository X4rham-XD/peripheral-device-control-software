// Brand / type detection for connected peripherals.
// Pure functions: used by main.js (Node) and by the tests.
// Input is the list of Windows PnP entries collected by the PowerShell scan.

(function (root) {
  // How a brand is recognised:
  //  - `names`: text that appears in the product / manufacturer string. A match is certain.
  //  - `vids`:  USB vendor ids. 'brand' means the id belongs to the brand itself (certain);
  //             'chip' means a chip maker the brand often uses, so it is only a guess.
  const BRANDS = [
    { id: 'bloody',   name: 'Bloody',   names: /bloody|a4\s?tech/i, vids: { '09DA': 'brand' } },
    { id: 'redragon', name: 'Redragon', names: /redragon/i,
      vids: { '258A': 'chip', '0C45': 'chip', '04D9': 'chip', '25A7': 'chip', '1A2C': 'chip', '3151': 'chip' } },
    { id: 'ewadn',    name: 'Ewadn',    names: /e-?we?-?adn/i, vids: {} },
  ];

  // C-Media audio chip: the Bloody CM7.1 driver is for this chip, so a C-Media
  // headset on this PC is most likely the Bloody one.
  const CMEDIA_VID = '0D8C';

  // Names Windows gives to every device of a kind. They say nothing about the product.
  const GENERIC = /^(hid[- ]compliant.*|usb input device|hid keyboard device|usb composite device|usb audio device|usb root hub.*|generic usb hub|usb mass storage device|bluetooth.*|microsoft bluetooth.*|usb receiver|wireless receiver|hid-compliant vendor-defined device|\(standard .*\)|microsoft|.*enumerator)$/i;

  const ID_RE = /VID[_&](?:[0-9A-F]{4})?([0-9A-F]{4})[_&]PID[_&]([0-9A-F]{4})/i;

  function parseIds(instanceId) {
    const m = ID_RE.exec(instanceId || '');
    return m ? { vid: m[1].toUpperCase(), pid: m[2].toUpperCase() } : null;
  }

  function busOf(instanceId) {
    return /^BTH/i.test(instanceId) ? 'bluetooth' : 'usb';
  }

  function goodName(s) {
    return typeof s === 'string' && s.trim() && !GENERIC.test(s.trim());
  }

  // USB interface number (MI_00, MI_01…). The first interface is the device's main job:
  // a mouse puts its pointer on MI_00 and keyboard keys (for macros) on a later one,
  // a keyboard does the reverse. Devices without MI_ have a single interface.
  function ifaceNo(id) {
    const m = /[&\\]MI_([0-9A-F]{2})/i.exec(id || '');
    return m ? parseInt(m[1], 16) : 0;
  }

  function guessType(entries, name) {
    const nm = name || '';
    if (/keyboard|keypad/i.test(nm)) return 'keyboard';
    if (/mouse/i.test(nm)) return 'mouse';
    if (/head(set|phone)|earbud|earphone|microphone|\bmic\b|audio|sound|speaker/i.test(nm)) return 'headset';
    const classes = new Set(entries.map((e) => (e.cls || '').toLowerCase()));
    if (classes.has('media') || classes.has('audioendpoint')) return 'headset';
    const inputs = entries
      .filter((e) => /^(mouse|keyboard)$/i.test(e.cls || ''))
      .sort((a, b) => ifaceNo(a.id) - ifaceNo(b.id));
    if (inputs.length) return inputs[0].cls.toLowerCase();
    return 'other';
  }

  function kindsOf(entries) {
    const k = new Set();
    for (const e of entries) {
      const c = (e.cls || '').toLowerCase();
      if (c === 'mouse' || c === 'keyboard') k.add(c);
      if (c === 'media' || c === 'audioendpoint') k.add('headset');
    }
    return [...k];
  }

  function guessBrand(vid, texts) {
    const all = texts.join(' ');
    for (const b of BRANDS) if (b.names.test(all)) return { brand: b.id, sure: true };
    for (const b of BRANDS) {
      const kind = b.vids[vid];
      if (kind === 'brand') return { brand: b.id, sure: true };
    }
    if (vid === CMEDIA_VID) return { brand: 'bloody', sure: false, hint: 'C-Media audio chip (Bloody CM7.1 driver)' };
    for (const b of BRANDS) {
      if (b.vids[vid] === 'chip') return { brand: b.id, sure: false, hint: `chip maker ${vid} is used by ${b.name}` };
    }
    return { brand: null, sure: false };
  }

  // entries: [{ id, name, cls, mfr, desc, bat }]
  function classify(entries) {
    const groups = new Map();
    for (const e of entries || []) {
      if (!e || !e.id) continue;
      const ids = parseIds(e.id);
      // Bluetooth LE nodes carry no vendor id; group them by name.
      const key = ids ? `${ids.vid}:${ids.pid}` : /^BTH/i.test(e.id) && goodName(e.name) ? `bt:${e.name}` : null;
      if (!key) continue;
      if (!groups.has(key)) groups.set(key, { key, vid: ids && ids.vid, pid: ids && ids.pid, entries: [] });
      groups.get(key).entries.push(e);
    }

    const out = [];
    for (const g of groups.values()) {
      const descs = g.entries.map((e) => e.desc).filter(goodName);
      const names = g.entries.map((e) => e.name).filter(goodName);
      const mfrs = g.entries.map((e) => e.mfr).filter(goodName);
      // Device Manager's own name first; if that is a generic one ("HID-compliant mouse"),
      // the name the device reports about itself ("Bloody W70 Max", "2.4G Wireless Receiver").
      const name = names[0] || descs[0] || null;
      const texts = [...descs, ...names, ...mfrs];
      const b = guessBrand(g.vid, texts);
      const brandInfo = BRANDS.find((x) => x.id === b.brand);
      // A missing battery value must stay missing (Number(null) would read as 0%).
      const bats = g.entries
        .map((e) => e.bat)
        .filter((v) => v !== null && v !== undefined && v !== '' && !Array.isArray(v))
        .map(Number)
        .filter((n) => Number.isFinite(n) && n >= 0 && n <= 100);
      const bus = g.entries.some((e) => busOf(e.id) === 'bluetooth') ? 'bluetooth' : 'usb';
      const type = guessType(g.entries, name);
      out.push({
        key: g.key,
        vid: g.vid || null,
        pid: g.pid || null,
        name: name || (brandInfo && b.sure
          ? `${brandInfo.name} ${type === 'other' ? 'device' : type}`
          : `${type === 'other' ? 'USB device' : type[0].toUpperCase() + type.slice(1)} ${g.vid || ''}:${g.pid || ''}`),
        type,
        brand: b.brand,
        brandName: brandInfo ? brandInfo.name : null,
        confidence: b.brand ? (b.sure ? 'confirmed' : 'possible') : 'none',
        hint: b.hint || null,
        bus,
        battery: bats.length ? Math.max(...bats) : null,
        interfaces: g.entries.length,
        kinds: kindsOf(g.entries),
        names: [...new Set([...names, ...descs])],
      });
    }
    // Hubs, root controllers and similar never matter here.
    return out.filter((d) => !/hub|host controller|root/i.test(d.name));
  }

  const api = { BRANDS, classify, parseIds };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Detect = api;
})(typeof window !== 'undefined' ? window : globalThis);
