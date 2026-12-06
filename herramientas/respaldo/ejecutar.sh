#!/bin/sh
# Corre una herramienta de PostgreSQL (psql o pg_dump) con la dirección de conexión que viene en la variable PGURL.
# Así la dirección no se escribe en el comando y se evitan los problemas de comillas de PowerShell.
herramienta="$1"
shift
exec "$herramienta" "$PGURL" "$@"
