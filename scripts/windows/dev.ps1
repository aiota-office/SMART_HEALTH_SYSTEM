# Windows development: creates the Python environment, installs frontend packages and starts both servers.
#   powershell -ExecutionPolicy Bypass -File scripts\windows\dev.ps1
$ErrorActionPreference = "Stop"
$root = Resolve-Path "$PSScriptRoot\..\.."
Set-Location $root
if (-not (Test-Path ".venv")) { py -3.13 -m venv .venv }
& .\.venv\Scripts\python.exe -m pip install -q -r backend\requirements-dev.txt
if (-not (Test-Path ".env")) {
  Copy-Item .env.example .env
  (Get-Content .env) -replace '^AIOTA_DEMO_MODE=.*', 'AIOTA_DEMO_MODE=true' | Set-Content -Encoding utf8 .env
  Write-Host "Created .env with demo mode ON (development only)."
}
Push-Location frontend; npm ci --no-audit --no-fund; Pop-Location
Start-Process -FilePath ".\.venv\Scripts\python.exe" -ArgumentList "-m","uvicorn","app.main:app","--app-dir","backend","--reload","--port","8000"
Push-Location frontend; npm run dev; Pop-Location
