# Respaldo completo de la base de datos del sistema (todo: clientes, documentos, facturas, usuarios, historial).
# Saca un archivo "base.dump" con una huella (SHA-256) y la lista de cuántas filas tiene cada tabla.
# Hace falta Docker Desktop encendido. No se instala nada más: usa la herramienta oficial de PostgreSQL dentro de Docker.
#
# Uso (en PowerShell, desde la carpeta del proyecto):
#   .\herramientas\respaldo\respaldo-completo.ps1
# Pide la dirección de conexión DIRECTA de Neon (no se muestra al pegarla y no se guarda en ningún lado).
param(
  [string]$Carpeta = (Join-Path $HOME "Respaldos-Empire"),
  [string]$Imagen = "postgres:17"   # Debe ser igual o más nueva que la versión de PostgreSQL de Neon.
)
$ErrorActionPreference = "Stop"

# La dirección de conexión: por la variable RESPALDO_URL (para pruebas) o escrita sin que se vea.
$url = $env:RESPALDO_URL
if (-not $url) {
  $seguro = Read-Host "Pega la dirección de conexión DIRECTA de Neon (no se ve al pegar) y da Enter" -AsSecureString
  $url = [System.Net.NetworkCredential]::new("", $seguro).Password
}
# Neon muestra la dirección de varias formas (sola, entre comillas, dentro de "psql '...'" o como DATABASE_URL=...): se busca y se limpia.
$hallada = [regex]::Match($url, "postgres(ql)?://[^\s'""`]+")
if (-not $hallada.Success) {
  $inicio = $url.Trim().Substring(0, [Math]::Min(8, $url.Trim().Length))
  throw "No encontré una dirección de conexión de PostgreSQL en lo que pegaste (lo pegado empieza con '$inicio' y tiene $($url.Trim().Length) caracteres). Debe contener algo que empiece con postgresql://"
}
$url = $hallada.Value
if ($url -match "-pooler") { throw "Esa es la conexión con 'pooler'. Hace falta la DIRECTA: en Neon, quita la casilla 'Connection pooling' y copia otra vez." }

docker info *> $null
if ($LASTEXITCODE -ne 0) { throw "Docker Desktop no está encendido. Ábrelo, espera a que diga 'Engine running' y vuelve a correr esto." }

$marca = Get-Date -Format "yyyyMMdd-HHmm"
$destino = Join-Path $Carpeta "respaldo-$marca"
New-Item -ItemType Directory -Force -Path $destino | Out-Null
$herramientas = $PSScriptRoot

$env:PGURL = $url   # solo en esta ventana; Docker la toma de aquí sin escribirla en el comando
try {
  Write-Host "1/3 Comprobando que se ven los datos..." -ForegroundColor Cyan
  $vista = docker run --rm -e PGURL -v "${herramientas}:/herramientas:ro" $Imagen sh /herramientas/ejecutar.sh psql -At -c 'select count(*) from empresas'
  if ($LASTEXITCODE -ne 0) { throw "No se pudo conectar. Revisa la dirección (debe ser la directa) y que el usuario sea el dueño de la base." }
  if (-not $vista -or [int]$vista -eq 0) { throw "La base se ve vacía con ese usuario. Usa el usuario dueño de la base (el de Neon, no 'contable_app')." }

  Write-Host "2/3 Contando las tablas (para comparar después)..." -ForegroundColor Cyan
  docker run --rm -e PGURL -v "${destino}:/salida" -v "${herramientas}:/herramientas:ro" $Imagen sh /herramientas/ejecutar.sh psql -At -f /herramientas/conteos.sql -o /salida/conteos.txt
  if ($LASTEXITCODE -ne 0) { throw "No se pudieron contar las tablas." }
  docker run --rm -e PGURL -v "${destino}:/salida" -v "${herramientas}:/herramientas:ro" $Imagen sh /herramientas/ejecutar.sh psql -At -c 'select version()' -o /salida/version.txt

  Write-Host "3/3 Sacando el respaldo completo (puede tardar unos minutos)..." -ForegroundColor Cyan
  docker run --rm -e PGURL -v "${destino}:/salida" -v "${herramientas}:/herramientas:ro" $Imagen sh /herramientas/ejecutar.sh pg_dump --format=custom --compress=6 --file=/salida/base.dump
  if ($LASTEXITCODE -ne 0) { throw "pg_dump falló. Si dice 'server version mismatch', corre de nuevo con -Imagen postgres:17 (o la versión de Neon)." }
} finally {
  Remove-Item Env:\PGURL -ErrorAction SilentlyContinue
  $url = $null
}

$archivo = Join-Path $destino "base.dump"
$huella = (Get-FileHash $archivo -Algorithm SHA256).Hash
Set-Content -Path (Join-Path $destino "base.dump.sha256") -Value "$huella  base.dump"
$mb = [math]::Round((Get-Item $archivo).Length / 1MB, 1)
$tablas = (Get-Content (Join-Path $destino "conteos.txt") | Where-Object { $_ -notmatch "^HUELLA" }).Count

Write-Host ""
Write-Host "Listo. Respaldo en: $destino" -ForegroundColor Green
Write-Host "  base.dump ($mb MB), $tablas tablas contadas, huella SHA-256 guardada."
Write-Host ""
Write-Host "Siguiente paso OBLIGATORIO: comprobar que el respaldo se puede restaurar:"
Write-Host "  .\herramientas\respaldo\verificar-respaldo.ps1 -Respaldo `"$destino`""
Write-Host ""
Write-Host "Guarda esa carpeta fuera de GitHub (disco externo o nube privada). Trae cédulas, sueldos y documentos de clientes: no la compartas."
