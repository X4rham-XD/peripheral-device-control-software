//! Bloody Control: the Rust side of the app. The interface is the web page in
//! ../src; it calls the commands below through window.host (src/host.js).

pub mod lighting;
pub mod models;
pub mod mouse;
pub mod openrgb;
pub mod scan;
pub mod vendor;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_autostart::ManagerExt as _;
use tauri_plugin_notification::NotificationExt as _;

struct AppState {
    last_scan: Mutex<scan::Scan>,
    scanning: AtomicBool,
    models: Arc<Mutex<models::Models>>,
    fetch: Arc<models::FetchText>,
    lighting: lighting::Lighting,
}

/// Background download with no window. Blocking: call it off the main thread.
fn download(url: &str, timeout: Duration) -> Result<Vec<u8>, String> {
    let url = url.to_string();
    tauri::async_runtime::block_on(async move {
        let client = reqwest::Client::builder().timeout(timeout).user_agent("BloodyControl").build().map_err(|e| e.to_string())?;
        let r = client.get(&url).send().await.map_err(|e| format!("{}: {e}", host_of(&url)))?;
        if !r.status().is_success() {
            return Err(format!("{} answered {}", host_of(&url), r.status().as_u16()));
        }
        r.bytes().await.map(|b| b.to_vec()).map_err(|e| format!("{}: {e}", host_of(&url)))
    })
}

fn host_of(url: &str) -> String {
    url.split("://").nth(1).and_then(|r| r.split('/').next()).unwrap_or(url).to_string()
}

fn do_scan(app: &AppHandle) -> scan::Scan {
    let st = app.state::<AppState>();
    if st.scanning.swap(true, Ordering::SeqCst) {
        return st.last_scan.lock().unwrap().clone();
    }
    let mut s = scan::run();
    st.scanning.store(false, Ordering::SeqCst);
    if s.error.is_some() && s.supported {
        // A failed scan keeps the devices seen last time.
        s.entries = st.last_scan.lock().unwrap().entries.clone();
    }
    *st.last_scan.lock().unwrap() = s.clone();
    let _ = app.emit("devices:update", &s);
    s
}

// ---------------------------------------------------------------- commands

#[tauri::command]
fn window_minimize(window: tauri::WebviewWindow) -> Result<(), String> {
    window.minimize().map_err(|e| e.to_string())
}

#[tauri::command]
fn window_maximize(window: tauri::WebviewWindow) -> Result<(), String> {
    if window.is_maximized().unwrap_or(false) { window.unmaximize() } else { window.maximize() }.map_err(|e| e.to_string())
}

#[tauri::command]
fn window_close(window: tauri::WebviewWindow) -> Result<(), String> {
    window.close().map_err(|e| e.to_string())
}

#[tauri::command]
async fn devices_scan(app: AppHandle) -> Result<scan::Scan, String> {
    tauri::async_runtime::spawn_blocking(move || do_scan(&app)).await.map_err(|e| e.to_string())
}

#[tauri::command]
fn devices_last(state: State<AppState>) -> scan::Scan {
    state.last_scan.lock().unwrap().clone()
}

