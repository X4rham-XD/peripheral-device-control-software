//! Minimal client for the OpenRGB SDK protocol (the server OpenRGB runs on
//! 127.0.0.1:6742). Packet layouts follow OpenRGB 1.1's own serialization code
//! (RGBController.cpp / NetworkServer.cpp). Protocol version 4 is used: OpenRGB
//! 0.9, 1.0 and 1.1 all speak it, and the server answers in the lower of the two
//! versions.

use std::io::{self, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::time::Duration;

pub const PORT: u16 = 6742;
pub const CLIENT_PROTOCOL: u32 = 4;

pub const REQUEST_CONTROLLER_COUNT: u32 = 0;
pub const REQUEST_CONTROLLER_DATA: u32 = 1;
pub const REQUEST_PROTOCOL_VERSION: u32 = 40;
pub const SET_CLIENT_NAME: u32 = 50;
pub const DEVICE_LIST_UPDATED: u32 = 100;
pub const REQUEST_RESCAN_DEVICES: u32 = 140;
pub const UPDATE_LEDS: u32 = 1050;
pub const SET_CUSTOM_MODE: u32 = 1100;
pub const UPDATE_MODE: u32 = 1101;

pub const MODE_FLAG_HAS_SPEED: u32 = 1 << 0;
pub const MODE_FLAG_HAS_BRIGHTNESS: u32 = 1 << 4;
pub const MODE_FLAG_HAS_PER_LED_COLOR: u32 = 1 << 5;
pub const MODE_FLAG_HAS_MODE_SPECIFIC_COLOR: u32 = 1 << 6;
pub const MODE_COLORS_MODE_SPECIFIC: u32 = 2;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, serde::Serialize)]
pub struct Rgb {
    pub r: u8,
    pub g: u8,
    pub b: u8,
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Mode {
    pub name: String,
    pub value: i32,
    pub flags: u32,
    pub speed_min: u32,
    pub speed_max: u32,
    pub brightness_min: u32,
    pub brightness_max: u32,
    pub colors_min: u32,
    pub colors_max: u32,
    pub speed: u32,
    pub brightness: u32,
    pub direction: u32,
    pub color_mode: u32,
    pub colors: Vec<Rgb>,
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Zone {
    pub name: String,
    pub kind: u32,
    pub leds_min: u32,
    pub leds_max: u32,
    pub leds_count: u32,
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Led {
    pub name: String,
    pub value: u32,
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Device {
    pub kind: u32,
    pub name: String,
    pub vendor: String,
    pub description: String,
    pub version: String,
    pub serial: String,
    pub location: String,
    pub active_mode: i32,
    pub modes: Vec<Mode>,
    pub zones: Vec<Zone>,
    pub leds: Vec<Led>,
    pub colors: Vec<Rgb>,
}

// ---------------------------------------------------------------- decoding

fn bad(msg: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, msg.to_string())
}

struct Reader<'a> {
    buf: &'a [u8],
    pos: usize,
}

impl<'a> Reader<'a> {
    fn take(&mut self, n: usize) -> io::Result<&'a [u8]> {
        if self.pos + n > self.buf.len() {
            return Err(bad("OpenRGB sent a shorter device description than expected"));
        }
        let s = &self.buf[self.pos..self.pos + n];
        self.pos += n;
        Ok(s)
    }
    fn u16(&mut self) -> io::Result<u16> {
        Ok(u16::from_le_bytes(self.take(2)?.try_into().unwrap()))
    }
    fn u32(&mut self) -> io::Result<u32> {
        Ok(u32::from_le_bytes(self.take(4)?.try_into().unwrap()))
    }
    fn i32(&mut self) -> io::Result<i32> {
        Ok(i32::from_le_bytes(self.take(4)?.try_into().unwrap()))
    }
    /// u16 length (including the terminating zero), then the bytes.
    fn string(&mut self) -> io::Result<String> {
        let n = self.u16()? as usize;
        let raw = self.take(n)?;
        let raw = raw.split(|&c| c == 0).next().unwrap_or(&[]);
        Ok(String::from_utf8_lossy(raw).into_owned())
    }
    fn color(&mut self) -> io::Result<Rgb> {
        let c = self.take(4)?;
        Ok(Rgb { r: c[0], g: c[1], b: c[2] })
    }
}

fn read_mode(r: &mut Reader, proto: u32) -> io::Result<Mode> {
    let mut m = Mode { name: r.string()?, value: r.i32()?, flags: r.u32()?, speed_min: r.u32()?, speed_max: r.u32()?, ..Default::default() };
    if proto >= 3 {
        m.brightness_min = r.u32()?;
        m.brightness_max = r.u32()?;
    }
    m.colors_min = r.u32()?;
    m.colors_max = r.u32()?;
    m.speed = r.u32()?;
    if proto >= 3 {
        m.brightness = r.u32()?;
    }
    m.direction = r.u32()?;
    m.color_mode = r.u32()?;
    let n = r.u16()?;
    for _ in 0..n {
        m.colors.push(r.color()?);
    }
    Ok(m)
}

fn read_zone(r: &mut Reader, proto: u32) -> io::Result<Zone> {
    let z = Zone { name: r.string()?, kind: r.u32()?, leds_min: r.u32()?, leds_max: r.u32()?, leds_count: r.u32()? };
    // Matrix map: u16 byte size, then height/width/map (skipped: not needed here).
    let matrix = r.u16()? as usize;
    r.take(matrix)?;
    if proto >= 4 {
        let segments = r.u16()?;
        for _ in 0..segments {
            r.string()?; // name
            r.take(12)?; // type, start index, LED count
        }
    }
    if proto >= 5 {
        r.u32()?; // zone flags
    }
    Ok(z)
}

/// Parses a REQUEST_CONTROLLER_DATA reply (which starts with its own u32 size).
pub fn parse_device(buf: &[u8], proto: u32) -> io::Result<Device> {
    let mut r = Reader { buf, pos: 0 };
    let _size = r.u32()?;
    let mut d = Device { kind: r.u32()?, name: r.string()?, ..Default::default() };
    if proto >= 1 {
        d.vendor = r.string()?;
    }
    d.description = r.string()?;
    d.version = r.string()?;
    d.serial = r.string()?;
    d.location = r.string()?;
    let modes = r.u16()?;
    d.active_mode = r.i32()?;
    for _ in 0..modes {
        d.modes.push(read_mode(&mut r, proto)?);
    }
    let zones = r.u16()?;
    for _ in 0..zones {
        d.zones.push(read_zone(&mut r, proto)?);
    }
    let leds = r.u16()?;
    for _ in 0..leds {
        d.leds.push(Led { name: r.string()?, value: r.u32()? });
    }
    let colors = r.u16()?;
    for _ in 0..colors {
        d.colors.push(r.color()?);
    }
    if proto >= 5 {
        let names = r.u16()?; // LED display names
        for _ in 0..names {
            r.string()?;
        }
        r.u32()?; // device flags
    }
    Ok(d)
}

// ---------------------------------------------------------------- encoding

fn put_string(out: &mut Vec<u8>, s: &str) {
    out.extend_from_slice(&((s.len() + 1) as u16).to_le_bytes());
    out.extend_from_slice(s.as_bytes());
    out.push(0);
}
fn put_color(out: &mut Vec<u8>, c: Rgb) {
    out.extend_from_slice(&[c.r, c.g, c.b, 0]);
}

/// A mode as OpenRGB's SetModeDescription reads it (same layout it sends).
pub fn encode_mode(m: &Mode, proto: u32) -> Vec<u8> {
    let mut o = Vec::new();
    put_string(&mut o, &m.name);
    o.extend_from_slice(&m.value.to_le_bytes());
    for v in [m.flags, m.speed_min, m.speed_max] {
        o.extend_from_slice(&v.to_le_bytes());
    }
    if proto >= 3 {
        o.extend_from_slice(&m.brightness_min.to_le_bytes());
        o.extend_from_slice(&m.brightness_max.to_le_bytes());
    }
    for v in [m.colors_min, m.colors_max, m.speed] {
        o.extend_from_slice(&v.to_le_bytes());
    }
    if proto >= 3 {
        o.extend_from_slice(&m.brightness.to_le_bytes());
    }
    o.extend_from_slice(&m.direction.to_le_bytes());
    o.extend_from_slice(&m.color_mode.to_le_bytes());
    o.extend_from_slice(&(m.colors.len() as u16).to_le_bytes());
    for c in &m.colors {
        put_color(&mut o, *c);
    }
    o
}

/// UPDATE_MODE payload: u32 total size, i32 mode index, mode description.
pub fn update_mode_payload(index: usize, m: &Mode, proto: u32) -> Vec<u8> {
    let body = encode_mode(m, proto);
    let total = 4 + 4 + body.len();
    let mut o = Vec::with_capacity(total);
    o.extend_from_slice(&(total as u32).to_le_bytes());
    o.extend_from_slice(&(index as i32).to_le_bytes());
    o.extend_from_slice(&body);
    o
}

/// UPDATE_LEDS payload: u32 total size, u16 colour count, colours.
pub fn update_leds_payload(colors: &[Rgb]) -> Vec<u8> {
    let total = 4 + 2 + colors.len() * 4;
    let mut o = Vec::with_capacity(total);
    o.extend_from_slice(&(total as u32).to_le_bytes());
    o.extend_from_slice(&(colors.len() as u16).to_le_bytes());
    for c in colors {
        put_color(&mut o, *c);
    }
    o
}

/// The device description exactly as OpenRGB's GetDeviceDescriptionData writes
/// it (used by the tests' stand-in server).
pub fn encode_device(d: &Device, proto: u32) -> Vec<u8> {
    let mut o = Vec::new();
    o.extend_from_slice(&d.kind.to_le_bytes());
    put_string(&mut o, &d.name);
    if proto >= 1 {
        put_string(&mut o, &d.vendor);
    }
    for s in [&d.description, &d.version, &d.serial, &d.location] {
        put_string(&mut o, s);
    }
    o.extend_from_slice(&(d.modes.len() as u16).to_le_bytes());
    o.extend_from_slice(&d.active_mode.to_le_bytes());
    for m in &d.modes {
        o.extend_from_slice(&encode_mode(m, proto));
    }
    o.extend_from_slice(&(d.zones.len() as u16).to_le_bytes());
    for z in &d.zones {
        put_string(&mut o, &z.name);
        for v in [z.kind, z.leds_min, z.leds_max, z.leds_count] {
            o.extend_from_slice(&v.to_le_bytes());
        }
        o.extend_from_slice(&0u16.to_le_bytes()); // no matrix map
        if proto >= 4 {
            o.extend_from_slice(&0u16.to_le_bytes()); // no segments
        }
        if proto >= 5 {
            o.extend_from_slice(&0u32.to_le_bytes());
        }
    }
    o.extend_from_slice(&(d.leds.len() as u16).to_le_bytes());
    for l in &d.leds {
        put_string(&mut o, &l.name);
        o.extend_from_slice(&l.value.to_le_bytes());
    }
    o.extend_from_slice(&(d.colors.len() as u16).to_le_bytes());
    for c in &d.colors {
        put_color(&mut o, *c);
    }
    if proto >= 5 {
        o.extend_from_slice(&0u16.to_le_bytes()); // no LED display names
        o.extend_from_slice(&0u32.to_le_bytes()); // device flags
    }
    let mut full = ((o.len() + 4) as u32).to_le_bytes().to_vec();
    full.extend_from_slice(&o);
    full
}

pub fn header(dev: u32, id: u32, size: u32) -> [u8; 16] {
    let mut h = [0u8; 16];
    h[..4].copy_from_slice(b"ORGB");
    h[4..8].copy_from_slice(&dev.to_le_bytes());
    h[8..12].copy_from_slice(&id.to_le_bytes());
    h[12..16].copy_from_slice(&size.to_le_bytes());
    h
}

// ---------------------------------------------------------------- client

pub struct Client {
    stream: TcpStream,
    pub proto: u32,
    /// Set when OpenRGB announced that devices were added or removed.
    pub list_changed: bool,
}

impl Client {
    pub fn connect(port: u16, timeout: Duration) -> io::Result<Client> {
        let addr = SocketAddr::from(([127, 0, 0, 1], port));
        let stream = TcpStream::connect_timeout(&addr, timeout)?;
        stream.set_read_timeout(Some(Duration::from_secs(8)))?;
        stream.set_write_timeout(Some(Duration::from_secs(8)))?;
        stream.set_nodelay(true)?;
        let mut c = Client { stream, proto: 0, list_changed: false };
        c.send(0, REQUEST_PROTOCOL_VERSION, &CLIENT_PROTOCOL.to_le_bytes())?;
        let reply = c.recv(0, REQUEST_PROTOCOL_VERSION)?;
        let server = reply.get(..4).map(|b| u32::from_le_bytes(b.try_into().unwrap())).ok_or_else(|| bad("empty protocol reply"))?;
        c.proto = server.min(CLIENT_PROTOCOL);
        if c.proto < 3 {
            return Err(bad("This OpenRGB is too old. Use OpenRGB 0.9 or newer."));
        }
        let mut name = b"Bloody Control".to_vec();
        name.push(0);
        c.send(0, SET_CLIENT_NAME, &name)?;
        Ok(c)
    }

