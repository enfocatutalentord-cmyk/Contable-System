# Comprueba que un respaldo se puede restaurar y que no falta nada: lo restaura en una base temporal (dentro de Docker),
# cuenta las filas de cada tabla, calcula la huella de los documentos y lo compara con lo que se contó al sacar el respaldo.
# La base temporal se borra al terminar. No toca la base de producción.
#
# Uso:  .\herramientas\respaldo\verificar-respaldo.ps1 -Respaldo "C:\...\Respaldos-Empire\respaldo-AAAAMMDD-HHMM"
param(
  [Parameter(Mandatory = $true)][string]$Respaldo,
  [string]$Imagen = "postgres:17"   # La misma que se usó para sacar el respaldo.
)
$ErrorActionPreference = "Stop"
$Respaldo = (Resolve-Path $Respaldo).Path
foreach ($f in @("base.dump", "conteos.txt", "base.dump.sha256")) {
  if (-not (Test-Path (Join-Path $Respaldo $f))) { throw "Falta $f en la carpeta del respaldo." }
}
docker info *> $null
if ($LASTEXITCODE -ne 0) { throw "Docker Desktop no está encendido." }

# 1. El archivo no cambió desde que se sacó.
$guardada = ((Get-Content (Join-Path $Respaldo "base.dump.sha256")) -split "\s+")[0]
$actual = (Get-FileHash (Join-Path $Respaldo "base.dump") -Algorithm SHA256).Hash
if ($guardada -ne $actual) { throw "El archivo base.dump cambió o se dañó desde que se sacó (la huella no coincide)." }
Write-Host "1/4 El archivo está completo (la huella SHA-256 coincide)." -ForegroundColor Green

# Docker escribe avisos normales por el canal de errores; con "Stop" PowerShell los tomaría por fallos.
function Salida-Docker { $ErrorActionPreference = "Continue"; (& docker @args 2>&1 | Out-String) }

$nombre = "verificar-respaldo-" + (Get-Random)
try {
  Write-Host "2/4 Levantando una base temporal..." -ForegroundColor Cyan
  docker run -d --name $nombre -e POSTGRES_PASSWORD=verificar -v "${Respaldo}:/respaldo" -v "${PSScriptRoot}:/herramientas:ro" $Imagen | Out-Null
  $listo = $false
  for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Seconds 2
    $listas = ([regex]::Matches((Salida-Docker logs $nombre), "ready to accept connections")).Count
    if ($listas -ge 2) { $listo = $true; break }
  }
  if (-not $listo) { throw "La base temporal no arrancó." }
  docker exec $nombre psql -U postgres -c "CREATE ROLE contable_app NOLOGIN" | Out-Null
  docker exec $nombre psql -U postgres -c "CREATE DATABASE verificar" | Out-Null

  Write-Host "3/4 Restaurando el respaldo (puede tardar unos minutos)..." -ForegroundColor Cyan
  $errores = Salida-Docker exec $nombre pg_restore -U postgres -d verificar --no-owner --no-acl /respaldo/base.dump
  $avisos = ([regex]::Matches($errores, "error:")).Count
  if ($avisos -gt 0) { Write-Host "  (pg_restore avisó $avisos cosas; lo que importa es la comparación de abajo)" -ForegroundColor Yellow }
  docker exec $nombre psql -U postgres -d verificar -At -f /herramientas/conteos.sql -o /respaldo/conteos-restaurados.txt
  if ($LASTEXITCODE -ne 0) { throw "No se pudieron contar las tablas de la copia restaurada." }
} finally {
  docker rm -f $nombre *> $null
}

Write-Host "4/4 Comparando..." -ForegroundColor Cyan
$antes = Get-Content (Join-Path $Respaldo "conteos.txt")
$despues = Get-Content (Join-Path $Respaldo "conteos-restaurados.txt")
$diferencias = Compare-Object $antes $despues
$tablas = ($antes | Where-Object { $_ -notmatch "^HUELLA" }).Count
if (-not $diferencias) {
  Write-Host ""
  Write-Host "TODO COINCIDE: las $tablas tablas tienen las mismas filas y los archivos tienen la misma huella." -ForegroundColor Green
  Write-Host "Este respaldo sirve. Se puede seguir."
} else {
  Write-Host ""
  Write-Host "HAY DIFERENCIAS (no sigas hasta entender por qué):" -ForegroundColor Red
  $diferencias | ForEach-Object { "  " + $(if ($_.SideIndicator -eq "<=") { "en producción: " } else { "en la copia:     " }) + $_.InputObject }
  Write-Host ""
  Write-Host "Si alguien guardó algo mientras se sacaba el respaldo, puede haber una diferencia pequeña: saca otro respaldo y compara de nuevo."
  exit 1
}
