# Opens Windows Firewall for Meal Register LAN HTTPS PWA testing.
# Run elevated: Right-click PowerShell → Run as administrator, then:
#   .\scripts\allow-lan-https-firewall.ps1

#Requires -RunAsAdministrator
$ErrorActionPreference = "Stop"

$rules = @(
  @{ Name = "MealRegister-LAN-HTTPS"; Port = 3443; Desc = "Meal Register LAN HTTPS gateway (PWA test)" },
  @{ Name = "MealRegister-LAN-CA"; Port = 3444; Desc = "Meal Register mkcert CA download (PWA test)" }
)

foreach ($r in $rules) {
  if (Get-NetFirewallRule -Name $r.Name -ErrorAction SilentlyContinue) {
    Remove-NetFirewallRule -Name $r.Name
  }
  New-NetFirewallRule `
    -Name $r.Name `
    -DisplayName $r.Desc `
    -Direction Inbound `
    -Action Allow `
    -Protocol TCP `
    -LocalPort $r.Port `
    -Profile Any | Out-Null
  Write-Host "Allowed inbound TCP $($r.Port) ($($r.Name))"
}

Write-Host ""
Write-Host "On your phone (same Wi-Fi as this PC):"
Write-Host "  1. http://192.168.1.10:3444/rootCA.pem  (install as CA)"
Write-Host "  2. https://192.168.1.10:3443"
