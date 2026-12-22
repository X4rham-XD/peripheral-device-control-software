use bloody_control_lib::models::*;
use std::sync::Mutex;

const IDS: &str = "# comment\n09da  A4Tech Co., Ltd.\n\t000e  X-F710F Optical Mouse 3xFire Gaming Mouse\n\t9090  USB Gaming Mouse\n3554  CX\n\tf58a  E9 Gaming Mouse\n\t\t00  interface line\nC 00  (Defined at Interface level)\n\t01  Audio\n";

fn big_ids() -> String {
    let filler: String = (0..1200).map(|i| format!("\t{:04x}  Filler {i}\n", 0xa000 + i)).collect();
    IDS.replace("C 00", &format!("ffff  Filler vendor\n{filler}C 00"))
}

#[test]
fn parses_usb_ids() {
    let ids = parse_usb_ids(IDS);
    assert_eq!(ids.vendors["09DA"], "A4Tech Co., Ltd.");
    assert_eq!(ids.products["09DA:000E"], "X-F710F Optical Mouse 3xFire Gaming Mouse");
    assert!(!ids.vendors.contains_key("00"), "class section is not read");
    assert_eq!(ids.products.len(), 3);
}

#[test]
fn generic_names() {
    for n in ["2.4G Wireless Receiver", "USB Gaming Mouse", "HID Keyboard Device", "USB PnP Sound Device", "Wireless Microphone", "", "Mouse"] {
        assert!(is_generic(n), "{n}");
    }
    for n in ["Bloody W70 Max", "EWEADN E9", "Redragon K552", "Optical Mouse WOP-35"] {
        assert!(!is_generic(n), "{n}");
    }
}

#[test]
fn lookup_order_cache_and_failures() {
    let dir = std::env::temp_dir().join(format!("bc-models-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    let bundled = r#"{"built":"2026-01-01","models":{"09DA:79EF":{"names":["Bloody W70 Max"],"type":"mouse","rgb":true},"258A:0049":{"names":["Redragon K552","Redragon K556"],"type":"keyboard","rgb":true}}}"#;
    let online = r#"{"built":"2026-12-01","models":{"09DA:79EF":{"names":["Bloody W70 Max"],"type":"mouse","rgb":true},"25A7:FA70":{"names":["Redragon K618"],"type":"keyboard","rgb":true}}}"#;
    let m = Mutex::new(Models::new(dir.clone(), bundled));
    {
        let g = m.lock().unwrap();
        let k = g.lookup("258A:0049").unwrap();
        assert_eq!((k.model.as_deref(), k.models.len(), k.kind.as_deref(), k.rgb), (Some("Redragon K552"), 2, Some("keyboard"), true));
        assert!(g.lookup("25A7:FA70").is_none());
        assert!(g.lookup("bt:Something").is_none());
        assert!(g.lookup("258a:0049").is_none(), "keys are upper case");
    }
    let calls = std::sync::Arc::new(Mutex::new(Vec::<String>::new()));
    let c2 = calls.clone();
    let ids = big_ids();
    let fetch: FetchText = Box::new(move |url: &str| {
        c2.lock().unwrap().push(url.to_string());
        Ok(if url.ends_with("usb.ids") { ids.clone() } else { online.to_string() })
    });
    let r = refresh(&m, &fetch, false);
    assert_eq!((r.updated, r.failed.len(), calls.lock().unwrap().len()), (2, 0, 2));
    {
        let g = m.lock().unwrap();
        assert_eq!(g.lookup("25A7:FA70").unwrap().model.as_deref(), Some("Redragon K618"), "newer online list is used");
        let w = g.lookup("09DA:000E").unwrap();
        assert_eq!((w.model.as_deref(), w.source.as_str(), w.vendor.as_deref()), (Some("X-F710F Optical Mouse 3xFire Gaming Mouse"), "USB ID database", Some("A4Tech Co., Ltd.")));
        assert_eq!(g.lookup("09DA:9090").unwrap().model, None, "generic usb.ids names are not a model");
        assert_eq!(g.lookup("3554:F58A").unwrap().model.as_deref(), Some("E9 Gaming Mouse"));
    }
    // Next start: cached copies load offline, and fresh caches are not fetched again.
    let m2 = Mutex::new(Models::new(dir.clone(), bundled));
    assert_eq!(m2.lock().unwrap().lookup("25A7:FA70").unwrap().model.as_deref(), Some("Redragon K618"));
    let offline: FetchText = Box::new(|_| Err("offline".into()));
    let r = refresh(&m2, &offline, false);
    assert_eq!(r.updated + r.failed.len(), 0);
    let r = refresh(&m2, &offline, true);
    assert_eq!(r.failed, vec!["offline", "offline"]);
    assert_eq!(m2.lock().unwrap().lookup("25A7:FA70").unwrap().model.as_deref(), Some("Redragon K618"), "failures keep what we had");
    // A rate-limit page instead of data is rejected.
    let dir3 = dir.join("three");
    let m3 = Mutex::new(Models::new(dir3, bundled));
    let html: FetchText = Box::new(|_| Ok("<html>rate limited</html>".into()));
    let r = refresh(&m3, &html, false);
    assert_eq!(r.failed.len(), 2);
    assert_eq!(m3.lock().unwrap().lookup("258A:0049").unwrap().model.as_deref(), Some("Redragon K552"));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn built_in_list_has_the_brands() {
    let m = Models::new(std::env::temp_dir().join("bc-empty-cache-x"), BUNDLED);
    assert_eq!(m.lookup("09DA:79EF").unwrap().model.as_deref(), Some("Bloody W70 Max"));
    assert_eq!(m.lookup("04D9:FC30").unwrap().model.as_deref(), Some("Redragon M711 Cobra"));
}
