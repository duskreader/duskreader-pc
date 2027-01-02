<#
.SYNOPSIS
    Puts the DuskreaderPC folder together: the server, the web interface, "Duskreader PC.exe" and the Java it runs on.

.DESCRIPTION
    Used by Build-DuskreaderPC.ps1 and by GitHub Actions. Needs Windows, for the C# compiler that comes with it.

.PARAMETER JavaHome
    A Windows x64 JDK 21 or newer. The runtime folder is made from it.
#>
param(
    [Parameter(Mandatory = $true)][string]$Jar,
    [Parameter(Mandatory = $true)][string]$WebUI,
    [Parameter(Mandatory = $true)][string]$JavaHome,
    [Parameter(Mandatory = $true)][string]$Out,
    [string]$Revision = 'r0',
    [string]$Commit
)
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')

if (Test-Path $Out) { Remove-Item -Recurse -Force $Out }
New-Item -ItemType Directory -Force -Path (Join-Path $Out 'licenses') | Out-Null

Copy-Item $Jar (Join-Path $Out 'Duskreader-PC-Server.jar')
Copy-Item -Recurse $WebUI (Join-Path $Out 'webUI')
Set-Content -Path (Join-Path $Out 'webUI\revision') -Value $Revision -NoNewline

# The modules sources and the gallery's browser can use, but not the JDK's developer tools
$modules = @(
    'java.se', 'jdk.accessibility', 'jdk.charsets', 'jdk.crypto.cryptoki', 'jdk.crypto.ec', 'jdk.crypto.mscapi',
    'jdk.dynalink', 'jdk.httpserver', 'jdk.localedata', 'jdk.management', 'jdk.naming.dns', 'jdk.net',
    'jdk.security.auth', 'jdk.unsupported', 'jdk.unsupported.desktop', 'jdk.xml.dom', 'jdk.zipfs'
) -join ','
& (Join-Path $JavaHome 'bin\jlink.exe') --add-modules $modules --strip-debug --no-header-files --no-man-pages `
    --output (Join-Path $Out 'runtime')
if ($LASTEXITCODE -ne 0) { throw "jlink failed (exit code $LASTEXITCODE)" }

$version = (Get-Content (Join-Path $root 'suwayomi-server\server\src\main\resources\duskreader\version.txt') -Raw).Trim()
Set-Content -Path (Join-Path $Out 'version.txt') -Value $version -NoNewline
if ($Commit) { Set-Content -Path (Join-Path $Out 'commit.txt') -Value $Commit }

$versionSource = Join-Path ([System.IO.Path]::GetTempPath()) "duskreader-version-$PID.cs"
$numbers = ($version -split '-')[0]
Set-Content -Path $versionSource -Value @(
    "[assembly: System.Reflection.AssemblyVersion(`"$numbers.0`")]",
    "[assembly: System.Reflection.AssemblyInformationalVersion(`"$version`")]"
)
try {
    & (Join-Path $env:windir 'Microsoft.NET\Framework64\v4.0.30319\csc.exe') /nologo /target:winexe /platform:x64 /optimize+ `
        /codepage:65001 "/out:$(Join-Path $Out 'Duskreader PC.exe')" "/win32icon:$(Join-Path $PSScriptRoot 'Duskreader.ico')" `
        "/win32manifest:$(Join-Path $PSScriptRoot 'DuskreaderLauncher.manifest')" `
        /r:System.Windows.Forms.dll /r:System.Drawing.dll (Join-Path $PSScriptRoot 'DuskreaderLauncher.cs') $versionSource
    if ($LASTEXITCODE -ne 0) { throw "csc failed (exit code $LASTEXITCODE)" }
} finally { Remove-Item -Force $versionSource }

foreach ($script in 'Start-DuskreaderPC.ps1', 'Start Duskreader PC.bat', 'Update-DuskreaderPC.ps1') {
    Copy-Item (Join-Path $PSScriptRoot $script) $Out
}
Copy-Item (Join-Path $PSScriptRoot 'README-package.txt') (Join-Path $Out 'README.txt')
Copy-Item (Join-Path $root 'suwayomi-server\LICENSE') (Join-Path $Out 'licenses\Suwayomi-Server-LICENSE.txt')
Copy-Item (Join-Path $root 'suwayomi-webui\LICENSE') (Join-Path $Out 'licenses\Suwayomi-WebUI-LICENSE.txt')
Copy-Item (Join-Path $root 'NOTICE.md') (Join-Path $Out 'licenses\NOTICE.md')
