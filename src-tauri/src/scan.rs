//! Lists present USB / Bluetooth devices with Windows' own tools (PowerShell
//! Get-PnpDevice), so no driver is needed. BusReportedDeviceDesc is the product
//! name the device reports itself; the {104EA319...} key is the battery level
//! Windows reads from Bluetooth devices. The raw list is classified by the page
//! (src/detect.js).

use serde::Serialize;

pub const PS_SCAN: &str = r#"
$ErrorActionPreference = 'SilentlyContinue'
$list = Get-PnpDevice -PresentOnly | Where-Object { $_.InstanceId -match '^(USB|HID|BTHENUM|BTHLE|BTHLEDEVICE)\\' }
$out = foreach ($d in $list) {
  $desc = $null; $bat = $null
  if ($d.InstanceId -match '^USB\\') {
    $desc = (Get-PnpDeviceProperty -InstanceId $d.InstanceId -KeyName 'DEVPKEY_Device_BusReportedDeviceDesc').Data
  }
  if ($d.InstanceId -match '^BTH') {
    $bat = (Get-PnpDeviceProperty -InstanceId $d.InstanceId -KeyName '{104EA319-6EE2-4701-BD47-8DDBF425BBE5} 2').Data
  }
  [pscustomobject]@{ id = $d.InstanceId; name = $d.FriendlyName; cls = $d.Class; mfr = $d.Manufacturer; desc = $desc; bat = $bat }
}
ConvertTo-Json -InputObject @($out) -Compress
"#;

#[derive(Serialize, Clone, Debug)]
pub struct Scan {
    pub supported: bool,
    pub entries: Vec<serde_json::Value>,
    pub error: Option<String>,
    pub at: u64,
}

pub fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// PowerShell's ConvertTo-Json gives an array, or a single object for one device.
pub fn parse_output(stdout: &str) -> Result<Vec<serde_json::Value>, String> {
    let t = stdout.trim().trim_start_matches('\u{feff}');
    if t.is_empty() {
        return Ok(vec![]);
    }
    match serde_json::from_str::<serde_json::Value>(t).map_err(|e| format!("Could not read scan result: {e}"))? {
        serde_json::Value::Array(a) => Ok(a),
        serde_json::Value::Null => Ok(vec![]),
        v => Ok(vec![v]),
    }
}

#[cfg(windows)]
pub fn run_powershell(script: &str, timeout: std::time::Duration) -> Result<String, String> {
    use base64::Engine;
    use std::io::Read;
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};
    let utf16: Vec<u8> = script.encode_utf16().flat_map(|u| u.to_le_bytes()).collect();
    let encoded = base64::engine::general_purpose::STANDARD.encode(utf16);
    let mut child = Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", &encoded])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
        .spawn()
        .map_err(|e| format!("Scan failed: {e}"))?;
    let mut out = child.stdout.take().unwrap();
    let reader = std::thread::spawn(move || {
        let mut s = String::new();
        let _ = out.read_to_string(&mut s);
        s
    });
    let start = std::time::Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if start.elapsed() > timeout => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("Scan failed: PowerShell took too long".into());
            }
            Ok(None) => std::thread::sleep(std::time::Duration::from_millis(50)),
            Err(e) => return Err(format!("Scan failed: {e}")),
        }
    }
    reader.join().map_err(|_| "Scan failed".to_string())
}

pub fn run() -> Scan {
    #[cfg(windows)]
    {
        match run_powershell(PS_SCAN, std::time::Duration::from_secs(20)).and_then(|o| parse_output(&o)) {
            Ok(entries) => Scan { supported: true, entries, error: None, at: now_ms() },
            Err(e) => Scan { supported: true, entries: vec![], error: Some(e), at: now_ms() },
        }
    }
    #[cfg(not(windows))]
    {
        Scan { supported: false, entries: vec![], error: Some("Device detection works on Windows only.".into()), at: now_ms() }
    }
}