    pub fn send(&mut self, dev: u32, id: u32, data: &[u8]) -> io::Result<()> {
        let mut pkt = header(dev, id, data.len() as u32).to_vec();
        pkt.extend_from_slice(data);
        self.stream.write_all(&pkt)
    }

    /// Reads packets until the reply to (dev, id) arrives. Notifications that
    /// arrive in between are noted (device list changes) or skipped.
    pub fn recv(&mut self, dev: u32, id: u32) -> io::Result<Vec<u8>> {
        loop {
            let mut h = [0u8; 16];
            self.stream.read_exact(&mut h)?;
            if &h[..4] != b"ORGB" {
                return Err(bad("OpenRGB sent data this app does not understand"));
            }
            let pdev = u32::from_le_bytes(h[4..8].try_into().unwrap());
            let pid = u32::from_le_bytes(h[8..12].try_into().unwrap());
            let size = u32::from_le_bytes(h[12..16].try_into().unwrap()) as usize;
            if size > 64 * 1024 * 1024 {
                return Err(bad("OpenRGB sent an oversized packet"));
            }
            let mut body = vec![0u8; size];
            self.stream.read_exact(&mut body)?;
            if pid == DEVICE_LIST_UPDATED {
                self.list_changed = true;
                continue;
            }
            if pid == id && pdev == dev {
                return Ok(body);
            }
        }
    }

