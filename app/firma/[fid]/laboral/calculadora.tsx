"use client";

import { useActionState, useState } from "react";
import { alEnviar } from "@/app/enviar";
import { Cifra, Cifras, Panel } from "@/app/ui/componentes";
import { DECISIONES, FUENTE, REGLAS, TERMINACIONES, type Terminacion } from "@/lib/prestaciones";
import type { Estado } from "@/app/acciones-cuenta";
import { buscarPorCedula } from "@/lib/empleados";
import { aFilas, inicioDelAnio, inicioUltimoAnio, leerTramos, resumenDe, subtotal, tramosDe, type Cambio, type FilaDesglose } from "@/lib/desglose-sueldo";
import { deCentavos, verMonto } from "@/lib/montos";
import { fechaValidaISO } from "@/lib/prestaciones";
import { calcularPrestaciones, guardarPrestacionesEnExpediente, type EstadoPrestaciones } from "../../prestaciones-acciones";

export type EmpleadoFicha = { nombre: string; cedula: string | null; ingreso: string; sueldo: string; cambios: Cambio[] };
type Tabla = "ultimo" | "anio";
const CAMPO: Record<Tabla, "promedio" | "devengado"> = { ultimo: "promedio", anio: "devengado" };

const hoy = () => new Date().toISOString().slice(0, 10);

