---
paths:
  - "packaging/**"
  - ".github/workflows/**"
---

# Packaging and CI

- The scripts run in Windows PowerShell 5.1 and PowerShell 7: no `??`, `?.`, `? :`, `&&` or `||` between commands, and
  `Join-Path` with two parts. They run under `Set-StrictMode -Version 3.0`: an optional property is read through
  `PSObject.Properties['Name']`.
- Every sentence they show lives in `en\install.psd1`, whose keys `de\install.psd1` and `it\install.psd1` keep (*Sie*
  in German, *tu* in Italian, Windows' own names for its parts, as `docs/ui.md` has them); the scripts themselves stay
  ASCII. A `.psd1` beyond ASCII is UTF-8 with a BOM, and in a single-quoted string a curly apostrophe ends the string
  as a straight one does: write `''`.
- `uninstall.ps1` removes only the files `install.ps1` copies: a new file in the ZIP goes into both scripts' lists
  (`$ProgramFiles`, `$LanguageFolders`) and into `package.ps1`. Of the registry it removes the entry under *Settings >
  Apps* and Shoebox's startup entry, the latter only when it runs this installation's `Shoebox.exe`.
- A Rust crate under a license `licenses/about.toml` does not accept fails the ZIP, as does an npm package
  `licenses/licenses.mjs` does not accept: taking one in is a decision, not a fix. The npm packages listed are those the
  UI's builds hold (`ui/dist-packages`), not every package the lockfile reaches; a package without a license file gives
  its README's license section when that holds the whole text. cargo-about runs offline and reads every crate of the
  lockfile, other platforms' too, which a Windows build never downloads: `licenses.mjs` runs `cargo fetch` first.
- Shoebox's own license is the root `LICENSE` (MIT), which `licenses.mjs` puts first in `LICENSES.txt`; its copyright
  line is also `bundle.copyright` in `app/tauri.conf.json`, the exe's details: the two change together.
- A running Shoebox is ended with `Shoebox.exe --quit`, never by closing its window, which only hides it in the
  notification area; what has not ended 15 seconds later is stopped by force.
- CI (`.github/workflows/build.yml`) parses the scripts in both PowerShells, builds the ZIP, installs it with 5.1,
  starts `Shoebox.exe` with `SHOEBOX_DATA_DIR`, ends it with `--quit`, starts it with `--background` (no window and no
  WebView until a second start makes them) and ends it again, and uninstalls it with 7, a startup entry with it: a
  change to what is installed changes those checks with it. Windows counts windows of Shoebox's that are never drawn as
  visible (tao's event loop's, the single instance's), so `MainWindowHandle` is never zero: a check finds Shoebox's
  window by its title, `Shoebox`, and its WebView by the `msedgewebview2.exe` it starts.
