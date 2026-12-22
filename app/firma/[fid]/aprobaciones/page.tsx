import Link from "next/link";
import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, ListaEstado, Pagina, Vacio } from "@/app/ui/componentes";
import { FichaLateral } from "@/app/ui/ficha-lateral";
import { accesoEmpresa, accesoFirma, soloCliente } from "@/lib/acceso";
import { esTrabajo, historialDe, listarAprobaciones, EVENTOS, TIPOS_APROBACION, type Aprobacion } from "@/lib/aprobaciones";
import { conEmpresa } from "@/lib/db";
import { descuentosPorAutorizar, type DescuentoPendiente } from "@/lib/descuentos";
import { clientesDeFirma } from "@/lib/firma";
import { aCentavos, verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { descartarSolicitudAccion } from "@/app/e/[id]/aprobaciones-acciones";
import { BotonesRevision } from "@/app/e/[id]/estado-aprobacion";
import { resolverDescuento } from "@/app/e/[id]/ventas-acciones";

export const metadata = { title: "Por aprobar · Empire Tax & Legal" };

// Desde este porcentaje el descuento se ve en rojo.
const DESCUENTO_ALTO = 20;
const fechaHora = (d: Date) => d.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "short", timeStyle: "short" });

// Dónde se abre el trabajo antes de decidir.
function trabajo(fid: string, empresaId: string, a: Aprobacion): string | null {
  if (a.tipo === "factura") return `/e/${empresaId}/facturas/${a.referenciaId}`;
  if (a.tipo === "compra") return `/e/${empresaId}/compras/${a.referenciaId}`;
  if (a.tipo === "solicitud") return `/e/${empresaId}/solicitudes/${a.referenciaId}`;
  if (a.tipo === "tramite") return `/firma/${fid}/tramites/${empresaId}/${a.referenciaId}`;
  if (a.tipo === "tarea") return `/firma/${fid}/mi-agenda`;
  return null;
}

