"use client";

import { useEffect, useRef, useState } from "react";
import type { Estado } from "@/app/acciones-cuenta";
import { Formulario } from "@/app/formulario";
import { SubirPresupuesto } from "@/app/subir-presupuesto";

// «Por pagar» (fase 2, entrega 4): la lista con casillas, «Registrar pago» para varios a la vez y «Registrar factura o deuda» en cuotas.

type Accion = (e: Estado, fd: FormData) => Promise<Estado>;
type Opcion = { id: string; codigo: string; nombre: string };
export type Fila = {
  clave: string; tipo: "compra" | "gasto" | "deuda" | "meta"; fecha: string; ver: string; titulo: string; detalle: string; monto: string; texto: string;
  estado: "vencido" | "semana" | "luego"; directo: string | null; enlace: string | null; enlaceTexto: string;
};

const aCent = (v: string) => Math.round(Number(v.replace(/,/g, "")) * 100) || 0;
const deCent = (c: number) => (c / 100).toLocaleString("en-US", { minimumFractionDigits: 2 });

function Ventana({ abierta, cerrar, titulo, children }: { abierta: boolean; cerrar: () => void; titulo: string; children: React.ReactNode }) {
  const dialogo = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialogo.current;
    if (!el) return;
    if (abierta && !el.open) el.showModal();
    if (!abierta && el.open) el.close();
  }, [abierta]);
  return (
    <dialog ref={dialogo} className="ventana-registrar" aria-label={titulo} onClose={cerrar}>
      <div className="panel-cabeza">
        <button type="button" className="ui-boton chico" onClick={cerrar}>← Volver a Por pagar</button>
        <strong>{titulo}</strong>
      </div>
      <div className="cuerpo">{abierta && children}</div>
    </dialog>
  );
}

