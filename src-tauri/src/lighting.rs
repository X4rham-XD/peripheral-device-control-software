//! Real RGB control through OpenRGB (https://openrgb.org, GPL-2.0).
//!
//! If OpenRGB already runs with its SDK server on, it is used. Otherwise, when the
//! user asks, the official Windows build is downloaded into the app's data folder
//! and started in the background with --server (no window).
//!
//! One worker thread owns the connection, so changes reach the device in the
//! order they were made.

use crate::openrgb::{self, Client, Device, Mode, Rgb};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

pub const OPENRGB_VERSION: &str = "1.1";
pub const OPENRGB_URL: &str = "https://codeberg.org/OpenRGB/OpenRGB/releases/download/release_1.1/OpenRGB_1.1_Windows_64_8e16de2.zip";
pub const OPENRGB_PAGE: &str = "https://openrgb.org/releases.html";

// ---------------------------------------------------------------- device facts

fn our_type(kind: u32) -> &'static str {
    match kind {
        5 | 18 => "keyboard",
        6 => "mouse",
        7 => "mousepad",
        8 | 16 => "headset",
        12 => "speaker",
        _ => "other",
    }
}

/// Our key codes (KeyboardEvent.code) and the OpenRGB LED names ("Key: ...").
fn key_names() -> &'static HashMap<String, String> {
    static MAP: OnceLock<HashMap<String, String>> = OnceLock::new();
    MAP.get_or_init(|| {
        let mut m: HashMap<String, String> = HashMap::new();
        let pairs: &[(&str, &[&str])] = &[
            ("Escape", &["Escape"]), ("PrintScreen", &["Print Screen"]), ("ScrollLock", &["Scroll Lock"]), ("Pause", &["Pause/Break"]),
            ("Backquote", &["`"]), ("Minus", &["-"]), ("Equal", &["="]), ("Backspace", &["Backspace"]), ("Insert", &["Insert"]),
            ("Home", &["Home"]), ("PageUp", &["Page Up"]), ("Tab", &["Tab"]), ("BracketLeft", &["["]), ("BracketRight", &["]"]),
            ("Backslash", &["\\ (ANSI)", "\\"]), ("Delete", &["Delete"]), ("End", &["End"]), ("PageDown", &["Page Down"]),
            ("CapsLock", &["Caps Lock"]), ("Semicolon", &[";"]), ("Quote", &["'"]), ("Enter", &["Enter", "Enter (ISO)"]),
            ("ShiftLeft", &["Left Shift"]), ("Comma", &[","]), ("Period", &["."]), ("Slash", &["/"]), ("ShiftRight", &["Right Shift"]),
            ("ArrowUp", &["Up Arrow"]), ("ControlLeft", &["Left Control"]), ("MetaLeft", &["Left Windows"]), ("AltLeft", &["Left Alt"]),
            ("Space", &["Space"]), ("AltRight", &["Right Alt"]), ("Fn", &["Right Fn", "Left Fn"]), ("ContextMenu", &["Menu"]),
            ("ControlRight", &["Right Control"]), ("ArrowLeft", &["Left Arrow"]), ("ArrowDown", &["Down Arrow"]), ("ArrowRight", &["Right Arrow"]),
        ];
        for (code, names) in pairs {
            for n in *names {
                m.insert(format!("Key: {n}"), code.to_string());
            }
        }
        for i in 1..=12 {
            m.insert(format!("Key: F{i}"), format!("F{i}"));
        }
        for i in 0..=9 {
            m.insert(format!("Key: {i}"), format!("Digit{i}"));
        }
        for c in 'A'..='Z' {
            m.insert(format!("Key: {c}"), format!("Key{c}"));
        }
        m
    })
}

pub fn led_code(led_name: &str) -> Option<&'static str> {
    key_names().get(led_name).map(|s| s.as_str())
}

fn is_effect(effect: &str, mode_name: &str) -> bool {
    let n = mode_name.trim().to_lowercase();
    match effect {
        "Static" => n == "static",
        "Breathing" => n.contains("breath"),
        "Spectrum" => n.contains("spectrum") || n.contains("color cycle") || n.contains("colour cycle") || n.contains("colorcycle")
            || n.contains("color shift") || n.contains("colour shift") || n.starts_with("cycle"),
        "Wave" => n.contains("wave") || n.contains("rainbow"),
        "Reactive" => n.contains("reactive") || n.contains("ripple") || n.contains("react"),
        "Off" => n == "off",
        _ => false,
    }
}

