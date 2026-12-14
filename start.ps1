# Mini-Webserver für COL (früher Rennrad-Roadbook).
# Er liefert die Dateien dieses Ordners an den Browser aus – nur auf diesem Rechner (localhost).
# Starten: Doppelklick auf start.cmd  (oder: powershell -ExecutionPolicy Bypass -File .\start.ps1)
# Beenden: Fenster schließen oder Strg+C drücken.

param([int]$Port = 8080, [switch]$OpenBrowser)

$root = $PSScriptRoot
$prefix = "http://localhost:$Port/"

# Welche Dateiendung welcher Dateityp ist (damit der Browser sie richtig versteht)
$mimeTypes = @{
  '.html' = 'text/html; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.js'   = 'text/javascript; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'
  '.svg'  = 'image/svg+xml'
  '.png'  = 'image/png'
  '.jpg'  = 'image/jpeg'
  '.ico'  = 'image/x-icon'
  '.gpx'  = 'application/gpx+xml'
  '.geojson' = 'application/geo+json; charset=utf-8'
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($prefix)
try {
  $listener.Start()
} catch {
  Write-Host "Konnte den Server nicht starten. Läuft er vielleicht schon in einem anderen Fenster?" -ForegroundColor Red
  Write-Host $_.Exception.Message
  exit 1
}

Write-Host ""
Write-Host "COL läuft:  $prefix" -ForegroundColor Green
Write-Host "Zum Beenden dieses Fenster schließen oder Strg+C drücken."
Write-Host ""
if ($OpenBrowser) { Start-Process $prefix }

try {
  while ($listener.IsListening) {
    $context = $listener.GetContext()
    $request = $context.Request
    $response = $context.Response
    try {
      $relPath = [System.Uri]::UnescapeDataString($request.Url.AbsolutePath).TrimStart('/')
      if ($relPath -eq '') { $relPath = 'index.html' }
      $fullPath = [System.IO.Path]::GetFullPath((Join-Path $root $relPath))

      # Sicherheit: nur Dateien innerhalb dieses Ordners ausliefern, nie den .git-Ordner
      $insideRoot = $fullPath.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase)
      $isGit = $relPath -match '(^|[\\/])\.git([\\/]|$)'

      if ($insideRoot -and -not $isGit -and (Test-Path $fullPath -PathType Leaf)) {
        $ext = [System.IO.Path]::GetExtension($fullPath).ToLower()
        $type = $mimeTypes[$ext]
        if (-not $type) { $type = 'application/octet-stream' }
        $bytes = [System.IO.File]::ReadAllBytes($fullPath)
        $response.ContentType = $type
        $response.Headers.Add('Cache-Control', 'no-store')
        $response.ContentLength64 = $bytes.Length
        $response.OutputStream.Write($bytes, 0, $bytes.Length)
      } else {
        $response.StatusCode = 404
        $msg = [System.Text.Encoding]::UTF8.GetBytes("Nicht gefunden: $relPath")
        $response.OutputStream.Write($msg, 0, $msg.Length)
      }
    } catch {
      $response.StatusCode = 500
    } finally {
      $response.OutputStream.Close()
    }
  }
} finally {
  $listener.Stop()
}
