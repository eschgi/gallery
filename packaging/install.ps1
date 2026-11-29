<#
.SYNOPSIS
    Installs Gallery for the current user, or updates the installed one.

.DESCRIPTION
    Copies Gallery.exe and its files to %LOCALAPPDATA%\Programs\Gallery and unblocks them, adds Gallery to the Start
    menu and lists it under Settings > Apps, where it is removed like any other app. It needs no admin rights and
    changes nothing but the install directory, the shortcuts and that one registry key. The library, the albums and the
    thumbnails in %LOCALAPPDATA%\Gallery stay as they are, so an update keeps them.

    It speaks English, German or Italian, as Windows does (the files in en, de and it beside it).

.PARAMETER InstallDirectory
    Where to install Gallery; %LOCALAPPDATA%\Programs\Gallery when left out.

.PARAMETER DesktopShortcut
    Puts a shortcut to Gallery on the desktop too.

.PARAMETER NoStartMenuShortcut
    Leaves Gallery out of the Start menu.

.PARAMETER Quiet
    Asks nothing: a running Gallery stops the installation, and Gallery is not started at the end.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\install.ps1

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\install.ps1 -DesktopShortcut
#>
[CmdletBinding()]
param(
    [string] $InstallDirectory,
    [switch] $DesktopShortcut,
    [switch] $NoStartMenuShortcut,
    [switch] $Quiet
)

Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'

# Where Settings > Apps finds Gallery (uninstall.ps1 reads it too).
$UninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Gallery'
# The WebView2 runtime's client in EdgeUpdate, and Microsoft's page to get the runtime.
$WebView2Client = '{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
$WebView2Page = 'https://developer.microsoft.com/microsoft-edge/webview2/'
# What is copied from beside install.ps1: the program, the uninstaller and the words of both, and the two texts.
$ProgramFiles = @('Gallery.exe', 'uninstall.ps1', 'README.txt', 'LICENSES.txt')
$LanguageFolders = @('en', 'de', 'it')
# The programs a console is opened from; started from anything else (Explorer, Settings), the window waits at the end.
$Shells = @('powershell', 'pwsh', 'cmd', 'WindowsTerminal', 'OpenConsole', 'Code', 'bash')

