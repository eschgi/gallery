# Die Wörter von install.ps1 und uninstall.ps1 auf Deutsch, mit den Schlüsseln von en\install.psd1. Als UTF-8 mit BOM
# gespeichert, das Windows PowerShell 5.1 braucht, um mehr als ASCII zu lesen.
@{
    YesLetters          = 'j,y'

    Title               = 'Gallery {0} wird installiert'
    NeedsWindows        = 'Gallery braucht ein 64-Bit-Windows 10 oder 11, auf diesem PC läuft {0}.'
    NeedsWebView2       = 'Gallery braucht die Microsoft Edge WebView2 Runtime, die auf diesem PC fehlt. Installieren Sie sie von Microsoft und führen Sie install.ps1 danach noch einmal aus.'
    OpenWebView2Page    = 'Die Downloadseite von Microsoft jetzt öffnen? [J/N]'
    ProgramMissing      = 'Gallery.exe liegt nicht neben install.ps1. Entpacken Sie die ganze ZIP-Datei und führen Sie install.ps1 in ihrem Ordner aus.'
    Running             = 'Gallery läuft.'
    CloseIt             = 'Jetzt schließen und weitermachen? [J/N]'
    StillRunning        = 'Gallery läuft noch. Schließen Sie es und führen Sie {0} dann noch einmal aus.'
    Copying             = 'Das Programm wird nach {0} kopiert'
    StartMenuShortcut   = 'Gallery wird ins Startmenü aufgenommen'
    DesktopShortcut     = 'Eine Verknüpfung wird auf den Desktop gelegt'
    ShortcutDescription = 'Ihre Fotos und Videos, Tag für Tag'
    Registering         = 'Gallery wird unter Einstellungen > Apps eingetragen'
    Installed           = 'Gallery {0} ist installiert. Sie starten es im Startmenü.'
    Updated             = 'Gallery ist auf {0} aktualisiert. Bibliothek, Alben und Miniaturansichten sind, wie sie waren.'
    StartNow            = 'Gallery jetzt starten? [J/N]'
    InstallFailed       = 'Gallery konnte nicht installiert werden: {0}'

    UninstallTitle      = 'Gallery wird entfernt'
    NotInstalled        = 'Gallery ist für diesen Benutzer nicht installiert.'
    RemovingShortcuts   = 'Die Verknüpfungen werden entfernt'
    Unregistering       = 'Gallery wird aus Einstellungen > Apps ausgetragen'
    RemovingStartup     = 'Gallery wird aus dem Autostart genommen'
    RemovingProgram     = 'Das Programm wird aus {0} entfernt'
    RemoveData          = 'Auch die Bibliothek und die Miniaturansichten in {0} löschen? Die Alben und die Einstellungen gehen mit; die Fotos und Videos selbst bleiben, wo sie sind. [J/N]'
    RemovingData        = 'Bibliothek und Miniaturansichten werden gelöscht'
    DataKept            = 'Bibliothek und Miniaturansichten bleiben in {0}.'
    Uninstalled         = 'Gallery ist entfernt. Kein Foto und kein Video wurde angerührt.'
    UninstallFailed     = 'Gallery konnte nicht entfernt werden: {0}'

    PressEnter          = 'Drücken Sie die Eingabetaste, um dieses Fenster zu schließen'
}
