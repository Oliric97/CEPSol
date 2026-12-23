# Servidor simples para abrir o app neste computador: http://localhost:8123
param([int]$Porta = 8123)
$raiz = $PSScriptRoot
$tipos = @{ '.html'='text/html; charset=utf-8'; '.js'='text/javascript; charset=utf-8'; '.css'='text/css; charset=utf-8'; '.png'='image/png'; '.webmanifest'='application/manifest+json'; '.xlsx'='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }
$l = New-Object Net.HttpListener
$l.Prefixes.Add("http://localhost:$Porta/")
$l.Start()
Write-Output "App em http://localhost:$Porta/ (feche esta janela para parar)"
while ($l.IsListening) {
  $c = $l.GetContext()
  try {
    $p = [Uri]::UnescapeDataString($c.Request.Url.AbsolutePath).TrimStart('/')
    if ($p -eq '') { $p = 'index.html' }
    $a = [IO.Path]::GetFullPath((Join-Path $raiz $p))
    if ($a.StartsWith($raiz + '\') -and [IO.File]::Exists($a) -and $tipos.ContainsKey([IO.Path]::GetExtension($a))) {
      $b = [IO.File]::ReadAllBytes($a)
      $c.Response.ContentType = $tipos[[IO.Path]::GetExtension($a)]
      $c.Response.Headers.Add('Cache-Control', 'no-cache')
      $c.Response.OutputStream.Write($b, 0, $b.Length)
    } else { $c.Response.StatusCode = 404 }
  } catch { } finally { $c.Response.Close() }
}