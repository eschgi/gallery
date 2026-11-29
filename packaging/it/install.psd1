# Le parole di install.ps1 e uninstall.ps1 in italiano, con le chiavi di en\install.psd1. Salvato in UTF-8 con BOM,
# che serve a Windows PowerShell 5.1 per leggere altro che ASCII.
@{
    YesLetters          = 's,y'

    Title               = 'Installazione di Gallery {0}'
    NeedsWindows        = 'Gallery richiede Windows 10 o 11 a 64 bit, e su questo PC c''è {0}.'
    NeedsWebView2       = 'Gallery richiede Microsoft Edge WebView2 Runtime, che manca su questo PC. Installalo da Microsoft, poi esegui di nuovo install.ps1.'
    OpenWebView2Page    = 'Aprire ora la pagina di download di Microsoft? [S/N]'
    ProgramMissing      = 'Gallery.exe non si trova accanto a install.ps1. Estrai tutto il file ZIP ed esegui install.ps1 nella sua cartella.'
    Running             = 'Gallery è in esecuzione.'
    CloseIt             = 'Chiuderlo ora e continuare? [S/N]'
    StillRunning        = 'Gallery è ancora in esecuzione. Chiudilo, poi esegui di nuovo {0}.'
    Copying             = 'Copia del programma in {0}'
    StartMenuShortcut   = 'Aggiunta di Gallery al menu Start'
    DesktopShortcut     = 'Creazione di un collegamento sul desktop'
    ShortcutDescription = 'Le tue foto e i tuoi video, giorno per giorno'
    Registering         = 'Registrazione di Gallery in Impostazioni > App'
    Installed           = 'Gallery {0} è installato. Avvialo dal menu Start.'
    Updated             = 'Gallery è aggiornato alla versione {0}. Raccolta, album e miniature sono rimasti come prima.'
    StartNow            = 'Avviare Gallery ora? [S/N]'
    InstallFailed       = 'Impossibile installare Gallery: {0}'

    UninstallTitle      = 'Rimozione di Gallery'
    NotInstalled        = 'Gallery non è installato per questo utente.'
    RemovingShortcuts   = 'Rimozione dei collegamenti'
    Unregistering       = 'Rimozione di Gallery da Impostazioni > App'
    RemovingStartup     = 'Rimozione di Gallery dalle app di avvio'
    RemovingProgram     = 'Rimozione del programma da {0}'
    RemoveData          = 'Eliminare anche la raccolta e le miniature in {0}? Con loro se ne vanno gli album e le impostazioni; le foto e i video restano dove sono. [S/N]'
    RemovingData        = 'Eliminazione della raccolta e delle miniature'
    DataKept            = 'La raccolta e le miniature restano in {0}.'
    Uninstalled         = 'Gallery è stato rimosso. Nessuna foto e nessun video è stato toccato.'
    UninstallFailed     = 'Impossibile rimuovere Gallery: {0}'

    PressEnter          = 'Premi Invio per chiudere questa finestra'
}
