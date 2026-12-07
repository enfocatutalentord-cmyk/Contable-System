import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Pagina } from "@/app/ui/componentes";
import { accesoFirma, esUuid } from "@/lib/acceso";
import { db } from "@/lib/db";
import { revisarEliminacion } from "@/lib/eliminar-cliente";
import { cambiarActivoCliente } from "../../../../acciones";
import { eliminarClienteAccion } from "../../../../eliminar-acciones";

export const metadata = { title: "Eliminar cliente · Empire Tax & Legal" };

// Eliminar un cliente: solo sin facturas, documentos ni otro registro de trabajo. Con algo guardado se ofrece inactivarlo.
export default async function EliminarCliente({ params }: { params: Promise<{ fid: string; eid: string }> }) {
  const { fid, eid } = await params;
  await accesoFirma(fid);
  if (!esUuid(eid)) notFound();
  const [c] = await db()<{ activa: boolean; estado_cliente: string }[]>`SELECT activa, estado_cliente FROM empresas WHERE id = ${eid} AND firma_id = ${fid}`;
  if (!c) notFound();
  const { nombre, motivos } = await revisarEliminacion(fid, eid);
  const activo = c.activa && c.estado_cliente !== "retirado";

  return (
    <Pagina
      migas={[{ texto: "Administración" }, { texto: "Empresas Empire", href: `/firma/${fid}/clientes` }, { texto: "Eliminar" }]}
      titulo={`Eliminar a ${nombre}`}
    >
      <div style={{ maxWidth: 640 }}>
      {motivos.length > 0 ? (
        <div className="tarjeta">
          <p style={{ marginTop: 0 }}><strong>No se puede eliminar.</strong> Tiene:</p>
          <ul>{motivos.map((m) => <li key={m}>{m}</li>)}</ul>
          {activo ? (
            <>
              <p className="sub">Inactívalo: deja de generar iguala y avisos, y sus datos se conservan.</p>
              <Formulario accion={cambiarActivoCliente.bind(null, fid, eid, false)} boton="Inactivar" className="fila"><span /></Formulario>
            </>
          ) : <p className="sub" style={{ marginBottom: 0 }}>Ya está inactivo: no genera iguala ni avisos, y sus datos se conservan.</p>}
        </div>
      ) : (
        <div className="tarjeta">
          <p className="ui-nota aviso" style={{ marginBottom: 14 }}>
            Se borra para siempre: su ficha (socios, contactos, empleados y logo), su configuración, su historial de cambios y, si la tiene, la iguala
            sin facturar. No se puede deshacer. Queda anotado quién lo eliminó.
          </p>
          <Formulario accion={eliminarClienteAccion.bind(null, fid, eid)} boton="Eliminar para siempre" className="fila">
            <label style={{ flex: "1 1 100%" }}>Para confirmar, escribe el nombre: <strong>{nombre}</strong>
              <input name="confirmacion" required autoComplete="off" />
            </label>
          </Formulario>
        </div>
      )}
      </div>
    </Pagina>
  );
}
