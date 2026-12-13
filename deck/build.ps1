# Prints deck/deck.html to deck/surveysphere-deck.pdf with headless Edge (or Chrome).
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$browser = @(
  "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
  "C:\Program Files\Microsoft\Edge\Application\msedge.exe",
  "C:\Program Files\Google\Chrome\Application\chrome.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $browser) { throw "Edge or Chrome not found" }
$html = "file:///" + ((Join-Path $here "deck.html") -replace '\\', '/')
$pdf = Join-Path $here "surveysphere-deck.pdf"
& $browser --headless=new --disable-gpu --no-pdf-header-footer --run-all-compositor-stages-before-draw --virtual-time-budget=8000 "--print-to-pdf=$pdf" $html | Out-Null
Start-Sleep -Milliseconds 500
Get-Item $pdf | Select-Object Name, Length