export function ListaPorPagar({ filas, accion, efectivo, banco, hoy, subir, descartar }: {
  filas: Fila[]; accion: Accion; efectivo: Opcion[]; banco: string; hoy: string; subir: boolean; descartar: Record<string, React.ReactNode>;
}) {
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [abierta, setAbierta] = useState(false);
  const elegidas = filas.filter((f) => marcadas.includes(f.clave));
  const [montos, setMontos] = useState<Record<string, string>>({});
  const montoDe = (f: Fila) => montos[f.clave] ?? f.monto;
  const total = elegidas.reduce((a, f) => a + aCent(montoDe(f)), 0);
  const marcar = (clave: string, si: boolean) => setMarcadas((m) => (si ? [...m, clave] : m.filter((x) => x !== clave)));
  const cuantos = elegidas.length === 1 ? "1 pago" : `${elegidas.length} pagos`;
  return (
    <section className="ui-panel" id="por-pagar">
      <header>
        <h2>Pendientes de pago</h2>
        <div className="ui-acciones">
          <button type="button" className="ui-boton primario" disabled={!elegidas.length} onClick={() => setAbierta(true)}>
            Pagar seleccionados{elegidas.length ? ` (${elegidas.length})` : ""}
          </button>
        </div>
      </header>
      <div className="cuerpo">
      {filas.length === 0 && <p className="sub">No hay nada por pagar.</p>}
      <ul className="lista-pagos">
        {filas.map((f) => (
          <li key={f.clave} className={f.estado}>
            {f.directo === null
              ? <input type="checkbox" checked={marcadas.includes(f.clave)} onChange={(e) => marcar(f.clave, e.target.checked)} aria-label={`Marcar ${f.titulo}, ${f.ver}`} />
              : <span />}
            <div>
              <strong>{f.ver} · {f.titulo}</strong>
              <div className="sub" style={{ margin: 0 }}>
                {f.estado === "vencido" && <span className="chip-vencido">Vencido · </span>}{f.detalle}
                {f.directo && <> · se paga en Pagos porque {f.directo}</>}
                {f.enlace && <> · <a href={f.enlace}>{f.enlaceTexto}</a></>}
              </div>
              {descartar[f.clave]}
            </div>
            <span className="num">{f.texto}</span>
          </li>
        ))}
      </ul>
      </div>
      <Ventana abierta={abierta} cerrar={() => setAbierta(false)} titulo={`Registrar pago · ${cuantos} · RD$${deCent(total)}`}>
        <Formulario accion={accion} boton="Guardar pago" className="fila">
          <div style={{ flex: "1 1 100%" }}>
            <h3 style={{ margin: "0 0 6px" }}>Lo que se va a pagar</h3>
            <ul className="lista-pagos">
              {elegidas.map((f) => (
                <li key={f.clave} className={f.estado}>
                  <input type="hidden" name="clave" value={f.clave} />
                  <span />
                  <div><strong>{f.titulo}</strong><div className="sub" style={{ margin: 0 }}>{f.detalle} · vence {f.ver}</div></div>
                  <span className="fila" style={{ gap: 6, justifyContent: "flex-end" }}>
                    {f.tipo === "deuda" && <input name={`interes:${f.clave}`} inputMode="decimal" placeholder="Intereses" aria-label={`De ese pago, intereses, a ${f.titulo}`} style={{ width: 100 }} />}
                    <input name={`monto:${f.clave}`} inputMode="decimal" aria-label={`Cuánto se paga de ${f.titulo}`} value={montoDe(f)}
                      onChange={(e) => setMontos((m) => ({ ...m, [f.clave]: e.target.value }))} style={{ width: 130, textAlign: "right" }} />
                  </span>
                </li>
              ))}
            </ul>
            <p className="sub" style={{ margin: "6px 0 0" }}>Total RD$ {deCent(total)}. Si es un pago parcial, cambia el monto: lo que falte queda en Por pagar.</p>
          </div>
          <label style={{ flex: "1 1 260px" }}>Cuenta de donde salió el dinero
            <select name="origen" required defaultValue={banco}>{efectivo.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}</select>
          </label>
          <label>Fecha del pago<input type="date" name="fecha" required defaultValue={hoy} /></label>
          <label>Forma de pago<select name="forma" defaultValue="02"><option value="02">Transferencia o cheque</option><option value="01">Efectivo</option><option value="03">Tarjeta</option></select></label>
          <label style={{ width: 190 }}>Referencia<input name="referencia" maxLength={60} /></label>
          <label style={{ flex: "1 1 240px" }}>Comprobante (opcional)<input type="file" data-grande name="comprobante" accept="image/jpeg,image/png,application/pdf" /></label>
          {subir && <SubirPresupuesto />}
          <p className="sub" style={{ flex: "1 1 100%", margin: 0 }}>Al guardar baja del saldo de esa cuenta, queda en su tipo de gasto y sale de Por pagar, con su asiento.</p>
        </Formulario>
      </Ventana>
    </section>
  );
}

type Cuota = { fecha: string; monto: string };

// Las fechas de cada cuota según la frecuencia; quincenal es el 15 y el 30 (o el día elegido y quince después).
function fechaDe(primera: string, n: number, f: string): string {
  const [a, m, d] = primera.split("-").map(Number);
  if (f === "semanal") return new Date(Date.UTC(a, m - 1, d + n * 7)).toISOString().slice(0, 10);
  const dias = (mes: number) => new Date(Date.UTC(a, mes, 0)).getUTCDate();
  if (f === "quincenal") {
    const dia = d >= 28 && d === dias(m) && d < 31 ? 30 : d;
    const baja = dia <= 15 ? dia : dia - 15, k = n + (dia <= 15 ? 0 : 1), mes = m + Math.floor(k / 2);
    return new Date(Date.UTC(a, mes - 1, Math.min(k % 2 ? baja + 15 : baja, dias(mes)))).toISOString().slice(0, 10);
  }
  const salto = n * (f === "trimestral" ? 3 : f === "anual" ? 12 : 1);
  return new Date(Date.UTC(a, m - 1 + salto, Math.min(d, dias(m + salto)))).toISOString().slice(0, 10);
}

function repartir(total: number, n: number, primera: string, f: string): Cuota[] {
  const cada = Math.floor(total / n);
  return Array.from({ length: n }, (_, i) => ({ fecha: fechaDe(primera, i, f), monto: deCent(i === n - 1 ? total - cada * (n - 1) : cada) }));
}

