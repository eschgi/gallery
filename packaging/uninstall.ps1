<#
.SYNOPSIS
    Removes Shoebox: the program, its shortcuts and its entry under Settings > Apps.

.DESCRIPTION
    Removes what install.ps1 put in place, and asks whether to delete the library and the thumbnails in
    %LOCALAPPDATA%\Shoebox too, with the albums and the settings. The photos and videos themselves are never touched.
    Settings > Apps runs it to uninstall Shoebox.

    Of the install directory it removes only the files install.ps1 copied there, and the directory once it is empty.

.PARAMETER RemoveData
    Deletes the library and the thumbnails without asking.

.PARAMETER KeepData
    Keeps the library and the thumbnails without asking.

.PARAMETER Quiet
    Asks nothing: a running Shoebox stops the removal, and the library and the thumbnails are kept unless -RemoveData
    is given.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\Programs\Shoebox\uninstall.ps1"
#>
[CmdletBinding()]
param(
    [switch] $RemoveData,
    [switch] $KeepData,
    [switch] $Quiet
)

Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'

# Where Settings > Apps finds Shoebox, as install.ps1 registers it.
$UninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Shoebox'
# Where Windows keeps the user's startup entries, and what Startup apps noted about each (app\src\autostart.rs).
$RunKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$StartupApprovedKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run'
# What install.ps1 copies, and what a WebView without a data folder of its own would leave beside the program.
$ProgramFiles = @('Shoebox.exe', 'install.ps1', 'uninstall.ps1', 'README.txt', 'LICENSES.txt')
$LanguageFolders = @('en', 'de', 'it')
$LanguageFile = 'install.psd1'
$ProgramFolders = @('Shoebox.exe.WebView2')
# The library, the thumbnails, the log and the WebView's data; and the folder Tauri names after the app's identifier.
$DataFolders = @('Shoebox', 'com.eschgi.shoebox')
# The programs a console is opened from; started from anything else (Explorer, Settings), the window waits at the end.
$Shells = @('powershell', 'pwsh', 'cmd', 'WindowsTerminal', 'OpenConsole', 'Code', 'bash')

function Import-Messages {
    # English first, then the words of Windows' language over them, where uninstall.ps1 has them.
    try {
        $messages = Import-LocalizedData -BaseDirectory $PSScriptRoot -FileName $LanguageFile -UICulture 'en'
    } catch {
        Write-Host 'uninstall.ps1 needs the folders en, de and it beside it.' -ForegroundColor Red
        exit 1
    }
    try {
        $local = Import-LocalizedData -BaseDirectory $PSScriptRoot -FileName $LanguageFile -ErrorAction Stop
        foreach ($key in @($local.Keys)) { $messages[$key] = $local[$key] }
    } catch {
        # A language uninstall.ps1 does not speak: English.
    }
    return $messages
}

function Test-Interactive {
    if ($Quiet -or -not [Environment]::UserInteractive) { return $false }
    try { if ([Console]::IsInputRedirected) { return $false } } catch { }
    $nonInteractive = @([Environment]::GetCommandLineArgs() | Where-Object { $_ -like '-NonI*' })
    return $nonInteractive.Count -eq 0
}

function Read-Answer([string] $Question) {
    if (-not (Test-Interactive)) { return $false }
    # Read-Host gives nothing at all once the input has ended.
    $answer = ([string] (Read-Host -Prompt $Question)).Trim().ToLowerInvariant()
    if ($answer.Length -eq 0) { return $false }
    $yes = @($Messages.YesLetters -split ',' | ForEach-Object { $_.Trim().ToLowerInvariant() })
    return $yes -contains $answer.Substring(0, 1)
}

function Test-OwnConsoleWindow {
    # Started from Settings > Apps or from Explorer, the window closes at once at the end.
    try {
        $parentId = (Get-CimInstance -ClassName Win32_Process -Filter "ProcessId = $PID").ParentProcessId
        $parent = Get-Process -Id $parentId -ErrorAction Stop
        return $Shells -notcontains $parent.ProcessName
    } catch {
        return $false
    }
}

function Write-Step([string] $Text) {
    Write-Host "  $Text"
}

function Find-InstallDirectory {
    # Where install.ps1 registered Shoebox, else its default directory; none when Shoebox.exe is in neither.
    $candidates = @()
    $entry = Get-ItemProperty -LiteralPath $UninstallKey -ErrorAction SilentlyContinue
    if ($null -ne $entry -and $entry.PSObject.Properties['InstallLocation'] -and $entry.InstallLocation) {
        $candidates += $entry.InstallLocation
    }
    $candidates += Join-Path $env:LOCALAPPDATA 'Programs\Shoebox'
    foreach ($candidate in $candidates) {
        if (Test-Path -LiteralPath (Join-Path $candidate 'Shoebox.exe') -PathType Leaf) {
            return [IO.Path]::GetFullPath($candidate)
        }
    }
    return $null
}

function Get-ShoeboxProcess([string] $Directory) {
    $program = [IO.Path]::GetFullPath((Join-Path $Directory 'Shoebox.exe'))
    @(Get-Process -Name 'Shoebox' -ErrorAction SilentlyContinue | Where-Object {
            try { $_.Path -and ([IO.Path]::GetFullPath($_.Path) -ieq $program) } catch { $false }
        })
}

