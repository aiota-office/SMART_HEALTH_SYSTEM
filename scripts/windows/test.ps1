# Runs every automated test that does not need hardware. Exits non-zero if any step fails.
$ErrorActionPreference = "Stop"
$root = Resolve-Path "$PSScriptRoot\..\.."
$failed = @()

# The backend tests import the `app` package, so pytest runs from backend\.
Push-Location "$root\backend"
& "$root\.venv\Scripts\python.exe" -m pytest tests -q
if ($LASTEXITCODE -ne 0) { $failed += "backend pytest" }
Pop-Location

Push-Location "$root\frontend"
npx tsc -b --noEmit
if ($LASTEXITCODE -ne 0) { $failed += "frontend tsc" }
npx vitest run
if ($LASTEXITCODE -ne 0) { $failed += "frontend vitest" }
Pop-Location

if ($failed.Count) { Write-Host "FAILED: $($failed -join ', ')" -ForegroundColor Red; exit 1 }
Write-Host "All tests passed." -ForegroundColor Green
