import { Formulario } from "@/app/formulario";
import { Chip, Panel } from "@/app/ui/componentes";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";
import type { CuentaPersonal, MovimientoPersonal } from "@/lib/personal";
import { ajustarPersonalAccion, anotarPersonalAccion, crearCuentaPersonalAccion, quitarPersonalAccion } from "@/app/firma/personal-acciones";

// Las cuentas personales de la dueña (fase 2, entrega 5): un cuadrito por cuenta con su saldo; dentro se anota, se ajusta y se ve lo último.
export function Personales({ fid, cuentas, movimientos }: { fid: string; cuentas: CuentaPersonal[]; movimientos: MovimientoPersonal[] }) {
  const hoy = hoyISO();
  return (
    <div className="ui-pila">
      <h2 style={{ margin: "8px 0 0" }}>Mis cuentas personales</h2>
      <p className="sub" style={{ margin: 0 }}>Son tuyas, no de la empresa: no entran al 606, ni a los estados financieros, ni al IR-2.</p>
      {cuentas.map((c) => {
        const suyos = movimientos.filter((m) => m.cuentaId === c.id);
        return (
          <Panel key={c.id} titulo={c.nombre} total={verMonto(c.saldo)}>
            <p className="sub" style={{ marginTop: 0 }}>
              <Chip tono="espera">Personal</Chip> {[c.banco, c.numero && `****${c.numero}`, c.paraQue].filter(Boolean).join(" · ")}
            </p>
            <h3>Anotar lo que entró o salió</h3>
            <Formulario accion={anotarPersonalAccion.bind(null, fid, c.id)} boton="Anotar" className="fila">
              <label>Fue<select name="sentido" defaultValue="sale"><option value="sale">Salió (gasto)</option><option value="entra">Entró (ingreso)</option></select></label>
              <label style={{ width: 150 }}>Monto (RD$)<input name="monto" inputMode="decimal" required /></label>
              <label>Fecha<input type="date" name="fecha" required defaultValue={hoy} /></label>
              <label style={{ flex: "1 1 240px" }}>De qué es<input name="concepto" required maxLength={200} /></label>
            </Formulario>
            <h3>Ajustar saldo</h3>
            <Formulario accion={ajustarPersonalAccion.bind(null, fid, c.id)} boton="Ajustar" className="fila">
              <label style={{ width: 170 }}>El banco dice (RD$)<input name="saldo" inputMode="decimal" required /></label>
              <label>Al día<input type="date" name="fecha" required defaultValue={hoy} /></label>
            </Formulario>
            <h3>Movimientos</h3>
            <div className="ui-tabla"><table>
              <thead><tr><th>Fecha</th><th>Qué fue</th><th className="num">Entró</th><th className="num">Salió</th><th /></tr></thead>
              <tbody>
                {suyos.map((m) => (
                  <tr key={m.id}>
                    <td>{verFecha(m.fecha)}</td>
                    <td>{m.concepto}{m.foto && <> · <a href={`/firma/${fid}/empire/cargar-gasto/foto/${m.id}`} target="_blank" rel="noreferrer">Ver foto</a></>}</td>
                    <td className="num">{m.monto > 0n ? verMonto(m.monto) : ""}</td><td className="num">{m.monto < 0n ? verMonto(-m.monto) : ""}</td>
                    <td>{!m.deEmpresa && <Formulario accion={quitarPersonalAccion.bind(null, fid, m.id)} boton="Quitar" className="fila boton-chico"><></></Formulario>}</td>
                  </tr>
                ))}
                {suyos.length === 0 && <tr><td colSpan={5} className="sub">Todavía no hay movimientos.</td></tr>}
              </tbody>
            </table></div>
          </Panel>
        );
      })}
      <Panel titulo="Agregar una cuenta personal" total={`${cuentas.length}`}>
        <Formulario accion={crearCuentaPersonalAccion.bind(null, fid)} boton="Agregar la cuenta" className="fila">
          <label style={{ flex: "1 1 220px" }}>Nombre<input name="nombre" required maxLength={80} placeholder="Ej.: Cuenta de nómina" /></label>
          <label style={{ flex: "1 1 180px" }}>Banco<input name="banco" maxLength={80} /></label>
          <label style={{ width: 150 }}>Últimos 4 dígitos<input name="numero" inputMode="numeric" maxLength={4} /></label>
          <label style={{ flex: "1 1 240px" }}>Para qué es<input name="para_que" maxLength={200} /></label>
          <label style={{ width: 170 }}>Saldo de hoy (RD$)<input name="saldo" inputMode="decimal" defaultValue="0.00" /></label>
          <label>Al día<input type="date" name="fecha" required defaultValue={hoy} /></label>
        </Formulario>
      </Panel>
    </div>
  );
}