function Import-Messages {
    # English first, then the words of Windows' language over them, where install.ps1 has them.
    try {
        $messages = Import-LocalizedData -BaseDirectory $PSScriptRoot -FileName 'install.psd1' -UICulture 'en'
    } catch {
        Write-Host 'install.ps1 needs the folders en, de and it beside it. Unzip the whole ZIP file and run install.ps1 in its folder.' -ForegroundColor Red
        exit 1
    }
    try {
        $local = Import-LocalizedData -BaseDirectory $PSScriptRoot -FileName 'install.psd1' -ErrorAction Stop
        foreach ($key in @($local.Keys)) { $messages[$key] = $local[$key] }
    } catch {
        # A language install.ps1 does not speak: English.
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
    # Started from Explorer's "Run with PowerShell" or from Settings, the window closes at once at the end.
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

function Get-ProgramVersion([string] $Program) {
    $info = (Get-Item -LiteralPath $Program).VersionInfo
    if ($info.ProductVersion) { return $info.ProductVersion.Trim() }
    if ($info.FileVersion) { return $info.FileVersion.Trim() }
    return '?'
}

function Assert-Windows {
    $version = [Environment]::OSVersion.Version
    if (-not [Environment]::Is64BitOperatingSystem -or $version.Major -lt 10) {
        $name = [Environment]::OSVersion.VersionString
        try { $name = (Get-CimInstance -ClassName Win32_OperatingSystem).Caption } catch { }
        throw ($Messages.NeedsWindows -f $name)
    }
}

function Test-WebView2 {
    $keys = @(
        "HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\$WebView2Client",
        "HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\$WebView2Client",
        "HKCU:\Software\Microsoft\EdgeUpdate\Clients\$WebView2Client"
    )
    foreach ($key in $keys) {
        $client = Get-ItemProperty -LiteralPath $key -ErrorAction SilentlyContinue
        if ($null -ne $client -and $client.PSObject.Properties['pv'] -and $client.pv -and $client.pv -ne '0.0.0.0') {
            return $true
        }
    }
    return $false
}

function Assert-WebView2 {
    if (Test-WebView2) { return }
    Write-Host $Messages.NeedsWebView2 -ForegroundColor Yellow
    if (Read-Answer $Messages.OpenWebView2Page) { Start-Process $WebView2Page }
    throw $Messages.NeedsWebView2
}

function Get-GalleryProcess([string] $Directory) {
    $program = [IO.Path]::GetFullPath((Join-Path $Directory 'Gallery.exe'))
    @(Get-Process -Name 'Gallery' -ErrorAction SilentlyContinue | Where-Object {
            try { $_.Path -and ([IO.Path]::GetFullPath($_.Path) -ieq $program) } catch { $false }
        })
}

function Close-Gallery([string] $Directory) {
    $running = @(Get-GalleryProcess $Directory)
    if ($running.Count -eq 0) { return }
    Write-Host $Messages.Running
    if (-not (Read-Answer $Messages.CloseIt)) { throw ($Messages.StillRunning -f 'install.ps1') }
    # Closing its window only hides Gallery in the notification area: --quit asks the one running to end.
    $program = Join-Path $Directory 'Gallery.exe'
    try { Start-Process -FilePath $program -ArgumentList '--quit' -Wait } catch { Write-Verbose $_ }
    $deadline = (Get-Date).AddSeconds(15)
    while (@(Get-GalleryProcess $Directory).Count -gt 0 -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 250 }
    $left = @(Get-GalleryProcess $Directory)
    if ($left.Count -gt 0) {
        $left | Stop-Process -Force
        Start-Sleep -Seconds 1
    }
}

function Copy-ProgramFiles([string] $Source, [string] $Target) {
    New-Item -ItemType Directory -Path $Target -Force | Out-Null
    foreach ($name in $ProgramFiles) {
        $file = Join-Path $Source $name
        if (Test-Path -LiteralPath $file -PathType Leaf) {
            Copy-Item -LiteralPath $file -Destination (Join-Path $Target $name) -Force
        }
    }
    foreach ($folder in $LanguageFolders) {
        $from = Join-Path $Source $folder
        if (-not (Test-Path -LiteralPath $from -PathType Container)) { continue }
        $to = Join-Path $Target $folder
        New-Item -ItemType Directory -Path $to -Force | Out-Null
        Get-ChildItem -LiteralPath $from -File | Copy-Item -Destination $to -Force
    }
    # Copied from a ZIP from the internet, they carry its mark, and SmartScreen would stop the program.
    Get-ChildItem -LiteralPath $Target -Recurse -File | Unblock-File
}

function New-Shortcut([string] $Path, [string] $Program) {
    New-Item -ItemType Directory -Path (Split-Path -Parent $Path) -Force | Out-Null
    $shell = New-Object -ComObject WScript.Shell
    $shortcut = $shell.CreateShortcut($Path)
    $shortcut.TargetPath = $Program
    $shortcut.WorkingDirectory = Split-Path -Parent $Program
    $shortcut.IconLocation = "$Program,0"
    $shortcut.Description = $Messages.ShortcutDescription
    $shortcut.Save()
}

function Register-Gallery([string] $Target, [string] $Version) {
    $program = Join-Path $Target 'Gallery.exe'
    $powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $uninstall = '"{0}" -NoProfile -ExecutionPolicy Bypass -File "{1}"' -f $powershell, (Join-Path $Target 'uninstall.ps1')
    $bytes = (Get-ChildItem -LiteralPath $Target -Recurse -File | Measure-Object -Property Length -Sum).Sum
    if (-not (Test-Path -LiteralPath $UninstallKey)) { New-Item -Path $UninstallKey -Force | Out-Null }
    $texts = [ordered] @{
        DisplayName          = 'Gallery'
        DisplayVersion       = $Version
        DisplayIcon          = "$program,0"
        InstallLocation      = $Target
        InstallDate          = (Get-Date -Format 'yyyyMMdd')
        UninstallString      = $uninstall
        QuietUninstallString = "$uninstall -Quiet"
    }
    foreach ($name in $texts.Keys) {
        New-ItemProperty -LiteralPath $UninstallKey -Name $name -Value $texts[$name] -PropertyType String -Force | Out-Null
    }
    $numbers = [ordered] @{
        EstimatedSize = [int] [Math]::Ceiling($bytes / 1KB)
        NoModify      = 1
        NoRepair      = 1
    }
    foreach ($name in $numbers.Keys) {
        New-ItemProperty -LiteralPath $UninstallKey -Name $name -Value $numbers[$name] -PropertyType DWord -Force | Out-Null
    }
}

function Install-Gallery {
    $source = [IO.Path]::GetFullPath($PSScriptRoot)
    $program = Join-Path $source 'Gallery.exe'
    if (-not (Test-Path -LiteralPath $program -PathType Leaf)) { throw $Messages.ProgramMissing }
    $version = Get-ProgramVersion $program
    Write-Host ($Messages.Title -f $version)
    Write-Host ''

    Assert-Windows
    Assert-WebView2

    $directory = $InstallDirectory
    if (-not $directory) { $directory = Join-Path $env:LOCALAPPDATA 'Programs\Gallery' }
    $target = [IO.Path]::GetFullPath($directory)
    $installed = Join-Path $target 'Gallery.exe'
    $update = Test-Path -LiteralPath $installed -PathType Leaf

    Close-Gallery $target

    if ($source -ine $target) {
        Write-Step ($Messages.Copying -f $target)
        Copy-ProgramFiles $source $target
    }
    if (-not $NoStartMenuShortcut) {
        Write-Step $Messages.StartMenuShortcut
        New-Shortcut (Join-Path ([Environment]::GetFolderPath('Programs')) 'Gallery.lnk') $installed
    }
    if ($DesktopShortcut) {
        Write-Step $Messages.DesktopShortcut
        New-Shortcut (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Gallery.lnk') $installed
    }
    Write-Step $Messages.Registering
    Register-Gallery $target $version

    Write-Host ''
    if ($update) {
        Write-Host ($Messages.Updated -f $version) -ForegroundColor Green
    } else {
        Write-Host ($Messages.Installed -f $version) -ForegroundColor Green
    }
    if (Read-Answer $Messages.StartNow) { Start-Process -FilePath $installed -WorkingDirectory $target }
}

$Messages = Import-Messages
$exitCode = 0
try {
    Install-Gallery
} catch {
    Write-Host ''
    Write-Host ($Messages.InstallFailed -f $_.Exception.Message) -ForegroundColor Red
    $exitCode = 1
}
if ((Test-Interactive) -and (Test-OwnConsoleWindow)) {
    Write-Host ''
    [void] (Read-Host -Prompt $Messages.PressEnter)
}
exit $exitCode
