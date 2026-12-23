"use client";

import { useActionState, useState } from "react";
import type { Estado } from "@/app/acciones-cuenta";
import { alEnviar } from "@/app/enviar";
import { Cifra, Cifras } from "@/app/ui/componentes";
import { calcularNavidad, leerNavidad } from "@/lib/navidad";
import { deCentavos, verMonto } from "@/lib/montos";
import { guardarNavidad } from "../../navidad-acciones";

export type EmpleadoNavidad = { nombre: string; cedula: string; ingreso: string; salida: string; sueldo: string; devengado?: string; historial?: string };
type Fila = Omit<EmpleadoNavidad, "devengado"> & { incluir: boolean; devengado: string };
const vacia = (): Fila => ({ incluir: true, nombre: "", cedula: "", ingreso: "", salida: "", sueldo: "", devengado: "" });

const CAMPOS: { k: Exclude<keyof Fila, "incluir" | "historial">; titulo: string; ancho: number; tipo?: string; num?: boolean }[] = [
  { k: "nombre", titulo: "Empleado", ancho: 170 },
  { k: "cedula", titulo: "Cédula", ancho: 130 },
  { k: "ingreso", titulo: "Fecha de ingreso", ancho: 130, tipo: "date" },
  { k: "salida", titulo: "Salió el", ancho: 130, tipo: "date" },
  { k: "sueldo", titulo: "Sueldo mensual", ancho: 120, num: true },
  { k: "devengado", titulo: "Devengado en el año", ancho: 130, num: true },
];

