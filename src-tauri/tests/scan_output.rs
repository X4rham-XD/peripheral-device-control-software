use bloody_control_lib::scan::parse_output;

#[test]
fn powershell_output_shapes() {
    assert_eq!(parse_output("").unwrap().len(), 0);
    assert_eq!(parse_output("null").unwrap().len(), 0);
    assert_eq!(parse_output("\u{feff}[{\"id\":\"USB\\\\VID_09DA&PID_79EF\\\\1\"},{\"id\":\"x\"}]\r\n").unwrap().len(), 2);
    let one = parse_output("{\"id\":\"HID\\\\VID_09DA\",\"bat\":null}").unwrap();
    assert_eq!(one.len(), 1, "a single device comes as an object");
    assert_eq!(one[0]["id"], "HID\\VID_09DA");
    assert!(parse_output("Get-PnpDevice : not recognized").is_err());
}

#[test]
fn export_files_never_overwrite_or_escape() {
    use bloody_control_lib::export_path;
    let dir = std::env::temp_dir().join(format!("bc-export-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let a = export_path(&dir, "My Profile.bloody.json");
    assert_eq!(a, dir.join("My_Profile.bloody.json"));
    std::fs::write(&a, "x").unwrap();
    assert_eq!(export_path(&dir, "My Profile.bloody.json"), dir.join("My_Profile (2).bloody.json"));
    assert_eq!(export_path(&dir, "../../evil"), dir.join("______evil.bloody.json"));
    assert_eq!(export_path(&dir, ""), dir.join("profile.bloody.json"));
    let _ = std::fs::remove_dir_all(&dir);
}
