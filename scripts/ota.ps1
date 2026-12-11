# Updates the robot's firmware over Wi-Fi (same network as this PC).
#   .\scripts\ota.ps1              # finds the robot's IP through the relay
#   .\scripts\ota.ps1 -Ip 192.168.1.36
#   .\scripts\ota.ps1 -NoBuild
param([string]$Ip, [switch]$NoBuild)
. "$PSScriptRoot\common.ps1"

$secrets = Get-Content (Join-Path $SketchDir 'secrets.h') -Raw
if ($secrets -notmatch '#define OTA_PASSWORD "([^"]+)"') { throw 'OTA_PASSWORD missing in secrets.h' }
$password = $Matches[1]

if (-not $Ip) {
  # Same relay URL and token the Claude Code hooks use.
  $cfgPath = Join-Path $HOME '.claude\robot\config.json'
  if (-not (Test-Path $cfgPath)) { throw 'Pass -Ip (no ~/.claude/robot/config.json to ask the relay)' }
  $cfg = Get-Content $cfgPath -Raw | ConvertFrom-Json
  $status = Invoke-RestMethod -Uri ($cfg.url.TrimEnd('/') + '/api/status') -Headers @{ Authorization = "Bearer $($cfg.token)" }
  if (-not $status.online -or -not $status.ip) { throw 'Robot is offline: pass -Ip' }
  $Ip = $status.ip
}

if (-not $NoBuild) { & "$PSScriptRoot\build.ps1" }
Write-Host "Updating the robot at $Ip over Wi-Fi..."
arduino-cli upload -b $Fqbn -p $Ip --protocol network --upload-field "password=$password" --input-dir $BuildDir $SketchDir
if ($LASTEXITCODE -ne 0) { throw 'Wi-Fi update failed' }