// Una fila por empleado; el resultado se calcula mientras se escribe, con la misma función que usan las descargas.
export function NavidadForm({ firmaId, empresaId, anio, empleados, puedeGuardar }: { firmaId: string; empresaId: string; anio: number; empleados: EmpleadoNavidad[]; puedeGuardar: boolean }) {
  const [guardado, guardar, guardando] = useActionState<Estado, FormData>(guardarNavidad.bind(null, firmaId, empresaId), {});
  const [filas, setFilas] = useState<Fila[]>(empleados.length ? empleados.map((e) => ({ ...vacia(), ...e, devengado: e.devengado ?? "" })) : [vacia()]);
  const [minimo, setMinimo] = useState("");
  const cambiar = (i: number, k: keyof Fila, v: string | boolean) => setFilas(filas.map((f, j) => (j === i ? { ...f, [k]: v } : f)));

  const fd = new FormData();
  fd.set("anio", String(anio)); fd.set("minimo", minimo); fd.set("n", String(filas.length));
  filas.forEach((f, i) => { if (f.incluir) fd.set(`p${i}_incluir`, "on"); CAMPOS.forEach((c) => fd.set(`p${i}_${c.k}`, f[c.k])); });
  const entrada = leerNavidad(fd);
  const r = typeof entrada === "string" ? null : calcularNavidad(entrada);
  const pesos = (c: bigint) => verMonto(deCentavos(c));

  const enviar = (e: React.FormEvent<HTMLFormElement>) => {
    // Los botones de descarga mandan el formulario tal cual a su dirección; solo «Guardar» pasa por la acción.
    const boton = (e.nativeEvent as SubmitEvent).submitter as HTMLElement | null;
    if (boton?.dataset.guardar) alEnviar(guardar)(e);
    else if (!boton?.dataset.descarga) e.preventDefault();
  };

  return (
    <form onSubmit={enviar} method="post" encType="multipart/form-data" className="ui-panel" style={{ display: "grid", gap: 12, marginBottom: 14, padding: 16 }}>
      <input type="hidden" name="empresa" value={empresaId} />
      <input type="hidden" name="anio" value={anio} />
      <input type="hidden" name="n" value={filas.length} />
      <div className="fila">
        <label>Salario mínimo de la empresa (opcional, para el tope)<input name="minimo" inputMode="decimal" value={minimo} onChange={(e) => setMinimo(e.target.value)} placeholder="RD$" style={{ textAlign: "right", width: 160 }} /></label>
      </div>
      <div className="ui-tabla">
        <table>
          <thead>
            <tr>
              <th>Incluir</th>
              {CAMPOS.map((c) => <th key={c.k} className={c.num ? "num" : undefined} style={{ minWidth: c.ancho }}>{c.titulo}</th>)}
            </tr>
          </thead>
          <tbody>
            {filas.map((f, i) => (
              <tr key={i}>
                <td><input type="checkbox" name={`p${i}_incluir`} checked={f.incluir} onChange={(e) => cambiar(i, "incluir", e.target.checked)} aria-label={`Incluir a ${f.nombre || `empleado ${i + 1}`}`} style={{ minHeight: 0 }} /></td>
                {CAMPOS.map((c) => (
                  <td key={c.k}><input type={c.tipo ?? "text"} name={`p${i}_${c.k}`} value={f[c.k]} onChange={(e) => cambiar(i, c.k, e.target.value)} inputMode={c.num ? "decimal" : undefined}
                    style={c.num ? { textAlign: "right" } : undefined} aria-label={`Empleado ${i + 1}, ${c.titulo}`} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div><button type="button" className="ui-boton" onClick={() => setFilas([...filas, vacia()])}>+ Agregar empleado</button></div>
      <p className="sub" style={{ margin: 0 }}>«Devengado en el año» es opcional: si se deja vacío, se estima con el sueldo mensual. Los sueldos se escriben aquí sin cambiar la ficha.</p>

      {typeof entrada === "string" && <p className="ui-nota" role="status" style={{ margin: 0 }}>{entrada}</p>}
      {r && (
        <>
          <Cifras>
            <Cifra etiqueta="Total a pagar" valor={`RD$ ${pesos(r.total)}`} tono="ok" />
            <Cifra etiqueta="Empleados" valor={r.filas.length} />
            <Cifra etiqueta="Fecha límite de pago" valor={`20/12/${anio}`} />
          </Cifras>
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Empleado</th><th>Tiempo en {anio}</th><th className="num">Devengado</th><th className="num">Salario de Navidad</th></tr></thead>
              <tbody>
                {r.filas.map((x, i) => (
                  <tr key={i}>
                    <td>{x.nombre}</td><td>{x.tiempo || "0 días"}</td>
                    <td className="num">{pesos(x.base)}{x.estimado && <div className="sub" style={{ margin: 0 }}>estimado</div>}</td>
                    <td className="num"><strong>{pesos(x.monto)}</strong>{x.topado && <div className="sub" style={{ margin: 0 }}>con el tope</div>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {filas.some((f) => f.incluir && f.historial) && (
            <div>
              <p className="sub" style={{ margin: 0 }}>Según el historial de sueldo (si cambias el ingreso o la salida, revisa lo devengado):</p>
              <ul className="sub" style={{ margin: 0, paddingLeft: 18 }}>
                {filas.filter((f) => f.incluir && f.historial).map((f, i) => <li key={i}>{f.nombre}: {f.historial}</li>)}
              </ul>
            </div>
          )}
          {r.advertencias.map((a) => <p key={a} className="ui-nota aviso" role="status" style={{ margin: 0 }}>{a}</p>)}
          <div className="fila" style={{ alignItems: "center" }}>
            <button type="submit" className="ui-boton primario" data-descarga="1" formAction={`/firma/${firmaId}/navidad/hoja`} formTarget="_blank" name="formato" value="pdf">Hoja en PDF</button>
            <button type="submit" className="ui-boton" data-descarga="1" formAction={`/firma/${firmaId}/navidad/hoja`} formTarget="_blank" name="formato" value="xlsx">Hoja en Excel</button>
            {puedeGuardar && <button type="submit" className="ui-boton" data-guardar="1" disabled={guardando}>{guardando ? "Guardando…" : "Guardar la hoja en el expediente"}</button>}
          </div>
        </>
      )}
      {guardado.ok && <p className="ui-nota ok" role="status" style={{ margin: 0 }}>{guardado.ok}</p>}
      {guardado.error && <p className="ui-nota error" role="alert" style={{ margin: 0 }}>{guardado.error}</p>}
    </form>
  );
}