export function NuevaDeuda({ accion, proveedores, categorias, gastos, tiposGasto, frecuencias, disponible, hoy, subir, hayNcf }: {
  accion: Accion; proveedores: { id: string; nombre: string }[]; categorias: { nombre: string; cuentaId: string | null }[]; gastos: Opcion[];
  tiposGasto: [string, string][]; frecuencias: [string, string][]; disponible: number; hoy: string; subir: boolean; hayNcf: boolean;
}) {
  const [abierta, setAbierta] = useState(false);
  const [total, setTotal] = useState("");
  const [enCuotas, setEnCuotas] = useState(false);
  const [frecuencia, setFrecuencia] = useState("mensual");
  const [numero, setNumero] = useState("2");
  const [primera, setPrimera] = useState(hoy);
  const [ncf, setNcf] = useState("");
  const [cuotas, setCuotas] = useState<Cuota[] | null>(null); // null: el plan sale solo; al tocar una, se queda como la dejen
  const [cuenta, setCuenta] = useState("");
  const cent = aCent(total), n = Math.max(1, Math.min(120, Math.trunc(Number(numero)) || 1));
  const plan = cuotas ?? (cent > 0 && primera ? repartir(cent, enCuotas ? n : 1, primera, frecuencia) : []);
  const suma = plan.reduce((a, c) => a + aCent(c.monto), 0);
  const sugeridas = cent > 0 && disponible > 0 && cent > disponible ? Math.min(120, Math.ceil(cent / disponible)) : 0;
  const rehacer = () => setCuotas(null);
  const cambiar = (i: number, c: Partial<Cuota>) => setCuotas(plan.map((x, k) => (k === i ? { ...x, ...c } : x)));
  const abrir = () => { setTotal(""); setEnCuotas(false); setCuotas(null); setNcf(""); setCuenta(""); setNumero("2"); setPrimera(hoy); setAbierta(true); };
  return (
    <>
      <button type="button" className="ui-boton primario" onClick={abrir}>+ Registrar factura o deuda</button>
      <Ventana abierta={abierta} cerrar={() => setAbierta(false)} titulo="Registrar factura o deuda">
        <Formulario accion={accion} boton="Guardar" className="fila">
          <label style={{ flex: "1 1 220px" }}>Proveedor
            <select name="proveedor" defaultValue=""><option value="">Uno nuevo o ninguno (escríbelo)</option>{proveedores.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select>
          </label>
          <label style={{ flex: "1 1 200px" }}>A quién se le debe (si es nuevo)<input name="nombre" maxLength={120} /></label>
          {hayNcf && <label style={{ width: 170 }}>NCF (si tiene)<input name="ncf" maxLength={13} value={ncf} onChange={(e) => setNcf(e.target.value)} placeholder="B0100000001" /></label>}
          <label>Fecha<input type="date" name="fecha" required defaultValue={hoy} /></label>
          <label style={{ flex: "1 1 100%" }}>Qué se compró o se debe<input name="concepto" required maxLength={200} /></label>
          <label style={{ flex: "1 1 220px" }}>Tipo de gasto
            <select name="categoria" required defaultValue="" onChange={(e) => setCuenta(categorias.find((c) => c.nombre === e.target.value)?.cuentaId ?? "")}>
              <option value="" disabled>Elige…</option>{categorias.map((c) => <option key={c.nombre} value={c.nombre}>{c.nombre}</option>)}
            </select>
          </label>
          <label style={{ flex: "1 1 220px" }}>Cae en la cuenta
            <select name="cuenta" required value={cuenta} onChange={(e) => setCuenta(e.target.value)}><option value="" disabled>Elige…</option>{gastos.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}</select>
          </label>
          <label style={{ width: 150 }}>Total (RD$)<input name="total" inputMode="decimal" required value={total} onChange={(e) => { setTotal(e.target.value); rehacer(); }} /></label>
          {ncf.trim() && (
            <>
              <label style={{ width: 160 }}>RNC o cédula (si es nuevo)<input name="rnc" inputMode="numeric" maxLength={13} /></label>
              <label style={{ width: 130 }}>ITBIS<input name="itbis" inputMode="decimal" defaultValue="0.00" /></label>
              <label style={{ flex: "1 1 240px" }}>Tipo de gasto del 606
                <select name="tipo_gasto" defaultValue="02">{tiposGasto.map(([k, v]) => <option key={k} value={k}>{k} · {v}</option>)}</select>
              </label>
              <label style={{ flex: "1 1 240px" }}>Foto o PDF de la factura<input type="file" data-grande name="archivo" accept="image/jpeg,image/png,application/pdf" /></label>
            </>
          )}
          <label>Se paga
            <select value={enCuotas ? "cuotas" : "una"} onChange={(e) => { setEnCuotas(e.target.value === "cuotas"); rehacer(); }}>
              <option value="una">De una sola vez</option><option value="cuotas">En cuotas</option>
            </select>
          </label>
          {enCuotas && (
            <>
              <label>Cada cuánto
                <select value={frecuencia} onChange={(e) => { setFrecuencia(e.target.value); rehacer(); }}>{frecuencias.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              </label>
              <label style={{ width: 110 }}>Cuántas<input inputMode="numeric" value={numero} onChange={(e) => { setNumero(e.target.value); rehacer(); }} /></label>
            </>
          )}
          <label>{enCuotas ? "Primer pago" : "Vence"}<input type="date" value={primera} onChange={(e) => { setPrimera(e.target.value); rehacer(); }} /></label>
          {sugeridas > 1 && (
            <p className="sub" style={{ flex: "1 1 100%", margin: 0 }}>
              Este mes te quedan RD$ {deCent(disponible)} libres: te sugiero {sugeridas} cuotas.{" "}
              <button type="button" className="ui-boton chico" onClick={() => { setEnCuotas(true); setNumero(String(sugeridas)); rehacer(); }}>Usar {sugeridas} cuotas</button>
            </p>
          )}
          {plan.length > 0 && (
            <div style={{ flex: "1 1 100%" }}>
              {enCuotas && <h3 style={{ margin: "4px 0 6px" }}>Las cuotas (puedes cambiar fechas y montos)</h3>}
              {plan.map((c, i) => enCuotas ? (
                <div key={i} className="fila" style={{ gap: 8, alignItems: "center", marginBottom: 6 }}>
                  <span style={{ width: 70 }}>{i + 1} de {plan.length}</span>
                  <input type="date" name="cuota_fecha" required value={c.fecha} onChange={(e) => cambiar(i, { fecha: e.target.value })} aria-label={`Fecha de la cuota ${i + 1}`} />
                  <input name="cuota_monto" inputMode="decimal" required value={c.monto} onChange={(e) => cambiar(i, { monto: e.target.value })} aria-label={`Monto de la cuota ${i + 1}`} style={{ width: 130, textAlign: "right" }} />
                  {plan.length > 1 && <button type="button" className="ui-boton chico" onClick={() => setCuotas(plan.filter((_, k) => k !== i))}>Quitar</button>}
                </div>
              ) : (
                <div key={i}><input type="hidden" name="cuota_fecha" value={c.fecha} /><input type="hidden" name="cuota_monto" value={c.monto} /></div>
              ))}
              {enCuotas && (
                <>
                  <button type="button" className="ui-boton chico" onClick={() => setCuotas([...plan, { fecha: fechaDe(plan[plan.length - 1].fecha, 1, frecuencia), monto: "0.00" }])}>+ Agregar cuota</button>
                  {suma !== cent && <p className="error" role="alert">Las cuotas suman {deCent(suma)} y el total es {deCent(cent)}.</p>}
                </>
              )}
            </div>
          )}
          {subir && <SubirPresupuesto />}
          <p className="sub" style={{ flex: "1 1 100%", margin: 0 }}>
            {ncf.trim() ? "Con NCF queda como factura de compra y va al 606." : "Cada fecha sale en Por pagar y ahí se paga. Los préstamos con intereses se cargan abajo, en «Deudas del negocio»."}
          </p>
        </Formulario>
      </Ventana>
    </>
  );
}
