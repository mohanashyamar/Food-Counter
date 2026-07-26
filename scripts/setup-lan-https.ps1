# Generates mkcert TLS certs for LAN HTTPS PWA / passkey testing.
# Run from repo:  npm run setup:lan-https  (cwd frontend)
# Or:  powershell -File scripts/setup-lan-https.ps1

$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
$CertDir = Join-Path $RepoRoot "frontend\certs"
New-Item -ItemType Directory -Force -Path $CertDir | Out-Null

function Get-LanIpv4 {
  $preferred = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object {
      $_.IPAddress -like "192.168.*" -and
      $_.PrefixOrigin -ne "WellKnown" -and
      $_.AddressState -eq "Preferred"
    } |
    Select-Object -First 1 -ExpandProperty IPAddress
  if ($preferred) { return $preferred }
  $any = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object {
      $_.IPAddress -notlike "127.*" -and
      $_.IPAddress -notlike "169.254.*" -and
      $_.PrefixOrigin -ne "WellKnown"
    } |
    Select-Object -First 1 -ExpandProperty IPAddress
  if ($any) { return $any }
  throw "Could not detect a LAN IPv4 address"
}

if (-not (Get-Command mkcert -ErrorAction SilentlyContinue)) {
  throw "mkcert not found on PATH. Install: https://github.com/FiloSottile/mkcert"
}

$lanIp = Get-LanIpv4
# nip.io gives a real DNS name that resolves to the LAN IP — required for WebAuthn RP ID
# (browsers reject bare IP addresses as relying-party IDs).
$lanHost = "$lanIp.nip.io"
$HttpsPort = 3443
$origin = "https://${lanHost}:${HttpsPort}"

Write-Host "LAN IP:  $lanIp"
Write-Host "HTTPS host (use on phone): $origin"
Write-Host ""

Push-Location $CertDir
try {
  & mkcert -cert-file lan.pem -key-file lan-key.pem `
    localhost 127.0.0.1 ::1 $lanIp $lanHost
  if ($LASTEXITCODE -ne 0) { throw "mkcert failed with exit $LASTEXITCODE" }

  $caRoot = (& mkcert -CAROOT).Trim()
  Copy-Item -Force (Join-Path $caRoot "rootCA.pem") (Join-Path $CertDir "rootCA.pem")

  @"
LAN_IP=$lanIp
LAN_HOST=$lanHost
HTTPS_PORT=$HttpsPort
APP_BASE_URL=$origin
WEBAUTHN_RP_ID=$lanHost
WEBAUTHN_ORIGIN=$origin
"@ | Set-Content -Encoding ascii (Join-Path $CertDir "lan-origin.env")
}
finally {
  Pop-Location
}

Write-Host ""
Write-Host "Wrote certs to $CertDir"
Write-Host "Next:"
Write-Host "  1. Update backend/.env APP_BASE_URL / CORS_ORIGINS / WEBAUTHN_* from certs/lan-origin.env"
Write-Host "  2. Restart API (uvicorn)"
Write-Host "  3. npm run build && npm run gateway:https"
Write-Host "  4. Phone: install CA from http://${lanIp}:3444/rootCA.pem then open $origin"