// «Por aprobar» (rediseño del 21-dic-2026, entrega 6): los cuadritos son las pestañas, cada cosa es una línea que abre su ficha y quien
// aprueba tiene Aprobar, Devolver para corregir y Rechazar. Quien lo preparó nunca aprueba lo suyo.
export default async function PorAprobar({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ ver?: string }> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const empresas = await clientesDeFirma(fid, usuario.id, firma.administrador);
  const filas = (await Promise.all(empresas.map(async (e) => {
    const acceso = await accesoEmpresa(e.id);
    const lista = await conEmpresa(e.id, async (tx) => Promise.all((await listarAprobaciones(tx, ["pendiente", "devuelta", "rechazada"]))
      .map(async (a) => ({ a, historial: await historialDe(tx, a.id) }))));
    return lista.map((x) => ({ e, ...x, aprueba: puede(acceso.permisos, "aprobar") }));
  }))).flat();
  // Descuentos pedidos en la facturación de Empire: solo los ve y los resuelve quien los autoriza.
  const empire = empresas.find((e) => e.empire);
  const autoriza = !!empire && !!(await accesoEmpresa(empire.id)).autorizaDescuentos;
  const descuentos = empire && autoriza ? await conEmpresa(empire.id, (tx) => descuentosPorAutorizar(tx)) : [];

  const grupos = {
    esperan: filas.filter((f) => f.a.estado === "pendiente" && f.aprueba && f.a.solicitadoPorId !== usuario.id),
    devueltos: filas.filter((f) => (f.a.estado === "devuelta" || f.a.estado === "rechazada") && f.a.solicitadoPorId === usuario.id),
    mias: filas.filter((f) => f.a.estado === "pendiente" && f.a.solicitadoPorId === usuario.id),
  };
  const PESTANAS = [["esperan", "Esperan tu aprobación"], ["descuentos", "Descuentos por autorizar"], ["devueltos", "Devueltos o rechazados"], ["mias", "Lo que pediste y espera"]] as const;
  const cuantos = (k: (typeof PESTANAS)[number][0]) => (k === "descuentos" ? descuentos.length : grupos[k].length);
  const visibles = PESTANAS.filter(([k]) => k !== "descuentos" || autoriza);
  const ver = visibles.find(([k]) => k === sp.ver)?.[0] ?? visibles.find(([k]) => cuantos(k) > 0)?.[0] ?? "esperan";

  const linea = ({ e, a, historial }: (typeof filas)[number]) => {
    const href = trabajo(fid, e.id, a);
    const tono = a.estado === "rechazada" ? "peligro" : a.estado === "devuelta" ? "dorado" : "aviso";
    return (
      <FichaLateral key={a.id} tono={tono} titulo={a.titulo}
        linea={<>
          <span className="nombre">{a.titulo}</span><span className="que">{e.nombre} · {a.solicitadoPor}</span>
          {a.estado !== "pendiente" && <Chip tono={tono}>{a.estado === "devuelta" ? "A corregir" : "Rechazado"}</Chip>}
          <span className="fin">{fechaHora(a.solicitadoEn)}</span>
        </>}>
        <dl className="ui-datos">
          <dt>Qué es</dt><dd>{TIPOS_APROBACION[a.tipo]}</dd>
          <dt>Cliente</dt><dd>{e.nombre}</dd>
          {a.detalle && a.detalle !== e.nombre && <><dt>Detalle</dt><dd>{a.detalle}</dd></>}
          <dt>Lo preparó</dt><dd>{a.solicitadoPor}</dd>
          {a.motivo && a.estado !== "pendiente" && <><dt>{a.estado === "devuelta" ? "Qué corregir" : "Motivo"}</dt><dd>{a.motivo}</dd></>}
        </dl>
        {href && <p style={{ margin: 0 }}><Link className="ui-boton" href={href}>Abrir el trabajo</Link></p>}
        {a.estado === "pendiente" && ver === "esperan" && <BotonesRevision empresaId={e.id} aprobacionId={a.id} />}
        {a.tipo === "accion" && a.solicitadoPorId === usuario.id && a.estado !== "rechazada" && (
          <Formulario accion={descartarSolicitudAccion.bind(null, e.id, a.id)} boton="Descartar mi pedido" className="fila boton-chico"><></></Formulario>
        )}
        {a.estado !== "pendiente" && a.estado !== "rechazada" && esTrabajo(a.tipo) && <p className="sub" style={{ margin: 0 }}>Corrígelo en el trabajo y vuelve a enviarlo a aprobación.</p>}
        <h3 style={{ margin: "8px 0 0" }}>Historial</h3>
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          {historial.map((h, i) => <li key={i}><span className="sub">{fechaHora(h.cuando)} · {h.quien} · </span>{EVENTOS[h.evento] ?? h.evento}{h.nota && `: ${h.nota}`}</li>)}
        </ul>
      </FichaLateral>
    );
  };

  const descuento = (d: DescuentoPendiente) => {
    const moneda = d.moneda === "DOP" ? "RD$" : "US$";
    const base = aCentavos(d.base), rebaja = aCentavos(d.descuento);
    const pct = base > 0n ? Number((rebaja * 1000n) / base) / 10 : 0;
    const cobrar = base - rebaja;
    const enTexto = (v: bigint) => `${moneda}${verMonto(v)}`;
    return (
      <FichaLateral key={d.id} tono={pct >= DESCUENTO_ALTO ? "peligro" : "aviso"} titulo={`Descuento a ${d.cliente}`}
        linea={<>
          <span className="nombre">{d.cliente}</span><span className="que">{d.servicios}</span>
          <Chip tono={pct >= DESCUENTO_ALTO ? "peligro" : "aviso"}>{pct}% de descuento</Chip>
          <span className="fin">{enTexto(rebaja)}</span>
        </>}>
        <dl className="ui-datos">
          <dt>Cliente</dt><dd>{d.cliente}</dd>
          <dt>Servicio</dt><dd>{d.servicios}</dd>
          <dt>Precio base</dt><dd>{enTexto(base)}</dd>
          <dt>Precio a cobrar</dt><dd>{enTexto(cobrar)}</dd>
          <dt>Descuento</dt><dd style={pct >= DESCUENTO_ALTO ? { color: "var(--peligro)", fontWeight: 700 } : undefined}>{enTexto(rebaja)} · {pct}%</dd>
          <dt>Total de la factura</dt><dd>{moneda}{verMonto(d.total)}</dd>
          <dt>Motivo</dt><dd>{d.motivo ?? "sin motivo"}</dd>
          <dt>Lo pidió</dt><dd>{d.pedido_por ?? "—"}</dd>
          <dt>Fecha</dt><dd>{verFecha(d.fecha)}</dd>
        </dl>
        <p style={{ margin: 0 }}><Link className="ui-boton" href={`/e/${empire!.id}/facturas/${d.id}`}>Abrir la factura</Link></p>
        <div className="ui-revision">
          <Formulario accion={resolverDescuento.bind(null, empire!.id, d.id, true)} boton="Autorizar" className="fila ui-aprobar"><></></Formulario>
          <Formulario accion={resolverDescuento.bind(null, empire!.id, d.id, false)} boton="Rechazar" className="fila ui-rechazar"><></></Formulario>
        </div>
      </FichaLateral>
    );
  };

  return (
    <Pagina
      migas={[{ texto: "Firma", href: `/firma/${fid}` }, { texto: "Por aprobar" }]}
      titulo="Por aprobar"
      descripcion="Lo que se prepara con un permiso «con aprobación», lo que alguien envía a aprobar desde una ficha y los descuentos. Mientras no se apruebe, las facturas y compras no se emiten ni se registran. Quien lo preparó nunca lo aprueba."
    >
      <Cifras>
        {visibles.map(([k, nombre]) => (
          <Cifra key={k} etiqueta={nombre} valor={cuantos(k)} href={`/firma/${fid}/aprobaciones?ver=${k}`} activa={ver === k}
            tono={!cuantos(k) ? "neutro" : k === "devueltos" ? "peligro" : k === "mias" ? "info" : "aviso"} />
        ))}
      </Cifras>
      {cuantos(ver) === 0 ? <Vacio icono="check" titulo="No hay nada aquí" /> : (
        <ListaEstado>{ver === "descuentos" ? descuentos.map(descuento) : grupos[ver].map(linea)}</ListaEstado>
      )}
    </Pagina>
  );
}
