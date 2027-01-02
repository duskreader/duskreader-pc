<#
.SYNOPSIS
    Builds Duskreader for PC from source on Windows and puts a ready-to-run folder in dist\DuskreaderPC.

.DESCRIPTION
    Needs: Git, JDK 21 or newer, Node.js 24.20 or newer (with Corepack, which comes with Node.js).
    Run from anywhere: powershell -ExecutionPolicy Bypass -File scripts\windows\Build-DuskreaderPC.ps1

.PARAMETER Zip
    Also makes dist\DuskreaderPC-windows-<version>.zip and dist\SHA256SUMS.txt, the two files a release needs for
    "Update from inside the app". GitHub Actions makes them for tags (see .github/workflows).
#>
param([switch]$Zip)
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')

function Invoke-Step([string]$Name, [scriptblock]$Block) {
    Write-Host "== $Name" -ForegroundColor Cyan
    & $Block
    if ($LASTEXITCODE -ne 0) { throw "$Name failed (exit code $LASTEXITCODE)" }
}

Push-Location (Join-Path $root 'suwayomi-webui')
try {
    Invoke-Step 'Enable pnpm' { corepack enable }
    Invoke-Step 'Install web interface packages' { pnpm i --frozen-lockfile }
    Invoke-Step 'Build web interface' { pnpm build }
} finally { Pop-Location }

Push-Location (Join-Path $root 'suwayomi-server')
try {
    Invoke-Step 'Build server' { .\gradlew.bat :server:shadowJar }
} finally { Pop-Location }

$out = Join-Path $root 'dist\DuskreaderPC'
$jar = Get-ChildItem (Join-Path $root 'suwayomi-server\server\build') -Filter 'Suwayomi-Server-*.jar' |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
$javaHome = if ($env:JAVA_HOME) { $env:JAVA_HOME } else { Split-Path (Split-Path (Get-Command jlink).Source) }
& (Join-Path $PSScriptRoot 'Package-DuskreaderPC.ps1') -Jar $jar.FullName -WebUI (Join-Path $root 'suwayomi-webui\build') `
    -JavaHome $javaHome -Out $out
$version = (Get-Content (Join-Path $out 'version.txt') -Raw).Trim()

if ($Zip) {
    # the release layout: one DuskreaderPC folder in the zip, and a sha256sum-style line for it
    Add-Type -AssemblyName System.IO.Compression
    # Windows PowerShell's .NET writes folders with backslashes, which other systems can't unzip
    [AppContext]::SetSwitch('Switch.System.IO.Compression.ZipFile.UseBackslash', $false)
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zipPath = Join-Path $root "dist\DuskreaderPC-windows-$version.zip"
    if (Test-Path $zipPath) { Remove-Item -Force $zipPath }
    [System.IO.Compression.ZipFile]::CreateFromDirectory($out, $zipPath, [System.IO.Compression.CompressionLevel]::Optimal, $true)
    $hash = (Get-FileHash -Algorithm SHA256 $zipPath).Hash.ToLowerInvariant()
    $sums = "$hash  DuskreaderPC-windows-$version.zip`n"
    [System.IO.File]::WriteAllText((Join-Path $root 'dist\SHA256SUMS.txt'), $sums, (New-Object System.Text.UTF8Encoding($false)))
    Write-Host "Made $zipPath and dist\SHA256SUMS.txt" -ForegroundColor Green
}

Write-Host ''
Write-Host "Done. Start it with: $out\Duskreader PC.exe" -ForegroundColor Green
