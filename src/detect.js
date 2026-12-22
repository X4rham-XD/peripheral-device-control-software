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
    { id: 'ewadn',    name: 'Ewadn',    names: /ewadn/i, vids: {} },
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

  function guessType(entries, name) {
    const text = (name || '') + ' ' + entries.map((e) => `${e.name || ''} ${e.desc || ''}`).join(' ');
    if (/head(set|phone)|earbud|audio|sound|speaker/i.test(text) && !/mouse|keyboard/i.test(name || '')) return 'headset';
    if (/keyboard|keypad/i.test(name || '')) return 'keyboard';
    if (/mouse/i.test(name || '')) return 'mouse';
    const classes = new Set(entries.map((e) => (e.cls || '').toLowerCase()));
    if (classes.has('media') || classes.has('audioendpoint')) return 'headset';
    // Gaming mice also expose a keyboard interface (for macros), so a mouse wins.
    if (classes.has('mouse')) return 'mouse';
    if (classes.has('keyboard')) return 'keyboard';
    return 'other';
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
      const name = descs[0] || names[0] || null;
      const texts = [...descs, ...names, ...mfrs];
      const b = guessBrand(g.vid, texts);
      const brandInfo = BRANDS.find((x) => x.id === b.brand);
      const bats = g.entries.map((e) => Number(e.bat)).filter((n) => Number.isFinite(n) && n >= 0 && n <= 100);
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
      });
    }
    // Hubs, root controllers and similar never matter here.
    return out.filter((d) => !/hub|host controller|root/i.test(d.name));
  }

  const api = { BRANDS, classify, parseIds };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Detect = api;
})(typeof window !== 'undefined' ? window : globalThis);
