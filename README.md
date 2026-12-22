# Peripheral Device Control (Bloody Control)

<img src="screenshots/logo-animation.gif" width="120" alt="Bloody Control logo">

Control center for Bloody, Redragon and Ewadn mice, keyboards and headsets.

## Run it on Windows

**Easiest:** from the [Releases page](https://github.com/X4rham-XD/peripheral-device-control-software/releases) download either:

- `BloodyControl-<version>-setup.exe`: installs the app for your Windows user, with a Start menu entry.
- `BloodyControl-<version>-portable.exe`: a single file. Double-click it, nothing to install.

Windows SmartScreen may warn because the app isn't code-signed: click **More info → Run anyway**.
The app uses Microsoft Edge WebView2, which Windows 10 and 11 normally already have. The installer adds it if it is missing.

**From source:** the app is written in Rust with [Tauri](https://tauri.app). Install [Rust](https://rustup.rs) and Node.js, then in this folder run:

```
npm install
npm start
```

To build the Windows app: `npm run dist` (output in `src-tauri/target/release/`).
Tests: `npm test` (interface) and `npm run test:rust` (Rust side).

## Publishing a release

1. Set the new `version` in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml` (the workflow stops if they differ) and, optionally, write `release-notes/v<version>.md`.
2. On GitHub open **Actions → Release → Run workflow**. It tests, builds on Windows and publishes the installer, the portable exe and checksums as release `v<version>`.

## How detection works

Every 5 seconds the app asks Windows (PowerShell `Get-PnpDevice`) which USB and Bluetooth devices are plugged in.

- **Every mouse, keyboard and USB headset is listed.**
- **Exact model:** the app looks up each device's USB ID in the background (no browser window), in this order:
  1. the name OpenRGB reports, when it controls the device;
  2. [`data/models.json`](data/models.json), the USB IDs of every device OpenRGB can light, built from OpenRGB's code. A copy ships with the app, and a newer one is downloaded weekly from this repository;
  3. the public [USB ID database](https://github.com/usbids/usbids), downloaded weekly;
  4. the name Device Manager shows, or the name the device reports about itself ("2.4G Wireless Receiver").

  Some cheap receivers share one USB ID across several models; the device page then shows the other models with the same ID.
- **Type** comes from the device's main USB interface: a gaming mouse puts its pointer first and its macro keys second, and a keyboard does the reverse.
- **Brand:** Bloody / A4Tech by USB vendor id `09DA` or by name; Redragon and Ewadn (also spelled "EWEADN") by name. When the brand can only be guessed from the chip maker (SinoWealth, Holtek, Sonix, C-Media…), the app asks you to confirm.
- Anything still wrong can be fixed with **Rename**, **Lights** and **Type** on the device's page, or under **All devices**, and the app remembers it.
- Settings → Detection → "Only Bloody, Redragon and Ewadn" hides everything else.

Battery levels are real for Bluetooth devices (read from Windows). USB and 2.4G-receiver devices don't report battery to Windows, so they show "—" with the reason.

## DPI

DPI stages change your sensitivity through the Windows pointer speed (Settings → Mouse), the only setting every mouse responds to without its maker's protocol. Enter "Your mouse's own DPI" on the Performance page, then each stage is scaled from it: on a 1600 DPI mouse, 800 sets speed 6 (×0.5) and 3200 sets speed 14 (×2). Windows tops out at ×3.5, so higher stages are capped and the page shows the real result. "Restore Windows default" puts the speed back to 10.

## Lighting

The Lighting tab only appears on devices that have lights: ones OpenRGB controls, or whose USB ID is in OpenRGB's list. Set **Lights → Has lights** on the device page if one is missed.

Colours really change through [OpenRGB](https://openrgb.org) (GPL-2.0), the open-source lighting tool that knows the protocols of many Redragon, Bloody and other devices:

- If OpenRGB already runs on your PC with its SDK server on (port 6742), the app uses it.
- Otherwise **Turn on real lighting** (on the Lighting tab or in Settings) downloads the official OpenRGB 1.1 Windows build from codeberg.org into the app's data folder. It then runs it in the background with `--server --server-host 127.0.0.1`, with no window. Its SHA-256 is shown in Settings. It stops when the app closes.
- Only the effects the device really has are offered. Static, Per-key and Off use OpenRGB's Direct mode; Breathing, Spectrum, Wave and Reactive use the device's own effect, with its speed and brightness range.
- A device OpenRGB doesn't support keeps its settings saved in the app, and the page says so.

## What is and isn't connected to the hardware yet

Working on your PC now: detection with exact models, Bluetooth battery levels, DPI stages and acceleration (through Windows), lighting and per-key colours on devices OpenRGB supports, connect / disconnect / low-battery alerts, start with Windows, profiles, export / import.

Saved in the app: buttons, key assign, macros (recording), EQ with a live sound preview, surround, and lighting on devices OpenRGB doesn't support.

Lights OpenRGB can't change (for example the Redragon K673 Pro and EWEADN mice): if the maker's own app is installed (EWEADN E-HUB, a Redragon keyboard app, Bloody7), the device page shows an **Open** button for it. The app only finds and starts the program that is already installed. None of the makers' software is included in this project.

Not yet written into the devices: Bloody and Redragon use closed USB protocols, so sending polling rate, buttons or macros into the device's memory needs that protocol worked out per model.

## Files

The Rust side, in `src-tauri/src`:

- `lib.rs`: window, commands for the interface, background scans and downloads
- `scan.rs`: Windows device scan (PowerShell `Get-PnpDevice`, run hidden)
- `mouse.rs`: pointer speed and acceleration through the Windows API
- `vendor.rs`: finds the makers' own lighting apps in Program Files and opens them
- `models.rs`: exact-model lookup by USB ID
- `openrgb.rs`: OpenRGB SDK network protocol
- `lighting.rs`: which effects a device has, and sending them through OpenRGB
- `src-tauri/tests`: Rust tests, including a stand-in OpenRGB server

The interface, in `src` (HTML, CSS and JavaScript, shown in WebView2):

- `src/host.js`: connects the interface to the Rust side
- `data/models.json`: USB IDs of devices OpenRGB can light, built into the app (a newer copy is fetched weekly). Rebuild it with `node tools/build-models.js <OpenRGB checkout>`
- `src/detect.js`: brand and device-type detection
- `src/data.js`: settings, presets, saving
- `src/ui.js`: widgets, device drawings and the animated logo
- `src/pages.js`: every page
- `src/app.js`: navigation, battery side panel, live updates