function Close-Shoebox([string] $Directory) {
    $running = @(Get-ShoeboxProcess $Directory)
    if ($running.Count -eq 0) { return }
    Write-Host $Messages.Running
    if (-not (Read-Answer $Messages.CloseIt)) { throw ($Messages.StillRunning -f 'uninstall.ps1') }
    # Closing its window only hides Shoebox in the notification area: --quit asks the one running to end.
    $program = Join-Path $Directory 'Shoebox.exe'
    try { Start-Process -FilePath $program -ArgumentList '--quit' -Wait } catch { Write-Verbose $_ }
    $deadline = (Get-Date).AddSeconds(15)
    while (@(Get-ShoeboxProcess $Directory).Count -gt 0 -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 250 }
    $left = @(Get-ShoeboxProcess $Directory)
    if ($left.Count -gt 0) {
        $left | Stop-Process -Force
        Start-Sleep -Seconds 1
    }
}

function Remove-Shortcut([string] $Path, [string] $Program) {
    # Only a shortcut to this Shoebox: one of the same name may lead elsewhere.
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return }
    $shell = New-Object -ComObject WScript.Shell
    $target = $shell.CreateShortcut($Path).TargetPath
    if ($target -and ([IO.Path]::GetFullPath($target) -ieq $Program)) {
        Remove-Item -LiteralPath $Path -Force
    }
}

function Remove-StartupEntry([string] $Program) {
    # Shoebox's own entry, when it starts with Windows: one of the same name may start another program.
    $entry = Get-ItemProperty -LiteralPath $RunKey -Name 'Shoebox' -ErrorAction SilentlyContinue
    if ($null -eq $entry) { return }
    $command = [string] $entry.PSObject.Properties['Shoebox'].Value
    if ($command.IndexOf($Program, [StringComparison]::OrdinalIgnoreCase) -lt 0) { return }
    Write-Step $Messages.RemovingStartup
    Remove-ItemProperty -LiteralPath $RunKey -Name 'Shoebox'
    Remove-ItemProperty -LiteralPath $StartupApprovedKey -Name 'Shoebox' -ErrorAction SilentlyContinue
}

function Remove-ProgramFiles([string] $Directory) {
    foreach ($name in $ProgramFiles) {
        $file = Join-Path $Directory $name
        if (Test-Path -LiteralPath $file -PathType Leaf) { Remove-Item -LiteralPath $file -Force }
    }
    foreach ($folder in $LanguageFolders) {
        $path = Join-Path $Directory $folder
        $file = Join-Path $path $LanguageFile
        if (Test-Path -LiteralPath $file -PathType Leaf) { Remove-Item -LiteralPath $file -Force }
        Remove-EmptyFolder $path
    }
    foreach ($folder in $ProgramFolders) {
        $path = Join-Path $Directory $folder
        if (Test-Path -LiteralPath $path -PathType Container) { Remove-Item -LiteralPath $path -Recurse -Force }
    }
    Remove-EmptyFolder $Directory
}

function Remove-EmptyFolder([string] $Path) {
    if ((Test-Path -LiteralPath $Path -PathType Container) -and -not (Get-ChildItem -LiteralPath $Path -Force)) {
        Remove-Item -LiteralPath $Path -Force
    }
}

function Remove-Data {
    $folders = @($DataFolders | ForEach-Object { Join-Path $env:LOCALAPPDATA $_ } | Where-Object {
            Test-Path -LiteralPath $_ -PathType Container
        })
    if ($folders.Count -eq 0) { return }
    $library = $folders[0]
    $remove = $RemoveData
    if (-not $remove -and -not $KeepData) { $remove = Read-Answer ($Messages.RemoveData -f $library) }
    if ($remove) {
        Write-Step $Messages.RemovingData
        foreach ($folder in $folders) { Remove-Item -LiteralPath $folder -Recurse -Force }
    } else {
        Write-Step ($Messages.DataKept -f $library)
    }
}

function Uninstall-Shoebox {
    Write-Host $Messages.UninstallTitle
    Write-Host ''
    $directory = Find-InstallDirectory
    if ($null -eq $directory) {
        # Nothing of the program is left; its entry under Settings > Apps goes too.
        if (Test-Path -LiteralPath $UninstallKey) { Remove-Item -LiteralPath $UninstallKey -Recurse -Force }
        Write-Host $Messages.NotInstalled
        Remove-Data
        return
    }
    $program = Join-Path $directory 'Shoebox.exe'

    Close-Shoebox $directory

    Write-Step $Messages.RemovingShortcuts
    Remove-Shortcut (Join-Path ([Environment]::GetFolderPath('Programs')) 'Shoebox.lnk') $program
    Remove-Shortcut (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Shoebox.lnk') $program

    Write-Step $Messages.Unregistering
    if (Test-Path -LiteralPath $UninstallKey) { Remove-Item -LiteralPath $UninstallKey -Recurse -Force }
    Remove-StartupEntry $program

    Write-Step ($Messages.RemovingProgram -f $directory)
    # The script may run from the directory it removes; the console's working directory must not be inside it.
    Set-Location -LiteralPath $env:TEMP
    Remove-ProgramFiles $directory

    Remove-Data

    Write-Host ''
    Write-Host $Messages.Uninstalled -ForegroundColor Green
}

$Messages = Import-Messages
$exitCode = 0
try {
    Uninstall-Shoebox
} catch {
    Write-Host ''
    Write-Host ($Messages.UninstallFailed -f $_.Exception.Message) -ForegroundColor Red
    $exitCode = 1
}
if ((Test-Interactive) -and (Test-OwnConsoleWindow)) {
    Write-Host ''
    [void] (Read-Host -Prompt $Messages.PressEnter)
}
exit $exitCode
