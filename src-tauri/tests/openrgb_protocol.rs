mod common;
use bloody_control_lib::openrgb::*;
use common::*;
use std::time::Duration;

#[test]
fn device_round_trips_at_protocol_3_4_and_5() {
    for proto in [3, 4, 5] {
        for d in [keyboard(), mouse(), no_direct(), plain()] {
            let buf = encode_device(&d, proto);
            let back = parse_device(&buf, proto).unwrap();
            let mut want = d.clone();
            if proto < 3 {
                for m in &mut want.modes { m.brightness_min = 0; m.brightness_max = 0; m.brightness = 0; }
            }
            assert_eq!(back, want, "protocol {proto}");
        }
    }
}

#[test]
fn short_data_is_an_error_not_a_crash() {
    let buf = encode_device(&keyboard(), 4);
    for cut in [0, 3, 10, buf.len() / 2, buf.len() - 1] {
        assert!(parse_device(&buf[..cut], 4).is_err(), "cut at {cut}");
    }
}

#[test]
fn payload_layouts_match_openrgb() {
    let p = update_leds_payload(&[Rgb { r: 1, g: 2, b: 3 }, Rgb { r: 4, g: 5, b: 6 }]);
    assert_eq!(p, vec![14, 0, 0, 0, 2, 0, 1, 2, 3, 0, 4, 5, 6, 0]);
    let m = &keyboard().modes[2];
    let p = update_mode_payload(2, m, 4);
    assert_eq!(u32::from_le_bytes(p[..4].try_into().unwrap()) as usize, p.len());
    assert_eq!(i32::from_le_bytes(p[4..8].try_into().unwrap()), 2);
    // name: u16 length incl. NUL, then bytes
    assert_eq!(&p[8..10], &10u16.to_le_bytes());
    assert_eq!(&p[10..20], b"Breathing\0");
    // value, flags, speed min/max, brightness min/max, colours min/max, speed, brightness, direction, colour mode
    let fields: Vec<u32> = (0..12).map(|i| u32::from_le_bytes(p[20 + i * 4..24 + i * 4].try_into().unwrap())).collect();
    assert_eq!(fields, vec![2, m.flags, 1, 5, 0, 4, 1, 1, 3, 4, 0, 2]);
    assert_eq!(&p[68..70], &1u16.to_le_bytes());
    assert_eq!(&p[70..74], &[1, 2, 3, 0]);
    assert_eq!(p.len(), 74);
}

#[test]
fn client_talks_to_server() {
    let srv = serve(vec![keyboard(), mouse()], 6);
    let mut c = Client::connect(srv.port, Duration::from_secs(1)).unwrap();
    assert_eq!(c.proto, 4, "uses the lower of the two versions");
    let n = c.count().unwrap();
    assert_eq!(n, 2);
    assert!(c.list_changed, "an unrequested device-list packet is noticed, not mistaken for the reply");
    let list = c.devices().unwrap();
    assert_eq!(list, vec![keyboard(), mouse()]);
    c.set_custom_mode(1).unwrap();
    c.update_leds(1, &[Rgb { r: 9, g: 8, b: 7 }; 3]).unwrap();
    c.update_mode(0, 2, &keyboard().modes[2]).unwrap();
    c.rescan().unwrap();
    c.count().unwrap(); // round trip so the server has read everything
    let got = srv.got.lock().unwrap().clone();
    assert_eq!(got[0], Got::Name("Bloody Control".into()));
    assert_eq!(got[1], Got::CustomMode(1));
    assert_eq!(got[2], Got::Leds { dev: 1, colors: vec![[9, 8, 7]; 3] });
    assert_eq!(got[3], Got::Mode { dev: 0, index: 2, bytes: encode_mode(&keyboard().modes[2], 4) });
    assert_eq!(got[4], Got::Rescan);
}

#[test]
fn older_server_is_spoken_to_in_its_version() {
    let srv = serve(vec![keyboard()], 3);
    let mut c = Client::connect(srv.port, Duration::from_secs(1)).unwrap();
    assert_eq!(c.proto, 3);
    assert_eq!(c.devices().unwrap(), vec![keyboard()]);
    let too_old = serve(vec![], 2);
    assert!(Client::connect(too_old.port, Duration::from_secs(1)).is_err());
}

#[test]
fn nothing_listening_fails_fast() {
    let free = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
    let t = std::time::Instant::now();
    assert!(Client::connect(free, Duration::from_millis(500)).is_err());
    assert!(t.elapsed() < Duration::from_secs(3));
}
