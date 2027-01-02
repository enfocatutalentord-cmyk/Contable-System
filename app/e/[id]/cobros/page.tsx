import Link from "next/link";
import { Descargar } from "@/app/descargar";
import { Chip, Cifra, Cifras, ListaEstado, Pagina, Vacio } from "@/app/ui/componentes";
import { FichaLateral } from "@/app/ui/ficha-lateral";
import { Icono } from "@/app/ui/icono";
import { RangoFechas } from "@/app/ui/rango-fechas";
import { accesoEmpresa } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { leerFiltrosPagos, listarCobros } from "@/lib/listas";
import { pagosPorConfirmar } from "@/lib/portal-cliente";
import { cuentasDeBanco } from "@/lib/talleres-inscripciones";
import { PagosAvisados } from "./por-confirmar";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { puedeVer } from "@/lib/pestanas";
import { anticiposSinAplicar } from "@/lib/reportes-facturacion";
import { usaRetenciones } from "@/lib/uso-retenciones";
import { PestanasFacturacion } from "../facturacion-pestanas";
import { PestanasPagos } from "./pestanas-pagos";

export const metadata = { title: "Abonos y pagos · Empire Tax & Legal" };

const FORMAS = ["efectivo", "transferencia", "cheque", "tarjeta", "permuta", "otro"];
const inicial = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

