import { nuevaEmpresa } from "@/app/acciones-cuenta";
import { CamposCondiciones } from "@/app/campos-condiciones";
import { CamposFicha } from "@/app/campos-ficha";
import { CamposLlegada } from "@/app/campos-llegada";
import { Formulario } from "@/app/formulario";
import { Pagina } from "@/app/ui/componentes";
import { redirect } from "next/navigation";
import { accesoFirma } from "@/lib/acceso";
import { tiposNegocio } from "@/lib/bienvenida";
import { conEmpresa } from "@/lib/db";
import { hoyISO } from "@/lib/montos";

export const metadata = { title: "Nuevo cliente · Empire Tax & Legal" };

export default async function NuevoCliente({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  // Crear clientes ya no es solo de la administradora (rediseño R6): basta la casilla «Crear clientes» de la persona.
  const { firma } = await accesoFirma(fid, false);
  if (!firma.crear_clientes) redirect(`/firma/${fid}?sin_permiso=1`);
  // Las condiciones llevan precios: las pone la administración (rediseño por menú, entrega B).
  const propia = firma.administrador ? firma.empresa_propia_id : null;
  const servicios = propia ? await conEmpresa(propia, (tx) => tx<{ id: string; nombre: string; precio: string }[]>`
    SELECT id, nombre, precio::text FROM servicios WHERE activo AND NOT pago_sistema ORDER BY nombre`) : [];
  const negocios = await tiposNegocio(fid);
  return (
    <Pagina
      migas={[{ texto: "Clientes" }, { texto: "Nuevo cliente" }]}
      titulo="Nuevo cliente"
      descripcion="Primero el tipo y los datos generales. Al crearlo se abre su ficha para seguir con sociedad, contactos, operaciones y documentos."
      aLaVista
    >
      <div className="tarjeta" style={{ maxWidth: 900 }}>
        <Formulario accion={nuevaEmpresa.bind(null, fid)} boton="Crear cliente" className="">
          <CamposLlegada />
          <CamposFicha />
          <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <input type="checkbox" name="repetido_ok" style={{ minHeight: 0 }} /> Crear aunque se parezca a un cliente que ya existe
          </label>
          {negocios.length > 0 && (
            <label>Tipo de negocio
              <select name="tipo_negocio" defaultValue="">
                <option value="">Sin elegir</option>
                {negocios.map((n) => <option key={n.id} value={n.id}>{n.nombre}</option>)}
              </select>
              <small className="sub">Su bienvenida lleva la lista de gastos de ese tipo.</small>
            </label>
          )}
          {firma.administrador && <CamposCondiciones hayPropia={!!propia} servicios={servicios} hoy={hoyISO()} />}
        </Formulario>
      </div>
    </Pagina>
  );
}
