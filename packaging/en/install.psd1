# The words of install.ps1 and uninstall.ps1 in English, which they fall back to for any language they do not speak.
# Keep the keys of de\install.psd1 and it\install.psd1 the same. Saved as UTF-8 with a BOM, which Windows PowerShell 5.1
# needs to read anything but ASCII.
@{
    YesLetters          = 'y'

    Title               = 'Installing Shoebox {0}'
    NeedsWindows        = 'Shoebox needs 64-bit Windows 10 or 11, and this PC has {0}.'
    NeedsWebView2       = 'Shoebox needs the Microsoft Edge WebView2 Runtime, which this PC does not have. Install it from Microsoft, then run install.ps1 again.'
    OpenWebView2Page    = 'Open Microsoft''s download page now? [Y/N]'
    ProgramMissing      = 'Shoebox.exe is not beside install.ps1. Unzip the whole ZIP file and run install.ps1 in its folder.'
    Running             = 'Shoebox is running.'
    CloseIt             = 'Close it now and go on? [Y/N]'
    StillRunning        = 'Shoebox is still running. Close it, then run {0} again.'
    Copying             = 'Copying the program to {0}'
    StartMenuShortcut   = 'Adding Shoebox to the Start menu'
    DesktopShortcut     = 'Putting a shortcut on the desktop'
    ShortcutDescription = 'Your photos and videos, day by day'
    Registering         = 'Listing Shoebox under Settings > Apps'
    Installed           = 'Shoebox {0} is installed. Start it from the Start menu.'
    Updated             = 'Shoebox is updated to {0}. The library, the albums and the thumbnails are as they were.'
    StartNow            = 'Start Shoebox now? [Y/N]'
    InstallFailed       = 'Shoebox could not be installed: {0}'
    RemovingFormer      = 'Removing Gallery, the former name of Shoebox. Its library, albums and thumbnails are kept.'
    FormerRunning       = 'Gallery, the former name of Shoebox, is running.'
    FormerStillRunning  = 'Gallery is still running. Close it, then run {0} again.'
    FormerFailed        = 'Gallery, the former name of Shoebox, could not be removed from {0}. Remove it under Settings > Apps, then run install.ps1 again.'

    UninstallTitle      = 'Removing Shoebox'
    NotInstalled        = 'Shoebox is not installed for this user.'
    RemovingShortcuts   = 'Removing the shortcuts'
    Unregistering       = 'Taking Shoebox off Settings > Apps'
    RemovingStartup     = 'Taking Shoebox off the startup apps'
    RemovingProgram     = 'Removing the program from {0}'
    RemoveData          = 'Delete the library and the thumbnails in {0} too? The albums and the settings go with them; the photos and videos themselves stay where they are. [Y/N]'
    RemovingData        = 'Deleting the library and the thumbnails'
    DataKept            = 'The library and the thumbnails stay in {0}.'
    Uninstalled         = 'Shoebox is removed. No photo or video was touched.'
    UninstallFailed     = 'Shoebox could not be removed: {0}'

    PressEnter          = 'Press Enter to close this window'
}