#[tauri::command]
async fn mouse_get() -> Result<mouse::MouseState, String> {
    tauri::async_runtime::spawn_blocking(mouse::get).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn mouse_set(change: mouse::MouseChange) -> Result<mouse::MouseState, String> {
    tauri::async_runtime::spawn_blocking(move || mouse::set(&change)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
fn set_login_item(app: AppHandle, on: bool) -> Result<bool, String> {
    let a = app.autolaunch();
    if on { a.enable() } else { a.disable() }.map_err(|e| e.to_string())?;
    a.is_enabled().map_err(|e| e.to_string())
}

#[tauri::command]
fn get_login_item(app: AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command]
fn notify(app: AppHandle, title: String, body: String) -> Result<(), String> {
    app.notification().builder().title(title).body(body).show().map_err(|e| e.to_string())
}

/// Saves an exported profile into the Downloads folder and returns where it went.
#[tauri::command]
fn save_export(app: AppHandle, name: String, text: String) -> Result<String, String> {
    let p = app.path();
    let dir = p
        .download_dir()
        .or_else(|_| p.home_dir().map(|h| h.join("Downloads")))
        .or_else(|_| p.document_dir())
        .map_err(|_| "No folder to save into".to_string())?;
    let dir = match std::fs::create_dir_all(&dir) {
        Ok(()) => dir,
        Err(_) => p.home_dir().map_err(|_| "No folder to save into".to_string())?,
    };
    let path = export_path(&dir, &name);
    std::fs::write(&path, text).map_err(|e| format!("Could not save {}: {e}", path.display()))?;
    Ok(path.display().to_string())
}

/// A safe file name in `dir` that does not overwrite an existing file.
pub fn export_path(dir: &std::path::Path, name: &str) -> std::path::PathBuf {
    let mut stem: String = name.trim_end_matches(".bloody.json").chars().map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '_' }).take(60).collect();
    if stem.is_empty() {
        stem = "profile".into();
    }
    let mut path = dir.join(format!("{stem}.bloody.json"));
    let mut n = 2;
    while path.exists() {
        path = dir.join(format!("{stem} ({n}).bloody.json"));
        n += 1;
    }
    path
}

#[tauri::command]
fn models_lookup(state: State<AppState>, keys: Vec<String>) -> std::collections::HashMap<String, models::Found> {
    state.models.lock().unwrap().lookup_all(&keys)
}

#[tauri::command]
async fn models_refresh(app: AppHandle) -> Result<models::RefreshResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let st = app.state::<AppState>();
        models::refresh(&st.models, &st.fetch, true)
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn vendor_apps() -> Result<Vec<vendor::VendorApp>, String> {
    tauri::async_runtime::spawn_blocking(|| vendor::find_apps(&vendor::roots())).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn vendor_open(id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || vendor::open(&id)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
fn rgb_status(state: State<AppState>) -> lighting::Status {
    state.lighting.status()
}

#[tauri::command]
async fn rgb_connect(state: State<'_, AppState>, start: Option<bool>) -> Result<lighting::Status, String> {
    let l = state.lighting.clone();
    let start = start.unwrap_or(true);
    tauri::async_runtime::spawn_blocking(move || l.connect(start)).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn rgb_rescan(state: State<'_, AppState>) -> Result<lighting::Status, String> {
    let l = state.lighting.clone();
    tauri::async_runtime::spawn_blocking(move || l.rescan()).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn rgb_install(state: State<'_, AppState>) -> Result<lighting::Status, String> {
    let l = state.lighting.clone();
    tauri::async_runtime::spawn_blocking(move || l.install()).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn rgb_apply(state: State<'_, AppState>, index: u32, spec: lighting::Spec) -> Result<(), String> {
    let l = state.lighting.clone();
    tauri::async_runtime::spawn_blocking(move || l.apply(index, spec)).await.map_err(|e| e.to_string())?
}

// ---------------------------------------------------------------- start

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, None))
        .setup(|app| {
            let data = app.path().app_data_dir()?;
            let handle = app.handle().clone();

            let fetch: Arc<models::FetchText> =
                Arc::new(Box::new(|url: &str| download(url, Duration::from_secs(30)).map(|b| String::from_utf8_lossy(&b).into_owned())));
            let models = Arc::new(Mutex::new(models::Models::new(data.join("cache"), models::BUNDLED)));

            let emit = handle.clone();
            let lighting = lighting::Lighting::start(
                data.join("openrgb"),
                openrgb::PORT,
                Arc::new(|url: &str| download(url, Duration::from_secs(600))),
                Arc::new(move |st| { let _ = emit.emit("rgb:update", st); }),
            );

            app.manage(AppState {
                last_scan: Mutex::new(scan::Scan { supported: cfg!(windows), entries: vec![], error: None, at: 0 }),
                scanning: AtomicBool::new(false),
                models: models.clone(),
                fetch: fetch.clone(),
                lighting: lighting.clone(),
            });

            // Weekly refresh of the model lists; tell the page when new names arrive.
            let h = handle.clone();
            std::thread::spawn(move || {
                let r = models::refresh(&models, &fetch, false);
                if r.updated > 0 {
                    let _ = h.emit("models:updated", ());
                }
            });

            // Connect to OpenRGB if it already runs or was installed from the app.
            let h = handle.clone();
            std::thread::spawn(move || {
                let st = lighting.connect(true);
                let _ = h.emit("rgb:update", st);
            });

            // Re-scan every few seconds so plugging / unplugging shows up on its own.
            let h = handle.clone();
            std::thread::spawn(move || loop {
                do_scan(&h);
                std::thread::sleep(Duration::from_secs(5));
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            window_minimize, window_maximize, window_close, devices_scan, devices_last, mouse_get, mouse_set,
            set_login_item, get_login_item, notify, save_export, models_lookup, models_refresh,
            rgb_status, rgb_connect, rgb_rescan, rgb_install, rgb_apply, vendor_apps, vendor_open
        ])
        .build(tauri::generate_context!())
        .expect("error while starting Bloody Control")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                app.state::<AppState>().lighting.stop();
            }
        });
}
