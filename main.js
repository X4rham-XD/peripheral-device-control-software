const { app, BrowserWindow, ipcMain, Notification } = require('electron');
const { execFile } = require('child_process');
const path = require('path');
const { classify } = require('./src/detect.js');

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

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 880,
    minWidth: 1180,
    minHeight: 740,
    frame: false,
    backgroundColor: '#3D0808',
    title: 'Bloody Control',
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
ipcMain.handle('app:setLoginItem', (_e, on) => {
  app.setLoginItemSettings({ openAtLogin: !!on });
  return app.getLoginItemSettings().openAtLogin;
});
ipcMain.handle('app:getLoginItem', () => app.getLoginItemSettings().openAtLogin);
ipcMain.handle('app:notify', (_e, title, body) => {
  if (Notification.isSupported()) new Notification({ title, body }).show();
});

app.whenReady().then(() => {
  createWindow();
  runScan();
  // Re-scan every few seconds so plugging / unplugging shows up on its own.
  setInterval(runScan, 5000);
});
app.on('window-all-closed', () => app.quit());
