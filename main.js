const { app, BrowserWindow, ipcMain, Notification, net } = require('electron');
const { execFile } = require('child_process');
const path = require('path');
const { classify } = require('./src/detect.js');
const { Models } = require('./lib/models.js');
const { Lighting } = require('./lib/lighting.js');

// Background downloads (no window): model lists and the OpenRGB lighting engine.
async function download(url, { timeout = 30000 } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await net.fetch(url, { signal: ctl.signal, headers: { 'User-Agent': 'BloodyControl' } });
    if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`);
    return Buffer.from(await r.arrayBuffer());
  } finally { clearTimeout(t); }
}
let models = null;
let lighting = null;

let win;
let lastScan = { supported: process.platform === 'win32', devices: [], error: null, at: 0 };
let scanning = false;

// Lists present USB / Bluetooth devices with Windows' own tools, so no driver
// or native module is needed. BusReportedDeviceDesc is the product name the
// device itself reports (e.g. "Bloody W70 Max"); the {104EA319...} key is the
// battery level Windows reads from Bluetooth devices.
const PS_SCAN = `
$ErrorActionPreference = 'SilentlyContinue'
$list = Get-PnpDevice -PresentOnly | Where-Object { $_.InstanceId -match '^(USB|HID|BTHENUM|BTHLE|BTHLEDEVICE)\\\\' }
$out = foreach ($d in $list) {
  $desc = $null; $bat = $null
  if ($d.InstanceId -match '^USB\\\\') {
    $desc = (Get-PnpDeviceProperty -InstanceId $d.InstanceId -KeyName 'DEVPKEY_Device_BusReportedDeviceDesc').Data
  }
  if ($d.InstanceId -match '^BTH') {
    $bat = (Get-PnpDeviceProperty -InstanceId $d.InstanceId -KeyName '{104EA319-6EE2-4701-BD47-8DDBF425BBE5} 2').Data
  }
  [pscustomobject]@{ id = $d.InstanceId; name = $d.FriendlyName; cls = $d.Class; mfr = $d.Manufacturer; desc = $desc; bat = $bat }
}
ConvertTo-Json -InputObject @($out) -Compress
`;

function runScan() {
  if (process.platform !== 'win32') {
    lastScan = { supported: false, devices: [], error: 'Device detection works on Windows only.', at: Date.now() };
    return Promise.resolve(lastScan);
  }
  if (scanning) return Promise.resolve(lastScan);
  scanning = true;
  const encoded = Buffer.from(PS_SCAN, 'utf16le').toString('base64');
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { windowsHide: true, timeout: 20000, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout) => {
        scanning = false;
        if (err) {
          lastScan = { ...lastScan, error: `Scan failed: ${err.message}`, at: Date.now() };
        } else {
          try {
            const raw = JSON.parse(stdout.trim() || '[]');
            lastScan = { supported: true, devices: classify(Array.isArray(raw) ? raw : [raw]), error: null, at: Date.now() };
          } catch (e) {
            lastScan = { ...lastScan, error: `Could not read scan result: ${e.message}`, at: Date.now() };
          }
        }
        if (win && !win.isDestroyed()) win.webContents.send('devices:update', lastScan);
        resolve(lastScan);
      }
    );
  });
}

// Pointer speed (1-20, the slider in Windows mouse settings) and "Enhance pointer
// precision" (acceleration), read and written through SystemParametersInfo.
const PS_MOUSE = (action) => `
$ErrorActionPreference = 'Stop'
Add-Type -Namespace BC -Name Spi -MemberDefinition @'
[DllImport("user32.dll", SetLastError = true)] public static extern bool SystemParametersInfo(uint a, uint p, ref int v, uint f);
[DllImport("user32.dll", SetLastError = true)] public static extern bool SystemParametersInfo(uint a, uint p, IntPtr v, uint f);
[DllImport("user32.dll", SetLastError = true)] public static extern bool SystemParametersInfo(uint a, uint p, int[] v, uint f);
'@
${action}
$speed = 0; [void][BC.Spi]::SystemParametersInfo(0x70, 0, [ref]$speed, 0)
$acc = New-Object int[] 3; [void][BC.Spi]::SystemParametersInfo(0x03, 0, $acc, 0)
ConvertTo-Json -Compress @{ speed = $speed; accel = ($acc[2] -ne 0) }
`;

function runPs(script) {
  return new Promise((resolve, reject) => {
    if (process.platform !== 'win32') return reject(new Error('Windows only'));
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { windowsHide: true, timeout: 20000 }, (err, stdout) => {
        if (err) return reject(err);
        try { resolve(JSON.parse(stdout.trim())); } catch (e) { reject(e); }
      });
  });
}

function mouseGet() {
  return runPs(PS_MOUSE(''));
}

// 0x71 SPI_SETMOUSESPEED, 0x04 SPI_SETMOUSE; flags 3 = save to the user profile and tell other apps.
function mouseSet({ speed, accel }) {
  const parts = [];
  if (Number.isInteger(speed) && speed >= 1 && speed <= 20) parts.push(`[void][BC.Spi]::SystemParametersInfo(0x71, 0, [IntPtr]${speed}, 3)`);
  if (typeof accel === 'boolean') parts.push(`$a = [int[]]@(${accel ? '6,10,1' : '0,0,0'}); [void][BC.Spi]::SystemParametersInfo(0x04, 0, $a, 3)`);
  return runPs(PS_MOUSE(parts.join('\n')));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 880,
    minWidth: 1180,
    minHeight: 740,
    frame: false,
    backgroundColor: '#3D0808',
    title: 'Bloody Control',
    icon: path.join(__dirname, 'src', 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
}

ipcMain.handle('window:minimize', () => win.minimize());
ipcMain.handle('window:maximize', () => (win.isMaximized() ? win.unmaximize() : win.maximize()));
ipcMain.handle('window:close', () => win.close());
ipcMain.handle('devices:scan', () => runScan());
ipcMain.handle('devices:last', () => lastScan);
ipcMain.handle('mouse:get', () => mouseGet().catch((e) => ({ error: e.message })));
ipcMain.handle('mouse:set', (_e, v) => mouseSet(v || {}).catch((e) => ({ error: e.message })));
ipcMain.handle('app:setLoginItem', (_e, on) => {
  app.setLoginItemSettings({ openAtLogin: !!on });
  return app.getLoginItemSettings().openAtLogin;
});
ipcMain.handle('app:getLoginItem', () => app.getLoginItemSettings().openAtLogin);
ipcMain.handle('app:notify', (_e, title, body) => {
  if (Notification.isSupported()) new Notification({ title, body }).show();
});

ipcMain.handle('models:lookup', (_e, keys) => (models ? models.lookupAll(Array.isArray(keys) ? keys.slice(0, 200) : []) : {}));
ipcMain.handle('models:refresh', async () => {
  const r = await models.refresh(true);
  return r;
});
ipcMain.handle('rgb:status', () => lighting.status());
ipcMain.handle('rgb:connect', (_e, opts) => lighting.connect(opts || {}).catch((e) => ({ ...lighting.status(), error: e.message })));
ipcMain.handle('rgb:rescan', () => lighting.rescan().catch((e) => ({ ...lighting.status(), error: e.message })));
ipcMain.handle('rgb:install', async () => {
  const st = await lighting.install().catch(() => lighting.status());
  lighting.onChange(lighting.status());
  return st;
});
ipcMain.handle('rgb:apply', (_e, index, spec) => lighting.apply(index, spec || {}).catch((e) => ({ error: e.message })));

app.whenReady().then(() => {
  const data = app.getPath('userData');
  models = new Models({
    cacheDir: path.join(data, 'cache'),
    bundled: path.join(__dirname, 'data', 'models.json'),
    fetchText: async (url) => (await download(url)).toString('utf8'),
  });
  // Weekly refresh of the model lists; tell the window when new names arrive.
  models.refresh().then((r) => { if (r.updated && win) win.webContents.send('models:updated'); });
  lighting = new Lighting({
    dir: path.join(data, 'openrgb'),
    fetchBuffer: (url) => download(url, { timeout: 600000 }),
    Client: require('openrgb-sdk').Client,
    onChange: (st) => { if (win && !win.isDestroyed()) win.webContents.send('rgb:update', st); },
  });
  // Connect to OpenRGB if it is already running or was installed from the app.
  lighting.connect({ start: true }).then((st) => { if (win) win.webContents.send('rgb:update', st); });
  createWindow();
  runScan();
  // Re-scan every few seconds so plugging / unplugging shows up on its own.
  setInterval(runScan, 5000);
});
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => { if (lighting) lighting.stop(); });
