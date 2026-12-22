// Looks up the exact model of a USB device from its vendor and product ID.
// Runs in the main process: downloads happen in the background with no window.
//
// Sources, best first:
//  1. models.json: USB IDs of every device OpenRGB can light (names from OpenRGB's code).
//     A copy ships with the app; a newer one is fetched from this project's repository.
//  2. usb.ids: the public USB ID database (github.com/usbids/usbids).
const fs = require('fs');
const path = require('path');

const MODELS_URL = 'https://raw.githubusercontent.com/X4rham-XD/peripheral-device-control-software/main/data/models.json';
const USBIDS_URL = 'https://raw.githubusercontent.com/usbids/usbids/master/usb.ids';
const MAX_AGE = 7 * 24 * 3600 * 1000;

function parseUsbIds(text) {
  const vendors = {}; const products = {};
  let v = null;
  for (const line of text.split(/\r?\n/)) {
    if (!line || line[0] === '#') continue;
    if (/^C /.test(line)) break; // device classes start here, the ID list is over
    let m = /^([0-9a-f]{4})\s+(.+)$/i.exec(line);
    if (m) { v = m[1].toUpperCase(); vendors[v] = m[2].trim(); continue; }
    m = /^\t([0-9a-f]{4})\s+(.+)$/i.exec(line);
    if (m && v) products[`${v}:${m[1].toUpperCase()}`] = m[2].trim();
  }
  return { vendors, products };
}

// True for names that say nothing about the model ("2.4G Wireless Receiver", "USB Gaming Mouse").
function isGeneric(name) {
  if (!name) return true;
  const rest = name
    .replace(/\b(usb|hid|wireless|2\.4\s?g(hz)?|gaming|optical|composite|receiver|dongle|device|keyboard|mouse|headset|headphones?|audio|input|controller|adapter|interface|pnp|sound|compliant|consumer|control|microphone|mic|speakers?|earphones?|earbuds?|and|for|with|rgb|mechanical)\b/gi, '')
    .replace(/[\s\-/&,.()]+/g, '');
  return rest.length === 0;
}

class Models {
  constructor({ cacheDir, bundled, fetchText }) {
    this.cacheDir = cacheDir;
    this.fetchText = fetchText; // (url) => Promise<string>
    this.db = readJson(bundled) || { models: {} };
    this.ids = null;
    this.refreshing = null;
    const cached = readJson(path.join(cacheDir, 'models.json'));
    if (cached && cached.models && (cached.built || '') >= (this.db.built || '')) this.db = cached;
    const ids = readText(path.join(cacheDir, 'usb.ids'));
    if (ids) this.ids = parseUsbIds(ids);
  }

  // Downloads newer copies when the cached ones are older than a week (or missing).
  refresh(force = false) {
    if (this.refreshing) return this.refreshing;
    const stale = (f) => { try { return force || Date.now() - fs.statSync(f).mtimeMs > MAX_AGE; } catch { return true; } };
    const jobs = [];
    const mFile = path.join(this.cacheDir, 'models.json');
    const iFile = path.join(this.cacheDir, 'usb.ids');
    if (stale(mFile)) jobs.push(this.fetchText(MODELS_URL).then((t) => {
      const j = JSON.parse(t);
      if (!j || typeof j.models !== 'object') throw new Error('bad models.json');
      write(mFile, t);
      if ((j.built || '') >= (this.db.built || '')) this.db = j;
    }));
    if (stale(iFile)) jobs.push(this.fetchText(USBIDS_URL).then((t) => {
      const parsed = parseUsbIds(t);
      if (Object.keys(parsed.products).length < 1000) throw new Error('bad usb.ids');
      write(iFile, t);
      this.ids = parsed;
    }));
    this.refreshing = Promise.allSettled(jobs).then((r) => {
      this.refreshing = null;
      const failed = r.filter((x) => x.status === 'rejected').map((x) => String(x.reason && x.reason.message || x.reason));
      return { updated: r.length - failed.length, failed };
    });
    return this.refreshing;
  }

  // key "VVVV:PPPP" -> { model, models, type, rgb, vendor, source } or null
  lookup(key) {
    if (!/^[0-9A-F]{4}:[0-9A-F]{4}$/.test(key)) return null;
    const vendor = this.ids && this.ids.vendors[key.slice(0, 4)] || null;
    const e = this.db.models && this.db.models[key];
    if (e && e.names && e.names.length) {
      return { model: e.names[0], models: e.names.slice(), type: e.type !== 'other' ? e.type : null, rgb: !!e.rgb, vendor, source: 'OpenRGB device list' };
    }
    const p = this.ids && this.ids.products[key];
    if (p && !isGeneric(p)) return { model: p, models: [p], type: null, rgb: false, vendor, source: 'USB ID database' };
    return vendor ? { model: null, models: [], type: null, rgb: false, vendor, source: 'USB ID database' } : null;
  }

  lookupAll(keys) {
    const out = {};
    for (const k of keys) { const r = this.lookup(k); if (r) out[k] = r; }
    return out;
  }
}

function readJson(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } }
function readText(f) { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } }
function write(f, t) { fs.mkdirSync(path.dirname(f), { recursive: true }); const tmp = f + '.tmp'; fs.writeFileSync(tmp, t); fs.renameSync(tmp, f); }

module.exports = { Models, parseUsbIds, isGeneric, MODELS_URL, USBIDS_URL };
