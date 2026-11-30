# Installation

Gallery is installed from a ZIP with a PowerShell script: no installer, no admin rights, nothing outside the user's own
profile. The scripts are in `packaging/`; `packaging/package.ps1` puts the ZIP together, and CI builds it on every pull
request (`.github/workflows/build.yml`).

## The release ZIP

`Gallery-<version>-windows-x64.zip` holds:

| File | Is |
| --- | --- |
| `Gallery.exe` | the app, with its UI inside it |
| `install.ps1` | installs it for the current user, or updates an installed one |
| `uninstall.ps1` | removes it |
| `en\install.psd1`, `de\install.psd1`, `it\install.psd1` | the two scripts' words in English, German and Italian |
| `README.txt` | how to install, in three lines, in English, German and Italian |
| `LICENSES.txt` | Gallery's own license (MIT), then the open-source components it ships and their licenses |

Beside it, `Gallery-<version>-windows-x64.zip.sha256` holds its SHA-256 checksum.

## Installing

1. Unzip the file.
2. Right-click `install.ps1` and choose *Run with PowerShell*, or in a PowerShell window:

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\install.ps1
   ```

`install.ps1`:

- checks for 64-bit Windows 10 or 11 and for the WebView2 runtime (the `EdgeUpdate` client key
  `{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}` under `HKLM` or `HKCU`), which Windows 10 and 11 normally have; where it is
  missing, it says so and offers Microsoft's download page;
- asks to close Gallery if it is running, and ends it with `Gallery.exe --quit` (closing its window would only hide it
  in the notification area), by force if it has not ended 15 seconds later;
- copies the files to `%LOCALAPPDATA%\Programs\Gallery` and unblocks them (`Unblock-File`), so that Windows does not stop
  a program it installed as one downloaded from the internet;
- creates a Start menu shortcut, and a desktop shortcut with `-DesktopShortcut`;
- registers Gallery under *Settings → Apps* (`HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Gallery`) with its
  name, version, icon and uninstall command, so that it is removed like any other app;
- leaves the library and the thumbnails in `%LOCALAPPDATA%\Gallery` alone;
- offers to start Gallery.

Options: `-InstallDirectory <path>`, `-DesktopShortcut`, `-NoStartMenuShortcut`, and `-Quiet`, which asks nothing (a
running Gallery stops the installation, and Gallery is not started at the end).

## The firewall, when a phone sends

Receiving from a phone (*From phone*) listens on port 27330. The first time it does on a network, Windows Defender
Firewall asks whether Gallery may receive on it: *Allow access* (an administrator confirms it). Windows treats a
phone's hotspot as a public network, so the public networks need allowing too: tick both kinds in that question, or
later in *Windows Security → Firewall & network protection → Allow an app through firewall → Gallery*. Choosing
*Cancel* makes Windows block Gallery without asking again; the same place allows it then. The installation itself
changes nothing in the firewall: it needs no administrator.

## Updating

Run the new ZIP's `install.ps1`. It replaces the program and keeps the library, the albums and the thumbnails.

## Uninstalling

*Settings → Apps → Gallery → Uninstall*, or `uninstall.ps1`. It ends a running Gallery as `install.ps1` does, removes
the program, its shortcuts, its entry under Apps and, when it starts with Windows, its startup entry, and asks whether
to delete the library and the thumbnails too: `-RemoveData` deletes them without asking, `-KeepData` keeps them without
asking, and `-Quiet` asks nothing and keeps them unless `-RemoveData` is given. Of the install directory it removes only
the files `install.ps1` put there, and the directory once it is empty. The photos and videos themselves are never
touched.

## Portable

Unzip anywhere and put an empty file named `portable` beside `Gallery.exe`: the library, the thumbnails, the log and the
WebView's data are then kept in a `data` folder beside it, and nothing is written to the profile or the registry. For a
USB stick.

## Where the data lives

`%LOCALAPPDATA%\Gallery\` holds `library.sqlite`, `thumbnails.sqlite`, `logs\gallery.log`, `webview\`, WebView2's cache
and storage, and `receiving\`, what receiving from a phone keeps: the phones' sessions and the password's hash, the
week's list of what arrived, the uploads on their way, and in `held\` the programs, scripts and shortcuts a phone sent
that wait to be kept (one still waiting goes with the data folder). The files a phone sends are in the upload folder,
`Pictures\From phone`, and the files folder, `Downloads\From phone`, unless others were chosen, and stay there whatever
the uninstall does. A development build keeps its data in `%LOCALAPPDATA%\Gallery Development\`, so that it never opens
the library of an installed Gallery, and runs beside it; the variable `GALLERY_DATA_DIR` names another folder, as CI's
start of the program does.

## Building the ZIP

```powershell
npm ci                         # once, at the repository's root
cargo install cargo-about --locked --features cli
./packaging/package.ps1        # out\Gallery-<version>-windows-x64.zip
```

`package.ps1` builds the program (`npx tauri build --no-bundle` in `app/`, which builds the UI first), lists the
licenses (`packaging/licenses/licenses.mjs`: Gallery's own `LICENSE`, the Rust crates through cargo-about, offline
once `cargo fetch` has every crate of the lockfile, with the licenses `about.toml` accepts, the UI's npm packages from
`package-lock.json`, and Inter), checks that the scripts and their words have the encodings and line ends Windows
PowerShell 5.1 needs, and zips the lot. `-SkipBuild` takes a program already built.

## Rules for the scripts

- They run in Windows PowerShell 5.1, which every Windows 10 and 11 has, and in PowerShell 7. CI parses them in both,
  installs with 5.1 and uninstalls with 7.
- They speak English, German or Italian, as Windows does for the user: their sentences live beside them in
  `en\install.psd1`, `de\install.psd1` and `it\install.psd1`, read with `Import-LocalizedData`. The folders are named
  after the neutral cultures, so that `de-CH` and `de-AT` find German as `de-DE` does; English is read first and stays
  for any other language.
- ASCII only, or UTF-8 with a BOM: Windows PowerShell 5.1 reads UTF-8 without a BOM in the ANSI code page and garbles
  every other character. CRLF line endings (`.gitattributes`). `package.ps1` refuses a file that breaks either.
- They change nothing outside the install directory, the two shortcuts and the one registry key, and say what they do.
- They stop with a sentence that says what went wrong and what to do, never with a bare exception.
- Started from Explorer or from *Settings → Apps*, they wait for Enter at the end, so that the window does not close
  before it is read.
