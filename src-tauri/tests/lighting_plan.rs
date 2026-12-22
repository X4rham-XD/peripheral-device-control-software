mod common;
use bloody_control_lib::lighting::*;
use bloody_control_lib::openrgb::Rgb;
use common::*;
use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

const RED: Rgb = Rgb { r: 255, g: 59, b: 48 };
fn spec(effect: &str) -> Spec {
    Spec { effect: effect.into(), color: Some("#FF3B30".into()), brightness: Some(100.0), speed: Some(50.0), ..Default::default() }
}
fn mode_op(id: usize) -> Op {
    Op::Mode { id, speed: None, brightness: None, colors: None, color_mode: None }
}

#[test]
fn usb_ids_from_locations() {
    assert_eq!(usb_key(&keyboard().location).as_deref(), Some("0C45:5204"));
    assert_eq!(usb_key(&mouse().location).as_deref(), Some("09DA:79EF"));
    assert_eq!(usb_key("HID: /dev/hidraw3"), None);
    assert_eq!(usb_key("USB 258a:0049 bus 1").as_deref(), Some("258A:0049"));
    assert_eq!(usb_key(""), None);
}

#[test]
fn only_real_effects_are_offered() {
    assert_eq!(effects(&keyboard()), ["Static", "Per-key", "Breathing", "Wave", "Off"]);
    assert_eq!(effects(&mouse()), ["Static", "Spectrum", "Off"]);
    assert_eq!(effects(&no_direct()), ["Static", "Breathing", "Off"]);
    assert!(effects(&plain()).is_empty(), "a keyboard without lights gets no lighting");
    let s = summarize(&keyboard(), 3);
    assert_eq!((s.kind.as_str(), s.zones.clone(), s.key.as_deref()), ("keyboard", vec!["Keyboard".to_string(), "Logo".to_string()], Some("0C45:5204")));
    assert_eq!(led_code("Key: \\ (ANSI)"), Some("Backslash"));
    assert_eq!(led_code("Key: 7"), Some("Digit7"));
}

#[test]
fn static_sets_every_led_with_brightness_and_dark_zones() {
    let mut s = spec("Static");
    s.brightness = Some(50.0);
    s.zones.insert("Logo".into(), false);
    let ops = plan(&keyboard(), &s).unwrap();
    assert_eq!(ops[0], Op::Direct);
    let Op::Leds(c) = &ops[1] else { panic!() };
    assert_eq!(c.len(), 9);
    assert_eq!(c[0], Rgb { r: 128, g: 30, b: 24 });
    assert_eq!(c[8], BLACK);
}

#[test]
fn per_key_paints_only_painted_keys() {
    let mut s = spec("Per-key");
    s.keys = HashMap::from([("KeyW".into(), "#FF3B30".into()), ("Backslash".into(), "#00FF00".into()), ("Fn".into(), "#0000FF".into())]);
    let ops = plan(&keyboard(), &s).unwrap();
    let Op::Leds(c) = &ops[1] else { panic!() };
    assert_eq!((c[0], c[1], c[6]), (BLACK, RED, Rgb { r: 0, g: 255, b: 0 }));
}

#[test]
fn hardware_effects_use_the_device_ranges() {
    let mut s = spec("Breathing");
    s.speed = Some(100.0);
    assert_eq!(plan(&keyboard(), &s).unwrap(), vec![Op::Mode { id: 2, speed: Some(5), brightness: Some(4), colors: Some(vec![RED]), color_mode: Some(2) }]);
    let mut w = spec("Wave");
    w.speed = Some(100.0);
    assert_eq!(plan(&keyboard(), &w).unwrap(), vec![Op::Mode { id: 3, speed: Some(1), brightness: None, colors: None, color_mode: None }]);
    w.speed = Some(0.0);
    assert_eq!(plan(&keyboard(), &w).unwrap(), vec![Op::Mode { id: 3, speed: Some(5), brightness: None, colors: None, color_mode: None }]);
    // No brightness setting on the mode: the colour itself is dimmed.
    let mut b = spec("Breathing");
    b.brightness = Some(50.0);
    let ops = plan(&no_direct(), &b).unwrap();
    assert_eq!(ops, vec![Op::Mode { id: 1, speed: Some(1), brightness: None, colors: Some(vec![Rgb { r: 128, g: 30, b: 24 }]), color_mode: Some(2) }]);
    // Static without Direct uses the Static mode and its own brightness.
    assert_eq!(plan(&no_direct(), &spec("Static")).unwrap(), vec![Op::Mode { id: 0, speed: None, brightness: Some(255), colors: Some(vec![RED]), color_mode: Some(2) }]);
}

#[test]
fn off_and_refusals() {
    assert_eq!(plan(&keyboard(), &spec("Off")).unwrap(), vec![mode_op(4)]);
    assert_eq!(plan(&mouse(), &spec("Off")).unwrap(), vec![Op::Direct, Op::Leds(vec![BLACK; 3])]);
    assert_eq!(plan(&no_direct(), &spec("Off")).unwrap(), vec![Op::Mode { id: 0, speed: None, brightness: None, colors: Some(vec![BLACK]), color_mode: None }]);
    assert_eq!(plan(&mouse(), &spec("Reactive")).unwrap_err(), "Bloody W70 Max has no Reactive effect");
    assert_eq!(plan(&plain(), &spec("Static")).unwrap_err(), "Office keyboard has no Static effect");
}

