#![allow(dead_code)]
use bloody_control_lib::openrgb::*;

pub fn mode(name: &str) -> Mode {
    Mode { name: name.into(), ..Default::default() }
}

pub fn keyboard() -> Device {
    let keys = ["Key: Escape", "Key: W", "Key: A", "Key: S", "Key: D", "Key: Space", "Key: \\ (ANSI)", "Key: Enter"];
    let mut leds: Vec<Led> = keys.iter().map(|n| Led { name: n.to_string(), value: 0 }).collect();
    leds.push(Led { name: "Logo".into(), value: 0 });
    Device {
        kind: 5,
        name: "Redragon K552".into(),
        vendor: "Redragon".into(),
        description: "Redragon keyboard".into(),
        version: "1.0".into(),
        serial: "".into(),
        location: "HID: \\\\?\\HID#VID_0C45&PID_5204&MI_01#8&2a6b&0&0000#{4d1e55b2}".into(),
        active_mode: 1,
        modes: vec![
            Mode { name: "Direct".into(), value: 0xFF, flags: MODE_FLAG_HAS_PER_LED_COLOR, color_mode: 1, ..Default::default() },
            Mode { name: "Static".into(), value: 1, flags: MODE_FLAG_HAS_MODE_SPECIFIC_COLOR, colors_min: 1, colors_max: 1, color_mode: 2, colors: vec![Rgb::default()], ..Default::default() },
            Mode {
                name: "Breathing".into(), value: 2,
                flags: MODE_FLAG_HAS_SPEED | MODE_FLAG_HAS_MODE_SPECIFIC_COLOR | MODE_FLAG_HAS_BRIGHTNESS,
                speed_min: 1, speed_max: 5, speed: 3, brightness_min: 0, brightness_max: 4, brightness: 4,
                colors_min: 1, colors_max: 1, color_mode: 2, colors: vec![Rgb { r: 1, g: 2, b: 3 }], ..Default::default()
            },
            Mode { name: "Rainbow Wave".into(), value: 3, flags: MODE_FLAG_HAS_SPEED, speed_min: 5, speed_max: 1, speed: 3, direction: 1, ..Default::default() },
            Mode { name: "Off".into(), value: 4, ..Default::default() },
        ],
        zones: vec![
            Zone { name: "Keyboard".into(), kind: 2, leds_min: 8, leds_max: 8, leds_count: 8 },
            Zone { name: "Logo".into(), kind: 0, leds_min: 1, leds_max: 1, leds_count: 1 },
        ],
        leds,
        colors: vec![Rgb::default(); 9],
    }
}

pub fn mouse() -> Device {
    Device {
        kind: 6,
        name: "Bloody W70 Max".into(),
        vendor: "A4Tech".into(),
        location: "HID: \\\\?\\HID#VID_09DA&PID_79EF&MI_02&Col01#".into(),
        modes: vec![
            Mode { name: "Direct".into(), ..Default::default() },
            Mode { name: "Spectrum Cycle".into(), flags: MODE_FLAG_HAS_SPEED, speed_min: 0, speed_max: 100, ..Default::default() },
        ],
        zones: vec![
            Zone { name: "Wheel".into(), leds_count: 1, ..Default::default() },
            Zone { name: "Body".into(), leds_count: 2, ..Default::default() },
        ],
        leds: vec![Led { name: "Wheel".into(), value: 0 }, Led { name: "Body 1".into(), value: 0 }, Led { name: "Body 2".into(), value: 0 }],
        colors: vec![Rgb::default(); 3],
        ..Default::default()
    }
}

pub fn no_direct() -> Device {
    Device {
        kind: 6,
        name: "Redragon M711 Cobra".into(),
        location: "HID: /dev/hidraw3".into(),
        modes: vec![
            Mode {
                name: "Static".into(), flags: MODE_FLAG_HAS_MODE_SPECIFIC_COLOR | MODE_FLAG_HAS_BRIGHTNESS,
                brightness_min: 0, brightness_max: 255, colors_min: 1, colors_max: 1, colors: vec![Rgb { r: 1, g: 1, b: 1 }], ..Default::default()
            },
            Mode {
                name: "Breathing".into(), flags: MODE_FLAG_HAS_SPEED | MODE_FLAG_HAS_MODE_SPECIFIC_COLOR,
                speed_min: 0, speed_max: 2, colors_min: 1, colors_max: 1, colors: vec![Rgb::default()], ..Default::default()
            },
        ],
        zones: vec![Zone { name: "Mouse".into(), leds_count: 1, ..Default::default() }],
        leds: vec![Led { name: "Logo".into(), value: 0 }],
        colors: vec![Rgb::default()],
        ..Default::default()
    }
}

