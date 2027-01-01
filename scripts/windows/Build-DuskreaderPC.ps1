<#
.SYNOPSIS
    Builds Duskreader for PC from source on Windows and puts a ready-to-run folder in dist\DuskreaderPC.

.DESCRIPTION
    Needs: Git, JDK 21 or newer, Node.js 24.20 or newer (with Corepack, which comes with Node.js).
    Run from anywhere: powershell -ExecutionPolicy Bypass -File scripts\windows\Build-DuskreaderPC.ps1
#>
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
if (Test-Path $out) { Remove-Item -Recurse -Force $out }
New-Item -ItemType Directory -Force -Path (Join-Path $out 'licenses') | Out-Null

$jar = Get-ChildItem (Join-Path $root 'suwayomi-server\server\build') -Filter 'Suwayomi-Server-*.jar' |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
Copy-Item $jar.FullName (Join-Path $out 'Duskreader-PC-Server.jar')
Copy-Item -Recurse (Join-Path $root 'suwayomi-webui\build') (Join-Path $out 'webUI')
Set-Content -Path (Join-Path $out 'webUI\revision') -Value 'r0' -NoNewline
Copy-Item (Join-Path $PSScriptRoot 'Start-DuskreaderPC.ps1') $out
Copy-Item (Join-Path $PSScriptRoot 'Start Duskreader PC.bat') $out
Copy-Item (Join-Path $PSScriptRoot 'README-package.txt') (Join-Path $out 'README.txt')
Copy-Item (Join-Path $root 'suwayomi-server\LICENSE') (Join-Path $out 'licenses\Suwayomi-Server-LICENSE.txt')
Copy-Item (Join-Path $root 'suwayomi-webui\LICENSE') (Join-Path $out 'licenses\Suwayomi-WebUI-LICENSE.txt')
Copy-Item (Join-Path $root 'NOTICE.md') (Join-Path $out 'licenses\NOTICE.md')

Write-Host ''
Write-Host "Done. Start it with: $out\Start Duskreader PC.bat" -ForegroundColor Green