// Pagos recibidos (rediseño, entrega 10): un pago por línea; al tocarlo se ve su recibo sin salir de la lista.
export default async function Cobros({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ q?: string; desde?: string; hasta?: string; forma?: string; envio?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { permisos, pestanas, empire } = await accesoEmpresa(id);
  const hoy = hoyISO();
  const filtros = { ...leerFiltrosPagos(sp), desde: sp.desde || `${hoy.slice(0, 7)}-01`, hasta: sp.hasta || hoy };
  const d = await conEmpresa(id, async (tx) => ({
    filas: await listarCobros(tx, leerFiltrosPagos(filtros)),
    // Recibos ya enviados al cliente y los comprobantes adjuntos de cada pago.
    datos: await tx<{ numero: number; enviado: boolean; adjuntos: { id: string; nombre: string }[] | null }[]>`
      SELECT c.numero,
             EXISTS (SELECT 1 FROM mensajes_enviados m WHERE m.ref_tipo = 'cobro' AND m.ref_id = c.id) AS enviado,
             (SELECT json_agg(json_build_object('id', x.id, 'nombre', x.nombre)) FROM documentos x WHERE x.entidad = 'cobro' AND x.entidad_id = c.id AND NOT x.eliminado) AS adjuntos
        FROM cobros c WHERE c.empresa_id = empresa_actual()`,
    anticipos: await anticiposSinAplicar(tx),
    retiene: await usaRetenciones(tx, id, !!empire),
    avisos: empire && puede(permisos, "contabilizar") ? await pagosPorConfirmar(tx) : [],
    bancos: empire && puede(permisos, "contabilizar") ? await cuentasDeBanco(tx) : [],
  }));
  const porNumero = new Map(d.datos.map((x) => [x.numero, x]));
  const vigentes = d.filas.filter((f) => !f.anulado);
  const sinEnviar = vigentes.filter((f) => !porNumero.get(f.numero)?.enviado);
  const lista = sp.envio === "sin" ? sinEnviar : d.filas;
  const recibido = vigentes.filter((f) => f.moneda === "DOP").reduce((s, f) => s + Number(f.recibido), 0);
  const consulta = new URLSearchParams({ desde: filtros.desde, hasta: filtros.hasta, q: filtros.q, forma: filtros.forma ?? "" });
  const enlace = (envio: string) => `/e/${id}/cobros?${new URLSearchParams({ ...Object.fromEntries(consulta), ...(envio ? { envio } : {}) })}`;

  return (
    <Pagina
      migas={[{ texto: "Facturación" }, { texto: "Abonos y pagos" }]}
      titulo="Abonos y pagos"
      acciones={<>
        {puede(permisos, "exportar") && <Descargar href={`/e/${id}/exportar/cobros?${consulta}`} />}
        {puede(permisos, "contabilizar") && puedeVer(pestanas, "/cxc") && <Link className="ui-boton primario" href={`/e/${id}/cxc/pagar`}><Icono nombre="mas" />Registrar cobro</Link>}
      </>}
    >
      <PestanasFacturacion id={id} actual="pagos" pestanas={pestanas} />
      <PestanasPagos id={id} actual="recibidos" pestanas={pestanas} />
      <PagosAvisados id={id} avisos={d.avisos} cuentas={d.bancos} />
      <Cifras>
        <Cifra etiqueta="Recibido en el período" valor={`RD$ ${verMonto(recibido)}`} nota={`${vigentes.length} pago${vigentes.length === 1 ? "" : "s"}`} tono="ok" href={enlace("")} activa={sp.envio !== "sin"} />
        <Cifra etiqueta="Recibos sin enviar" valor={sinEnviar.length} tono={sinEnviar.length ? "aviso" : "neutro"} href={enlace("sin")} activa={sp.envio === "sin"} />
        {puedeVer(pestanas, "/anticipos") && (
          <Cifra etiqueta="Anticipos sin aplicar" valor={d.anticipos.length} nota={d.anticipos.length ? `RD$ ${verMonto(d.anticipos.reduce((s, a) => s + a.saldo, 0n))}` : undefined}
            tono={d.anticipos.length ? "info" : "neutro"} href={`/e/${id}/anticipos`} />
        )}
      </Cifras>

      <form className="ui-filtros" aria-label="Filtros" style={{ alignItems: "flex-end" }}>
        <RangoFechas desde={filtros.desde} hasta={filtros.hasta} />
        <label>Forma de pago
          <select name="forma" defaultValue={filtros.forma ?? ""}><option value="">Todas</option>{FORMAS.map((f) => <option key={f} value={f}>{inicial(f)}</option>)}</select>
        </label>
        <input type="search" name="q" defaultValue={filtros.q} placeholder="Cliente, referencia o n.º" aria-label="Buscar por cliente, referencia o número" />
        <button className="ui-boton"><Icono nombre="buscar" />Ver</button>
      </form>

      {lista.length === 0 ? (
        <div className="ui-panel"><Vacio icono="factura" titulo="No hay pagos con ese filtro" /></div>
      ) : (
        <ListaEstado>
          {lista.map((f) => {
            const x = porNumero.get(f.numero);
            const monto = `${f.moneda === "USD" ? "US$" : "RD$"} ${verMonto(f.recibido)}`;
            const recibo = `/e/${id}/exportar/recibo?numero=${f.numero}`;
            return (
              <FichaLateral key={f.numero} tono={f.anulado ? "neutro" : x?.enviado ? "ok" : "aviso"} titulo={`Recibo ${f.numero} · ${f.cliente}`}
                linea={<>
                  <span className="nombre">{f.cliente}</span>
                  <span className="que">{verFecha(f.fecha)} · recibo {f.numero} · {inicial(f.forma_pago)}{f.facturas ? ` · ${f.facturas}` : ""}</span>
                  <span className="fin"><strong>{monto}</strong> {f.anulado ? <Chip>Anulado</Chip> : x?.enviado ? <Chip tono="ok">Enviado</Chip> : <Chip tono="aviso">Sin enviar</Chip>}</span>
                </>}>
                <dl className="ui-datos">
                  <dt>Fecha</dt><dd>{verFecha(f.fecha)}</dd>
                  <dt>Recibido</dt><dd>{monto}</dd>
                  {(d.retiene || Number(f.retenciones) > 0) && <><dt>Retenciones</dt><dd>{verMonto(f.retenciones)}</dd></>}
                  <dt>Forma de pago</dt><dd>{inicial(f.forma_pago)}{f.referencia ? ` · ${f.referencia}` : ""}</dd>
                  <dt>Facturas que salda</dt><dd>{f.facturas || "—"}</dd>
                  <dt>Comprobante</dt>
                  <dd>{x?.adjuntos?.length ? x.adjuntos.map((a) => <div key={a.id}><a href={`/e/${id}/documentos/${a.id}`} target="_blank" rel="noreferrer">{a.nombre}</a></div>) : "Sin adjunto"}</dd>
                </dl>
                <div className="ui-fila" style={{ marginBottom: 10 }}>
                  <Link className="ui-boton primario" href={`/e/${id}/cobros/${f.numero}`}>{f.anulado ? "Ver el pago" : "Enviar o anular"}</Link>
                  {puede(permisos, "exportar") && <a className="ui-boton" href={`${recibo}&formato=pdf`}>Descargar el recibo</a>}
                </div>
                {puede(permisos, "exportar") && <iframe title={`Recibo ${f.numero}`} src={`${recibo}&formato=pdf&ver=1`} loading="lazy" style={{ width: "100%", height: 420, border: "1px solid var(--borde)" }} />}
              </FichaLateral>
            );
          })}
        </ListaEstado>
      )}
    </Pagina>
  );
}
