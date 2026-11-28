# Installation

Gallery is installed from a ZIP with a PowerShell script: no installer, no admin rights, nothing outside the user's own
profile. This page is the design the scripts in `packaging/` will follow.

## The release ZIP

`Gallery-<version>-windows-x64.zip` holds:

| File | Is |
| --- | --- |
| `Gallery.exe` | the app, with its UI inside it |
| `install.ps1` | installs it for the current user, or updates an installed one |
| `uninstall.ps1` | removes it |
| `README.txt` | how to install, in three lines, in English, German and Italian |
| `LICENSES.txt` | the open-source components it ships and their licenses |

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
- asks to close Gallery if it is running;
- copies the files to `%LOCALAPPDATA%\Programs\Gallery` and unblocks them (`Unblock-File`), so that Windows does not stop
  a program it installed as one downloaded from the internet;
- creates a Start menu shortcut, and a desktop shortcut with `-DesktopShortcut`;
- registers Gallery under *Settings → Apps* (`HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Gallery`) with its
  name, version, icon and uninstall command, so that it is removed like any other app;
- leaves the library and the thumbnails in `%LOCALAPPDATA%\Gallery` alone.

Options: `-InstallDirectory <path>`, `-DesktopShortcut`, `-NoStartMenuShortcut`.

## Updating

Run the new ZIP's `install.ps1`. It replaces the program and keeps the library, the albums and the thumbnails.

## Uninstalling

*Settings → Apps → Gallery → Uninstall*, or `uninstall.ps1`. It removes the program, its shortcuts and its entry under
Apps, and asks whether to delete the library and the thumbnails too (`-RemoveData` deletes them without asking). The
photos and videos themselves are never touched.

## Portable

Unzip anywhere and put an empty file named `portable` beside `Gallery.exe`: the library, the thumbnails and the logs are
then kept in a `data` folder beside it, and nothing is written to the profile or the registry. For a USB stick.

## Rules for the scripts

- They run in Windows PowerShell 5.1, which every Windows 10 and 11 has, and in PowerShell 7.
- They speak English, German or Italian, as Windows does for the user: their sentences live beside them in
  `en-US\install.psd1`, `de-DE\install.psd1` and `it-IT\install.psd1`, read with `Import-LocalizedData`, which falls back
  to English for any other language.
- ASCII only, or UTF-8 with a BOM: Windows PowerShell 5.1 reads UTF-8 without a BOM in the ANSI code page and garbles
  every other character. CRLF line endings (`.gitattributes`).
- They change nothing outside the install directory, the two shortcuts and the one registry key, and say what they do.
- They stop with a sentence that says what went wrong and what to do, never with a bare exception.
