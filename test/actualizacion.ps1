# Instala una versión vieja, le sirve otra desde este mismo equipo y comprueba que se pone sola al cerrarla, que conserva lo tuyo y que no insiste
param([string]$Nueva)
$ErrorActionPreference = 'Stop'
$datos = Join-Path $env:APPDATA 'Atomic Player'; $registro = "$datos/registro.txt"
$icono = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Atomic Player.lnk'
function Esperar($que, $s, [scriptblock]$c) { for ($i = 0; $i -lt $s * 2; $i++) { if (& $c) { Write-Host "ok: $que ($($i / 2) s)"; return }; Start-Sleep -Milliseconds 500 }; throw "No ha pasado: $que" }
function Procesos { @(Get-Process 'Atomic Player' -ErrorAction SilentlyContinue) }
function Instalando { @(Get-Process | Where-Object { $_.ProcessName -like 'Atomic-Player-Instalador*' -or $_.ProcessName -like 'Un_*' }).Count -gt 0 }
function Version { (Get-Item $app -ErrorAction SilentlyContinue).VersionInfo.ProductVersion }
function Veces($t) { if (Test-Path $registro) { @(Select-String -LiteralPath $registro -SimpleMatch $t -Encoding utf8).Count } else { 0 } }
function Abrir { Start-Process $app; Esperar 'se abre' 60 { Procesos | Where-Object { $_.MainWindowHandle -ne 0 } } }
function Cerrar { [void](Procesos | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1).CloseMainWindow(); Esperar 'se cierra' 40 { -not (Procesos) } }
function Vieja {
  Start-Process (Get-ChildItem vieja/*.exe).FullName -ArgumentList '/S' -Wait
  $script:app = (Get-ChildItem "$env:LOCALAPPDATA/Programs" -Recurse -Filter 'Atomic Player.exe' | Select-Object -First 1).FullName
  if ((Version) -notlike '0.0.1*') { throw "No está la vieja, sino la $(Version)" }
}
$web = "$env:TEMP/versiones"; New-Item -ItemType Directory -Force $web | Out-Null
function Publicar($version, $archivo, $suma) {
  $nombre = "Atomic-Player-Instalador-$version.exe"
  Copy-Item $archivo "$web/$nombre" -Force
  if (-not $suma) { $suma = (Get-FileHash "$web/$nombre" -Algorithm SHA256).Hash.ToLower() }
  # delante, una que solo trae el APK: no es para Windows
  $l = @(@{ tag_name = 'v999.0.0'; assets = @(@{ name = 'Atomic-Player-999.0.0-arm64-v8a.apk'; digest = "sha256:$suma"; browser_download_url = 'http://127.0.0.1:8099/no' }) },
    @{ tag_name = "v$version"; assets = @(@{ name = $nombre; digest = "sha256:$suma"; browser_download_url = "http://127.0.0.1:8099/$nombre" }) })
  [IO.File]::WriteAllText("$web/lista.json", (ConvertTo-Json $l -Depth 5))
}
$servidor = Start-Process python -ArgumentList '-m', 'http.server', '8099', '--bind', '127.0.0.1', '--directory', $web -PassThru -RedirectStandardError web.log
$env:ATOMIC_PLAYER_VERSIONES = 'http://127.0.0.1:8099/lista.json'
try {
  $buena = (Get-ChildItem salida/*.exe).FullName
  Publicar $Nueva $buena
  Esperar 'el servidor contesta' 30 { try { [void](Invoke-WebRequest http://127.0.0.1:8099/lista.json); $true } catch { $false } }

  # --- se pone sola al cerrar
  Vieja
  Remove-Item $icono
  New-Item -ItemType Directory -Force $datos | Out-Null
  [IO.File]::WriteAllText("$datos/recuerdos.json", '{"mio.mp4|1":{"t":77,"dur":100,"cuando":1}}')
  [IO.File]::WriteAllText("$datos/ajustes.json", '{"carpetas":["C:\\Mis pelis"]}')
  Abrir
  Esperar 'baja sola la nueva' 90 { (Veces "Versión $Nueva lista para instalarse") -gt 0 }
  if ((Version) -notlike '0.0.1*') { throw 'La ha instalado con la app abierta' }
  Cerrar
  Esperar 'se instala sola al cerrar' 120 { (Version) -like "$Nueva*" -and -not (Instalando) }
  Start-Sleep 6
  if (Procesos) { throw 'Se ha vuelto a abrir sin pedirlo' }
  if (Test-Path $icono) { throw 'Vuelve a poner el icono quitado del escritorio' }
  if ((Get-Content "$datos/recuerdos.json" -Raw) -notlike '*"t":77*' -or (Get-Content "$datos/ajustes.json" -Raw) -notlike '*Mis pelis*') { throw 'Ha perdido los datos' }
  Write-Host 'ok: no se reabre, conserva los datos y no repone el icono'
  Abrir
  Esperar 'ya no hay nada que poner' 60 { (Veces "tengo $Nueva, no hay ninguna más nueva") -gt 0 }

  # --- una que no se deja instalar: dos intentos y basta
  Cerrar
  Publicar '99.0.1' "$env:SystemRoot/System32/where.exe"
  foreach ($i in 1, 2) {
    $n = Veces 'hay 99.0.1'
    Abrir
    Esperar "la baja, vez $i" 60 { (Veces 'hay 99.0.1') -gt $n -and (Test-Path "$datos/actualizacion/Atomic-Player-Instalador-99.0.1.exe") }
    Start-Sleep 3
    Cerrar
    Esperar "lo intenta, vez $i" 20 { (Veces 'Instalando la versión 99.0.1') -eq $i }
  }
  Abrir
  Esperar 'a la tercera se planta' 60 { (Veces 'La 99.0.1 ya ha fallado 2 veces') -gt 0 }
  Cerrar
  Start-Sleep 3
  if ((Veces 'Instalando la versión 99.0.1') -ne 2) { throw 'Insiste con una versión que no se deja instalar' }
  Write-Host 'ok: no insiste más de dos veces'

  # --- una que no es la publicada
  Publicar '99.0.2' "$env:SystemRoot/System32/where.exe" ('0' * 64)
  Abrir
  Esperar 'no se fía si la suma no coincide' 60 { (Veces 'el instalador de la 99.0.2 no coincide') -gt 0 }
  Cerrar
  if (Get-ChildItem "$datos/actualizacion" -Filter '*99.0.2*' -ErrorAction SilentlyContinue) { throw 'No ha borrado la mala' }
  if (Veces 'Instalando la versión 99.0.2') { throw 'Ha instalado la mala' }

  # --- el botón «Actualizar»
  Start-Process (Join-Path (Split-Path $app) 'Uninstall Atomic Player.exe') -ArgumentList '/S' -Wait
  Esperar 'se desinstala' 60 { -not (Test-Path $app) -and -not (Instalando) }
  if (-not (Test-Path "$datos/recuerdos.json")) { throw 'Al desinstalar borra tus datos' }
  Remove-Item "$datos/actualizaciones.json" -ErrorAction SilentlyContinue
  Publicar $Nueva $buena
  Vieja
  $env:APP = $app
  node test/actualizar-ya.mjs
  if ($LASTEXITCODE) { throw 'Ha fallado el botón Actualizar' }
  Esperar 'el botón la pone' 120 { (Version) -like "$Nueva*" }
  Esperar 'y la vuelve a abrir' 60 { Procesos | Where-Object { $_.MainWindowHandle -ne 0 } }
  Start-Sleep 3
  Cerrar
  Write-Host 'TODO BIEN'
} catch {
  '--- procesos'; Get-Process | Where-Object Path -like '*Atomic*' | ForEach-Object { "$($_.Id) $($_.Path)" }
  '--- servidor'; Get-Content web.log
  throw
} finally {
  if (Test-Path $registro) { '--- registro'; Get-Content $registro -Encoding utf8 }
  Stop-Process $servidor -ErrorAction SilentlyContinue
}
