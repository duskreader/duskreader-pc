<#
.SYNOPSIS
    Replaces Duskreader for PC with a newer version that the app downloaded and checked, then starts it again.

.DESCRIPTION
    The app starts this script only after an admin clicked "Install and restart" in Settings -> About, with a
    download whose SHA-256 matched the release's SHA256SUMS.txt. It runs from the update folder in the data folder
    (not from the app folder it replaces) and:

      1. waits for the server to stop,
      2. moves the app's own files (the jar, webUI, the scripts, the licences...) into "previous-version" inside
         the app folder, so they can be put back by hand,
      3. copies in the new version's files,
      4. starts the app again with the same data folder and port.

    Only the app's own files are touched. Anything else in the app folder stays, and the data folder (library,
    settings, downloads, bookmarks, images) is never touched. If something fails before the new version is in
    place, the previous version is put back and started again.

    An old server starts the NEW version's copy of this script, so the parameters below are a contract: only add
    optional ones.

    Copyright (C) Contributors to the Duskreader project
    This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was
    not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
#>
param(
    [Parameter(Mandatory = $true)][int]$ServerPid,
    [Parameter(Mandatory = $true)][string]$AppDir,
    [Parameter(Mandatory = $true)][string]$NewAppDir,
    [Parameter(Mandatory = $true)][string]$DataDir,
    [Parameter(Mandatory = $true)][int]$Port,
    [Parameter(Mandatory = $true)][string]$FromVersion,
    [Parameter(Mandatory = $true)][string]$ToVersion,
    [Parameter(Mandatory = $true)][string]$ResultFile,
    [Parameter(Mandatory = $true)][string]$LogFile,
    # for trying the script on a copy: don't start the app afterwards
    [switch]$NoRestart
)

$ErrorActionPreference = 'Stop'
$Host.UI.RawUI.WindowTitle = 'Duskreader for PC - updating'
# never hold the app folder open
Set-Location -Path (Split-Path -Parent $ResultFile)

# The files a Duskreader for PC package has at its top level, in old and new versions. Only these are replaced.
$KnownItems = @(
    'Duskreader-PC-Server.jar',
    'webUI',
    'runtime',
    'Duskreader PC.exe',
    'Start-DuskreaderPC.ps1',
    'Start Duskreader PC.bat',
    'Update-DuskreaderPC.ps1',
    'README.txt',
    'licenses',
    'commit.txt',
    'version.txt'
)
$BackupName = 'previous-version'

function Write-Log([string]$Message, [string]$Colour = 'Gray') {
    $line = '{0:yyyy-MM-dd HH:mm:ss}  {1}' -f (Get-Date), $Message
    Write-Host $Message -ForegroundColor $Colour
    Add-Content -LiteralPath $LogFile -Value $line -Encoding UTF8
}

function Write-Result([string]$Status, [string]$Message) {
    $result = [ordered]@{
        from       = $FromVersion
        to         = $ToVersion
        status     = $Status
        message    = $Message
        finishedAt = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
    }
    # UTF-8 without a byte order mark, which Windows PowerShell's Set-Content would add
    [System.IO.File]::WriteAllText($ResultFile, ($result | ConvertTo-Json), (New-Object System.Text.UTF8Encoding($false)))
}