// La calculadora: datos del empleado (de la ficha o a mano), cómo terminó el contrato y lo que cambia el cálculo. Muestra cada concepto con su artículo.
export function Calculadora({ firmaId, empresaId, empleados, puedeGuardar }: { firmaId: string; empresaId: string; empleados: EmpleadoFicha[]; puedeGuardar: boolean }) {
  const [estado, enviar, enviando] = useActionState<EstadoPrestaciones, FormData>(calcularPrestaciones.bind(null, firmaId, empresaId), {});
  const [guardado, guardar, guardando] = useActionState<Estado, FormData>(guardarPrestacionesEnExpediente.bind(null, firmaId, empresaId), {});
  const [v, setV] = useState({ nombre: "", ingreso: "", termino: hoy(), sueldo: "", promedio: "", terminacion: "desahucio" as Terminacion, preaviso_dado: "", vacaciones_pendientes: "", devengado: "", minimo: "", base_cesantia: "promedio", base_vacaciones: "ultimo" });
  const [tablas, setTablas] = useState<Record<Tabla, FilaDesglose[]>>({ ultimo: [], anio: [] });
  const [cambios, setCambios] = useState<Cambio[]>([]);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const nuevo = { ...v, [k]: e.target.value };
    if ((k === "ingreso" || k === "termino") && cambios.length) llenar(nuevo, cambios);
    else setV(nuevo);
  };
  // La tabla se llena sola con el historial; solo pasa a los campos si hubo más de un sueldo en el período (si no, vale lo de siempre).
  const llenar = (datos: typeof v, historial: Cambio[]) => {
    if (!historial.length) { setTablas({ ultimo: [], anio: [] }); setV(datos); return; } // sin historial no se toca lo escrito a mano
    const nuevo = { ...datos, promedio: "", devengado: "" };
    let filas: Record<Tabla, FilaDesglose[]> = { ultimo: [], anio: [] };
    if (fechaValidaISO(datos.ingreso) && fechaValidaISO(datos.termino) && datos.termino >= datos.ingreso) {
      const ult = tramosDe(historial, inicioUltimoAnio(datos.ingreso, datos.termino), datos.termino);
      const anio = tramosDe(historial, inicioDelAnio(datos.ingreso, datos.termino), datos.termino);
      if (ult.length > 1) nuevo.promedio = deCentavos(resumenDe(ult).promedio);
      if (anio.length > 1) nuevo.devengado = deCentavos(resumenDe(anio).total);
      filas = { ultimo: aFilas(ult), anio: aFilas(anio) };
    }
    setTablas(filas);
    setV(nuevo);
  };
  const cambiarTabla = (t: Tabla, filas: FilaDesglose[]) => {
    setTablas({ ...tablas, [t]: filas });
    const tramos = leerTramos(filas);
    if (!tramos) return;
    const r = resumenDe(tramos);
    setV({ ...v, [CAMPO[t]]: r.unidades ? deCentavos(t === "ultimo" ? r.promedio : r.total) : "" });
  };
  const filasDesglose = (["ultimo", "anio"] as Tabla[]).flatMap((t) => [
    [`${t}_n`, String(tablas[t].length)],
    ...tablas[t].flatMap((f, i) => Object.entries(f).map(([k, val]) => [`${t}_${i}_${k}`, val])),
  ] as [string, string][]);
  const campos = [...Object.entries(v), ...filasDesglose];
  const r = estado.resultado;

  const [cedula, setCedula] = useState("");
  const [aviso, setAviso] = useState<string | null>(null);
  const [elegido, setElegido] = useState("");
  const usar = (e: EmpleadoFicha) => {
    setCambios(e.cambios);
    llenar({ ...v, nombre: e.nombre, ingreso: e.ingreso, sueldo: e.sueldo }, e.cambios);
  };
  const elegir = (i: string) => {
    setElegido(i); setCedula(""); setAviso(null);
    const e = empleados[Number(i)];
    if (i !== "" && e) usar(e);
    else { setCambios([]); setTablas({ ultimo: [], anio: [] }); }
  };
  // Con la cédula basta: salen su nombre, su fecha de ingreso y su sueldo de la ficha.
  const porCedula = (texto: string) => {
    setCedula(texto);
    const r = buscarPorCedula(empleados, texto);
    setAviso(r.empleado ? `Es ${r.empleado.nombre}: sus datos vienen de la ficha.` : r.aviso);
    if (r.empleado) { setElegido(String(empleados.indexOf(r.empleado))); usar(r.empleado); }
  };

  return (
    <>
      <form onSubmit={alEnviar(enviar)} className="ui-panel" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12, marginBottom: 14, padding: 16 }}>
        {empleados.length > 0 && (
          <div className="fila">
            <label style={{ flex: "1 1 200px" }}>Cédula del empleado
              <input value={cedula} onChange={(e) => porCedula(e.target.value)} inputMode="numeric" placeholder="402-1234567-8" autoComplete="off" />
            </label>
            <label style={{ flex: "2 1 260px" }}>Empleado de la ficha del cliente
              <select value={elegido} onChange={(e) => elegir(e.target.value)}>
                <option value="">Escribir los datos a mano</option>
                {empleados.map((e, i) => <option key={i} value={i}>{e.nombre}</option>)}
              </select>
            </label>
            {aviso && <p className="sub" role="status" style={{ flex: "1 1 100%", margin: 0 }}>{aviso}</p>}
          </div>
        )}
        <div className="fila">
          <label style={{ flex: "2 1 220px" }}>Nombre<input name="nombre" value={v.nombre} onChange={set("nombre")} maxLength={120} /></label>
          <label>Fecha de ingreso<input type="date" name="ingreso" value={v.ingreso} onChange={set("ingreso")} required /></label>
          <label>Último día trabajado<input type="date" name="termino" value={v.termino} onChange={set("termino")} required /></label>
        </div>
        <div className="fila">
          <label>Salario mensual (RD$)<input name="sueldo" inputMode="decimal" value={v.sueldo} onChange={set("sueldo")} required placeholder="50,000.00" style={{ textAlign: "right" }} /></label>
          <label>Promedio mensual del último año (RD$, si varió)<input name="promedio" inputMode="decimal" value={v.promedio} onChange={set("promedio")} placeholder="Opcional" style={{ textAlign: "right" }} /></label>
        </div>
        <details open={tablas.ultimo.length > 1 || tablas.anio.length > 1}>
          <summary><strong>Desglose del sueldo</strong> (se llena con el historial; se puede cambiar)</summary>
          <div style={{ display: "grid", gap: 12, marginTop: 8 }}>
            <Desglose titulo="Último año trabajado: da el promedio" filas={tablas.ultimo} cambiar={(f) => cambiarTabla("ultimo", f)} />
            <Desglose titulo="Este año: da lo devengado para la Navidad" filas={tablas.anio} cambiar={(f) => cambiarTabla("anio", f)} />
          </div>
        </details>
        <div className="fila">
          <label>Preaviso y cesantía se pagan con
            <select name="base_cesantia" value={v.base_cesantia} onChange={set("base_cesantia")}>
              <option value="promedio">El promedio del último año (Art. 85)</option>
              <option value="ultimo">El último sueldo</option>
            </select>
          </label>
          <label>Las vacaciones se pagan con
            <select name="base_vacaciones" value={v.base_vacaciones} onChange={set("base_vacaciones")}>
              <option value="ultimo">El último sueldo</option>
              <option value="promedio">El promedio del último año</option>
            </select>
          </label>
        </div>
        <label>Cómo terminó el contrato
          <select name="terminacion" value={v.terminacion} onChange={set("terminacion")}>
            {Object.entries(TERMINACIONES).map(([k, t]) => <option key={k} value={k}>{t.nombre}</option>)}
          </select>
          <span className="sub" style={{ margin: 0 }}>{TERMINACIONES[v.terminacion].detalle}</span>
        </label>
        <div className="fila">
          <label>Días de preaviso que sí se dieron<input name="preaviso_dado" inputMode="numeric" value={v.preaviso_dado} onChange={set("preaviso_dado")} placeholder="0" style={{ width: 120, textAlign: "right" }} /></label>
          <label>Años completos con vacaciones sin disfrutar<input name="vacaciones_pendientes" inputMode="numeric" value={v.vacaciones_pendientes} onChange={set("vacaciones_pendientes")} placeholder="0" style={{ width: 120, textAlign: "right" }} /></label>
        </div>
        <div className="fila">
          <label>Salarios ordinarios devengados este año (RD$, si los sabes)<input name="devengado" inputMode="decimal" value={v.devengado} onChange={set("devengado")} placeholder="Opcional" style={{ textAlign: "right" }} /></label>
          <label>Salario mínimo (RD$, para el tope de la Navidad)<input name="minimo" inputMode="decimal" value={v.minimo} onChange={set("minimo")} placeholder="Opcional" style={{ textAlign: "right" }} /></label>
        </div>
        {estado.error && <p className="ui-nota error" role="alert" style={{ margin: 0 }}>{estado.error}</p>}
        <div><button className="ui-boton primario" disabled={enviando}>{enviando ? "Calculando…" : "Calcular"}</button></div>
      </form>

      {r && (
        <Panel titulo="Resultado">
          <div className="fila" style={{ alignItems: "center", justifyContent: "flex-end", marginBottom: 10 }}>
            <div className="fila" style={{ gap: 8 }}>
              <form method="post" action={`/firma/${firmaId}/laboral/pdf`} target="_blank">
                <input type="hidden" name="empresa" value={empresaId} />
                {campos.map(([k, val]) => <input key={k} type="hidden" name={k} value={val} />)}
                <button className="ui-boton" type="submit">Hoja en PDF</button>
              </form>
              {puedeGuardar && (
                <form onSubmit={alEnviar(guardar)}>
                  {campos.map(([k, val]) => <input key={k} type="hidden" name={k} value={val} />)}
                  <button className="ui-boton" type="submit" disabled={guardando}>{guardando ? "Guardando…" : "Guardar en el expediente"}</button>
                </form>
              )}
            </div>
          </div>
          {guardado.ok && <p className="ui-nota ok" role="status">{guardado.ok}</p>}
          {guardado.error && <p className="ui-nota error" role="alert">{guardado.error}</p>}
          <Cifras>
            <Cifra etiqueta="Total a pagar" valor={`RD$ ${fmt(r.total)}`} tono="ok" />
            <Cifra etiqueta="Antigüedad" valor={r.antiguedad} />
            <Cifra etiqueta="Salario diario" valor={`RD$ ${fmt(r.salarioDiario)}`} nota={r.salarioDiarioPromedio !== r.salarioDiario ? `Con el promedio: RD$ ${fmt(r.salarioDiarioPromedio)}` : undefined} />
          </Cifras>
          <div className="ui-tabla">
            <table>
              <thead><tr><th style={{ minWidth: 130 }}>Concepto</th><th className="num">Días</th><th className="num" style={{ minWidth: 100 }}>RD$</th><th style={{ minWidth: 240 }}>Cómo se calcula</th></tr></thead>
              <tbody>
                {r.conceptos.map((c) => (
                  <tr key={c.clave}>
                    <td><strong>{c.nombre}</strong><div className="sub" style={{ margin: 0 }}>{c.articulos}</div></td>
                    <td className="num">{c.dias ?? ""}</td>
                    <td className="num">{fmt(c.monto)}</td>
                    <td>{c.formula}{c.nota && <div className="sub" style={{ margin: 0 }}>{c.nota}</div>}</td>
                  </tr>
                ))}
                <tr><td colSpan={2}><strong>Total</strong></td><td className="num"><strong>{fmt(r.total)}</strong></td><td /></tr>
              </tbody>
            </table>
          </div>
          <p className="sub">
            Plazo de pago (Art. 86): hasta el {fechaLarga(r.fechaLimite)}. Cada día de retraso suma un día de salario (RD${fmt(r.recargoDiario)}).
          </p>
          {r.advertencias.map((a, i) => <p key={i} className="ui-nota aviso" role="status">{a}</p>)}
        </Panel>
      )}

      <details className="ui-panel">
        <summary><strong>Reglas que usa esta calculadora</strong></summary>
        <div className="cuerpo">
        <ul style={{ marginTop: 0 }}>
          {REGLAS.map((x) => <li key={x.articulo + x.titulo}><strong>{x.articulo} · {x.titulo}:</strong> {x.texto}</li>)}
        </ul>
        <h3 style={{ marginBottom: 4 }}>Cómo se resolvieron los puntos dudosos</h3>
        <ul>{DECISIONES.map((x) => <li key={x}>{x}</li>)}</ul>
        <p className="sub">Fuente: {FUENTE}.</p>
        </div>
      </details>
    </>
  );
}

