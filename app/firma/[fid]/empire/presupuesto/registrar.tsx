"use client";

import { useEffect, useRef, useState } from "react";
import type { Estado } from "@/app/acciones-cuenta";
import { Formulario } from "@/app/formulario";
import { SubirPresupuesto } from "@/app/subir-presupuesto";
import { NuevoGasto } from "./nuevo-gasto";
import { VerAsiento } from "./ver-asiento";

// «+ Registrar» (rediseño de la firma, entrega 12): un solo botón para anotar cualquier movimiento de la firma. Primero se elige qué es y
// se llena solo lo de eso; la categoría pone la cuenta y el banco viene puesto.

type Accion = (e: Estado, fd: FormData) => Promise<Estado>;
type Opcion = { id: string; codigo: string; nombre: string };
export type DatosRegistrar = {
  categorias: { nombre: string; cuentaId: string | null; fiscal: boolean }[];
  gastos: Opcion[]; efectivo: Opcion[]; socias: Opcion[];
  suplidores: { id: string; nombre: string }[];
  deudas: { id: string; acreedor: string; cuota: string; saldo: string }[];
  ingresos: { id: string; nombre: string }[];
  metas: { id: string; nombre: string }[];
  personales: string[];
  tiposGasto: [string, string][]; frecuencias: [string, string][];
  hoy: string; banco: string; cuentaAhorro: string; subir: boolean; hayNcf: boolean;
};
export type Acciones = {
  gasto: Accion; factura: Accion; porPagar: Accion; deuda: Accion; personal: Accion; ahorro: Accion; traspaso: Accion; ingreso: Accion;
};
export type Prellenado = { que?: string; monto?: string; fecha?: string; banco?: string; pendiente?: string; nombre?: string; categoria?: string };

const OPCIONES: [string, string, string][] = [
  ["gasto", "Gasto o compra", "Ya se pagó o falta pagarlo, con o sin factura con NCF"],
  ["porpagar", "Pago por hacer", "Algo que vence después; si se repite, entra al plan de pagos"],
  ["impuestos", "Pago de impuestos o TSS", "Baja la deuda con la DGII o la TSS"],
  ["deuda", "Pago de deuda o préstamo", "La cuota de un préstamo o acuerdo"],
  ["socia", "Gasto personal de la socia", "Va a su cuenta corriente, no al presupuesto"],
  ["mover", "Ahorro o traspaso", "Pasa dinero entre cuentas; no es gasto"],
  ["ingreso", "Ingreso extra", "Dinero que entra sin factura del sistema"],
];

export function Registrar({ datos: d, acciones, inicial }: { datos: DatosRegistrar; acciones: Acciones; inicial?: Prellenado }) {
  const conocida = OPCIONES.some(([k]) => k === inicial?.que);
  const [abierto, setAbierto] = useState(conocida);
  const [que, setQue] = useState(conocida ? inicial!.que! : "");
  const dialogo = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialogo.current;
    if (!el) return;
    if (abierto && !el.open) el.showModal();
    if (!abierto && el.open) el.close();
  }, [abierto]);
  const titulo = OPCIONES.find(([k]) => k === que)?.[1];
  return (
    <>
      <button type="button" className="ui-boton primario" onClick={() => { setQue(""); setAbierto(true); }}>+ Registrar</button>
      <dialog ref={dialogo} className="ventana-registrar" aria-label="Registrar" onClose={() => setAbierto(false)}>
        <div className="panel-cabeza">
          <strong>{titulo ?? "¿Qué vas a registrar?"}</strong>
          <span className="fila" style={{ gap: 8 }}>
            {que && <button type="button" className="ui-boton chico" onClick={() => setQue("")}>Cambiar</button>}
            <button type="button" className="ui-boton chico" onClick={() => setAbierto(false)}>← Volver</button>
          </span>
        </div>
        <div className="cuerpo">
          {abierto && !que && (
            <ul className="opciones-registrar">
              {OPCIONES.map(([k, t, s]) => (
                <li key={k}><button type="button" onClick={() => setQue(k)}><strong>{t}</strong><span className="sub">{s}</span></button></li>
              ))}
            </ul>
          )}
          {abierto && que && <Cuerpo que={que} d={d} a={acciones} i={inicial?.que === que ? inicial : undefined} />}
        </div>
      </dialog>
    </>
  );
}

