# Shared settings for the build/flash scripts. Dot-source it: . "$PSScriptRoot\common.ps1"
$ErrorActionPreference = 'Continue'  # native tools write progress to stderr
$RepoRoot = Split-Path -Parent $PSScriptRoot
$Fqbn = 'esp32:esp32:esp32c3:CDCOnBoot=cdc,FlashMode=qio,FlashFreq=80,FlashSize=4M,PartitionScheme=min_spiffs,CPUFreq=160'
$SketchDir = Join-Path $RepoRoot 'firmware\claude_robot'
$BuildDir = Join-Path $RepoRoot 'firmware\build'

# Optional machine-specific overrides (git-ignored), e.g.
#   $env:ARDUINO_DIRECTORIES_DATA = 'D:\Arduino15'
$local = Join-Path $PSScriptRoot 'local.ps1'
if (Test-Path $local) { . $local }

# Finds the robot's serial port (Espressif native USB, VID 303A).
function Get-RobotPort {
  $dev = Get-CimInstance Win32_PnPEntity -ErrorAction SilentlyContinue |
    Where-Object { $_.PNPDeviceID -match 'VID_303A' -and $_.Name -match '\((COM\d+)\)' } |
    Select-Object -First 1
  if ($dev -and $dev.Name -match '\((COM\d+)\)') { return $Matches[1] }
  throw 'Robot not found on USB. Plug it in (data cable) or pass -Port COMx.'
}