function Desglose({ titulo, filas, cambiar }: { titulo: string; filas: FilaDesglose[]; cambiar: (f: FilaDesglose[]) => void }) {
  const tramos = leerTramos(filas);
  const r = tramos ? resumenDe(tramos) : null;
  const una = (i: number, k: keyof FilaDesglose, val: string) => cambiar(filas.map((f, j) => (j === i ? { ...f, [k]: val } : f)));
  return (
    <div>
      <p style={{ margin: "0 0 4px" }}>{titulo}</p>
      {filas.length > 0 && (
        <div className="ui-tabla">
          <table>
            <thead><tr><th>Meses</th><th>Días</th><th className="num">Sueldo por mes</th><th className="num">Subtotal</th><th><span className="solo-lector">Quitar</span></th></tr></thead>
            <tbody>
              {filas.map((f, i) => {
                const t = leerTramos([f])?.[0];
                return (
                  <tr key={i}>
                    <td><input aria-label={`Fila ${i + 1}, meses`} inputMode="numeric" value={f.meses} onChange={(e) => una(i, "meses", e.target.value)} style={{ width: 70 }} /></td>
                    <td><input aria-label={`Fila ${i + 1}, días`} inputMode="numeric" value={f.dias} onChange={(e) => una(i, "dias", e.target.value)} style={{ width: 70 }} /></td>
                    <td className="num"><input aria-label={`Fila ${i + 1}, sueldo`} inputMode="decimal" value={f.sueldo} onChange={(e) => una(i, "sueldo", e.target.value)} style={{ width: 130, textAlign: "right" }} /></td>
                    <td className="num">{t ? verMonto(deCentavos(subtotal(t))) : "—"}</td>
                    <td><button type="button" className="ui-boton" onClick={() => cambiar(filas.filter((_, j) => j !== i))}>Quitar</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {!r && <p className="ui-nota error" role="alert">Revisa las filas: meses y días en números enteros y un sueldo válido.</p>}
      {r && r.unidades > 0 && <p className="sub" style={{ margin: "4px 0" }}>Total devengado: <strong>RD${verMonto(deCentavos(r.total))}</strong> · Promedio mensual: RD${verMonto(deCentavos(r.promedio))} · Salario diario: RD${verMonto(deCentavos((2n * r.promedio * 100n + 2383n) / 4766n))}</p>}
      <button type="button" className="ui-boton" onClick={() => cambiar([...filas, { meses: "", dias: "", sueldo: "" }])}>+ Agregar fila</button>
    </div>
  );
}

const fmt = (m: string) => Number(m).toLocaleString("es-DO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fechaLarga = (f: string) => { const [a, m, d] = f.split("-"); return `${d}/${m}/${a}`; };
