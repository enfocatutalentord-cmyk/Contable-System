import Link from "next/link";
import { cerrarEdicionAccion, deshacerCierreAccion } from "@/app/firma/cierre-taller-acciones";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Vacio } from "@/app/ui/componentes";
import { esUuid } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { aCentavos, deCentavos, hoyISO, verFecha, verMonto } from "@/lib/montos";
import { cuentasPersonales } from "@/lib/personal";
import { reglaPresupuesto } from "@/lib/regla-presupuesto";
import { cuentasParaSalida } from "@/lib/salidas";
import { edicionesDe } from "@/lib/talleres";
import { cierresDe, COMO_GASTO, gastosDelCierre, preparacionDeCierre } from "@/lib/talleres-cierre";
import { ESTADOS, estadoVisible } from "@/lib/talleres-calculo";
import { empireDe, SinEmpire } from "../comun";
import { FormularioCierre } from "./formulario";

export const metadata = { title: "Cierre y reparto · Empire Tax & Legal" };

const plata = (v: string | bigint) => `RD$ ${verMonto(typeof v === "bigint" ? deCentavos(v) : v)}`;

export default async function Cierre({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ edicion?: string }> }) {
  const { fid } = await params;
  const { edicion } = await searchParams;
  const empresaId = await empireDe(fid);
  const titulo = "Cierre y reparto";
  const migas = [{ texto: "Laboratorio de Imperios" }, { texto: titulo }];
  if (!empresaId) return <SinEmpire migas={migas} titulo={titulo} />;
  const base = `/firma/${fid}/talleres`;
  const hoy = hoyISO();
  const elegida = edicion && esUuid(edicion) ? edicion : null;

  if (!elegida) {
    const d = await conEmpresa(empresaId, async (tx) => ({ ediciones: await edicionesDe(tx), cierres: await cierresDe(tx) }));
    const cerradas = new Map(d.cierres.map((c) => [c.edicion_id, c]));
    const visibles = d.ediciones.filter((e) => e.estado !== "cancelado" || cerradas.has(e.id));
    return (
      <Pagina migas={migas} titulo={titulo} descripcion="Elige la fecha del taller.">
        {visibles.length === 0 ? (
          <div className="ui-panel"><Vacio titulo="Todavía no hay fechas programadas" /></div>
        ) : (
          <div className="tarjetas-banco">
            {visibles.map((x) => {
              const c = cerradas.get(x.id);
              const estado = estadoVisible(x.estado, x.fechas, hoy);
              return (
                <Link key={x.id} href={`${base}/cierre?edicion=${x.id}`} className="ui-panel tarjeta-taller">
                  <div className="cuerpo">
                    <h2>{x.taller}</h2>
                    <p>{c ? <Chip tono="ok">Cerrada</Chip> : estado === "realizado" ? <Chip tono="aviso">Por cerrar</Chip> : <Chip>{ESTADOS[estado]}</Chip>} {x.nombre}{x.fechas[0] ? ` · ${verFecha(x.fechas[0])}` : ""}</p>
                    {c && <p className="sub">Ganancia {plata(c.ganancia)}</p>}
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </Pagina>
    );
  }

  const d = await conEmpresa(empresaId, async (tx) => {
    const p = await preparacionDeCierre(tx, elegida);
    const [cierre] = await cierresDe(tx, { edicionId: elegida });
    return {
      p, cierre, gastos: cierre ? await gastosDelCierre(tx, cierre.id) : [], cuentas: await cuentasParaSalida(tx),
      personales: await cuentasPersonales(tx), regla: await reglaPresupuesto(tx),
    };
  });
  const { p, cierre } = d;
  const nombre = `${p.edicion.taller} · ${p.edicion.nombre}`;
  const migasDe = [{ texto: "Laboratorio de Imperios" }, { texto: titulo, href: `${base}/cierre` }, { texto: nombre }];

  if (cierre) {
    return (
      <Pagina migas={migasDe} titulo={nombre} aLaVista descripcion={`Cerrada el ${verFecha(cierre.fecha)}.`}
        acciones={<Link className="ui-boton" href={`${base}/reportes?r=ediciones`}>Reportes</Link>}>
        <Cifras>
          <Cifra etiqueta="Cobrado" valor={plata(cierre.cobrado)} />
          <Cifra etiqueta="Gastos" valor={plata(cierre.gastos)} />
          <Cifra etiqueta="Ganancia" valor={plata(cierre.ganancia)} tono={aCentavos(cierre.ganancia) > 0n ? "ok" : "peligro"} />
          <Cifra etiqueta="Fondo" valor={plata(cierre.fondo)} />
          <Cifra etiqueta="Mi parte" valor={plata(cierre.parte_propia)} />
          <Cifra etiqueta={`Socia${cierre.socia_nombre ? ` (${cierre.socia_nombre})` : ""}`} valor={plata(cierre.parte_socia)} nota={aCentavos(cierre.retencion) > 0n ? `retenido ${plata(cierre.retencion)}` : undefined} />
        </Cifras>
        {aCentavos(cierre.deben) > 0n && <p className="sub">Se cerró con {plata(cierre.deben)} por cobrar: {cierre.motivo_deuda}</p>}
        {p.cobrado > aCentavos(cierre.cobrado) && <p className="sub">Después del cierre se cobraron {plata(p.cobrado - aCentavos(cierre.cobrado))}: no entraron en este reparto.</p>}
        {d.gastos.length > 0 && (
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Gasto</th><th className="num">Monto</th><th>Estado</th></tr></thead>
              <tbody>{d.gastos.map((g, i) => <tr key={i}><td>{g.concepto}</td><td className="num">{verMonto(g.monto)}</td><td><Chip tono={g.pagado ? "ok" : "aviso"}>{g.pagado ? "Pagado" : "Por pagar"}</Chip></td></tr>)}</tbody>
            </table>
          </div>
        )}
        <Formulario accion={deshacerCierreAccion.bind(null, fid, cierre.id)} boton="Deshacer el cierre">
          <p className="sub">Anula las transferencias, el pago a la socia y lo que quedó por pagar. Si algo ya se pagó o está conciliado, no cambia nada.</p>
        </Formulario>
      </Pagina>
    );
  }

  const ultima = p.edicion.fechas[p.edicion.fechas.length - 1];
  const motivo = p.edicion.estado === "cancelado" ? "Esta fecha está cancelada."
    : !ultima || ultima > hoy ? `Se cierra cuando pase la última fecha${ultima ? ` (${verFecha(ultima)})` : ""}.`
    : p.cobrado <= 0n ? "No hay nada cobrado en esta fecha." : null;
  return (
    <Pagina migas={migasDe} titulo={nombre} aLaVista descripcion={p.edicion.fechas.map(verFecha).join(", ")}
      acciones={<Link className="ui-boton" href={`${base}/edicion/${p.edicion.id}`}>Costos de la fecha</Link>}>
      <Cifras>
        <Cifra etiqueta="Pagaron" valor={p.estudiantes} />
        <Cifra etiqueta="Cobrado" valor={plata(p.cobrado)} />
        <Cifra etiqueta="Deben" valor={plata(p.deudores.reduce((a, x) => a + x.debe, 0n))} tono={p.deudores.length ? "aviso" : "neutro"} />
      </Cifras>
      {p.deudores.length > 0 && <p className="sub">Deben: {p.deudores.map((x) => `${x.nombre} (${plata(x.debe)})`).join(", ")}.</p>}
      {motivo ? <div className="ui-panel"><Vacio titulo="Todavía no se puede cerrar" texto={motivo} /></div> : (
        <FormularioCierre
          accion={cerrarEdicionAccion.bind(null, fid, p.edicion.id)} hoy={hoy} cobrado={deCentavos(p.cobrado)} itbis={deCentavos(p.itbis)}
          deben={deCentavos(p.deudores.reduce((a, x) => a + x.debe, 0n))} gastos={p.gastos.map((g) => ({ ...g, monto: deCentavos(g.monto) }))}
          reglas={p.reglas} comoGasto={COMO_GASTO} sociaNombre={p.socia} conPresupuesto={d.regla !== null}
          propias={d.cuentas.efectivo.map((c) => ({ valor: `e:${c.id}`, nombre: c.nombre }))}
          personales={d.personales.map((c) => ({ valor: `p:${c.id}`, nombre: c.nombre }))}
          socias={d.cuentas.socias.map((c) => ({ valor: c.id, nombre: c.nombre }))} />
      )}
    </Pagina>
  );
}
