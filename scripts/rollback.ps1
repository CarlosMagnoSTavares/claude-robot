# Puts the stock Spotpear firmware (Basic version) back on the robot.
param([string]$Port)
. "$PSScriptRoot\common.ps1"
if (-not $Port) { $Port = Get-RobotPort }
$bin = Join-Path $RepoRoot 'vendor\spotpear\ROBOOT.bin'
if (-not (Test-Path $bin)) {
  New-Item -ItemType Directory -Force (Split-Path $bin) | Out-Null
  $url = 'https://github.com/Spotpear/ESP32-C3-Mini-Robot-Car-B/raw/main/Firmware/Firmware-Basic/ROBOOT.bin'
  Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $bin
}
python -m esptool --chip esp32c3 --port $Port --baud 460800 write-flash 0x0 $bin
if ($LASTEXITCODE -ne 0) { throw 'rollback flash failed' }
