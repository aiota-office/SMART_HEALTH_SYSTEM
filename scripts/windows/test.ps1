# Runs every automated test that does not need hardware.
$ErrorActionPreference = "Stop"
Set-Location (Resolve-Path "$PSScriptRoot\..\..")
& .\.venv\Scripts\python.exe -m pytest backend\tests -q
Push-Location frontend; npx tsc --noEmit; npx vitest run; Pop-Location
