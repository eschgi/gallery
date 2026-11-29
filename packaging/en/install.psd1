# The words of install.ps1 and uninstall.ps1 in English, which they fall back to for any language they do not speak.
# Keep the keys of de\install.psd1 and it\install.psd1 the same. Saved as UTF-8 with a BOM, which Windows PowerShell 5.1
# needs to read anything but ASCII.
@{
    YesLetters          = 'y'

    Title               = 'Installing Gallery {0}'
    NeedsWindows        = 'Gallery needs 64-bit Windows 10 or 11, and this PC has {0}.'
    NeedsWebView2       = 'Gallery needs the Microsoft Edge WebView2 Runtime, which this PC does not have. Install it from Microsoft, then run install.ps1 again.'
    OpenWebView2Page    = 'Open Microsoft''s download page now? [Y/N]'
    ProgramMissing      = 'Gallery.exe is not beside install.ps1. Unzip the whole ZIP file and run install.ps1 in its folder.'
    Running             = 'Gallery is running.'
    CloseIt             = 'Close it now and go on? [Y/N]'
    StillRunning        = 'Gallery is still running. Close it, then run {0} again.'
    Copying             = 'Copying the program to {0}'
    StartMenuShortcut   = 'Adding Gallery to the Start menu'
    DesktopShortcut     = 'Putting a shortcut on the desktop'
    ShortcutDescription = 'Your photos and videos, day by day'
    Registering         = 'Listing Gallery under Settings > Apps'
    Installed           = 'Gallery {0} is installed. Start it from the Start menu.'
    Updated             = 'Gallery is updated to {0}. The library, the albums and the thumbnails are as they were.'
    StartNow            = 'Start Gallery now? [Y/N]'
    InstallFailed       = 'Gallery could not be installed: {0}'

    UninstallTitle      = 'Removing Gallery'
    NotInstalled        = 'Gallery is not installed for this user.'
    RemovingShortcuts   = 'Removing the shortcuts'
    Unregistering       = 'Taking Gallery off Settings > Apps'
    RemovingStartup     = 'Taking Gallery off the startup apps'
    RemovingProgram     = 'Removing the program from {0}'
    RemoveData          = 'Delete the library and the thumbnails in {0} too? The albums and the settings go with them; the photos and videos themselves stay where they are. [Y/N]'
    RemovingData        = 'Deleting the library and the thumbnails'
    DataKept            = 'The library and the thumbnails stay in {0}.'
    Uninstalled         = 'Gallery is removed. No photo or video was touched.'
    UninstallFailed     = 'Gallery could not be removed: {0}'

    PressEnter          = 'Press Enter to close this window'
}
