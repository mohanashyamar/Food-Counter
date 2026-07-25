# Nightly mongodump for meal_app (Windows). Requires MongoDB Database Tools (mongodump) on PATH.
param(
  [string]$BackupRoot = $env:MONGO_BACKUP_DIR,
  [int]$RetentionDays = $(if ($env:MONGO_BACKUP_RETENTION_DAYS) { [int]$env:MONGO_BACKUP_RETENTION_DAYS } else { 14 })
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
if (-not $BackupRoot) { $BackupRoot = Join-Path $Root "backups\mongo" }

$Uri = $env:MONGO_URL
if (-not $Uri) {
  $pwd = $env:MONGO_APP_PASSWORD
  if (-not $pwd) { throw "Set MONGO_URL or MONGO_APP_PASSWORD before running backup." }
  $Uri = "mongodb://meal_app:${pwd}@127.0.0.1:27017/meal_app?authSource=meal_app"
}
$DbName = if ($env:DB_NAME) { $env:DB_NAME } else { "meal_app" }

$Stamp = (Get-Date).ToUniversalTime().ToString("yyyyMMddTHHmmssZ")
$Dest = Join-Path $BackupRoot $Stamp
New-Item -ItemType Directory -Force -Path $Dest | Out-Null

Write-Host "Dumping $DbName -> $Dest"
& mongodump --uri=$Uri --db=$DbName --out=$Dest
if ($LASTEXITCODE -ne 0) { throw "mongodump failed with exit $LASTEXITCODE" }

Write-Host "Pruning dumps older than $RetentionDays days under $BackupRoot"
Get-ChildItem -Path $BackupRoot -Directory -ErrorAction SilentlyContinue |
  Where-Object { $_.LastWriteTimeUtc -lt (Get-Date).ToUniversalTime().AddDays(-$RetentionDays) } |
  ForEach-Object { Remove-Item -Recurse -Force $_.FullName }

Get-ChildItem -Path $BackupRoot -Directory | Sort-Object Name | Format-Table Name, LastWriteTime
Write-Host "Backup complete."
