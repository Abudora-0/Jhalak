# Builds the release APK and signs it. The key is made on the first run.
# keytool and apksigner ask for its password themselves, so it is never stored in a file.
param(
    [string]$Key = 'D:\DevTools\keys\jhalak-release.jks',
    [switch]$SkipBuild
)
$ErrorActionPreference = 'Stop'

$tools = 'D:\DevTools'
$env:JAVA_HOME = "$tools\jdk\jdk-21.0.13.1+2"

if (-not $SkipBuild) { & "$PSScriptRoot\build.ps1" -Release }

$unsigned = "$PSScriptRoot\app\build\outputs\apk\release\app-release-unsigned.apk"
if (-not (Test-Path $unsigned)) { throw 'Build first: there is no release APK.' }
$version = (Select-String -Path "$PSScriptRoot\app\build.gradle.kts" -Pattern 'versionName = "(.+)"').Matches[0].Groups[1].Value
$apk = "$PSScriptRoot\release\Jhalak-$version.apk"

if (-not (Test-Path $Key)) {
    Write-Host "`nNew signing key. Choose a password of at least 6 characters and keep it safe:" -ForegroundColor Cyan
    Write-Host "every later update must be signed with this file and this password.`n"
    New-Item -ItemType Directory -Force (Split-Path $Key) | Out-Null
    & "$env:JAVA_HOME\bin\keytool.exe" -genkeypair -keystore $Key -alias jhalak -keyalg RSA -keysize 4096 -validity 10000 -dname 'CN=Jhalak'
    if ($LASTEXITCODE) { throw 'The key was not made' }
}

New-Item -ItemType Directory -Force (Split-Path $apk) | Out-Null
$signer = "$tools\android\build-tools\36.0.0\apksigner.bat"
Write-Host "`nSigning. Type the key's password:" -ForegroundColor Cyan
& $signer sign --ks $Key --out $apk $unsigned
if ($LASTEXITCODE) { throw 'Signing failed' }
& $signer verify $apk
if ($LASTEXITCODE) { throw 'The signature does not check out' }
Remove-Item "$apk.idsig" -ErrorAction SilentlyContinue

Write-Host "`nSigned: $apk" -ForegroundColor Green
Write-Host "Back up the key file somewhere else too: $Key"