pub fn plain() -> Device {
    Device { kind: 5, name: "Office keyboard".into(), ..Default::default() }
}

// ------------------------------------------------------------------ stand-in OpenRGB server

use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};

#[derive(Debug, Clone, PartialEq)]
pub enum Got {
    CustomMode(u32),
    Mode { dev: u32, index: i32, bytes: Vec<u8> },
    Leds { dev: u32, colors: Vec<[u8; 3]> },
    Rescan,
    Name(String),
}

pub struct Server {
    pub port: u16,
    pub got: Arc<Mutex<Vec<Got>>>,
    pub devices: Arc<Mutex<Vec<Device>>>,
}

/// Behaves like OpenRGB 1.1's NetworkServer for the packets the app uses, speaking
/// `server_proto`. It also sends an unrequested DEVICE_LIST_UPDATED packet before
/// its first controller-count reply, like a real server after a hot-plug.
pub fn serve(devices: Vec<Device>, server_proto: u32) -> Server {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let got = Arc::new(Mutex::new(Vec::new()));
    let devices = Arc::new(Mutex::new(devices));
    let (g, d) = (got.clone(), devices.clone());
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut s) = stream else { continue };
            let (g, d) = (g.clone(), d.clone());
            std::thread::spawn(move || {
                let mut client_proto = 0u32;
                let mut first_count = true;
                loop {
                    let mut h = [0u8; 16];
                    if s.read_exact(&mut h).is_err() { return; }
                    assert_eq!(&h[..4], b"ORGB");
                    let dev = u32::from_le_bytes(h[4..8].try_into().unwrap());
                    let id = u32::from_le_bytes(h[8..12].try_into().unwrap());
                    let size = u32::from_le_bytes(h[12..16].try_into().unwrap()) as usize;
                    let mut body = vec![0u8; size];
                    s.read_exact(&mut body).unwrap();
                    let u32_at = |b: &[u8], i: usize| u32::from_le_bytes(b[i..i + 4].try_into().unwrap());
                    let reply = |s: &mut std::net::TcpStream, dev: u32, id: u32, data: &[u8]| {
                        let mut p = header(dev, id, data.len() as u32).to_vec();
                        p.extend_from_slice(data);
                        s.write_all(&p).unwrap();
                    };
                    match id {
                        REQUEST_PROTOCOL_VERSION => {
                            client_proto = if size == 4 { u32_at(&body, 0) } else { 0 }.min(server_proto);
                            reply(&mut s, 0, id, &server_proto.to_le_bytes());
                        }
                        SET_CLIENT_NAME => g.lock().unwrap().push(Got::Name(String::from_utf8_lossy(&body[..body.len() - 1]).into())),
                        REQUEST_CONTROLLER_COUNT => {
                            if first_count { first_count = false; reply(&mut s, 0, DEVICE_LIST_UPDATED, &[]); }
                            reply(&mut s, 0, id, &(d.lock().unwrap().len() as u32).to_le_bytes());
                        }
                        REQUEST_CONTROLLER_DATA => {
                            // versions < 6 send their protocol version with the request
                            let p = if size == 4 { u32_at(&body, 0) } else { 0 };
                            assert!(p <= client_proto, "asked for a newer protocol than negotiated");
                            let data = encode_device(&d.lock().unwrap()[dev as usize], p);
                            reply(&mut s, dev, id, &data);
                        }
                        SET_CUSTOM_MODE => { assert_eq!(size, 0); g.lock().unwrap().push(Got::CustomMode(dev)); }
                        UPDATE_MODE => {
                            assert_eq!(u32_at(&body, 0) as usize, size, "UpdateMode size field must equal the packet size");
                            let index = i32::from_le_bytes(body[4..8].try_into().unwrap());
                            g.lock().unwrap().push(Got::Mode { dev, index, bytes: body[8..].to_vec() });
                        }
                        UPDATE_LEDS => {
                            assert_eq!(u32_at(&body, 0) as usize, size, "UpdateLEDs size field must equal the packet size");
                            let n = u16::from_le_bytes(body[4..6].try_into().unwrap()) as usize;
                            assert_eq!(size, 6 + n * 4);
                            let colors = (0..n).map(|i| { let c = &body[6 + i * 4..]; [c[0], c[1], c[2]] }).collect();
                            g.lock().unwrap().push(Got::Leds { dev, colors });
                        }
                        REQUEST_RESCAN_DEVICES => g.lock().unwrap().push(Got::Rescan),
                        other => panic!("unexpected packet {other}"),
                    }
                }
            });
        }
    });
    Server { port, got, devices }
}
