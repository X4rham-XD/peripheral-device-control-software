use bloody_control_lib::vendor::*;
use std::path::Path;

fn file(p: &Path, bytes: usize) {
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    std::fs::write(p, vec![0u8; bytes]).unwrap();
}

#[test]
fn finds_the_brand_apps_and_their_main_program() {
    let root = std::env::temp_dir().join(format!("bc-vendor-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    let x86 = root.join("Program Files (x86)");
    // EWEADN E-HUB: the main exe shares a word with the folder; the uninstaller and updater are skipped.
    file(&x86.join("EWEADN E-HUB/E-HUB.exe"), 3_000_000);
    file(&x86.join("EWEADN E-HUB/unins000.exe"), 9_000_000);
    file(&x86.join("EWEADN E-HUB/Update.exe"), 9_000_000);
    file(&x86.join("EWEADN E-HUB/readme.txt"), 10);
    // Redragon: a name with no shared word, beside a driver installer.
    file(&x86.join("Redragon K673RGB-PRO/OemDrv.exe"), 4_000_000);
    file(&x86.join("Redragon K673RGB-PRO/DPInst64.exe"), 1_000_000);
    // Bloody: the app sits one folder deeper.
    file(&x86.join("Bloody7/Bloody7/Bloody7.exe"), 20_000_000);
    file(&x86.join("Bloody7/Bloody7/BridgeHelper.exe"), 1_000);
    // Not a brand folder, and a brand folder with no program.
    file(&x86.join("Some Game/game.exe"), 1_000);
    std::fs::create_dir_all(x86.join("Redragon Empty")).unwrap();
    let local = root.join("Local Programs");
    file(&local.join("BLOODY Keyboard/BloodyKB.exe"), 1_000);

    let apps = find_apps(&[x86.clone(), root.join("missing"), local.clone()]);
    let short: Vec<(String, String, String)> = apps.iter().map(|a| {
        let p = Path::new(&a.id);
        (a.name.clone(), a.brand.clone(), p.file_name().unwrap().to_string_lossy().into_owned())
    }).collect();
    assert_eq!(short, vec![
        ("BLOODY Keyboard".into(), "bloody".into(), "BloodyKB.exe".into()),
        ("Bloody7".into(), "bloody".into(), "Bloody7.exe".into()),
        ("EWEADN E-HUB".into(), "ewadn".into(), "E-HUB.exe".into()),
        ("Redragon K673RGB-PRO".into(), "redragon".into(), "OemDrv.exe".into()),
    ]);
    assert!(Path::new(&apps[2].id).is_absolute());

    // Only programs on the list can be opened.
    assert_eq!(open("C:\\Windows\\System32\\cmd.exe").unwrap_err(), "That app is no longer installed.");
    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn brands_from_folder_names() {
    assert_eq!(brand_of("EWEADN E-HUB"), Some("ewadn"));
    assert_eq!(brand_of("E-HUB"), Some("ewadn"));
    assert_eq!(brand_of("Redragon K673RGB-PRO"), Some("redragon"));
    assert_eq!(brand_of("A4Tech"), Some("bloody"));
    assert_eq!(brand_of("Logitech"), None);
}
