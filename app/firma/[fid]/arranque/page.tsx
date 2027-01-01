import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Pagina, Panel } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";
import { armarPasos, conteosDe } from "@/lib/asistente";
import { cargarServiciosAccion, cargarTiposAccion } from "../../asistente-acciones";

export const metadata = { title: "Asistente de arranque · Empire Tax & Legal" };

// Guía paso a paso para dejar lista la firma (fase 2, entrega 13c).
export default async function Arranque({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const { firma } = await accesoFirma(fid); // solo administradoras
  const propia = firma.empresa_propia_id;
  const c = await conteosDe(fid, propia);
  const pasos = armarPasos(c, fid, propia);
  const necesarios = pasos.filter((p) => !p.opcional), listos = necesarios.filter((p) => p.hecho).length;
  return (
    <Pagina migas={[{ texto: "Administración" }, { texto: "Asistente de arranque" }]} titulo="Asistente de arranque"
      descripcion="Los pasos para dejar lista tu firma. Cada uno se marca solo cuando queda hecho.">
      <div className="ui-pila">
        <p className={`ui-nota ${listos === necesarios.length ? "ok" : ""}`}>
          {listos === necesarios.length ? "Tu firma está lista." : `Van ${listos} de ${necesarios.length} pasos.`}
        </p>
        {pasos.map((p, i) => (
          <Panel key={p.clave} titulo={`${i + 1}. ${p.titulo}`}>
            <p style={{ margin: "0 0 10px" }}>
              <Chip tono={p.hecho ? "ok" : p.opcional ? "neutro" : "aviso"}>{p.hecho ? "Listo" : p.opcional ? "Opcional" : "Pendiente"}</Chip> {p.detalle}
            </p>
            <div className="ui-acciones">
              <Link className="ui-boton chico" href={p.enlace}>{p.boton}</Link>
              {p.clave === "solicitudes" && <Link className="ui-boton chico" href={`/firma/${fid}/tipos-tramite`}>Tipos de trámite</Link>}
              {p.clave === "clientes" && <Link className="ui-boton chico" href={`/firma/${fid}/bienvenida`}>Documentos de bienvenida</Link>}
            </div>
            {p.clave === "servicios" && propia && c.servicios === 0 && (
              <Formulario accion={cargarServiciosAccion.bind(null, fid)} boton="Cargar los servicios comunes (sin precios)" className="fila"><span /></Formulario>
            )}
            {p.clave === "solicitudes" && c.tiposSolicitud === 0 && (
              <Formulario accion={cargarTiposAccion.bind(null, fid)} boton="Cargar tipos de solicitud para empezar" className="fila"><span /></Formulario>
            )}
          </Panel>
        ))}
        <p className="sub">Ya vienen cargados desde el primer día: el calendario fiscal, las tareas del mes, los mensajes, los feriados, los formatos y el trámite «Creación de empresa».</p>
      </div>
    </Pagina>
  );
}