#[test]
fn hex_colours() {
    assert_eq!(hex_rgb("#FF3B30", 1.0), RED);
    assert_eq!(hex_rgb("ff3b30", 1.0), RED);
    assert_eq!(hex_rgb("#fff", 1.0), Rgb { r: 255, g: 240, b: 0 }, "short forms are padded like the old app");
    assert_eq!(hex_rgb("nonsense", 1.0), BLACK);
}

#[test]
fn worker_applies_in_order_through_a_server() {
    let srv = serve(vec![keyboard(), mouse()], 6);
    let changes = Arc::new(std::sync::Mutex::new(0));
    let ch = changes.clone();
    let l = Lighting::start(std::env::temp_dir().join("bc-none"), srv.port, Arc::new(|_| Err("no network".into())), Arc::new(move |_| *ch.lock().unwrap() += 1));
    assert_eq!(l.status().state, "idle");
    let st = l.connect(false);
    assert_eq!(st.state, "connected");
    assert_eq!(st.devices.iter().map(|d| (d.index, d.name.as_str(), d.key.as_deref())).collect::<Vec<_>>(),
        vec![(0, "Redragon K552", Some("0C45:5204")), (1, "Bloody W70 Max", Some("09DA:79EF"))]);
    let json = serde_json::to_value(&st).unwrap();
    assert!(json.get("ownServer").is_some() && json["devices"][0]["type"] == "keyboard", "field names the page expects");

    let mut s = spec("Static");
    s.seq = 10;
    l.apply(0, s).unwrap();
    let mut b = spec("Breathing");
    b.seq = 11;
    l.apply(0, b).unwrap();
    let mut old = spec("Off");
    old.seq = 5;
    l.apply(0, old).unwrap(); // older than what was sent: ignored
    let mut sp = spec("Spectrum");
    sp.speed = Some(30.0);
    l.apply(1, sp).unwrap();
    assert_eq!(l.apply(1, spec("Wave")).unwrap_err(), "Bloody W70 Max has no Wave effect");
    l.apply(1, spec("Off")).unwrap();
    l.stop();
    let got: Vec<Got> = srv.got.lock().unwrap().iter().filter(|g| !matches!(g, Got::Name(_))).cloned().collect();
    let mut breathing = keyboard().modes[2].clone();
    breathing.speed = 3;
    breathing.brightness = 4;
    breathing.colors = vec![RED];
    let mut spectrum = mouse().modes[1].clone();
    spectrum.speed = 30;
    assert_eq!(got, vec![
        Got::CustomMode(0),
        Got::Leds { dev: 0, colors: vec![[255, 59, 48]; 9] },
        Got::Mode { dev: 0, index: 2, bytes: bloody_control_lib::openrgb::encode_mode(&breathing, 4) },
        Got::Mode { dev: 1, index: 1, bytes: bloody_control_lib::openrgb::encode_mode(&spectrum, 4) },
        Got::CustomMode(1),
        Got::Leds { dev: 1, colors: vec![[0, 0, 0]; 3] },
    ]);
}

#[test]
fn worker_notices_unplug_and_server_going_away() {
    let srv = serve(vec![keyboard(), mouse()], 4);
    let l = Lighting::start(std::env::temp_dir().join("bc-none2"), srv.port, Arc::new(|_| Err("x".into())), Arc::new(|_| {}));
    assert_eq!(l.connect(false).devices.len(), 2);
    srv.devices.lock().unwrap().pop();
    std::thread::sleep(Duration::from_millis(5600)); // the worker looks every 5 s
    assert_eq!(l.status().devices.len(), 1);
    l.stop();
}

#[test]
fn not_running_and_not_installed() {
    let free = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
    let l = Lighting::start(std::env::temp_dir().join("bc-none3"), free, Arc::new(|_| Err("offline".into())), Arc::new(|_| {}));
    let st = l.connect(true);
    assert_eq!((st.state.as_str(), st.installed), ("idle", false));
    assert_eq!(l.apply(0, spec("Static")).unwrap_err(), "Lighting engine is not connected");
    let st = l.install();
    assert_eq!(st.state, "error");
    assert!(st.error.is_some());
    l.stop();
}

#[test]
fn zip_extraction_stays_inside_its_folder() {
    use std::io::Write;
    let mut buf = std::io::Cursor::new(Vec::new());
    {
        let mut z = zip::ZipWriter::new(&mut buf);
        let o: zip::write::SimpleFileOptions = Default::default();
        z.start_file("OpenRGB Windows 64-bit/OpenRGB.exe", o).unwrap();
        z.write_all(b"MZ").unwrap();
        z.start_file("../evil.txt", o).unwrap();
        z.write_all(b"x").unwrap();
        z.finish().unwrap();
    }
    let dir = std::env::temp_dir().join(format!("bc-zip-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    extract_zip(buf.get_ref(), &dir.join("out")).unwrap();
    assert!(!dir.join("evil.txt").exists());
    let exe = find_file(&dir.join("out"), "openrgb.exe", 3).unwrap();
    assert!(exe.ends_with("OpenRGB Windows 64-bit/OpenRGB.exe"));
    let _ = std::fs::remove_dir_all(&dir);
}
