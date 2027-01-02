import Link from "next/link";
import { Chip, Cifra, Cifras, Pagina, Vacio } from "@/app/ui/componentes";
import { esUuid } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { aCentavos, deCentavos, hoyISO, verFecha, verMonto } from "@/lib/montos";
import { edicionesDe } from "@/lib/talleres";
import { ESTADOS, estadoVisible } from "@/lib/talleres-calculo";
import { cuentasDeBanco, ESTADOS_INTERESADO, hayComprobante, inscripcionesDe, pagosDe, TONO_INTERESADO } from "@/lib/talleres-inscripciones";
import { avisosPendientes } from "@/lib/talleres-portal";
import { empireDe, SinEmpire } from "../comun";
import { PagosPorConfirmar } from "./por-confirmar";

export const metadata = { title: "Inscripciones y pagos · Empire Tax & Legal" };

export default async function Inscripciones({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ edicion?: string }> }) {
  const { fid } = await params;
  const { edicion } = await searchParams;
  const empresaId = await empireDe(fid);
  const migas = [{ texto: "Laboratorio de Imperios" }, { texto: "Inscripciones y pagos" }];
  if (!empresaId) return <SinEmpire migas={migas} titulo="Inscripciones y pagos" />;
  const elegida = edicion && esUuid(edicion) ? edicion : null;
  const d = await conEmpresa(empresaId, async (tx) => ({
    ediciones: await edicionesDe(tx), todas: await inscripcionesDe(tx), pagos: elegida ? await pagosDe(tx, { edicionId: elegida }) : [],
    avisos: await avisosPendientes(tx, elegida), cuentas: await cuentasDeBanco(tx), b02: await hayComprobante(tx, "B02", hoyISO()),
  }));
  const base = `/firma/${fid}/talleres`;
  const hoy = hoyISO();
  const pagaron = d.todas.filter((i) => i.estado === "reservo" || i.estado === "inscrito");
  const e = d.ediciones.find((x) => x.id === elegida);

  if (!e) {
    return (
      <Pagina migas={migas} titulo="Inscripciones y pagos" descripcion="Elige la fecha del taller." acciones={<Link className="ui-boton" href={`${base}/interesados`}>Interesados</Link>}>
        <PagosPorConfirmar fid={fid} avisos={d.avisos} cuentas={d.cuentas} b02={d.b02} />
        {d.ediciones.length === 0 ? (
          <div className="ui-panel"><Vacio titulo="Todavía no hay fechas programadas" accion={<Link className="ui-boton primario" href={`${base}/programar`}>Programar fecha</Link>} /></div>
        ) : (
          <div className="tarjetas-banco">
            {d.ediciones.map((x) => {
              const suyos = pagaron.filter((i) => i.edicion_id === x.id);
              const estado = estadoVisible(x.estado, x.fechas, hoy);
              return (
                <Link key={x.id} href={`${base}/inscripciones?edicion=${x.id}`} className="ui-panel tarjeta-taller">
                  <div className="cuerpo">
                    <h2>{x.taller}</h2>
                    <p><Chip tono={estado === "abierto" ? "ok" : estado === "en_curso" ? "info" : "neutro"}>{ESTADOS[estado]}</Chip> {x.nombre}{x.fechas[0] ? ` · ${verFecha(x.fechas[0])}` : ""}</p>
                    <p className="sub">{suyos.length} de {x.cupo} cupos</p>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </Pagina>
    );
  }

  const suyos = pagaron.filter((i) => i.edicion_id === e.id);
  const cobrado = suyos.reduce((s, i) => s + aCentavos(i.pagado), 0n);
  const porCobrar = suyos.reduce((s, i) => s + (aCentavos(i.precio) > aCentavos(i.pagado) ? aCentavos(i.precio) - aCentavos(i.pagado) : 0n), 0n);
  const sinPagar = d.todas.filter((i) => i.edicion_id === e.id && (i.estado === "nuevo" || i.estado === "contactado"));
  return (
    <Pagina migas={[{ texto: "Laboratorio de Imperios" }, { texto: "Inscripciones y pagos", href: `${base}/inscripciones` }, { texto: `${e.taller} · ${e.nombre}` }]}
      titulo={`${e.taller} · ${e.nombre}`} aLaVista descripcion={e.fechas.map(verFecha).join(", ")}
      acciones={<><Link className="ui-boton" href={`${base}/edicion/${e.id}`}>Datos de la fecha</Link><Link className="ui-boton primario" href={`${base}/interesados`}>+ Inscribir</Link></>}>
      <Cifras>
        <Cifra etiqueta="Inscritos" valor={`${suyos.length} de ${e.cupo}`} />
        <Cifra etiqueta="Cobrado" valor={`RD$ ${verMonto(deCentavos(cobrado))}`} tono={cobrado > 0n ? "ok" : "neutro"} />
        <Cifra etiqueta="Por cobrar" valor={`RD$ ${verMonto(deCentavos(porCobrar))}`} tono={porCobrar > 0n ? "aviso" : "neutro"} />
        <Cifra etiqueta="Facturas emitidas" valor={d.pagos.filter((p) => !p.anulada).length} />
      </Cifras>
      <PagosPorConfirmar fid={fid} avisos={d.avisos} cuentas={d.cuentas} b02={d.b02} />
      {suyos.length === 0 ? (
        <div className="ui-panel"><Vacio titulo="Todavía nadie ha reservado" texto="Sin reserva la persona no queda en el taller." /></div>
      ) : (
        <div className="ui-tabla">
          <table>
            <thead><tr><th>Participante</th><th className="num">Precio</th><th className="num">Abonado</th><th className="num">Saldo</th><th>Estado</th><th /></tr></thead>
            <tbody>
              {suyos.map((i) => {
                const saldo = aCentavos(i.precio) - aCentavos(i.pagado);
                return (
                  <tr key={i.id}>
                    <td><Link href={`${base}/interesados/${i.id}`}>{i.nombre}</Link>{i.empresa_nombre ? <span className="sub"> · {i.empresa_nombre}</span> : null}</td>
                    <td className="num">{verMonto(i.precio)}</td>
                    <td className="num">{verMonto(i.pagado)}</td>
                    <td className="num">{verMonto(deCentavos(saldo > 0n ? saldo : 0n))}</td>
                    <td><Chip tono={TONO_INTERESADO[i.estado]}>{ESTADOS_INTERESADO[i.estado]}</Chip></td>
                    <td>{saldo > 0n && <Link className="ui-boton" href={`${base}/interesados/${i.id}#abono`}>+ Abono</Link>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {sinPagar.length > 0 && (
        <p className="sub">Anotados que todavía no han pagado: {sinPagar.map((i, n) => <span key={i.id}>{n > 0 && ", "}<Link href={`${base}/interesados/${i.id}`}>{i.nombre}</Link></span>)}</p>
      )}
    </Pagina>
  );
}
