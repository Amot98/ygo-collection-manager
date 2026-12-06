# Installs what the smoke tests on the real application need (app/e2e-app, `npm run test:app`):
#   * tauri-driver, the WebDriver bridge Tauri provides (cargo install);
#   * msedgedriver at exactly the installed WebView2 version — a mismatched driver refuses to start.
# Run again after Windows updates WebView2. Windows only: tauri-driver does not support macOS.

$ErrorActionPreference = 'Stop'
$tools = Join-Path $env:LOCALAPPDATA 'ygo-dev'
New-Item -ItemType Directory -Force $tools | Out-Null

if (-not (Get-Command tauri-driver -ErrorAction SilentlyContinue)) {
    Write-Host 'Installing tauri-driver...'
    # cargo reports progress on stderr, which Windows PowerShell would turn into an error.
    $ErrorActionPreference = 'Continue'
    cargo install tauri-driver --locked 2>&1 | Out-Host
    $ErrorActionPreference = 'Stop'
    if ($LASTEXITCODE -ne 0) { throw 'cargo install tauri-driver failed' }
}

$clientKey = '{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
$version = $null
foreach ($root in "HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\$clientKey", "HKCU:\Software\Microsoft\EdgeUpdate\Clients\$clientKey") {
    if (Test-Path $root) { $version = (Get-ItemProperty $root).pv; break }
}
if (-not $version) { throw 'WebView2 runtime not found' }

$driver = Join-Path $tools 'msedgedriver.exe'
$stamp = Join-Path $tools 'msedgedriver.version'
if ((Test-Path $driver) -and (Test-Path $stamp) -and ((Get-Content $stamp) -eq $version)) {
    Write-Host "msedgedriver $version already installed"
    exit 0
}

Write-Host "Downloading msedgedriver $version..."
$zip = Join-Path $tools 'edgedriver.zip'
$urls = @(
    "https://msedgedriver.microsoft.com/$version/edgedriver_win64.zip",
    "https://msedgedriver.azureedge.net/$version/edgedriver_win64.zip"
)
$downloaded = $false
foreach ($url in $urls) {
    try { Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing; $downloaded = $true; break } catch { Write-Host "  $url failed" }
}
if (-not $downloaded) { throw "Could not download msedgedriver $version" }

Expand-Archive -Path $zip -DestinationPath $tools -Force
Remove-Item $zip
Set-Content -Path $stamp -Value $version
Write-Host "msedgedriver $version installed in $tools"
