# Briefline news auto-update wrapper.
# Called by Windows Task Scheduler every 5 minutes (task: "Briefline News Auto-Update").
# Fetches publisher feeds and rebuilds + deploys only when stories changed.
# Progress and results are written to update.log in this folder.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

$node = $null
$cmd = Get-Command node.exe -ErrorAction SilentlyContinue
if ($cmd) { $node = $cmd.Source }
if (-not $node) {
  $fallback = 'C:\Program Files\nodejs\node.exe'
  if (Test-Path $fallback) { $node = $fallback }
}
if (-not $node) {
  Add-Content -Path (Join-Path $root 'update.log') -Value "[$(Get-Date -Format o)] ERROR: node.exe not found; cannot run update-site.mjs"
  exit 1
}

& $node (Join-Path $root 'update-site.mjs') @args
exit $LASTEXITCODE
