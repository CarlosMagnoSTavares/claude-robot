param([string]$Port)
. "$PSScriptRoot\common.ps1"
if (-not $Port) { $Port = Get-RobotPort }
$dir = Join-Path $RepoRoot 'vendor\backup'
New-Item -ItemType Directory -Force $dir | Out-Null
$out = Join-Path $dir ("full-{0}.bin" -f (Get-Date -Format 'yyyyMMdd-HHmm'))
python -m esptool --chip esp32c3 --port $Port --baud 460800 read-flash 0 0x400000 $out
if ($LASTEXITCODE -ne 0) { throw 'read-flash failed (hold BOOT, tap RST, release BOOT and retry)' }
Write-Output "Backup: $out ($((Get-Item $out).Length) bytes)"
