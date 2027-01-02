<#
.SYNOPSIS
    Starts Duskreader for PC (Suwayomi-Server with the Duskreader web interface).

.DESCRIPTION
    Keeps its data in its own folder, so it never touches a normal Suwayomi install.
    Each start copies the web interface into that folder and opens it in your browser.

.PARAMETER Jar
    The server jar. Default: Duskreader-PC-Server.jar next to this script.

.PARAMETER WebUI
    The built web interface folder. Default: the webUI folder next to this script.

.PARAMETER DataDir
    Where Duskreader for PC keeps its library, settings and downloads.
    Default: %LOCALAPPDATA%\DuskreaderPC

.PARAMETER Port
    The port the app listens on. Default: 4590 (normal Suwayomi uses 4567).
#>
param(
    [string]$Jar = (Join-Path $PSScriptRoot 'Duskreader-PC-Server.jar'),
    [string]$WebUI = (Join-Path $PSScriptRoot 'webUI'),
    [string]$DataDir = (Join-Path $env:LOCALAPPDATA 'DuskreaderPC'),
    [int]$Port = 4590
)

$ErrorActionPreference = 'Stop'

function Stop-WithMessage([string]$Message) {
    Write-Host ''
    Write-Host $Message -ForegroundColor Red
    Write-Host ''
    Read-Host 'Press Enter to close'
    exit 1
}

# The Java that comes with the app, or an installed one (21 or newer) when this runs without it
$java = Join-Path $PSScriptRoot 'runtime\bin\java.exe'
if (-not (Test-Path $java)) { $java = 'java' }
if (-not (Get-Command $java -ErrorAction SilentlyContinue)) {
    Stop-WithMessage 'Java was not found. Install Java 21 (for example Temurin 21 from https://adoptium.net), then start this again.'
}
# cmd keeps Windows PowerShell from treating java's version output (on stderr) as an error
$versionLine = [string](cmd /c "`"$java`" -version 2>&1" | Select-Object -First 1)
if ($versionLine -match '"(\d+)') {
    if ([int]$Matches[1] -lt 21) {
        Stop-WithMessage "Java 21 or newer is needed, but this PC has: $versionLine"
    }
}

if (-not (Test-Path $Jar)) { Stop-WithMessage "The server jar was not found: $Jar" }
if (-not (Test-Path (Join-Path $WebUI 'index.html'))) { Stop-WithMessage "The web interface was not found: $WebUI" }

# Copy the web interface into the data folder, where Suwayomi serves a custom interface from
New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
$servedWebUI = Join-Path $DataDir 'webUI'
if (Test-Path $servedWebUI) { Remove-Item -Recurse -Force $servedWebUI }
Copy-Item -Recurse $WebUI $servedWebUI
$revisionFile = Join-Path $servedWebUI 'revision'
if (-not (Test-Path $revisionFile)) { Set-Content -Path $revisionFile -Value 'r0' -NoNewline }

# Settings -> About can update the app: it replaces the files of this folder (named with -Dduskreader.appDir
# below, and only when the server runs from this folder's jar), never the data folder.

# Our own temp folder, so a normal Suwayomi running at the same time isn't affected
$tempDir = Join-Path $DataDir 'tmp'
New-Item -ItemType Directory -Force -Path $tempDir | Out-Null

$Host.UI.RawUI.WindowTitle = 'Duskreader for PC'
Write-Host "Starting Duskreader for PC on http://localhost:$Port"
Write-Host "Data folder: $DataDir"
Write-Host 'Close this window to stop it.'

& $java `
    "-Djava.io.tmpdir=$tempDir" `
    "-Dsuwayomi.tachidesk.config.server.rootDir=$DataDir" `
    "-Dsuwayomi.tachidesk.config.server.port=$Port" `
    '-Dsuwayomi.tachidesk.config.server.webUIEnabled=true' `
    '-Dsuwayomi.tachidesk.config.server.webUIFlavor=CUSTOM' `
    "-Dduskreader.appDir=$PSScriptRoot" `
    -jar $Jar
