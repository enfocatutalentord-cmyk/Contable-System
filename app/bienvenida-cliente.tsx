import { Formulario } from "@/app/formulario";
import { elegirNegocio } from "@/app/firma/[fid]/bienvenida/acciones";
import { EnviarWhatsApp } from "@/app/whatsapp";
import { tiposNegocio } from "@/lib/bienvenida";
import { db } from "@/lib/db";

// La bienvenida en la ficha del cliente: su tipo de negocio y el envío con un clic (WhatsApp o correo).
export async function BienvenidaCliente({ firmaId, empresaId, editable }: { firmaId: string; empresaId: string; editable: boolean }) {
  const negocios = await tiposNegocio(firmaId);
  const [e] = await db()<{ tipo: string | null }[]>`SELECT tipo_negocio_id AS tipo FROM empresas WHERE id = ${empresaId}`;
  return (
    <div style={{ marginTop: 16 }}>
      <h3 style={{ fontSize: "1rem", marginBottom: 6 }}>Bienvenida</h3>
      {editable && negocios.length > 0 && (
        <Formulario accion={elegirNegocio.bind(null, firmaId, empresaId)} boton="Guardar el tipo" className="fila">
          <label>Tipo de negocio
            <select name="tipo_negocio" defaultValue={e?.tipo ?? ""}>
              <option value="">Sin elegir</option>
              {negocios.map((n) => <option key={n.id} value={n.id}>{n.nombre}</option>)}
            </select>
          </label>
        </Formulario>
      )}
      <EnviarWhatsApp empresaId={empresaId} clave="bienvenida_cliente" docRef={{ tipo: "bienvenida", id: empresaId }} etiqueta="Enviar la bienvenida" conCorreo />
    </div>
  );
}
