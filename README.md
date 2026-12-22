# Peripheral Device Control (Bloody Control)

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

Every 5 seconds the app asks Windows (PowerShell `Get-PnpDevice`) which USB and Bluetooth devices are plugged in, then:

- **Bloody / A4Tech:** recognised by USB vendor id `09DA` or by "Bloody"/"A4Tech" in the product name.
- **Redragon:** recognised by "Redragon" in the product name. Redragon uses chips from other makers (SinoWealth, Holtek, Sonix…), so a nameless device on one of those chips is shown under **Possible matches** for you to confirm.
- **Ewadn:** recognised by "Ewadn" in the product name.
- **C-Media headsets** (your Bloody CM7.1 / CM108B) are offered as a possible Bloody match.

Anything missed can be set by hand under **All devices** (pick the brand next to it) and is remembered.

Battery levels are real for Bluetooth devices (read from Windows). USB devices don't report battery to Windows, so they show "—".

## What is and isn't connected to the hardware yet

Saved in the app and working: DPI stages, buttons, key assign, macros (recording), EQ with a live sound preview, surround, lighting, profiles, export/import, start with Windows, connect/disconnect/low-battery alerts.

Not yet written into the devices: Bloody and Redragon use closed USB protocols, so sending DPI, lighting or macros into the device's memory needs that protocol worked out per model.

## Files

- `main.js`: window, Windows device scan, notifications
- `src/detect.js`: brand and device-type detection
- `src/data.js`: settings, presets, saving
- `src/ui.js`: widgets and device drawings
- `src/pages.js`: every page
- `src/app.js`: navigation, battery side panel, live updates
