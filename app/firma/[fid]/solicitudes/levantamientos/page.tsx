import Link from "next/link";
import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Chip, ListaEstado, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { SelectorClienteRapido } from "@/app/selector-cliente-rapido";
import { accesoFirma, soloCliente } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { clientesDeFirma } from "@/lib/firma";
import { ESTADOS_FORMULARIO } from "@/lib/formularios";
import { iniciarLevantamientoAccion } from "../../../cliente-rapido-acciones";
import { PestanasSolicitudes } from "../pestanas";

export const metadata = { title: "Levantamientos · Empire Tax & Legal" };

// Los levantamientos contables van aparte de las solicitudes (rediseño, entrega 4).
export default async function Levantamientos({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => !c.propia);
  const lista = (await Promise.all(clientes.map(async (c) => (await conEmpresa(c.id, (tx) => tx<{ id: string; estado: string; modo: string; creado: Date }[]>`
    SELECT id, estado, modo, creado FROM formularios WHERE tipo = 'levantamiento' AND estado <> 'descartado'`)).map((f) => ({ c, f })))))
    .flat().sort((a, b) => Number(b.f.estado === "recibido") - Number(a.f.estado === "recibido") || b.f.creado.getTime() - a.f.creado.getTime());

  return (
    <Pagina migas={[{ texto: "Firma", href: `/firma/${fid}` }, { texto: "Solicitudes", href: `/firma/${fid}/solicitudes` }, { texto: "Levantamientos" }]} titulo="Levantamientos">
      <PestanasSolicitudes fid={fid} actual="levantamientos" administrador={firma.administrador} />
      <div className="ui-pila">
        <Panel titulo="Nuevo levantamiento contable">
          <p className="sub">Elige el cliente o créalo aquí. Sigues a su pantalla para mandarle el enlace del formulario por WhatsApp. Si es nuevo queda como prospecto.</p>
          <Formulario accion={iniciarLevantamientoAccion.bind(null, fid)} boton="Crear el levantamiento" className="fila">
            <SelectorClienteRapido clientes={clientes.map((c) => ({ id: c.id, nombre: c.nombre }))} crearClientes={firma.crear_clientes} />
            <label>Levantamiento<select name="modo" defaultValue="completo"><option value="completo">Completo (con anexos y estado inicial)</option><option value="simple">Simple (datos, ingresos, nómina y necesidades)</option></select></label>
          </Formulario>
        </Panel>
        {lista.length === 0 ? (
          <div className="ui-panel"><Vacio icono="info" titulo="Todavía no hay levantamientos" /></div>
        ) : (
          <div className="ui-panel">
            <ListaEstado>
              {lista.map(({ c, f }) => (
                <li key={f.id} className={`t-${f.estado === "recibido" ? "aviso" : f.estado === "aceptado" ? "ok" : "neutro"}`}>
                  <Link className="ui-linea" href={f.estado === "pendiente" ? `/e/${c.id}/solicitudes` : `/e/${c.id}/solicitudes/levantamiento/${f.id}`}>
                    <span className="nombre">{c.nombre}</span>
                    <span className="que">{f.modo === "simple" ? "Simple" : "Completo"}</span>
                    <Chip tono={f.estado === "recibido" ? "aviso" : f.estado === "aceptado" ? "ok" : "neutro"}>{ESTADOS_FORMULARIO[f.estado]}</Chip>
                    <span className="fin">{f.creado.toLocaleDateString("es-DO", { timeZone: "America/Santo_Domingo" })}</span>
                  </Link>
                </li>
              ))}
            </ListaEstado>
          </div>
        )}
      </div>
    </Pagina>
  );
}