    pub fn count(&mut self) -> io::Result<u32> {
        self.send(0, REQUEST_CONTROLLER_COUNT, &[])?;
        let b = self.recv(0, REQUEST_CONTROLLER_COUNT)?;
        b.get(..4).map(|x| u32::from_le_bytes(x.try_into().unwrap())).ok_or_else(|| bad("empty count reply"))
    }

    pub fn device(&mut self, index: u32) -> io::Result<Device> {
        let proto = self.proto;
        self.send(index, REQUEST_CONTROLLER_DATA, &proto.to_le_bytes())?;
        let b = self.recv(index, REQUEST_CONTROLLER_DATA)?;
        parse_device(&b, proto)
    }

    pub fn devices(&mut self) -> io::Result<Vec<Device>> {
        let n = self.count()?;
        (0..n).map(|i| self.device(i)).collect()
    }

    pub fn rescan(&mut self) -> io::Result<()> {
        self.send(0, REQUEST_RESCAN_DEVICES, &[])
    }

    pub fn set_custom_mode(&mut self, index: u32) -> io::Result<()> {
        self.send(index, SET_CUSTOM_MODE, &[])
    }

    pub fn update_mode(&mut self, index: u32, mode_index: usize, m: &Mode) -> io::Result<()> {
        let p = update_mode_payload(mode_index, m, self.proto);
        self.send(index, UPDATE_MODE, &p)
    }

    pub fn update_leds(&mut self, index: u32, colors: &[Rgb]) -> io::Result<()> {
        self.send(index, UPDATE_LEDS, &update_leds_payload(colors))
    }
}
