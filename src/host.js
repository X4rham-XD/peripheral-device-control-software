// Bridge between the page and the Rust side of the app (src-tauri). It gives the
// page the same window.host it always used, so the rest of the interface does not
// care what runs underneath.
(function () {
  const T = window.__TAURI__;
  if (!T || !T.core) return; // opened in a plain browser: the page runs without a host

  const call = (cmd, args) => T.core.invoke(cmd, args);
  const msg = (e) => (e && e.message) || String(e);
  // Calls the page expects to answer { error } instead of throwing.
  const soft = (p) => p.catch((e) => ({ error: msg(e) }));
  const on = (event, fn) => { T.event.listen(event, (e) => fn(e.payload)); };
  // Raw Device Manager entries become the device list here, with the same rules as before.
  const withDevices = (s) => s && ({ ...s, devices: Detect.classify(s.entries || []) });
  let seq = 0;

  window.host = {
    minimize: () => call('window_minimize'),
    maximize: () => call('window_maximize'),
    close: () => { if (window.Store && Store.state) Store.flush(); return call('window_close'); },
    scanDevices: () => call('devices_scan').then(withDevices),
    lastScan: () => call('devices_last').then(withDevices),
    onDevices: (fn) => on('devices:update', (s) => fn(withDevices(s))),
    mouseGet: () => soft(call('mouse_get')),
    mouseSet: (v) => soft(call('mouse_set', { change: v || {} })),
    setLoginItem: (on) => call('set_login_item', { on: !!on }).catch(() => false),
    getLoginItem: () => call('get_login_item').catch(() => false),
    notify: (title, body) => call('notify', { title: String(title || ''), body: String(body || '') }).catch(() => {}),
    saveExport: (name, text) => call('save_export', { name: String(name), text: String(text) }),
    lookupModels: (keys) => call('models_lookup', { keys: Array.isArray(keys) ? keys.slice(0, 200) : [] }).catch(() => ({})),
    refreshModels: () => call('models_refresh').catch((e) => ({ updated: 0, failed: [msg(e)] })),
    onModels: (fn) => on('models:updated', () => fn()),
    rgbStatus: () => call('rgb_status'),
    rgbConnect: (opts) => call('rgb_connect', { start: !opts || opts.start !== false }),
    rgbRescan: () => call('rgb_rescan'),
    rgbInstall: () => call('rgb_install'),
    rgbApply: (index, spec) => soft(call('rgb_apply', { index, spec: { ...(spec || {}), seq: ++seq } }).then(() => ({ ok: true }))),
    onRgb: (fn) => on('rgb:update', fn),
    vendorApps: () => call('vendor_apps').catch(() => []),
    vendorOpen: (id) => soft(call('vendor_open', { id: String(id) }).then(() => ({ ok: true }))),
  };
})();
