import Link from "next/link";
import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Vacio, type Tono } from "@/app/ui/componentes";
import { accesoFirma, soloCliente } from "@/lib/acceso";
import { moverMes, nombreMes } from "@/lib/bitacora";
import { conEmpresa } from "@/lib/db";
import { clientesDeFirma } from "@/lib/firma";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";
import { actividadesDelMes, cuentaConFirma, vaEnElReporte } from "@/lib/reporte-mensual";
import { finDeMes } from "@/lib/impuestos-mes";
import { generarTodosAccion, generarUnoAccion } from "../../reportes-acciones";

export const metadata = { title: "Reportes del mes · Empire Tax & Legal" };

const ESTADOS = { no: "No generado", listo: "Listo", enviado: "Enviado" } as const;
type Clave = keyof typeof ESTADOS;
const TONO: Record<Clave, Tono> = { no: "aviso", listo: "info", enviado: "ok" };
const claveDe = (estado?: string): Clave => (estado === "enviado" ? "enviado" : estado === "aprobado" ? "listo" : "no");
const fecha = (d: Date) => d.toLocaleDateString("es-DO", { timeZone: "America/Santo_Domingo" });

// Reportes del mes: el de cada cliente, con sus actividades, si ya se le facturó, y si el PDF está generado o enviado.
export default async function ReportesDelMes({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ mes?: string; ver?: string; q?: string }> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.mes ?? "") ? sp.mes! : moverMes(hoyISO().slice(0, 7), -1);
  const periodo = mes.replace("-", "");
  const ver = sp.ver && sp.ver in ESTADOS ? (sp.ver as Clave) : null;
  const q = (sp.q ?? "").trim().toLowerCase();
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => c.activa && !c.propia && c.estado_cliente !== "prospecto");
  const filas = await Promise.all(clientes.map(async (c) => {
    const datos = await conEmpresa(c.id, async (tx) => {
      const [r] = await tx<{ estado: string; excluidas: string[] | null; enviado_en: Date | null; medio: string | null }[]>`
        SELECT m.estado, m.excluidas, m.enviado_en,
               (SELECT e.destino FROM mensajes_enviados e WHERE e.ref_tipo = 'reporte' AND e.ref_id = m.id ORDER BY e.enviado_en DESC LIMIT 1) AS medio
          FROM reportes_mensuales m WHERE m.periodo = ${periodo}`;
      const actividades = (await actividadesDelMes(tx, periodo)).filter((a) => vaEnElReporte(a, r?.excluidas ?? null)).length;
      return { r, actividades };
    });
    const cuenta = await cuentaConFirma(c.id, periodo, finDeMes(periodo));
    const factura = cuenta?.facturas.filter((f) => f.fecha.startsWith(mes)) ?? [];
    return { c, ...datos, factura, clave: claveDe(datos.r?.estado) };
  }));
  const cuenta = (k: Clave) => filas.filter((f) => f.clave === k).length;
  const lista = filas.filter((f) => (!ver || f.clave === ver) && (!q || f.c.nombre.toLowerCase().includes(q)));
  const enlace = (m: string, extra: Record<string, string> = {}) => `/firma/${fid}/reportes?${new URLSearchParams({ mes: m, ...(q ? { q } : {}), ...extra })}`;

  return (
    <Pagina
      migas={[{ texto: "Firma", href: `/firma/${fid}` }, { texto: "Reportes del mes" }]}
      titulo="Reportes del mes"
      descripcion={`El reporte de ${nombreMes(mes)} de cada cliente: se genera el PDF y se envía con la factura del mes.`}
      aLaVista
    >
      <nav className="ui-filtros" aria-label="Mes">
        <Link className="ui-boton chico" href={enlace(moverMes(mes, -1))}>← {nombreMes(moverMes(mes, -1))}</Link>
        <strong style={{ textTransform: "capitalize" }}>{nombreMes(mes)}</strong>
        <Link className="ui-boton chico" href={enlace(moverMes(mes, 1))}>{nombreMes(moverMes(mes, 1))} →</Link>
        <form method="get" className="ui-fila" style={{ marginLeft: "auto", alignItems: "flex-end" }}>
          <label>Mes<input type="month" name="mes" defaultValue={mes} required /></label>
          <label>Cliente<input name="q" defaultValue={sp.q ?? ""} placeholder="Buscar" /></label>
          <button className="ui-boton" type="submit">Ver</button>
        </form>
      </nav>
      <Cifras>
        {(Object.keys(ESTADOS) as Clave[]).map((k) => (
          <Cifra key={k} etiqueta={ESTADOS[k]} valor={cuenta(k)} tono={cuenta(k) ? TONO[k] : "neutro"} activa={ver === k} href={enlace(mes, ver === k ? {} : { ver: k })} />
        ))}
      </Cifras>
      {cuenta("no") > 0 && (
        <Formulario accion={generarTodosAccion.bind(null, fid, periodo)} boton={`Generar todos (${cuenta("no")})`} className="fila"><span /></Formulario>
      )}
      {lista.length === 0 ? (
        <div className="ui-panel"><Vacio icono="documento" titulo="No hay clientes que mostrar" /></div>
      ) : (
        <div className="ui-tabla">
          <table>
            <thead><tr><th>Cliente</th><th className="num">Actividades</th><th>Factura del mes</th><th>Reporte</th><th>Enviado</th><th /></tr></thead>
            <tbody>
              {lista.map((f) => (
                <tr key={f.c.id}>
                  <td><Link href={`/e/${f.c.id}/bitacora/reporte?mes=${mes}`}>{f.c.nombre}</Link></td>
                  <td className="num">{f.actividades}</td>
                  <td>{f.factura.length ? f.factura.map((x) => <div key={x.ncf}>{x.ncf} · RD${verMonto(x.total)} · {verFecha(x.fecha)}</div>) : <span className="sub">Sin facturar</span>}</td>
                  <td><Chip tono={TONO[f.clave]}>{ESTADOS[f.clave]}</Chip></td>
                  <td>{f.r?.enviado_en && f.clave === "enviado" ? `${fecha(f.r.enviado_en)} · ${f.r.medio === "correo" ? "Correo" : f.r.medio ? "WhatsApp" : "Con el cobro"}` : ""}</td>
                  <td className="num">
                    {f.clave === "no"
                      ? <Formulario accion={generarUnoAccion.bind(null, fid, f.c.id, periodo)} boton="Generar PDF" className="boton-chico"><></></Formulario>
                      : <Link className="ui-boton chico" href={`/e/${f.c.id}/bitacora/reporte?mes=${mes}`}>Ver / Enviar</Link>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Pagina>
  );
}
