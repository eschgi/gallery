<#
.SYNOPSIS
    Builds Shoebox and puts its release ZIP together: out\Shoebox-<version>-windows-x64.zip.

.DESCRIPTION
    Builds the UI and the program (tauri build --no-bundle, which runs the UI's npm run build first), lists the
    open-source components the program ships and their licenses in LICENSES.txt (packaging\licenses\licenses.mjs), and
    zips Shoebox.exe with install.ps1, uninstall.ps1, their words, README.txt and LICENSES.txt (docs/installation.md),
    with a SHA-256 checksum beside the ZIP.

    Needs Rust, Node 22 with npm ci run at the repository's root, and cargo-about (cargo install cargo-about --locked).

.PARAMETER OutputDirectory
    Where the ZIP goes; out\ at the repository's root when left out.

.PARAMETER SkipBuild
    Takes the program already built in target\release.

.EXAMPLE
    ./packaging/package.ps1
#>
[CmdletBinding()]
param(
    [string] $OutputDirectory,
    [switch] $SkipBuild
)

Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'

$Root = Split-Path -Parent $PSScriptRoot
$LanguageFolders = @('en', 'de', 'it')
$Scripts = @('install.ps1', 'uninstall.ps1')

function Invoke-Program([string] $Program, [string[]] $Arguments, [string] $WorkingDirectory) {
    Push-Location -LiteralPath $WorkingDirectory
    try {
        & $Program @Arguments
        if ($LASTEXITCODE -ne 0) { throw "$Program $($Arguments -join ' ') ended with exit code $LASTEXITCODE." }
    } finally {
        Pop-Location
    }
}

function Assert-Bom([string] $Path) {
    # Windows PowerShell 5.1 reads a file without a BOM in the ANSI code page and garbles every letter beyond ASCII.
    $bytes = [IO.File]::ReadAllBytes($Path)
    $ascii = -not ($bytes | Where-Object { $_ -gt 127 } | Select-Object -First 1)
    $bom = $bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF
    if (-not $ascii -and -not $bom) { throw "$Path holds more than ASCII but has no UTF-8 BOM." }
}

function Assert-Crlf([string] $Path) {
    $text = [IO.File]::ReadAllText($Path)
    if ($text -match '(?<!\r)\n') { throw "$Path has lines that do not end in CRLF; check it out again (.gitattributes)." }
}

# The one version is the workspace's, in Cargo.toml; Tauri takes it from there for the exe too.
$versionLine = Select-String -LiteralPath (Join-Path $Root 'Cargo.toml') -Pattern '^version\s*=\s*"([^"]+)"' | Select-Object -First 1
if (-not $versionLine) { throw 'No version found in Cargo.toml.' }
$version = $versionLine.Matches[0].Groups[1].Value
$name = "Shoebox-$version-windows-x64"
if (-not $OutputDirectory) { $OutputDirectory = Join-Path $Root 'out' }
$OutputDirectory = [IO.Path]::GetFullPath($OutputDirectory)

if (-not $SkipBuild) {
    Write-Host "Building Shoebox $version"
    Invoke-Program 'npx' @('tauri', 'build', '--no-bundle') (Join-Path $Root 'app')
}
$program = @('Shoebox.exe', 'shoebox.exe') | ForEach-Object { Join-Path $Root "target\release\$_" } |
    Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
if (-not $program) { throw 'target\release holds no Shoebox.exe: build it first, or leave out -SkipBuild.' }

Write-Host "Putting $name together"
$staging = Join-Path $OutputDirectory $name
if (Test-Path -LiteralPath $staging) { Remove-Item -LiteralPath $staging -Recurse -Force }
New-Item -ItemType Directory -Path $staging -Force | Out-Null
Copy-Item -LiteralPath $program -Destination (Join-Path $staging 'Shoebox.exe')
foreach ($script in $Scripts) {
    $path = Join-Path $PSScriptRoot $script
    Assert-Bom $path
    Assert-Crlf $path
    Copy-Item -LiteralPath $path -Destination $staging
}
foreach ($folder in $LanguageFolders) {
    $path = Join-Path $PSScriptRoot "$folder\install.psd1"
    Assert-Bom $path
    New-Item -ItemType Directory -Path (Join-Path $staging $folder) -Force | Out-Null
    Copy-Item -LiteralPath $path -Destination (Join-Path $staging $folder)
}
$readme = Join-Path $PSScriptRoot 'README.txt'
Assert-Bom $readme
Copy-Item -LiteralPath $readme -Destination $staging

Write-Host 'Listing the open-source licenses'
$licenses = Join-Path $staging 'LICENSES.txt'
Invoke-Program 'node' @((Join-Path $PSScriptRoot 'licenses\licenses.mjs'), '--version', $version, '--output', $licenses) $Root

$zip = Join-Path $OutputDirectory "$name.zip"
if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::CreateFromDirectory($staging, $zip, [IO.Compression.CompressionLevel]::Optimal, $false)
$hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
Set-Content -LiteralPath "$zip.sha256" -Value "$hash  $name.zip" -Encoding Ascii

$megabytes = [Math]::Round((Get-Item -LiteralPath $zip).Length / 1MB, 1)
Write-Host "$zip ($megabytes MB)"
