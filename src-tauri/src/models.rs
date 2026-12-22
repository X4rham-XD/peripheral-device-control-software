//! Exact model of a USB device from its vendor and product ID. Downloads run in
//! the background; nothing is shown on screen.
//!
//! Sources, best first:
//!  1. models.json: USB IDs of every device OpenRGB can light (names from OpenRGB's
//!     code). A copy is built into the app; a newer one is fetched from this
//!     project's repository.
//!  2. usb.ids: the public USB ID database (github.com/usbids/usbids).

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

pub const MODELS_URL: &str = "https://raw.githubusercontent.com/X4rham-XD/peripheral-device-control-software/main/data/models.json";
pub const USBIDS_URL: &str = "https://raw.githubusercontent.com/usbids/usbids/master/usb.ids";
const MAX_AGE: Duration = Duration::from_secs(7 * 24 * 3600);
pub const BUNDLED: &str = include_str!("../../data/models.json");

#[derive(Deserialize, Clone, Debug, Default)]
pub struct Entry {
    #[serde(default)]
    pub names: Vec<String>,
    #[serde(default, rename = "type")]
    pub kind: String,
    #[serde(default)]
    pub rgb: bool,
}

#[derive(Deserialize, Clone, Debug, Default)]
pub struct Db {
    #[serde(default)]
    pub built: String,
    #[serde(default)]
    pub models: HashMap<String, Entry>,
}

#[derive(Default, Debug)]
pub struct UsbIds {
    pub vendors: HashMap<String, String>,
    pub products: HashMap<String, String>,
}

pub fn parse_usb_ids(text: &str) -> UsbIds {
    let mut ids = UsbIds::default();
    let mut vendor: Option<String> = None;
    let hex4 = |s: &str| s.len() == 4 && s.chars().all(|c| c.is_ascii_hexdigit());
    for line in text.lines() {
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if line.starts_with("C ") {
            break; // device classes start here; the ID list is over
        }
        if let Some(rest) = line.strip_prefix('\t') {
            if rest.starts_with('\t') {
                continue; // interface lines
            }
            if let (Some(v), Some((id, name))) = (&vendor, rest.split_once(char::is_whitespace)) {
                if hex4(id) {
                    ids.products.insert(format!("{v}:{}", id.to_uppercase()), name.trim().to_string());
                }
            }
        } else if let Some((id, name)) = line.split_once(char::is_whitespace) {
            if hex4(id) {
                let v = id.to_uppercase();
                ids.vendors.insert(v.clone(), name.trim().to_string());
                vendor = Some(v);
            } else {
                vendor = None;
            }
        }
    }
    ids
}

