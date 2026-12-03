# LORA WhatsApp sender: start script for Windows.
# Started by "Start LORA WhatsApp.bat". Checks what is needed, asks for the PC
# key the first time, then runs the sender in this window.
# Keep this file plain ASCII.

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location -LiteralPath $here

function Say([string]$text, [string]$color = 'Gray') { Write-Host $text -ForegroundColor $color }

Say ''
Say '  LORA WhatsApp sender' 'Green'
Say '  Keep this window open while invitations are being sent.'
Say ''

# 1. Node.js
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  Say 'Node.js is not installed on this PC.' 'Yellow'
  Say 'Install it once (it is free):'
  Say '  1. Open https://nodejs.org'
  Say '  2. Download the version marked LTS and install it (Next, Next, Finish).'
  Say '  3. Double-click "Start LORA WhatsApp.bat" again.'
  exit 10
}
$major = 0
try { $major = [int]((& node -p "process.versions.node.split('.')[0]") | Select-Object -First 1) } catch { $major = 0 }
if ($major -lt 18) {
  Say "The Node.js on this PC is too old (version $major). Install the LTS version from https://nodejs.org and start again." 'Yellow'
  exit 10
}

# 2. First run: download the parts the sender needs (a few minutes, once).
if (-not (Test-Path -LiteralPath (Join-Path $here 'node_modules\whatsapp-web.js\package.json'))) {
  Say 'First start on this PC: downloading what the sender needs. This takes a few minutes, once.' 'Cyan'
  # The sender uses the Chrome or Edge that is already on this PC, so no second browser is downloaded.
  $env:PUPPETEER_SKIP_DOWNLOAD = 'true'
  $env:PUPPETEER_SKIP_CHROMIUM_DOWNLOAD = 'true'
  & npm.cmd install --omit=dev --no-audit --no-fund --loglevel=error
  if ($LASTEXITCODE -ne 0) {
    Say 'The download did not finish. Check the internet connection and start again.' 'Yellow'
    exit 11
  }
  Say 'Done.' 'Green'
}

# 3. Chrome or Edge
$roots = @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA) | Where-Object { $_ }
$tails = @('Google\Chrome\Application\chrome.exe', 'Microsoft\Edge\Application\msedge.exe')
$browser = $null
foreach ($tail in $tails) {
  foreach ($root in $roots) {
    $candidate = Join-Path $root $tail
    if (Test-Path -LiteralPath $candidate) { $browser = $candidate; break }
  }
  if ($browser) { break }
}
if (-not $browser) {
  Say 'Google Chrome or Microsoft Edge was not found on this PC.' 'Yellow'
  Say 'Install Google Chrome from https://www.google.com/chrome and start again.'
  exit 12
}
$env:LORA_BROWSER = $browser

# 4. The PC key (asked once, kept in lora-key.txt next to this file)
$keyFile = Join-Path $here 'lora-key.txt'
$key = ''
if (Test-Path -LiteralPath $keyFile) { $key = ([IO.File]::ReadAllText($keyFile)).Trim() }
if ($key -notmatch '^[A-Za-z0-9_-]{20,200}$') {
  Say 'Paste the PC key from the LORA admin (Invitations, Connect WhatsApp, Create PC key).' 'Cyan'
  Say 'Right-click in this window to paste, then press Enter. The key is not shown while you paste.'
  $key = ''
  for ($attempt = 0; $attempt -lt 5 -and -not $key; $attempt++) {
    $secure = Read-Host -AsSecureString 'PC key'
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { $typed = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
    $typed = ($typed -replace '\s', '')
    if ($typed -match '^[A-Za-z0-9_-]{20,200}$') { $key = $typed } else { Say 'That does not look like a PC key. Copy it again from the LORA admin and paste it here.' 'Yellow' }
  }
  if (-not $key) { Say 'No key was entered. Start again when you have the key.' 'Yellow'; exit 13 }
  [IO.File]::WriteAllText($keyFile, $key, [Text.Encoding]::ASCII)
  Say 'The key is saved on this PC. You will not be asked again.' 'Green'
}
$key = $null

# 5. Run the sender in this window
Say ''
Say 'Starting. A page opens in your browser: http://127.0.0.1:4310' 'Cyan'
Say ''
& node sender.mjs
$code = $LASTEXITCODE

Say ''
switch ($code) {
  0  { Say 'The sender was stopped.' }
  2  { Say 'The PC key is wrong or was replaced. Delete lora-key.txt and start again.' 'Yellow' }
  3  { Say 'The PC key file is missing or empty. Start again and paste the key.' 'Yellow' }
  4  { Say 'Chrome or Edge could not be started. Close every Chrome window of this sender and start again.' 'Yellow' }
  5  { Say 'The sender is already running on this PC (another window). Use that one.' 'Yellow' }
  default { Say "The sender stopped unexpectedly (code $code). Start it again. If it keeps happening, restart the PC." 'Yellow' }
}
exit $code
