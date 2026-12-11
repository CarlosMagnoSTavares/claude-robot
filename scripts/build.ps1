. "$PSScriptRoot\common.ps1"
if (-not (Test-Path (Join-Path $SketchDir 'secrets.h'))) {
  throw 'Missing firmware\claude_robot\secrets.h (copy secrets.example.h and fill it in)'
}
node (Join-Path $RepoRoot 'scripts\gen-pages.mjs')
arduino-cli compile --fqbn $Fqbn --output-dir $BuildDir $SketchDir
if ($LASTEXITCODE -ne 0) { throw 'compile failed' }