/// True for names that say nothing about the model ("2.4G Wireless Receiver").
pub fn is_generic(name: &str) -> bool {
    const WORDS: &[&str] = &[
        "usb", "hid", "wireless", "2.4g", "2.4ghz", "gaming", "optical", "composite", "receiver", "dongle", "device", "keyboard",
        "mouse", "headset", "headphone", "headphones", "audio", "input", "controller", "adapter", "interface", "pnp", "sound",
        "compliant", "consumer", "control", "microphone", "mic", "speaker", "speakers", "earphone", "earphones", "earbud",
        "earbuds", "and", "for", "with", "rgb", "mechanical",
    ];
    let lower = name.to_lowercase().replace("2.4 g", "2.4g");
    !lower
        .split(|c: char| c.is_whitespace() || "-/&,()".contains(c))
        .map(|w| w.trim_matches('.'))
        .any(|w| !w.is_empty() && !WORDS.contains(&w))
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Found {
    pub model: Option<String>,
    pub models: Vec<String>,
    #[serde(rename = "type")]
    pub kind: Option<String>,
    pub rgb: bool,
    pub vendor: Option<String>,
    pub source: String,
}

pub type FetchText = Box<dyn Fn(&str) -> Result<String, String> + Send + Sync>;

pub struct Models {
    cache: PathBuf,
    db: Db,
    ids: Option<UsbIds>,
}

#[derive(Serialize, Debug, Default)]
pub struct RefreshResult {
    pub updated: usize,
    pub failed: Vec<String>,
}

fn stale(f: &Path) -> bool {
    std::fs::metadata(f).and_then(|m| m.modified()).map(|t| SystemTime::now().duration_since(t).unwrap_or_default() > MAX_AGE).unwrap_or(true)
}

fn write_atomic(f: &Path, text: &str) -> std::io::Result<()> {
    if let Some(p) = f.parent() {
        std::fs::create_dir_all(p)?;
    }
    let tmp = f.with_extension("tmp");
    std::fs::write(&tmp, text)?;
    std::fs::rename(tmp, f)
}

impl Models {
    pub fn new(cache: PathBuf, bundled: &str) -> Models {
        let mut db: Db = serde_json::from_str(bundled).unwrap_or_default();
        if let Some(c) = std::fs::read_to_string(cache.join("models.json")).ok().and_then(|t| serde_json::from_str::<Db>(&t).ok()) {
            if !c.models.is_empty() && c.built >= db.built {
                db = c;
            }
        }
        let ids = std::fs::read_to_string(cache.join("usb.ids")).ok().map(|t| parse_usb_ids(&t));
        Models { cache, db, ids }
    }

    pub fn models_file(&self) -> PathBuf {
        self.cache.join("models.json")
    }
    pub fn ids_file(&self) -> PathBuf {
        self.cache.join("usb.ids")
    }

    /// Which lists need downloading (cached copy older than a week or missing).
    pub fn wanted(&self, force: bool) -> (bool, bool) {
        (force || stale(&self.models_file()), force || stale(&self.ids_file()))
    }

    /// Stores freshly downloaded lists, rejecting anything that isn't one.
    pub fn accept_models(&mut self, text: &str) -> Result<(), String> {
        let d: Db = serde_json::from_str(text).map_err(|_| "bad models.json".to_string())?;
        if d.models.is_empty() {
            return Err("bad models.json".into());
        }
        write_atomic(&self.models_file(), text).map_err(|e| e.to_string())?;
        if d.built >= self.db.built {
            self.db = d;
        }
        Ok(())
    }
    pub fn accept_ids(&mut self, text: &str) -> Result<(), String> {
        let ids = parse_usb_ids(text);
        if ids.products.len() < 1000 {
            return Err("bad usb.ids".into());
        }
        write_atomic(&self.ids_file(), text).map_err(|e| e.to_string())?;
        self.ids = Some(ids);
        Ok(())
    }

    pub fn lookup(&self, key: &str) -> Option<Found> {
        let ok = key.len() == 9 && key.as_bytes()[4] == b':' && key.chars().enumerate().all(|(i, c)| i == 4 || (c.is_ascii_hexdigit() && !c.is_ascii_lowercase()));
        if !ok {
            return None;
        }
        let vendor = self.ids.as_ref().and_then(|i| i.vendors.get(&key[..4]).cloned());
        if let Some(e) = self.db.models.get(key) {
            if !e.names.is_empty() {
                return Some(Found {
                    model: Some(e.names[0].clone()),
                    models: e.names.clone(),
                    kind: if e.kind.is_empty() || e.kind == "other" { None } else { Some(e.kind.clone()) },
                    rgb: e.rgb,
                    vendor,
                    source: "OpenRGB device list".into(),
                });
            }
        }
        if let Some(p) = self.ids.as_ref().and_then(|i| i.products.get(key)) {
            if !is_generic(p) {
                return Some(Found { model: Some(p.clone()), models: vec![p.clone()], kind: None, rgb: false, vendor, source: "USB ID database".into() });
            }
        }
        vendor.map(|v| Found { model: None, models: vec![], kind: None, rgb: false, vendor: Some(v), source: "USB ID database".into() })
    }

    pub fn lookup_all(&self, keys: &[String]) -> HashMap<String, Found> {
        keys.iter().take(200).filter_map(|k| self.lookup(k).map(|f| (k.clone(), f))).collect()
    }
}

/// Downloads what is stale and stores it. `fetch` does the network part, so it can
/// run without holding the lock on `Models`.
pub fn refresh(models: &std::sync::Mutex<Models>, fetch: &FetchText, force: bool) -> RefreshResult {
    let (want_m, want_i) = models.lock().unwrap().wanted(force);
    let mut r = RefreshResult::default();
    if want_m {
        match fetch(MODELS_URL).and_then(|t| models.lock().unwrap().accept_models(&t)) {
            Ok(()) => r.updated += 1,
            Err(e) => r.failed.push(e),
        }
    }
    if want_i {
        match fetch(USBIDS_URL).and_then(|t| models.lock().unwrap().accept_ids(&t)) {
            Ok(()) => r.updated += 1,
            Err(e) => r.failed.push(e),
        }
    }
    r
}
