# Peripheral Device Control (Bloody Control)

<img src="screenshots/logo-animation.gif" width="120" alt="Bloody Control logo">

Control center for Bloody, Redragon and Ewadn mice, keyboards and headsets.

## Run it on Windows

**Easiest:** download `BloodyControl-<version>-portable.exe` from the [Releases page](https://github.com/X4rham-XD/peripheral-device-control-software/releases) and double-click it. Nothing to install.
Windows SmartScreen may warn because the app isn't code-signed: click **More info → Run anyway**.

**From source:** install Node.js, then in this folder run:

```
npm install
npm start
```

To rebuild the Windows exe: `npm run dist` (output in `dist/`).

## Publishing a release

1. Set the new `version` in `package.json` and, optionally, write `release-notes/v<version>.md`.
2. On GitHub open **Actions → Release → Run workflow**. It tests, builds on Windows and publishes the exe, zip and checksums as release `v<version>`.

## How detection works

Every 5 seconds the app asks Windows (PowerShell `Get-PnpDevice`) which USB and Bluetooth devices are plugged in.

- **Every mouse, keyboard and USB headset is listed**, under the name Device Manager shows. When Windows only has a generic name ("HID-compliant mouse"), the name the device reports about itself is used instead ("2.4G Wireless Receiver").
- **Type** comes from the device's main USB interface: a gaming mouse puts its pointer first and its macro keys second, and a keyboard does the reverse.
- **Brand:** Bloody / A4Tech by USB vendor id `09DA` or by name; Redragon and Ewadn (also spelled "EWEADN") by name. When the brand can only be guessed from the chip maker (SinoWealth, Holtek, Sonix, C-Media…), the app asks you to confirm.
- Anything still wrong can be fixed with **Rename** and **Type** on the device's page, or under **All devices**, and the app remembers it.
- Settings → Detection → "Only Bloody, Redragon and Ewadn" hides everything else.

Battery levels are real for Bluetooth devices (read from Windows). USB and 2.4G-receiver devices don't report battery to Windows, so they show "—" with the reason.

## DPI

DPI stages change your sensitivity through the Windows pointer speed (Settings → Mouse), the only setting every mouse responds to without its maker's protocol. Enter "Your mouse's own DPI" on the Performance page, then each stage is scaled from it: on a 1600 DPI mouse, 800 sets speed 6 (×0.5) and 3200 sets speed 14 (×2). Windows tops out at ×3.5, so higher stages are capped and the page shows the real result. "Restore Windows default" puts the speed back to 10.

## What is and isn't connected to the hardware yet

Working on your PC now: detection, Bluetooth battery levels, DPI stages and acceleration (through Windows), connect / disconnect / low-battery alerts, start with Windows, profiles, export / import.

Saved in the app: buttons, key assign, per-key colours and lighting, macros (recording), EQ with a live sound preview, surround.

Not yet written into the devices: Bloody and Redragon use closed USB protocols, so sending polling rate, lighting, buttons or macros into the device's memory needs that protocol worked out per model.

## Files

- `main.js`: window, Windows device scan, notifications
- `src/detect.js`: brand and device-type detection
- `src/data.js`: settings, presets, saving
- `src/ui.js`: widgets, device drawings and the animated logo
- `src/pages.js`: every page
- `src/app.js`: navigation, battery side panel, live updates
