"use client";

import { useActionState, useState } from "react";
import type { Estado } from "@/app/acciones-cuenta";
import { alEnviar } from "@/app/enviar";
import { verMonto } from "@/lib/montos";
import { calcular, COMO, type Como, type Linea } from "@/lib/talleres-calculo";

// La hoja «Costos del curso»: se escribe y el sistema multiplica y suma al momento; «Guardar» la deja puesta.
type Fila = Linea & { clave: number };

export function Hoja({ accion, curso, lineas, sesiones, cupo, cobro, precio, margen }: {
  accion: (estado: Estado, fd: FormData) => Promise<Estado>;
  curso: string; lineas: Linea[]; sesiones: number; cupo: number; cobro: "persona" | "grupo"; precio: string; margen: string;
}) {
  const [estado, enviar, enviando] = useActionState(accion, {});
  const [filas, setFilas] = useState<Fila[]>(() => lineas.map((l, i) => ({ ...l, clave: i })));
  const [siguiente, setSiguiente] = useState(lineas.length);
  const [c, setC] = useState({ cupo: String(cupo), precio, margen });
  // Lo que cambia en la base (al guardar, copiar o partir del formato) vuelve a armar la hoja sin perder el aviso.
  const version = JSON.stringify([lineas, precio, margen, cupo]);
  const [visto, setVisto] = useState(version);
  if (version !== visto) {
    setVisto(version);
    setFilas(lineas.map((l, i) => ({ ...l, clave: i })));
    setSiguiente(lineas.length);
    setC({ cupo: String(cupo), precio, margen });
  }
  const cambiar = (clave: number, campo: "concepto" | "como" | "monto", v: string) => setFilas((f) => f.map((x) => (x.clave === clave ? { ...x, [campo]: v } : x)));
  const r = calcular({ lineas: filas, sesiones, cupo: Number(c.cupo) || 0, cobro, precio: c.precio, margen: c.margen });
  const rd = (v: bigint | null) => (v === null ? "—" : `RD$ ${verMonto(v)}`);
  return (
    <form onSubmit={alEnviar(enviar)} className="hoja-costos">
      <section className="ui-panel"><div className="cuerpo">
        <div className="hoja-arriba">
          <span><small>Curso</small><strong>{curso}</strong></span>
          <label>Capacidad prevista (cupo)<input name="cupo" type="number" min={0} max={10000} value={c.cupo} onChange={(e) => setC({ ...c, cupo: e.target.value })} /></label>
          <span><small>Sesiones</small><strong>{sesiones}</strong></span>
        </div>
      </div></section>

      <section className="ui-panel">
        <header><h2>Costos del curso</h2></header>
        <div className="cuerpo">
          {filas.length === 0 && <p className="sub">Agrega los costos o parte del formato del Excel.</p>}
          {filas.map((l, i) => (
            <div key={l.clave} className="hoja-linea">
              <label>Costo<input name="concepto" value={l.concepto} maxLength={120} onChange={(e) => cambiar(l.clave, "concepto", e.target.value)} /></label>
              <label>Cómo se cobra
                <select name="como" value={l.como} onChange={(e) => cambiar(l.clave, "como", e.target.value as Como)}>
                  {Object.entries(COMO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label>{l.como === "porcentaje" ? "Porcentaje" : "Monto"}<input name="monto" inputMode="decimal" value={l.monto} onChange={(e) => cambiar(l.clave, "monto", e.target.value)} /></label>
              <span className="hoja-total"><small>Total</small>{verMonto(r.porLinea[i])}</span>
              <input type="hidden" name="persona" value={l.personaId ?? ""} />
              <button type="button" className="ui-boton chico" aria-label={`Quitar ${l.concepto || "la línea"}`} onClick={() => setFilas((f) => f.filter((x) => x.clave !== l.clave))}>Quitar</button>
            </div>
          ))}
          <button type="button" className="ui-boton" onClick={() => { setFilas((f) => [...f, { clave: siguiente, concepto: "", como: "una_vez", monto: "0.00" }]); setSiguiente(siguiente + 1); }}>Agregar costo</button>
          <dl className="hoja-resumen">
            <div><dt>Total costos del curso</dt><dd>{rd(r.costo)}</dd></div>
            <div><dt>Costo por estudiante a cupo lleno</dt><dd>{rd(r.porEstudiante)}</dd></div>
          </dl>
        </div>
      </section>

      <section className="ui-panel">
        <header><h2>Precio y ganancia</h2></header>
        <div className="cuerpo">
          <div className="hoja-arriba">
            <label>Margen de ganancia que quieres (%)<input name="margen" inputMode="decimal" value={c.margen} onChange={(e) => setC({ ...c, margen: e.target.value })} /></label>
            <span><small>Precio de venta sugerido</small><strong>{rd(r.sugerido)}</strong>
              {r.sugerido !== null && <button type="button" className="ui-boton chico" onClick={() => setC({ ...c, precio: verMonto(r.sugerido).replace(/,/g, "") })}>Usar este precio</button>}</span>
            <label>{cobro === "grupo" ? "Precio a utilizar (por grupo)" : "Precio a utilizar (por persona)"}<input name="precio" inputMode="decimal" value={c.precio} onChange={(e) => setC({ ...c, precio: e.target.value })} /></label>
          </div>
          <dl className="hoja-resumen">
            <div><dt>Ingreso proyectado a cupo lleno</dt><dd>{rd(r.ingreso)}</dd></div>
            <div><dt>Costo total</dt><dd>{rd(r.costo)}</dd></div>
            <div><dt>Utilidad proyectada</dt><dd className={r.utilidad < 0n ? "negativo" : undefined}>{rd(r.utilidad)}</dd></div>
            <div><dt>Margen real</dt><dd>{r.margenReal === null ? "—" : `${r.margenReal.toFixed(2)} %`}</dd></div>
            <div><dt>Punto de equilibrio</dt><dd>{r.equilibrio === null ? "—" : `${r.equilibrio} ${r.equilibrio === 1 ? "estudiante" : "estudiantes"}`}</dd></div>
          </dl>
        </div>
      </section>

      {estado.error && <p className="error" role="alert">{estado.error}</p>}
      {estado.ok && <p className="exito" role="status">{estado.ok}</p>}
      <div><button className="primario" disabled={enviando}>{enviando ? "Guardando…" : "Guardar presupuesto"}</button></div>
    </form>
  );
}
