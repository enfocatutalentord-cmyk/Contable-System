import Link from "next/link";
import { Chip, Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";
import { ESTADOS_GESTION, leerFiltrosBitacora, listarGestiones, listarNotificaciones, moverMes, nombreMes, porVencer, TIPOS_GESTION, TIPOS_NOTIFICACION } from "@/lib/bitacora";
import { conEmpresa } from "@/lib/db";
import { clientesDeFirma, equipoDe } from "@/lib/firma";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";

export const metadata = { title: "Bitácora de la firma · Empire Tax & Legal" };

// Bitácora de toda la firma (bloque 3a): las gestiones del mes de todos los clientes y las notificaciones de pago abiertas.
export default async function BitacoraFirma({ params, searchParams }: {
  params: Promise<{ fid: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  const hoy = hoyISO();
  const f = leerFiltrosBitacora(sp, hoy);
  const [clientes, equipo] = await Promise.all([clientesDeFirma(fid, usuario.id, firma.administrador).then((cs) => cs.filter((c) => !c.propia)), equipoDe(fid)]);
  const nombres = new Map(equipo.map((p) => [p.id, p.nombre]));
  const datos = await Promise.all(clientes.map((c) => conEmpresa(c.id, async (tx) => ({
    gestiones: await listarGestiones(tx, f, nombres), notificaciones: (await listarNotificaciones(tx)).filter((n) => n.estado !== "pagada"),
  }))));
  const gestiones = clientes.flatMap((c, i) => datos[i].gestiones.map((g) => ({ ...g, cliente: c }))).sort((a, b) => b.fecha.localeCompare(a.fecha));
  const notificaciones = clientes.flatMap((c, i) => datos[i].notificaciones.map((n) => ({ ...n, cliente: c }))).sort((a, b) => a.fecha_limite.localeCompare(b.fecha_limite));
  const consulta = (m: string) => `/firma/${fid}/bitacora?${new URLSearchParams({ ...f, mes: m }).toString()}`;

  const vencidas = notificaciones.filter((n) => porVencer(n, hoy) === "vencida").length;

  return (
    <Pagina
      migas={[{ texto: "Firma", href: `/firma/${fid}` }, { texto: "Bitácora de la firma" }]}
      titulo="Bitácora de la firma"
      descripcion="Las gestiones de todos los clientes en el mes y las notificaciones de pago que faltan por enviar o pagar."
    >
      <Cifras>
        <Cifra etiqueta="Gestiones del mes" valor={gestiones.length} />
        <Cifra etiqueta="Sin terminar" valor={gestiones.filter((x) => x.estado !== "hecha").length} />
        <Cifra etiqueta="Notificaciones abiertas" valor={notificaciones.length} tono={notificaciones.length ? "aviso" : "neutro"} />
        <Cifra etiqueta="Vencidas sin pagar" valor={vencidas} tono={vencidas ? "peligro" : "neutro"} />
      </Cifras>
      <div className="ui-pila">
        {notificaciones.length > 0 && (
          <Panel titulo="Notificaciones de pago abiertas">
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Cliente</th><th>De</th><th>Mes</th><th className="num">Monto</th><th>Fecha límite</th><th>Estado</th></tr></thead>
                <tbody>
                  {notificaciones.map((n) => {
                    const alerta = porVencer(n, hoy);
                    return (
                      <tr key={n.id}>
                        <td><Link href={`/e/${n.cliente.id}/notificaciones`}><strong>{n.cliente.nombre}</strong></Link></td>
                        <td>{TIPOS_NOTIFICACION[n.tipo]}</td>
                        <td>{n.periodo.slice(4)}/{n.periodo.slice(0, 4)}</td>
                        <td className="num">{verMonto(n.monto)}</td>
                        <td>{verFecha(n.fecha_limite)}{alerta && <> <Chip tono={alerta === "vencida" ? "peligro" : "aviso"}>{alerta === "vencida" ? "Vencida" : "Por vencer"}</Chip></>}</td>
                        <td>{n.estado === "pendiente" ? "Por enviar" : "Enviada, sin pago"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Panel>
        )}
        <Panel titulo="Gestiones">
          <nav className="ui-filtros" aria-label="Mes">
            <Link className="ui-boton chico" href={consulta(moverMes(f.mes, -1))}>← {nombreMes(moverMes(f.mes, -1))}</Link>
            <strong style={{ textTransform: "capitalize" }}>{nombreMes(f.mes)}</strong>
            <Link className="ui-boton chico" href={consulta(moverMes(f.mes, 1))}>{nombreMes(moverMes(f.mes, 1))} →</Link>
          </nav>
          <form className="ui-filtros" aria-label="Filtros">
            <input type="hidden" name="mes" value={f.mes} />
            <label>Tipo<select name="tipo" defaultValue={f.tipo}><option value="">Todos</option>{Object.entries(TIPOS_GESTION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>Estado<select name="estado" defaultValue={f.estado}><option value="">Todos</option>{Object.entries(ESTADOS_GESTION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>Responsable<select name="responsable" defaultValue={f.responsable}><option value="">Todos</option>{equipo.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>
            <button className="ui-boton">Filtrar</button>
          </form>
          {gestiones.length === 0 ? (
            <Vacio titulo="No hay gestiones en este mes" texto="Prueba con otro mes o quita los filtros." />
          ) : (
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Fecha</th><th>Cliente</th><th>Tipo</th><th>Qué se hizo</th><th>Responsable</th><th>Entrega</th><th>Estado</th></tr></thead>
                <tbody>
                  {gestiones.map((g) => (
                    <tr key={g.id}>
                      <td>{verFecha(g.fecha)}</td>
                      <td><Link href={`/e/${g.cliente.id}/bitacora?mes=${f.mes}`}>{g.cliente.nombre}</Link></td>
                      <td>{TIPOS_GESTION[g.tipo]}</td>
                      <td>{g.descripcion}</td>
                      <td>{g.responsable ?? "—"}</td>
                      <td style={g.entrega && g.entrega < hoy && g.estado !== "hecha" ? { color: "var(--peligro)" } : undefined}>{g.entrega ? verFecha(g.entrega) : "—"}</td>
                      <td><Chip tono={g.estado === "hecha" ? "ok" : "aviso"}>{ESTADOS_GESTION[g.estado]}</Chip></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </Pagina>
  );
}
