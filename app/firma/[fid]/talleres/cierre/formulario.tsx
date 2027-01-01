"use client";

import { useState } from "react";
import type { Estado } from "@/app/acciones-cuenta";
import { Formulario } from "@/app/formulario";
import { aCentavos, deCentavos, leerMonto, verMonto } from "@/lib/montos";
import { repartoDeCierre } from "@/lib/talleres-calculo";

export type Opcion = { valor: string; nombre: string };
type Gasto = { clave: number; concepto: string; monto: string; como: string; nombre: string };
type Props = {
  accion: (estado: Estado, fd: FormData) => Promise<Estado>;
  hoy: string; cobrado: string; itbis: string; deben: string; gastos: { concepto: string; monto: string; como: string; persona: string | null }[];
  reglas: { fondo_pct: string; fondo_base: "ganancia" | "cobrado"; reparto_pct: string; retencion_pct: string };
  comoGasto: Record<string, string>; propias: Opcion[]; personales: Opcion[]; socias: Opcion[]; sociaNombre: string; conPresupuesto: boolean;
};

const centavosDe = (texto: string) => { const m = leerMonto(texto); return m === null ? 0n : aCentavos(m); };
const plata = (c: bigint) => `RD$ ${verMonto(deCentavos(c))}`;

export function FormularioCierre(p: Props) {
  const [gastos, setGastos] = useState<Gasto[]>(() => p.gastos.map((g, i) => ({ clave: i, concepto: g.concepto, monto: g.monto, como: g.como, nombre: g.persona ?? "" })));
  const poner = (clave: number, cambio: Partial<Gasto>) => setGastos((l) => l.map((g) => (g.clave === clave ? { ...g, ...cambio } : g)));
  const total = gastos.reduce((a, g) => a + centavosDe(g.monto), 0n);
  const r = repartoDeCierre({
    cobrado: aCentavos(p.cobrado), itbis: aCentavos(p.itbis), gastos: total, fondoPct: p.reglas.fondo_pct, fondoBase: p.reglas.fondo_base,
    repartoPct: p.reglas.reparto_pct, retencionPct: p.reglas.retencion_pct,
  });
  const opciones = (lista: Opcion[]) => lista.map((o) => <option key={o.valor} value={o.valor}>{o.nombre}</option>);
  return (
    <Formulario accion={p.accion} boton="Cerrar edición y crear los movimientos" className="formulario formulario-cliente">
      <h3>Gastos reales del curso</h3>
      <p className="sub">Vienen del presupuesto de la fecha: cambia el monto a lo que de verdad costó. «Ya está pagado» solo cuenta en el cálculo; lo demás queda en Por pagar.</p>
      {gastos.map((g) => (
        <div key={g.clave} className="fila">
          <label>Gasto<input name="concepto" value={g.concepto} onChange={(e) => poner(g.clave, { concepto: e.target.value })} maxLength={120} /></label>
          <label>Monto<input name="monto" inputMode="decimal" value={g.monto} onChange={(e) => poner(g.clave, { monto: e.target.value })} /></label>
          <label>Pago<select name="como" value={g.como} onChange={(e) => poner(g.clave, { como: e.target.value })}>
            {Object.entries(p.comoGasto).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select></label>
          {g.como === "pagado" ? <><input type="hidden" name="nombre" value={g.nombre} /><input type="hidden" name="cedula" value="" /></> : (
            <>
              <label>A quién<input name="nombre" value={g.nombre} onChange={(e) => poner(g.clave, { nombre: e.target.value })} maxLength={120} required={g.como === "factura"} /></label>
              {g.como === "factura" ? <label>Cédula o RNC<input name="cedula" inputMode="numeric" required /></label> : <input type="hidden" name="cedula" value="" />}
            </>
          )}
          <button type="button" className="ui-boton" onClick={() => setGastos((l) => l.filter((x) => x.clave !== g.clave))}>Quitar</button>
        </div>
      ))}
      <button type="button" className="ui-boton" onClick={() => setGastos((l) => [...l, { clave: Math.max(0, ...l.map((x) => x.clave)) + 1, concepto: "", monto: "0.00", como: "pagado", nombre: "" }])}>+ Otro gasto</button>

      <h3>Así queda el reparto</h3>
      <dl className="resumen-cierre">
        <dt>Cobrado</dt><dd>{plata(aCentavos(p.cobrado))}</dd>
        {aCentavos(p.itbis) > 0n && <><dt>ITBIS (es de la DGII)</dt><dd>− {plata(aCentavos(p.itbis))}</dd></>}
        <dt>Gastos</dt><dd>− {plata(total)}</dd>
        <dt>Ganancia</dt><dd><strong>{plata(r.ganancia)}</strong></dd>
        <dt>Fondo de talleres ({Number(p.reglas.fondo_pct)} % {p.reglas.fondo_base === "ganancia" ? "de la ganancia" : "de lo cobrado"})</dt><dd>{plata(r.fondo)}</dd>
        <dt>Mi parte ({Number(p.reglas.reparto_pct)} %)</dt><dd><strong>{plata(r.propia)}</strong></dd>
        <dt>Parte de la socia ({100 - Number(p.reglas.reparto_pct)} %)</dt><dd><strong>{plata(r.socia)}</strong></dd>
        {r.retencion > 0n && <><dt>Retención de ISR ({Number(p.reglas.retencion_pct)} %)</dt><dd>− {plata(r.retencion)}</dd><dt>A la socia se le paga</dt><dd>{plata(r.netoSocia)}</dd></>}
      </dl>

      {r.ganancia <= 0n && <p className="sub">No hubo ganancia: al cerrar no se reparte ni se aparta fondo.</p>}
      <label>Fecha del cierre<input type="date" name="fecha" defaultValue={p.hoy} max={p.hoy} required /></label>
      {r.repartir > 0n || r.fondo > 0n ? (
        <>
          <h3>Mi parte y el fondo</h3>
          <div className="fila">
            <label>Sale de<select name="propia_origen" required defaultValue=""><option value="" disabled>Elige la cuenta</option>{opciones(p.propias)}</select></label>
            {r.propia > 0n && <label>Mi parte entra a<select name="propia_destino" required defaultValue=""><option value="" disabled>Elige la cuenta</option>
              {p.personales.length > 0 && <optgroup label="Mis cuentas personales">{opciones(p.personales)}</optgroup>}
              <optgroup label="Cuentas de la empresa">{opciones(p.propias)}</optgroup></select></label>}
            {r.fondo > 0n && <label>El fondo se guarda en<select name="fondo_destino" defaultValue=""><option value="">Se queda donde está, apartado</option>{opciones(p.propias)}</select></label>}
            {p.socias.length > 1 && <label>Cuenta corriente<select name="cuenta_socia" defaultValue="">{<option value="">Elige (si va a una cuenta personal)</option>}{opciones(p.socias)}</select></label>}
          </div>
        </>
      ) : null}
      {r.socia > 0n && (
        <>
          <h3>Pago a la socia</h3>
          <p className="sub">Se registra como honorarios, con su retención; sale en el 606 y en el IR-17.</p>
          <div className="fila">
            <label>Nombre<input name="socia_nombre" defaultValue={p.sociaNombre} required maxLength={120} /></label>
            <label>Cédula o RNC<input name="socia_cedula" inputMode="numeric" required /></label>
            <label>NCF de su factura<input name="socia_ncf" placeholder="Vacío: comprobante de compras (B11)" /></label>
            <label>Sale de<select name="socia_origen" required defaultValue=""><option value="" disabled>Elige la cuenta</option>{opciones(p.propias)}</select></label>
            <label>Forma de pago<select name="socia_forma" defaultValue="02"><option value="02">Transferencia o cheque</option><option value="01">Efectivo</option></select></label>
            <label>Referencia<input name="socia_referencia" maxLength={60} /></label>
          </div>
        </>
      )}
      {aCentavos(p.deben) > 0n && (
        <label>Hay {plata(aCentavos(p.deben))} por cobrar. ¿Por qué se cierra así?<input name="motivo_deuda" required minLength={3} maxLength={300} /></label>
      )}
      {p.conPresupuesto && <label className="ui-casilla"><input type="checkbox" name="subir_presupuesto" value="si" /> Si no alcanza el presupuesto, subirlo y registrar</label>}
    </Formulario>
  );
}
