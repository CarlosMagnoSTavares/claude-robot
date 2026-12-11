param([string]$Port, [switch]$NoBuild)
. "$PSScriptRoot\common.ps1"
if (-not $NoBuild) { & (Join-Path $PSScriptRoot 'build.ps1') }
if (-not $Port) { $Port = Get-RobotPort }
arduino-cli upload -p $Port --fqbn $Fqbn --input-dir $BuildDir $SketchDir
if ($LASTEXITCODE -ne 0) { throw 'upload failed (close serial monitors; or hold BOOT, tap RST, release BOOT and retry)' }