fn find_mode(d: &Device, effect: &str) -> Option<usize> {
    d.modes.iter().position(|m| is_effect(effect, &m.name))
}

fn direct_index(d: &Device) -> Option<usize> {
    d.modes.iter().position(|m| {
        let n = m.name.trim().to_lowercase();
        n == "direct" || n == "custom"
    })
}

/// The effects a device can really show.
pub fn effects(d: &Device) -> Vec<String> {
    let direct = direct_index(d).is_some();
    let mut out = Vec::new();
    if direct || find_mode(d, "Static").is_some() {
        out.push("Static".to_string());
    }
    if direct && d.leds.iter().any(|l| led_code(&l.name).is_some()) {
        out.push("Per-key".to_string());
    }
    for e in ["Breathing", "Spectrum", "Wave", "Reactive"] {
        if find_mode(d, e).is_some() {
            out.push(e.to_string());
        }
    }
    if !out.is_empty() {
        out.push("Off".to_string());
    }
    out
}

/// USB ID from OpenRGB's location, e.g. "HID: \\?\HID#VID_09DA&PID_79EF&MI_02#...".
pub fn usb_key(location: &str) -> Option<String> {
    let up = location.to_uppercase();
    if let Some(v) = up.find("VID_") {
        let vid = up.get(v + 4..v + 8)?;
        let rest = &up[v + 8..];
        let p = rest.find("PID_")?;
        if p <= 8 {
            let pid = rest.get(p + 4..p + 8)?;
            if vid.chars().chain(pid.chars()).all(|c| c.is_ascii_hexdigit()) {
                return Some(format!("{vid}:{pid}"));
            }
        }
    }
    // "1234:abcd" style locations
    let b = up.as_bytes();
    for i in 0..b.len().saturating_sub(8) {
        let s = &up[i..i + 9];
        let ok = s.as_bytes()[4] == b':' && s[..4].chars().chain(s[5..].chars()).all(|c| c.is_ascii_hexdigit());
        let edge = |j: usize| j >= b.len() || !b[j].is_ascii_alphanumeric();
        if ok && (i == 0 || edge(i - 1)) && edge(i + 9) {
            return Some(s.to_string());
        }
    }
    None
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Summary {
    pub index: u32,
    pub name: String,
    pub vendor: String,
    pub description: String,
    pub key: Option<String>,
    pub serial: String,
    pub location: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub effects: Vec<String>,
    pub zones: Vec<String>,
    pub leds: usize,
    pub modes: Vec<String>,
}

pub fn summarize(d: &Device, index: u32) -> Summary {
    Summary {
        index,
        name: d.name.clone(),
        vendor: d.vendor.clone(),
        description: d.description.clone(),
        key: usb_key(&d.location),
        serial: d.serial.clone(),
        location: d.location.clone(),
        kind: our_type(d.kind).to_string(),
        effects: effects(d),
        zones: d.zones.iter().map(|z| z.name.clone()).collect(),
        leds: d.leds.len(),
        modes: d.modes.iter().map(|m| m.name.clone()).collect(),
    }
}

// ---------------------------------------------------------------- planning

#[derive(Deserialize, Debug, Clone, Default)]
#[serde(default)]
pub struct Spec {
    pub effect: String,
    pub color: Option<String>,
    pub brightness: Option<f64>,
    pub speed: Option<f64>,
    pub keys: HashMap<String, String>,
    pub zones: HashMap<String, bool>,
    /// Increases with every change made in the app; an older one never overwrites a newer one.
    pub seq: u64,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Op {
    /// Switch to Direct (per-LED) mode.
    Direct,
    Mode { id: usize, speed: Option<u32>, brightness: Option<u32>, colors: Option<Vec<Rgb>>, color_mode: Option<u32> },
    Leds(Vec<Rgb>),
}

pub const BLACK: Rgb = Rgb { r: 0, g: 0, b: 0 };

pub fn hex_rgb(hex: &str, k: f64) -> Rgb {
    let h: String = hex.trim().trim_start_matches('#').chars().take(6).collect();
    // Anything that is not a hex colour is treated as black.
    let n = if h.chars().all(|c| c.is_ascii_hexdigit()) { u32::from_str_radix(&format!("{h:0<6}"), 16).unwrap_or(0) } else { 0 };
    let f = |v: u32| ((v as f64) * k).round().clamp(0.0, 255.0) as u8;
    Rgb { r: f((n >> 16) & 255), g: f((n >> 8) & 255), b: f(n & 255) }
}

/// Maps 0..100 onto a mode's own range (which may run backwards: some devices use
/// a lower number for faster).
fn scale(pct: f64, a: u32, b: u32) -> Option<u32> {
    if a == b {
        return None;
    }
    let p = pct.clamp(0.0, 100.0) / 100.0;
    Some((a as f64 + (b as f64 - a as f64) * p).round() as u32)
}

/// What to send for one lighting setting, or why it cannot be done.
pub fn plan(d: &Device, spec: &Spec) -> Result<Vec<Op>, String> {
    let effect = if spec.effect.is_empty() { "Static" } else { spec.effect.as_str() };
    if !effects(d).iter().any(|e| e == effect) {
        return Err(format!("{} has no {} effect", d.name, effect));
    }
    let b = spec.brightness.unwrap_or(100.0).clamp(0.0, 100.0);
    let color = spec.color.as_deref().unwrap_or("#FF3B30");

    // LED colours for Direct mode, with switched-off zones dark.
    let led_colors = |f: &dyn Fn(usize) -> Rgb| -> Vec<Rgb> {
        let mut out = Vec::with_capacity(d.leds.len());
        for z in &d.zones {
            let off = spec.zones.get(&z.name) == Some(&false);
            for _ in 0..z.leds_count {
                let i = out.len();
                out.push(if off { BLACK } else { f(i) });
            }
        }
        while out.len() < d.leds.len() {
            let i = out.len();
            out.push(f(i));
        }
        out.truncate(d.leds.len());
        out
    };
    let direct = direct_index(d);

    if effect == "Per-key" {
        let colors = led_colors(&|i| match d.leds.get(i).and_then(|l| led_code(&l.name)).and_then(|c| spec.keys.get(c)) {
            Some(hex) => hex_rgb(hex, b / 100.0),
            None => BLACK,
        });
        return Ok(vec![Op::Direct, Op::Leds(colors)]);
    }
    if effect == "Static" && direct.is_some() {
        let c = hex_rgb(color, b / 100.0);
        return Ok(vec![Op::Direct, Op::Leds(led_colors(&|_| c))]);
    }
    if effect == "Off" {
        if let Some(id) = find_mode(d, "Off") {
            return Ok(vec![Op::Mode { id, speed: None, brightness: None, colors: None, color_mode: None }]);
        }
        if direct.is_some() {
            return Ok(vec![Op::Direct, Op::Leds(led_colors(&|_| BLACK))]);
        }
        let id = find_mode(d, "Static").ok_or("no Static mode")?;
        let n = d.modes[id].colors.len().max(1);
        return Ok(vec![Op::Mode { id, speed: None, brightness: None, colors: Some(vec![BLACK; n]), color_mode: None }]);
    }
    // A hardware effect (or Static without Direct).
    let id = find_mode(d, effect).ok_or_else(|| format!("{} has no {} effect", d.name, effect))?;
    let m = &d.modes[id];
    let has_brightness = m.flags & openrgb::MODE_FLAG_HAS_BRIGHTNESS != 0 && m.brightness_min != m.brightness_max;
    let speed = if m.flags & openrgb::MODE_FLAG_HAS_SPEED != 0 { scale(spec.speed.unwrap_or(50.0), m.speed_min, m.speed_max) } else { None };
    let brightness = if has_brightness { scale(b, m.brightness_min, m.brightness_max) } else { None };
    let (colors, color_mode) = if m.colors_max > 0 || !m.colors.is_empty() {
        let n = m.colors.len().max(m.colors_min as usize).max(1);
        let c = hex_rgb(color, if has_brightness { 1.0 } else { b / 100.0 });
        let cm = if m.flags & openrgb::MODE_FLAG_HAS_MODE_SPECIFIC_COLOR != 0 { Some(openrgb::MODE_COLORS_MODE_SPECIFIC) } else { None };
        (Some(vec![c; n]), cm)
    } else {
        (None, None)
    };
    Ok(vec![Op::Mode { id, speed, brightness, colors, color_mode }])
}

/// Sends a plan through the client.
pub fn execute(c: &mut Client, index: u32, d: &Device, ops: &[Op]) -> std::io::Result<()> {
    for op in ops {
        match op {
            Op::Direct => c.set_custom_mode(index)?,
            Op::Leds(colors) => c.update_leds(index, colors)?,
            Op::Mode { id, speed, brightness, colors, color_mode } => {
                let mut m: Mode = d.modes[*id].clone();
                if let Some(v) = speed { m.speed = *v; }
                if let Some(v) = brightness { m.brightness = *v; }
                if let Some(v) = colors { m.colors = v.clone(); }
                if let Some(v) = color_mode { m.color_mode = *v; }
                c.update_mode(index, *id, &m)?;
            }
        }
    }
    Ok(())
}

// ---------------------------------------------------------------- the worker

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub state: String,
    pub error: Option<String>,
    pub progress: Option<String>,
    pub installed: bool,
    pub version: Option<String>,
    pub sha256: Option<String>,
    pub own_server: bool,
    pub devices: Vec<Summary>,
    pub source: String,
    pub page: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
struct InstallMeta {
    version: String,
    url: String,
    sha256: String,
    exe: PathBuf,
    at: u64,
}

pub type Download = Arc<dyn Fn(&str) -> Result<Vec<u8>, String> + Send + Sync>;

enum Cmd {
    Connect(bool, Sender<Status>),
    Rescan(Sender<Status>),
    Install(Sender<Status>),
    Apply(u32, Spec, Sender<Result<(), String>>),
    Stop(Sender<()>),
}

#[derive(Clone)]
pub struct Lighting {
    tx: Sender<Cmd>,
    status: Arc<Mutex<Status>>,
    child: Arc<Mutex<Option<Child>>>,
}

struct Worker {
    dir: PathBuf,
    port: u16,
    download: Download,
    on_change: Arc<dyn Fn(Status) + Send + Sync>,
    status: Arc<Mutex<Status>>,
    client: Option<Client>,
    child: Arc<Mutex<Option<Child>>>,
    devices: Vec<Device>,
    last_seq: HashMap<u32, u64>,
}

impl Lighting {
    pub fn start(dir: PathBuf, port: u16, download: Download, on_change: Arc<dyn Fn(Status) + Send + Sync>) -> Lighting {
        let status = Arc::new(Mutex::new(Status::default()));
        let (tx, rx) = mpsc::channel::<Cmd>();
        let child = Arc::new(Mutex::new(None));
        let mut w = Worker { dir, port, download, on_change, status: status.clone(), client: None, child: child.clone(), devices: Vec::new(), last_seq: HashMap::new() };
        w.set(|s| s.state = "idle".into());
        std::thread::Builder::new()
            .name("lighting".into())
            .spawn(move || loop {
                match rx.recv_timeout(Duration::from_secs(5)) {
                    Ok(Cmd::Connect(start, reply)) => { let _ = reply.send(w.connect(start)); }
                    Ok(Cmd::Rescan(reply)) => { let _ = reply.send(w.rescan()); }
                    Ok(Cmd::Install(reply)) => { let _ = reply.send(w.install()); }
                    Ok(Cmd::Apply(i, spec, reply)) => { let _ = reply.send(w.apply(i, &spec)); }
                    Ok(Cmd::Stop(reply)) => { w.stop(); let _ = reply.send(()); break; }
                    Err(RecvTimeoutError::Timeout) => w.watch(),
                    Err(RecvTimeoutError::Disconnected) => { w.stop(); break; }
                }
            })
            .expect("lighting thread");
        Lighting { tx, status, child }
    }

    pub fn status(&self) -> Status {
        self.status.lock().unwrap().clone()
    }
    fn ask<T>(&self, make: impl FnOnce(Sender<T>) -> Cmd, fallback: T) -> T {
        let (tx, rx) = mpsc::channel();
        if self.tx.send(make(tx)).is_err() {
            return fallback;
        }
        rx.recv().unwrap_or(fallback)
    }
    pub fn connect(&self, start: bool) -> Status {
        self.ask(|r| Cmd::Connect(start, r), self.status())
    }
    pub fn rescan(&self) -> Status {
        self.ask(Cmd::Rescan, self.status())
    }
    pub fn install(&self) -> Status {
        self.ask(Cmd::Install, self.status())
    }
    pub fn apply(&self, index: u32, spec: Spec) -> Result<(), String> {
        self.ask(|r| Cmd::Apply(index, spec, r), Err("Lighting engine stopped".into()))
    }
    /// Stops OpenRGB if the app started it, even while the worker is busy.
    pub fn stop(&self) {
        kill(&self.child);
        let (tx, rx) = mpsc::channel();
        if self.tx.send(Cmd::Stop(tx)).is_ok() {
            let _ = rx.recv_timeout(Duration::from_secs(2));
        }
    }
}

fn kill(child: &Mutex<Option<Child>>) {
    if let Some(mut c) = child.lock().unwrap().take() {
        let _ = c.kill();
        let _ = c.wait();
    }
}

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

impl Worker {
    fn set(&mut self, f: impl FnOnce(&mut Status)) {
        let meta = self.meta();
        let installed = meta.as_ref().map(|m| m.exe.exists()).unwrap_or(false);
        let mut s = self.status.lock().unwrap();
        f(&mut s);
        s.installed = installed;
        s.version = meta.as_ref().map(|m| m.version.clone());
        s.sha256 = meta.as_ref().map(|m| m.sha256.clone());
        s.own_server = self.child.lock().unwrap().is_some();
        s.source = OPENRGB_URL.into();
        s.page = OPENRGB_PAGE.into();
    }
    fn snapshot(&self) -> Status {
        self.status.lock().unwrap().clone()
    }
    fn changed(&self) {
        (self.on_change)(self.snapshot());
    }

    fn meta_file(&self) -> PathBuf {
        self.dir.join("install.json")
    }
    fn meta(&self) -> Option<InstallMeta> {
        serde_json::from_str(&std::fs::read_to_string(self.meta_file()).ok()?).ok()
    }

    fn try_connect(&mut self) -> bool {
        match Client::connect(self.port, Duration::from_millis(1500)) {
            Ok(c) => { self.client = Some(c); true }
            Err(_) => false,
        }
    }

    fn load(&mut self) -> std::io::Result<()> {
        let c = self.client.as_mut().ok_or_else(|| std::io::Error::other("not connected"))?;
        let list = c.devices()?;
        c.list_changed = false;
        let sums = list.iter().enumerate().map(|(i, d)| summarize(d, i as u32)).collect();
        self.devices = list;
        self.set(|s| s.devices = sums);
        Ok(())
    }

    fn lost(&mut self) {
        self.client = None;
        self.devices.clear();
        self.set(|s| { s.state = "idle".into(); s.devices.clear(); });
    }

    fn connect(&mut self, start: bool) -> Status {
        if self.client.is_some() {
            return self.snapshot();
        }
        self.set(|s| { s.state = "connecting".into(); s.error = None; });
        if !self.try_connect() {
            let installed = self.meta().map(|m| m.exe.exists()).unwrap_or(false);
            if !start || !installed {
                self.set(|s| s.state = "idle".into());
                return self.snapshot();
            }
            if let Err(e) = self.start_server() {
                self.set(|s| { s.state = "error".into(); s.error = Some(e); });
                return self.snapshot();
            }
            // The first start looks at every USB device, so give it time.
            let until = Instant::now() + Duration::from_secs(45);
            loop {
                if self.try_connect() {
                    break;
                }
                let exited = self.child.lock().unwrap().as_mut().map(|c| c.try_wait().ok().flatten().is_some()).unwrap_or(true);
                if exited || Instant::now() > until {
                    kill(&self.child);
                    self.set(|s| { s.state = "error".into(); s.error = Some("OpenRGB did not start. Open it once by hand to check it works.".into()); });
                    return self.snapshot();
                }
                std::thread::sleep(Duration::from_millis(1200));
            }
        }
        match self.load() {
            Ok(()) => self.set(|s| s.state = "connected".into()),
            Err(e) => { self.lost(); self.set(|s| s.error = Some(format!("OpenRGB: {e}"))); }
        }
        self.snapshot()
    }

    fn rescan(&mut self) -> Status {
        if self.client.is_none() {
            return self.connect(true);
        }
        if self.client.as_mut().unwrap().rescan().is_err() {
            self.lost();
            return self.snapshot();
        }
        std::thread::sleep(Duration::from_secs(4));
        if self.load().is_err() {
            self.lost();
        }
        self.snapshot()
    }

    /// Every few seconds: notice devices being plugged in or out, or OpenRGB closing.
    fn watch(&mut self) {
        let Some(c) = self.client.as_mut() else { return };
        match c.count() {
            Ok(n) => {
                if c.list_changed || n as usize != self.devices.len() {
                    if self.load().is_err() { self.lost(); }
                    self.changed();
                }
            }
            Err(_) => { self.lost(); self.changed(); }
        }
    }

    fn start_server(&mut self) -> Result<(), String> {
        // Ours is already running (still looking for devices): just wait for it.
        if let Some(c) = self.child.lock().unwrap().as_mut() {
            if c.try_wait().ok().flatten().is_none() {
                return Ok(());
            }
        }
        let m = self.meta().ok_or("OpenRGB is not installed")?;
        let mut cmd = Command::new(&m.exe);
        cmd.args(["--server", "--server-host", "127.0.0.1", "--server-port", &self.port.to_string(), "--localconfig", "--noautoconnect"])
            .current_dir(m.exe.parent().unwrap_or(Path::new(".")))
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }
        let started = cmd.spawn().map_err(|e| format!("Could not start OpenRGB: {e}"))?;
        *self.child.lock().unwrap() = Some(started);
        Ok(())
    }

    fn stop(&mut self) {
        self.client = None;
        kill(&self.child);
    }

    fn install(&mut self) -> Status {
        self.set(|s| { s.state = "installing".into(); s.error = None; s.progress = Some("Downloading OpenRGB…".into()); });
        self.changed();
        let result = (|| -> Result<(), String> {
            if !cfg!(windows) {
                return Err("Installing OpenRGB from here works on Windows only.".into());
            }
            let buf = (self.download)(OPENRGB_URL)?;
            if buf.len() < 1_000_000 || !buf.starts_with(b"PK\x03\x04") {
                return Err("The download was not a valid OpenRGB package.".into());
            }
            let sha256: String = Sha256::digest(&buf).iter().map(|b| format!("{b:02x}")).collect();
            self.set(|s| s.progress = Some("Unpacking…".into()));
            let dest = self.dir.join(format!("OpenRGB-{OPENRGB_VERSION}"));
            extract_zip(&buf, &dest)?;
            let exe = find_file(&dest, "openrgb.exe", 3).ok_or("OpenRGB.exe was not in the package.")?;
            let meta = InstallMeta { version: OPENRGB_VERSION.into(), url: OPENRGB_URL.into(), sha256, exe, at: now_ms() };
            std::fs::create_dir_all(&self.dir).map_err(|e| e.to_string())?;
            std::fs::write(self.meta_file(), serde_json::to_vec_pretty(&meta).unwrap()).map_err(|e| e.to_string())?;
            Ok(())
        })();
        match result {
            Ok(()) => {
                self.set(|s| s.progress = None);
                self.connect(true)
            }
            Err(e) => {
                self.set(|s| { s.state = "error".into(); s.error = Some(e); s.progress = None; });
                self.snapshot()
            }
        }
    }

    fn apply(&mut self, index: u32, spec: &Spec) -> Result<(), String> {
        if spec.seq != 0 {
            let last = self.last_seq.entry(index).or_insert(0);
            if spec.seq < *last {
                return Ok(()); // a newer setting was already sent
            }
            *last = spec.seq;
        }
        let c = self.client.as_mut().ok_or("Lighting engine is not connected")?;
        let d = match c.device(index) {
            Ok(d) => d,
            Err(e) => { self.lost(); self.changed(); return Err(format!("Lighting engine: {e}")); }
        };
        let ops = plan(&d, spec)?;
        let c = self.client.as_mut().unwrap();
        if let Err(e) = execute(c, index, &d, &ops) {
            self.lost();
            self.changed();
            return Err(format!("Lighting engine: {e}"));
        }
        Ok(())
    }
}

/// Unpacks a zip, refusing paths that would land outside `dest`.
pub fn extract_zip(buf: &[u8], dest: &Path) -> Result<(), String> {
    let mut z = zip::ZipArchive::new(std::io::Cursor::new(buf)).map_err(|e| format!("Bad OpenRGB package: {e}"))?;
    for i in 0..z.len() {
        let mut f = z.by_index(i).map_err(|e| e.to_string())?;
        let Some(rel) = f.enclosed_name() else { continue };
        let out = dest.join(rel);
        if f.is_dir() {
            std::fs::create_dir_all(&out).map_err(|e| e.to_string())?;
        } else {
            if let Some(p) = out.parent() {
                std::fs::create_dir_all(p).map_err(|e| e.to_string())?;
            }
            let mut w = std::fs::File::create(&out).map_err(|e| e.to_string())?;
            std::io::copy(&mut f, &mut w).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

pub fn find_file(dir: &Path, name_lower: &str, depth: u32) -> Option<PathBuf> {
    let entries: Vec<_> = std::fs::read_dir(dir).ok()?.flatten().collect();
    for e in &entries {
        if e.file_type().ok()?.is_file() && e.file_name().to_string_lossy().to_lowercase() == name_lower {
            return Some(e.path());
        }
    }
    if depth > 0 {
        for e in &entries {
            if e.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                if let Some(f) = find_file(&e.path(), name_lower, depth - 1) {
                    return Some(f);
                }
            }
        }
    }
    None
}
