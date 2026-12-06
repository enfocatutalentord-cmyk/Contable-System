# Respaldo antes de reconstruir el sistema (6-dic-2026)

Decisión: el sistema se reconstruye **dentro del mismo proyecto** (mismo GitHub, mismo Vercel, misma base de datos y mismas conexiones con
otras plataformas). Antes de tocar nada se hace este respaldo en cuatro capas. **No se borra ni se cambia nada hasta que las cuatro estén hechas
y la capa 3 diga «TODO COINCIDE».**

| Capa | Qué protege | Quién la hace | Estado |
|---|---|---|---|
| 1. Código | El sistema tal como está en producción | Claude | Hecha: etiqueta `sistema-anterior-2026-12-06` y rama `respaldo/codigo-2026-12-06` en GitHub |
| 2. Copia instantánea en Neon | Toda la base en este momento | Quien tenga acceso a Neon | Por hacer |
| 3. Archivo completo + verificación | Toda la base en un archivo que se prueba restaurando | Quien tenga acceso a Neon | Por hacer |
| 4. Respaldo legible | Excel con lo importante + carpeta por cliente con sus documentos | Quien tenga acceso a Neon | Por hacer |

## Capa 2 · Copia instantánea en Neon (5 minutos)
1. Entra a https://console.neon.tech con la cuenta donde está el proyecto del sistema.
2. Abre el proyecto (el mismo que está conectado en Vercel › Storage).
3. En el menú de la izquierda, toca **Branches** y después **Create branch**.
4. Nombre: `respaldo-2026-12-06`. En **Parent branch** elige la rama de producción (`production` o `main`) y deja **Current data**.
5. Toca **Create**. No conectes nada a esa rama: es solo la copia. (Los nombres de los botones pueden variar un poco.)

## Antes de las capas 3 y 4 · La dirección de conexión directa
1. En Neon, en el panel de la rama de producción, toca **Connect**.
2. **Apaga** la casilla **Connection pooling** (hace falta la conexión directa; la que tiene `-pooler` en el nombre no sirve).
3. Elige el usuario dueño de la base y copia la dirección (empieza con `postgresql://`).
4. **No la pegues en el chat ni en ningún archivo.** Solo se pega cuando el script la pide (no se ve al pegarla) o en la variable de la capa 4.

## Capa 3 · Archivo completo y su verificación
Hace falta Docker Desktop encendido. En PowerShell, en la carpeta del proyecto:

```powershell
cd C:\Users\Manau\Projects\Contable-System\.claude\worktrees\retomar-sistema-proyecto-fb672c
.\herramientas\respaldo\respaldo-completo.ps1
```
Pide la dirección directa de Neon. Deja una carpeta `respaldo-AAAAMMDD-HHMM` dentro de `C:\Users\<tu usuario>\Respaldos-Empire` (o la que elijas con `-Carpeta`) con
`base.dump` (todo), su huella y la cuenta de filas de cada tabla. Después, **obligatorio**:

```powershell
.\herramientas\respaldo\verificar-respaldo.ps1 -Respaldo "C:\...\Respaldos-Empire\respaldo-AAAAMMDD-HHMM"
```
Restaura el archivo en una base temporal (no toca producción), cuenta otra vez y compara. Debe terminar con **«TODO COINCIDE»**.
Si dice «HAY DIFERENCIAS», no se sigue: se saca otro respaldo (alguien pudo guardar algo mientras se sacaba).

## Capa 4 · Respaldo legible
```powershell
$env:DATABASE_URL = "postgresql://...(la dirección directa)"
node herramientas/respaldo/exportar-legible.mjs "D:\Respaldos-Empire"
Remove-Item Env:\DATABASE_URL
```
Deja `datos.xlsx` (empresas, socios, contactos, empleados, usuarios, accesos, facturas y lista de documentos) y la carpeta `documentos\<Empresa>\...`
con todos los archivos subidos, cada uno con su huella SHA-256 en la hoja «Documentos». Solo lee la base; no cambia nada.

## Dónde guardar los respaldos
- En un disco externo o una nube privada, **fuera de GitHub**. Traen cédulas, sueldos y documentos de clientes.
- Mejor en dos lugares distintos. No los compartas por WhatsApp ni correo sin protegerlos.
- `base.dump` incluye todo (también contraseñas cifradas y el certificado de firma electrónica cifrado). El respaldo legible no.

## Si algún día hace falta restaurar
El archivo `base.dump` se restaura con `pg_restore --no-owner -d <base nueva> base.dump` (se puede hacer dentro de Docker, igual que en
`verificar-respaldo.ps1`). Claude puede hacerlo con quien tenga el acceso de Neon.

## Después del respaldo
Con las cuatro capas hechas y verificadas, empieza la reconstrucción en una rama aparte (`reconstruccion`): producción no cambia hasta que Patricia
apruebe, y la base de datos nunca se borra: los datos pasan al nuevo diseño con migraciones que se prueban primero con una copia.
