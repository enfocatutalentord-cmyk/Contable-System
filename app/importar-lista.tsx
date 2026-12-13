"use client";

import { startTransition, useActionState, useState } from "react";
import type { EstadoImportar } from "./importar-acciones";

type Accion = (estado: EstadoImportar, fd: FormData) => Promise<EstadoImportar>;

// Subir la plantilla llena: primero se revisa fila por fila y solo entonces aparece el botón de guardar.
export function ImportarLista({ revisar, guardar, columnas }: { revisar: Accion; guardar: Accion; columnas: { clave: string; titulo: string }[] }) {
  const [revision, pedirRevision, revisando] = useActionState(revisar, {});
  const [resultado, pedirGuardar, guardando] = useActionState(guardar, {});
  const [guardada, setGuardada] = useState<string>();
  const enviar = (accion: (fd: FormData) => void) => (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => accion(fd));
  };
  const filas = revision.filas ?? [];
  const conError = filas.filter((f) => f.errores.length).length;
  const porGuardar = filas.filter((f) => f.accion !== "omitir").length;
  const hecho = resultado.ok && guardada === revision.datos;
  return (
    <>
      <form onSubmit={enviar(pedirRevision)} className="fila">
        <label style={{ flex: "1 1 260px" }}>Archivo lleno (Excel o CSV)<input type="file" name="archivo" accept=".xlsx,.csv" required /></label>
        <div><button className="primario" disabled={revisando}>{revisando ? "Revisando…" : "Revisar el archivo"}</button></div>
      </form>
      {revision.error && <p className="error" role="alert">{revision.error}</p>}
      {filas.length > 0 && (
        <>
          <p className={conError ? "ui-nota aviso" : "ui-nota ok"} role="status">
            {conError
              ? `${conError} ${conError === 1 ? "fila tiene" : "filas tienen"} errores. Corrígelas en el archivo y vuelve a revisarlo: no se guarda nada hasta que no quede ninguno.`
              : `${filas.length} ${filas.length === 1 ? "fila revisada" : "filas revisadas"}, sin errores. Todavía no se ha guardado nada.`}
          </p>
          <div className="ui-tabla" style={{ maxHeight: 420 }}>
            <table>
              <thead><tr><th className="num">Fila</th><th>Qué pasa</th>{columnas.map((c) => <th key={c.clave}>{c.titulo}</th>)}</tr></thead>
              <tbody>
                {[...filas].sort((a, b) => b.errores.length - a.errores.length || a.fila - b.fila).map((f) => (
                  <tr key={f.fila}>
                    <td className="num">{f.fila}</td>
                    <td style={{ minWidth: 220 }}>
                      {f.errores.length ? <span style={{ color: "var(--peligro)" }}>{f.errores.join(" ")}</span> : f.aviso ?? "Se agrega"}
                    </td>
                    {columnas.map((c) => <td key={c.clave}>{f.datos[c.clave]}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!conError && porGuardar > 0 && !hecho && (
            <form onSubmit={(e) => { setGuardada(revision.datos); enviar(pedirGuardar)(e); }} style={{ marginTop: 12 }}>
              <input type="hidden" name="datos" value={revision.datos} />
              <button className="primario" disabled={guardando}>{guardando ? "Guardando…" : `Guardar (${porGuardar})`}</button>
            </form>
          )}
        </>
      )}
      {resultado.error && <p className="error" role="alert">{resultado.error}</p>}
      {hecho && <p className="exito" role="status">{resultado.ok}</p>}
    </>
  );
}
