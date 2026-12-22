import { notFound } from "next/navigation";
import { Pagina } from "@/app/ui/componentes";
import { accesoFirma, esUuid, soloCliente } from "@/lib/acceso";
import { datosParaCobrar } from "@/lib/cobro-al-crear";
import { conEmpresa, conUsuario, db } from "@/lib/db";
import { clientesDeFirma, equipoDe } from "@/lib/firma";
import { ORIGENES_SOLICITUD } from "@/lib/formularios";
import { hoyISO } from "@/lib/montos";
import { precioPara, preciosVigentes } from "@/lib/precios";
import { tiposDe } from "@/lib/tipos-solicitud";
import { crearSolicitudAccion } from "../../../cliente-rapido-acciones";
import { PestanasSolicitudes } from "../pestanas";
import { FormularioSolicitud, type ClienteNuevaSolicitud } from "./formulario";

export const metadata = { title: "Crear solicitud · Empire Tax & Legal" };

const MANUALES = ["whatsapp", "llamada", "escrito", "formulario", "agenda"];

export default async function CrearSolicitud({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ cliente?: string; tarea?: string }> }) {
  const { fid } = await params;
  const { cliente, tarea } = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const hoy = hoyISO();
  const lista = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => !c.propia && c.estado_cliente !== "retirado");
  const [equipo, tipos, cobrar, [f]] = await Promise.all([
    equipoDe(fid), tiposDe(fid), datosParaCobrar(fid, usuario.id, firma.administrador),
    db()<{ propia: string | null }[]>`SELECT empresa_propia_id AS propia FROM firmas WHERE id = ${fid}`,
  ]);

  // El precio de la lista según la categoría de cada cliente, para que salga puesto al elegirlo.
  const precios = new Map<string, Record<string, string>>();
  if (cobrar && f?.propia) {
    await conEmpresa(f.propia, async (tx) => {
      const categorias = await tx<{ empresa: string; categoria: string | null }[]>`
        SELECT empresa_vinculada_id AS empresa, categoria_vigente(clientes) AS categoria FROM clientes WHERE empresa_vinculada_id IS NOT NULL`;
      const vigentes = await preciosVigentes(tx, hoy);
      const servicios = await tx<{ id: string; precio: string }[]>`SELECT id, precio::text FROM servicios WHERE activo`;
      for (const c of categorias) {
        precios.set(c.empresa, Object.fromEntries(servicios.map((s) => [s.id, precioPara(s.precio, vigentes.get(s.id), c.categoria).precio]).filter(([, p]) => Number(p) > 0)));
      }
    });
  }
  const clientes: ClienteNuevaSolicitud[] = await Promise.all(lista.map(async (c) => {
    const [p] = await conEmpresa(c.id, (tx) => tx<{ nombre: string; telefono: string | null }[]>`
      SELECT nombre, COALESCE(NULLIF(whatsapp, ''), telefono) AS telefono FROM contactos_empresa ORDER BY rol <> 'principal' LIMIT 1`);
    return { id: c.id, nombre: c.nombre, contacto: p?.nombre ?? "", telefono: p?.telefono ?? "", precios: precios.get(c.id) ?? {} };
  }));

  // Desde un pendiente de la agenda: viene con lo que ya se anotó ahí.
  const [t] = tarea && esUuid(tarea) ? await conUsuario(usuario.id, (tx) => tx<{ titulo: string; detalle: string | null; empresa_id: string | null; contacto: string | null; telefono: string | null; hasta: string }[]>`
    SELECT titulo, detalle, empresa_id, contacto_nombre AS contacto, contacto_telefono AS telefono, to_char(hasta, 'YYYY-MM-DD') AS hasta
      FROM tareas WHERE id = ${tarea} AND firma_id = ${fid} AND estado <> 'hecha'`) : [];
  const elegido = t?.empresa_id ?? cliente ?? "";

  return (
    <Pagina migas={[{ texto: "Firma", href: `/firma/${fid}` }, { texto: "Solicitudes", href: `/firma/${fid}/solicitudes` }, { texto: "Crear solicitud" }]} titulo="Crear solicitud">
      <PestanasSolicitudes fid={fid} actual="nueva" administrador={firma.administrador} />
      <FormularioSolicitud
        accion={crearSolicitudAccion.bind(null, fid)} clientes={clientes} equipo={equipo} yo={usuario.id} crearClientes={firma.crear_clientes} cobrar={cobrar}
        tipos={tipos.map((x) => ({ nombre: x.nombre, servicioId: x.servicio_id, responsableId: x.responsable_id, requisitos: x.requisitos }))}
        origenes={MANUALES.map((k) => [k, ORIGENES_SOLICITUD[k]])}
        inicial={{
          cliente: lista.some((c) => c.id === elegido) ? elegido : "", servicio: "", detalle: t ? [t.titulo, t.detalle].filter(Boolean).join("\n") : "",
          contacto: t?.contacto ?? "", telefono: t?.telefono ?? "", fecha: t && t.hasta >= hoy ? t.hasta : "", origen: t ? "agenda" : "whatsapp", tarea: t ? tarea! : "",
        }}
      />
    </Pagina>
  );
}