function Get-FullPath([string]$Path) {
    return [System.IO.Path]::GetFullPath($Path).TrimEnd('\', '/')
}

function Test-Inside([string]$Path, [string]$Folder) {
    $p = (Get-FullPath $Path) + '\'
    $f = (Get-FullPath $Folder) + '\'
    return $p.StartsWith($f, [System.StringComparison]::OrdinalIgnoreCase)
}

function Start-App([string]$Folder) {
    if ($NoRestart) { Write-Log 'Not starting the app (-NoRestart).'; return }
    $program = Join-Path $Folder 'Duskreader PC.exe'
    # 0.1.0 had no exe
    if (-not (Test-Path -LiteralPath $program)) { $program = Join-Path $Folder 'Start Duskreader PC.bat' }
    Write-Log "Starting Duskreader for PC from $Folder"
    Start-Process -FilePath $program -ArgumentList @('-DataDir', ('"{0}"' -f $DataDir), '-Port', $Port) -WorkingDirectory $Folder
}

function Stop-WithMessage([string]$Message) {
    Write-Host ''
    Write-Host $Message -ForegroundColor Red
    Write-Host "The log is in $LogFile"
    Write-Host ''
    Read-Host 'Press Enter to close'
    exit 1
}

Write-Host ''
Write-Log "Updating Duskreader for PC from $FromVersion to $ToVersion." 'Cyan'
Write-Host 'Please keep this window open until the app has started again.' -ForegroundColor Yellow
Write-Host ''

# --- Checks, before anything is touched --------------------------------------------------------------------------

try {
    $AppDir = Get-FullPath $AppDir
    $NewAppDir = Get-FullPath $NewAppDir
    $DataDir = Get-FullPath $DataDir

    if (-not (Test-Path -LiteralPath (Join-Path $AppDir 'Duskreader-PC-Server.jar') -PathType Leaf) -or
        -not (Test-Path -LiteralPath (Join-Path $AppDir 'Start-DuskreaderPC.ps1') -PathType Leaf)) {
        throw "$AppDir doesn't look like a Duskreader for PC folder."
    }
    if ([System.IO.Path]::GetPathRoot($AppDir).TrimEnd('\') -eq $AppDir) {
        throw "$AppDir is a whole drive."
    }
    if ((Test-Inside $DataDir $AppDir)) {
        throw "The data folder $DataDir is inside the app folder, so it isn't replaced."
    }
    foreach ($required in @('Duskreader-PC-Server.jar', 'Start-DuskreaderPC.ps1', 'Duskreader PC.exe', 'runtime\bin\javaw.exe', 'version.txt', 'webUI\index.html')) {
        if (-not (Test-Path -LiteralPath (Join-Path $NewAppDir $required))) {
            throw "The new version is missing $required."
        }
    }
    $newVersion = (Get-Content -LiteralPath (Join-Path $NewAppDir 'version.txt') -Raw).Trim()
    if ($newVersion -ne $ToVersion) {
        throw "The new version says it is $newVersion, not $ToVersion."
    }
} catch {
    Write-Log "Nothing was changed: $($_.Exception.Message)" 'Red'
    Write-Result 'failed' "Nothing was changed: $($_.Exception.Message)"
    Stop-WithMessage 'The update could not start. Duskreader for PC was not changed; start it as usual.'
}

# --- Wait for the server to stop --------------------------------------------------------------------------------

Write-Log 'Waiting for Duskreader for PC to stop...'
$deadline = (Get-Date).AddMinutes(2)
while ((Get-Process -Id $ServerPid -ErrorAction SilentlyContinue) -and (Get-Date) -lt $deadline) {
    Start-Sleep -Milliseconds 500
}
if (Get-Process -Id $ServerPid -ErrorAction SilentlyContinue) {
    Write-Log 'It did not stop within 2 minutes; nothing was changed.' 'Red'
    Write-Result 'failed' 'The app did not stop within 2 minutes; nothing was changed.'
    Stop-WithMessage 'Duskreader for PC did not stop, so it was not updated. Close it and try again.'
}

# Java can keep the jar open for a moment after the process is gone
$jar = Join-Path $AppDir 'Duskreader-PC-Server.jar'
$deadline = (Get-Date).AddSeconds(60)
while ($true) {
    try {
        $stream = [System.IO.File]::Open($jar, 'Open', 'ReadWrite', 'None')
        $stream.Close()
        break
    } catch {
        if ((Get-Date) -gt $deadline) {
            Write-Log 'The server jar is still in use; nothing was changed.' 'Red'
            Write-Result 'failed' 'The server jar was still in use; nothing was changed.'
            Stop-WithMessage 'Another program is using Duskreader for PC''s files, so it was not updated.'
        }
        Start-Sleep -Milliseconds 500
    }
}

# --- Replace the app's files ------------------------------------------------------------------------------------

$backup = Join-Path $AppDir $BackupName
$newItems = @(Get-ChildItem -LiteralPath $NewAppDir -Force | ForEach-Object { $_.Name })
$itemsToReplace = @($KnownItems + $newItems | Where-Object { $_ -ne $BackupName } | Sort-Object -Unique)
$moved = New-Object System.Collections.Generic.List[string]
# the new items whose copy started: putting the old version back removes only these, so an old item that could not be
# moved (for example because a file in it was open) is never deleted
$copied = New-Object System.Collections.Generic.List[string]

function Restore-Previous {
    Write-Log 'Putting the previous version back...' 'Yellow'
    foreach ($name in $itemsToReplace) {
        $target = Join-Path $AppDir $name
        if ($copied.Contains($name) -and (Test-Path -LiteralPath $target)) {
            Remove-Item -LiteralPath $target -Recurse -Force
        }
    }
    foreach ($name in $moved) {
        Move-Item -LiteralPath (Join-Path $backup $name) -Destination (Join-Path $AppDir $name) -Force
    }
}

try {
    if (Test-Path -LiteralPath $backup) {
        Write-Log "Removing the version before the last one ($backup)"
        Remove-Item -LiteralPath $backup -Recurse -Force
    }
    New-Item -ItemType Directory -Path $backup | Out-Null
    Set-Content -LiteralPath (Join-Path $backup 'ABOUT.txt') -Encoding UTF8 -Value @(
        "Duskreader for PC $FromVersion, kept when it was updated to $ToVersion.",
        'To go back, close Duskreader for PC and move these files back into the folder above.'
    )

    foreach ($name in $itemsToReplace) {
        $source = Join-Path $AppDir $name
        if (Test-Path -LiteralPath $source) {
            # the same drive, so this is a rename, not a copy
            Move-Item -LiteralPath $source -Destination (Join-Path $backup $name)
            $moved.Add($name)
        }
    }
    Write-Log "Kept version $FromVersion in $backup"

    foreach ($name in $newItems) {
        $copied.Add($name)
        Copy-Item -LiteralPath (Join-Path $NewAppDir $name) -Destination (Join-Path $AppDir $name) -Recurse -Force
    }
    $installed = (Get-Content -LiteralPath (Join-Path $AppDir 'version.txt') -Raw).Trim()
    if ($installed -ne $ToVersion) { throw "After copying, the app folder says version $installed." }
} catch {
    $reason = $_.Exception.Message
    Write-Log "The update failed: $reason" 'Red'
    try {
        Restore-Previous
        Write-Result 'rolled-back' "The update failed ($reason), so version $FromVersion was put back."
        Write-Log "Version $FromVersion was put back." 'Yellow'
        Start-App $AppDir
        Start-Sleep -Seconds 5
        exit 1
    } catch {
        Write-Result 'failed' "The update failed ($reason) and putting the previous version back failed too ($($_.Exception.Message)). The previous files are in $backup."
        Stop-WithMessage "The update failed and the previous version could not be put back automatically. Move the files in $backup back into $AppDir."
    }
}

Write-Log "Updated to $ToVersion." 'Green'
Write-Result 'done' "Updated from $FromVersion to $ToVersion."
try {
    Start-App $AppDir
} catch {
    Write-Log "The new version could not be started: $($_.Exception.Message)" 'Red'
    Stop-WithMessage "Duskreader for PC was updated to $ToVersion but could not be started. Start it as usual."
}
Write-Host 'This window closes in a few seconds.'
Start-Sleep -Seconds 5
exit 0