const opciones = (l: Opcion[]) => l.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>);

// Categoría y cuenta: al elegir la categoría se pone su cuenta.
function Categoria({ d, inicial }: { d: DatosRegistrar; inicial?: string }) {
  const cuenta = useRef<HTMLSelectElement>(null);
  const de = (n: string) => d.categorias.find((c) => c.nombre === n)?.cuentaId ?? "";
  const puesta = d.categorias.some((c) => c.nombre === inicial) ? inicial! : "";
  return (
    <>
      <label style={{ flex: "1 1 220px" }}>Categoría
        <select name="categoria" required defaultValue={puesta} onChange={(e) => { if (cuenta.current) cuenta.current.value = de(e.target.value); }}>
          <option value="" disabled>Elige…</option>
          {d.categorias.filter((c) => !c.fiscal).map((c) => <option key={c.nombre} value={c.nombre}>{c.nombre}</option>)}
        </select>
      </label>
      <label style={{ flex: "1 1 220px" }}>Cae en la cuenta
        <select ref={cuenta} name="cuenta" required defaultValue={de(puesta)}><option value="" disabled>Elige…</option>{opciones(d.gastos)}</select>
      </label>
    </>
  );
}

function Cuerpo({ que, d, a, i }: { que: string; d: DatosRegistrar; a: Acciones; i?: Prellenado }) {
  const banco = d.efectivo.some((c) => c.id === i?.banco) ? i!.banco! : d.banco;
  const fecha = i?.fecha ?? d.hoy;
  const origen = (etiqueta = "Sale de") => (
    <label style={{ flex: "1 1 220px" }}>{etiqueta}<select name="origen" required defaultValue={banco}>{opciones(d.efectivo)}</select></label>
  );
  const montoFecha = (
    <>
      <label style={{ width: 150 }}>Monto (RD$)<input name="monto" inputMode="decimal" required defaultValue={i?.monto} /></label>
      <label>Fecha<input type="date" name="fecha" required defaultValue={fecha} /></label>
    </>
  );
  const referencia = <label style={{ width: 170 }}>Referencia<input name="referencia" maxLength={80} placeholder="Transferencia, cheque…" /></label>;
  const subir = d.subir && <SubirPresupuesto />;

  // Con factura con NCF (va al 606) o sin ella.
  const [conNcf, setConNcf] = useState(!!i?.pendiente);
  const [pagado, setPagado] = useState(true);

  if (que === "gasto") {
    return (
      <>
        {d.hayNcf && (
          <label className="casilla"><input type="checkbox" checked={conNcf} onChange={(e) => setConNcf(e.target.checked)} /> Tiene factura con NCF (va al 606)</label>
        )}
        {!conNcf ? (
          <NuevoGasto subir={d.subir} accion={a.gasto} categorias={d.categorias.filter((c) => !c.fiscal)} gastos={d.gastos} efectivo={d.efectivo}
            hoy={d.hoy} yaPagado monto={i?.monto} fecha={i?.fecha} origen={i?.banco} />
        ) : (
          <div onReset={() => setPagado(true)}>
            <Formulario accion={a.factura} boton="Registrar la factura" className="fila">
              {i?.pendiente && <input type="hidden" name="pendiente" value={i.pendiente} />}
              <label style={{ flex: "1 1 220px" }}>Suplidor
                <select name="proveedor" defaultValue=""><option value="">Uno nuevo (escríbelo)</option>{d.suplidores.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select>
              </label>
              <label style={{ flex: "1 1 200px" }}>Nombre del suplidor nuevo<input name="nombre" maxLength={120} /></label>
              <label style={{ width: 150 }}>RNC o cédula<input name="rnc" inputMode="numeric" maxLength={13} /></label>
              <label style={{ width: 170 }}>NCF<input name="ncf" required maxLength={13} placeholder="B0100000001" /></label>
              <label>Fecha de la factura<input type="date" name="fecha" required defaultValue={fecha} /></label>
              <label style={{ flex: "1 1 100%" }}>Qué se compró o pagó<input name="concepto" required maxLength={200} defaultValue={i?.nombre} /></label>
              <Categoria d={d} inicial={i?.categoria} />
              <label style={{ width: 150 }}>Total (RD$)<input name="total" inputMode="decimal" required defaultValue={i?.monto} /></label>
              <label style={{ width: 130 }}>ITBIS<input name="itbis" inputMode="decimal" defaultValue="0.00" /></label>
              <label style={{ flex: "1 1 260px" }}>Tipo de gasto del 606
                <select name="tipo_gasto" defaultValue="02">{d.tiposGasto.map(([k, v]) => <option key={k} value={k}>{k} · {v}</option>)}</select>
              </label>
              <label style={{ flex: "1 1 240px" }}>Foto o PDF de la factura<input type="file" data-grande name="archivo" accept="image/jpeg,image/png,application/pdf" /></label>
              <label>¿Ya se pagó?
                <select name="pagado" defaultValue="si" onChange={(e) => setPagado(e.target.value === "si")}><option value="si">Ya se pagó</option><option value="no">Falta pagarla</option></select>
              </label>
              {pagado ? (
                <>
                  {origen()}
                  <label>Forma<select name="forma" defaultValue="02"><option value="02">Transferencia o cheque</option><option value="01">Efectivo</option><option value="03">Tarjeta</option></select></label>
                  <label>Fecha del pago<input type="date" name="fecha_pago" required defaultValue={fecha} /></label>
                  {referencia}
                  {subir}
                </>
              ) : (
                <label>Vence<input type="date" name="vence" defaultValue={fecha} /></label>
              )}
              <p className="sub" style={{ flex: "1 1 100%", margin: 0 }}>El asiento se hace solo. Con varias líneas, en dólares o con retenciones, usa el formulario completo de Compras.</p>
            </Formulario>
          </div>
        )}
      </>
    );
  }
  if (que === "porpagar") {
    return (
      <Formulario accion={a.porPagar} boton="Anotar por pagar" className="fila">
        <label style={{ flex: "1 1 220px" }}>Suplidor (si hay)
          <select name="proveedor" defaultValue=""><option value="">Sin suplidor</option>{d.suplidores.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select>
        </label>
        <Categoria d={d} />
        {montoFecha}
        <label>Se repite
          <select name="repite" defaultValue=""><option value="">No, una sola vez</option>{d.frecuencias.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </label>
        <label>Hasta (si se repite)<input type="date" name="hasta" /></label>
        <label style={{ flex: "1 1 100%" }}>Descripción<input name="descripcion" maxLength={120} placeholder="Ej.: Alquiler de la oficina" /></label>
        <p className="sub" style={{ flex: "1 1 100%", margin: 0 }}>Si ya tienes la factura con NCF, regístrala en «Gasto o compra» marcando «Falta pagarla».</p>
      </Formulario>
    );
  }
  if (que === "impuestos") {
    const fiscales = d.categorias.filter((c) => c.fiscal);
    return fiscales.length ? (
      <NuevoGasto subir={d.subir} accion={a.gasto} categorias={fiscales} gastos={d.gastos} efectivo={d.efectivo} hoy={d.hoy} yaPagado
        monto={i?.monto} fecha={i?.fecha} origen={i?.banco} />
    ) : <p className="ui-nota aviso">Faltan en el catálogo las cuentas de impuestos y TSS.</p>;
  }
  if (que === "deuda") {
    return d.deudas.length ? (
      <Formulario accion={a.deuda} boton="Registrar el pago" className="fila">
        <label style={{ flex: "1 1 100%" }}>Deuda
          <select name="deuda" required defaultValue=""><option value="" disabled>Elige…</option>
            {d.deudas.map((x) => <option key={x.id} value={x.id}>{x.acreedor} · cuota RD$ {x.cuota} · se deben RD$ {x.saldo}</option>)}
          </select>
        </label>
        {montoFecha}
        <label style={{ width: 150 }}>De ese pago, intereses<input name="interes" inputMode="decimal" placeholder="0.00" /></label>
        {origen()}
        {referencia}
        {subir}
        <VerAsiento debe={{ texto: "la cuenta de la deuda (y sus intereses)" }} haber="origen" />
      </Formulario>
    ) : <p className="ui-nota aviso">No hay deudas cargadas. Créalas en Configuración del presupuesto.</p>;
  }
  if (que === "socia") {
    return d.socias.length ? (
      <Formulario accion={a.personal} boton="Anotar el gasto personal" className="fila">
        <label style={{ flex: "1 1 240px" }}>Cuenta de la socia<select name="socia" required defaultValue={d.socias[0]?.id}>{opciones(d.socias)}</select></label>
        <label style={{ flex: "1 1 200px" }}>Categoría
          <input name="categoria" required maxLength={80} list="categorias-personales" />
          <datalist id="categorias-personales">{d.personales.map((p) => <option key={p} value={p} />)}</datalist>
        </label>
        {montoFecha}
        {origen()}
        {referencia}
        <label style={{ flex: "1 1 100%" }}>Descripción<input name="descripcion" maxLength={300} /></label>
        <VerAsiento debe="socia" haber="origen" />
      </Formulario>
    ) : <p className="ui-nota aviso">Falta la cuenta corriente de la socia: registra a la socia en «Socios», en la ficha de Empire.</p>;
  }
  if (que === "mover") return <Mover d={d} a={a} origen={origen} montoFecha={montoFecha} referencia={referencia} />;
  return d.ingresos.length ? (
    <Formulario accion={a.ingreso} boton="Anotar el ingreso" className="fila">
      <label style={{ flex: "1 1 220px" }}>De qué es<select name="partida" required defaultValue=""><option value="" disabled>Elige…</option>{d.ingresos.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>
      {montoFecha}
      <label style={{ flex: "1 1 220px" }}>Entró a<select name="banco" required defaultValue={banco}>{opciones(d.efectivo)}</select></label>
      {referencia}
      <label style={{ flex: "1 1 100%" }}>Descripción<input name="descripcion" maxLength={200} placeholder="Ej.: Taller de noviembre" /></label>
      <p className="sub" style={{ flex: "1 1 100%", margin: 0 }}>Lo cobrado de las facturas ya entra solo; esto es solo para dinero sin factura del sistema.</p>
      <VerAsiento debe="banco" haber={{ texto: "la cuenta de ese ingreso" }} />
    </Formulario>
  ) : <p className="ui-nota aviso">Primero crea el nombre del ingreso en Configuración del presupuesto.</p>;
}

function Mover({ d, a, origen, montoFecha, referencia }: { d: DatosRegistrar; a: Acciones; origen: () => React.ReactNode; montoFecha: React.ReactNode; referencia: React.ReactNode }) {
  const [ahorro, setAhorro] = useState(false);
  if (d.efectivo.length < 2) return <p className="ui-nota aviso">Hacen falta dos cuentas de efectivo. Agrégalas en Bancos.</p>;
  return (
    <>
      <label className="casilla"><input type="checkbox" checked={ahorro} onChange={(e) => setAhorro(e.target.checked)} /> Es ahorro</label>
      <Formulario key={ahorro ? "ahorro" : "traspaso"} accion={ahorro ? a.ahorro : a.traspaso} boton={ahorro ? "Anotar el ahorro" : "Anotar el traspaso"} className="fila">
        {origen()}
        <label style={{ flex: "1 1 220px" }}>Va a
          <select name="destino" required defaultValue={ahorro ? d.cuentaAhorro : ""}><option value="" disabled>Elige…</option>{opciones(d.efectivo)}</select>
        </label>
        {ahorro && d.metas.length > 0 && (
          <label style={{ flex: "1 1 180px" }}>Meta<select name="meta" defaultValue=""><option value="">Sin meta</option>{d.metas.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label>
        )}
        {montoFecha}
        {referencia}
        <p className="sub" style={{ flex: "1 1 100%", margin: 0 }}>El dinero lo pasas tú en el banco; aquí queda con su asiento y no cambia el total.</p>
        <VerAsiento debe="destino" haber="origen" />
      </Formulario>
    </>
  );
}
