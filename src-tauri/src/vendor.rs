//! The brands' own lighting apps (EWEADN E-HUB, Redragon, Bloody) installed on
//! this PC. For devices OpenRGB can't control, the app offers to open them.
//! Nothing of theirs is copied: the app only finds and starts what is installed.

use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct VendorApp {
    /// Full path of the program; also how the page asks for it to be opened.
    pub id: String,
    /// The install folder's name, e.g. "Redragon K673RGB-PRO".
    pub name: String,
    /// Our brand id: "bloody", "redragon" or "ewadn".
    pub brand: String,
}

/// Which brand an install folder belongs to.
pub fn brand_of(folder: &str) -> Option<&'static str> {
    let f = folder.to_lowercase();
    if f.contains("redragon") {
        Some("redragon")
    } else if f.contains("eweadn") || f.contains("ewadn") || f.contains("e-hub") {
        Some("ewadn")
    } else if f.contains("bloody") || f.contains("a4tech") {
        Some("bloody")
    } else {
        None
    }
}

/// Programs in an app folder that are never the app itself.
fn is_helper(stem: &str) -> bool {
    const SKIP: &[&str] = &[
        "unins", "uninst", "setup", "install", "update", "upgrade", "vcredist", "vc_redist", "dotnet", "ndp", "crash", "report",
        "dpinst", "driver", "devcon", "7z", "repair", "cleanup", "elevate", "regsvr", "helper", "service", "svc", "hidtest", "firmware", "iap",
    ];
    let s = stem.to_lowercase();
    SKIP.iter().any(|k| s.contains(k))
}

fn words(s: &str) -> Vec<String> {
    s.to_lowercase().split(|c: char| !c.is_ascii_alphanumeric()).filter(|w| w.len() >= 2).map(String::from).collect()
}

/// The main program inside an install folder (looking one level of subfolders deep).
pub fn main_exe(folder: &Path) -> Option<PathBuf> {
    let folder_words = words(&folder.file_name()?.to_string_lossy());
    let mut best: Option<(i64, PathBuf)> = None;
    let mut look = |dir: &Path, depth_bonus: i64| {
        let Ok(rd) = std::fs::read_dir(dir) else { return };
        for e in rd.flatten() {
            let p = e.path();
            let is_exe = p.extension().map(|x| x.eq_ignore_ascii_case("exe")).unwrap_or(false);
            if !is_exe || !p.is_file() {
                continue;
            }
            let stem = p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
            if is_helper(&stem) {
                continue;
            }
            let shared = words(&stem).iter().filter(|w| folder_words.contains(w)).count() as i64;
            let size_mb = e.metadata().map(|m| m.len() / 1_000_000).unwrap_or(0).min(50) as i64;
            let score = shared * 100 + depth_bonus + size_mb;
            if best.as_ref().map(|(s, _)| score > *s).unwrap_or(true) {
                best = Some((score, p));
            }
        }
    };
    look(folder, 20);
    if let Ok(rd) = std::fs::read_dir(folder) {
        for e in rd.flatten() {
            if e.path().is_dir() {
                look(&e.path(), 0);
            }
        }
    }
    best.map(|(_, p)| p)
}

/// Every brand app installed under these folders (e.g. Program Files).
pub fn find_apps(roots: &[PathBuf]) -> Vec<VendorApp> {
    let mut out: Vec<VendorApp> = Vec::new();
    let seen = |out: &mut Vec<VendorApp>, folder: &Path, brand: &str| {
        if let Some(exe) = main_exe(folder) {
            let id = exe.display().to_string();
            if !out.iter().any(|a| a.id.eq_ignore_ascii_case(&id)) {
                let name = folder.file_name().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
                out.push(VendorApp { id, name, brand: brand.to_string() });
            }
        }
    };
    for root in roots {
        let Ok(rd) = std::fs::read_dir(root) else { continue };
        for e in rd.flatten() {
            let p = e.path();
            if !p.is_dir() {
                continue;
            }
            let name = e.file_name().to_string_lossy().into_owned();
            match brand_of(&name) {
                Some(brand) => seen(&mut out, &p, brand),
                None => {
                    // A maker's folder holding the app, e.g. "Bloody7\Bloody7".
                    if let Ok(sub) = std::fs::read_dir(&p) {
                        for s in sub.flatten() {
                            if let Some(brand) = brand_of(&s.file_name().to_string_lossy()) {
                                if s.path().is_dir() {
                                    seen(&mut out, &s.path(), brand);
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    out
}

/// Where Windows installs programs.
pub fn roots() -> Vec<PathBuf> {
    let mut r: Vec<PathBuf> = Vec::new();
    for var in ["ProgramFiles(x86)", "ProgramW6432", "ProgramFiles"] {
        if let Some(v) = std::env::var_os(var) {
            let p = PathBuf::from(v);
            if !r.contains(&p) {
                r.push(p);
            }
        }
    }
    if let Some(v) = std::env::var_os("LOCALAPPDATA") {
        r.push(PathBuf::from(v).join("Programs"));
    }
    r
}

/// Opens one of the apps found. Only programs from the list are ever started.
pub fn open(id: &str) -> Result<(), String> {
    let app = find_apps(&roots()).into_iter().find(|a| a.id == id).ok_or("That app is no longer installed.")?;
    launch(Path::new(&app.id)).map_err(|e| format!("Could not open {}: {e}", app.name))
}

#[cfg(windows)]
fn launch(exe: &Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    let wide = |s: &std::ffi::OsStr| s.encode_wide().chain(std::iter::once(0)).collect::<Vec<u16>>();
    let file = wide(exe.as_os_str());
    let dir = wide(exe.parent().unwrap_or(Path::new(".")).as_os_str());
    let verb = wide(std::ffi::OsStr::new("open"));
    // ShellExecute (not CreateProcess) so apps that need administrator rights get
    // Windows' usual permission prompt instead of failing.
    let r = unsafe { ShellExecuteW(std::ptr::null_mut(), verb.as_ptr(), file.as_ptr(), std::ptr::null(), dir.as_ptr(), SW_SHOWNORMAL) };
    if r as isize > 32 {
        Ok(())
    } else if r as isize == 5 {
        Err("Windows did not allow it (permission was refused)".into())
    } else {
        Err(format!("Windows error {}", r as isize))
    }
}

#[cfg(not(windows))]
fn launch(_: &Path) -> Result<(), String> {
    Err("works on Windows only".into())
}
