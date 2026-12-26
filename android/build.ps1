# Builds the page, then the APK: debug, or the unsigned release one that release.ps1 signs.
# The variables only live as long as this process.
param([switch]$SkipWeb, [switch]$Release)
$ErrorActionPreference = 'Stop'

$tools = 'D:\DevTools'
$env:JAVA_HOME = "$tools\jdk\jdk-21.0.13.1+2"
$env:ANDROID_HOME = "$tools\android"
$env:ANDROID_USER_HOME = "$tools\android\home"
$env:GRADLE_USER_HOME = "$tools\gradle"
$env:npm_config_cache = "$tools\npm-cache"

if (-not $SkipWeb) {
    Push-Location "$PSScriptRoot\web"
    try {
        if (-not (Test-Path node_modules)) { npm ci; if ($LASTEXITCODE) { throw 'npm ci failed' } }
        npm run build
        if ($LASTEXITCODE) { throw 'The page did not build' }
    } finally { Pop-Location }
}

Push-Location $PSScriptRoot
try {
    .\gradlew.bat --no-daemon --console=plain $(if ($Release) { 'assembleRelease' } else { 'assembleDebug' })
    if ($LASTEXITCODE) { throw 'Gradle failed' }
} finally { Pop-Location }

$apk = if ($Release) { 'release\app-release-unsigned.apk' } else { 'debug\app-debug.apk' }
Get-Item "$PSScriptRoot\app\build\outputs\apk\$apk" | Select-Object FullName, Length
