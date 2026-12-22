import { notFound } from "next/navigation";
import { CamposCondiciones } from "@/app/campos-condiciones";
import { CamposFicha } from "@/app/campos-ficha";
import { CamposLlegada } from "@/app/campos-llegada";
import { Pagina } from "@/app/ui/componentes";
import { accesoFirma, esUuid, soloCliente } from "@/lib/acceso";
import { datosParaCobrar } from "@/lib/cobro-al-crear";
import { conEmpresa, db } from "@/lib/db";
import { clientesDeFirma, equipoDe } from "@/lib/firma";
import { hoyISO } from "@/lib/montos";
import { precioPara, preciosVigentes } from "@/lib/precios";
import { requisitosEnTexto } from "@/lib/tipos-solicitud";
import { tiposDeTramite } from "@/lib/tipos-tramite";
import { INSTITUCIONES } from "@/lib/tramites";
import { crearTramiteAccion } from "../../../tramites-acciones";
import { PestanasTramites } from "../pestanas";
import { FormularioTramite, type ClienteNuevoTramite } from "./formulario";

export const metadata = { title: "Crear trámite · Empire Tax & Legal" };

export default async function CrearTramite({ params, searchParams }: {
  params: Promise<{ fid: string }>; searchParams: Promise<{ cliente?: string; nombre?: string; solicitud?: string }>;
}) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const hoy = hoyISO();
  const lista = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => !c.propia && c.estado_cliente !== "retirado");
  const [equipo, tipos, cobrar, [f]] = await Promise.all([
    equipoDe(fid), tiposDeTramite(fid), datosParaCobrar(fid, usuario.id, firma.administrador),
    db()<{ propia: string | null }[]>`SELECT empresa_propia_id AS propia FROM firmas WHERE id = ${fid}`,
  ]);

  // El precio de la lista según la categoría de cada cliente, y los servicios para las condiciones de un cliente nuevo.
  const precios = new Map<string, Record<string, string>>();
  let servicios: { id: string; nombre: string; precio: string }[] = [];
  if (f?.propia && (cobrar || (firma.administrador && firma.crear_clientes))) {
    await conEmpresa(f.propia, async (tx) => {
      const vigentes = await preciosVigentes(tx, hoy);
      const todos = await tx<{ id: string; nombre: string; precio: string; pago_sistema: boolean }[]>`SELECT id, nombre, precio::text, pago_sistema FROM servicios WHERE activo ORDER BY nombre`;
      servicios = todos.filter((s) => !s.pago_sistema).map((s) => ({ id: s.id, nombre: s.nombre, precio: s.precio }));
      if (!cobrar) return;
      const categorias = await tx<{ empresa: string; categoria: string | null }[]>`
        SELECT empresa_vinculada_id AS empresa, categoria_vigente(clientes) AS categoria FROM clientes WHERE empresa_vinculada_id IS NOT NULL`;
      for (const c of categorias) {
        precios.set(c.empresa, Object.fromEntries(todos.map((s) => [s.id, precioPara(s.precio, vigentes.get(s.id), c.categoria).precio]).filter(([, p]) => Number(p) > 0)));
      }
    });
  }
  const clientes: ClienteNuevoTramite[] = await Promise.all(lista.map(async (c) => {
    const [p] = await conEmpresa(c.id, (tx) => tx<{ nombre: string; telefono: string | null }[]>`
      SELECT nombre, COALESCE(NULLIF(whatsapp, ''), telefono) AS telefono FROM contactos_empresa ORDER BY rol <> 'principal' LIMIT 1`);
    return { id: c.id, nombre: c.nombre, contacto: p?.nombre ?? "", telefono: p?.telefono ?? "", precios: precios.get(c.id) ?? {} };
  }));
  const condiciones = firma.administrador ? { hayPropia: !!(firma.crear_clientes && f?.propia), servicios } : null;

  return (
    <Pagina migas={[{ texto: "Firma", href: `/firma/${fid}` }, { texto: "Trámites", href: `/firma/${fid}/tramites` }, { texto: "Crear trámite" }]} titulo="Crear trámite">
      <PestanasTramites fid={fid} actual="nuevo" administrador={firma.administrador} />
      <FormularioTramite
        accion={crearTramiteAccion.bind(null, fid)} clientes={clientes} equipo={equipo} yo={usuario.id} crearClientes={firma.crear_clientes} cobrar={cobrar}
        instituciones={INSTITUCIONES} hoy={hoy}
        plantillas={tipos.map((t) => ({ nombre: t.nombre, institucion: t.institucion, dias: t.dias_estimados, pasos: t.pasos, requisitos: requisitosEnTexto(t.requisitos),
          entregaDocumento: t.entrega_documento, creaEmpresa: t.crea_empresa, servicioId: t.servicio_id }))}
        inicial={{ cliente: lista.some((c) => c.id === sp.cliente) ? sp.cliente! : "", nombre: (sp.nombre ?? "").slice(0, 120), solicitud: esUuid(sp.solicitud ?? "") ? sp.solicitud! : "" }}
        completo={<><CamposFicha prefijo="cli_" /><CamposLlegada />{condiciones && <CamposCondiciones {...condiciones} hoy={hoy} />}</>}
      />
    </Pagina>
  );
}
