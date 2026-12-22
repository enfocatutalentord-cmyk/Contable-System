import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Panel } from "@/app/ui/componentes";
import { EnviarWhatsApp } from "@/app/whatsapp";
import { conEmpresa } from "@/lib/db";
import { formatosParaElegir } from "@/lib/formatos";
import { SelectorFormato } from "@/app/selector-formato";
import { puede, type Permiso } from "@/lib/permisos";
import { tipoDe } from "@/lib/tipos-solicitud";
import { cambiarEstadoSolicitud } from "../../solicitudes-acciones";
import { cargarDocumentoSolicitud, completarSolicitudAccion, usarDocumentoSolicitud } from "../../trabajo-acciones";

// El documento terminado de una solicitud con tipo (reconstrucción 5b) o que lo trae de su trámite (6a): se prepara con un formato o se carga, con él la solicitud queda
// completada y se le envía al cliente con un clic. Sin documento no se completa.
export async function DocumentoTerminado({ empresaId, firmaId, solicitudId, tipoId, estado, documentoId, hecho, faltan, permisos }: {
  empresaId: string; firmaId: string; solicitudId: string; tipoId: string | null; estado: string; documentoId: string | null; hecho: string | null; faltan: number; permisos: Permiso[];
}) {
  const documentos = await conEmpresa(empresaId, (tx) => tx<{ id: string; nombre: string; descripcion: string | null }[]>`
    SELECT id, nombre, descripcion FROM documentos
     WHERE empresa_id = ${empresaId} AND NOT eliminado AND (entidad = 'expediente' OR id = ${documentoId ?? hecho})
     ORDER BY subido_en DESC LIMIT 40`);
  const documento = documentos.find((d) => d.id === documentoId);
  const generado = hecho && hecho !== documentoId ? documentos.find((d) => d.id === hecho) : undefined;
  const registra = puede(permisos, "registrar");
  const abierta = !["completada", "entregada", "descartada", "cancelada"].includes(estado);
  const cambia = registra && !["entregada", "descartada", "cancelada"].includes(estado);
  const { formatos: plantillas, tipos: tiposDeFormatos } = cambia ? await formatosParaElegir(firmaId) : { formatos: [], tipos: [] };
  const tipo = tipoId ? await tipoDe(firmaId, tipoId) : null;
  const bajar = (d: { id: string; nombre: string }) => <a href={`/e/${empresaId}/documentos/${d.id}`}>{d.nombre}</a>;

  return (
    <Panel titulo="El documento terminado">
      {documento ? <p style={{ marginTop: 0 }}>{bajar(documento)}</p> : <p className="sub" style={{ marginTop: 0 }}>Todavía no está. Sin él la solicitud no se completa.</p>}
      {generado && cambia && (
        <div className="ui-nota ok" role="status">
          <p style={{ marginTop: 0 }}>Se generó {bajar(generado)} y quedó en el expediente. Revísalo; si le falta algo, corrígelo en Word y cárgalo aquí abajo.</p>
          <Formulario accion={usarDocumentoSolicitud.bind(null, empresaId, solicitudId)} boton="Usar este como documento terminado" className="fila">
            <input type="hidden" name="documento" value={generado.id} />
          </Formulario>
        </div>
      )}
      {documento && abierta && (
        faltan > 0
          ? <p className="ui-nota aviso">El documento ya está. Para completarla falta recibir lo que está pendiente en «Requisitos».</p>
          : registra && <Formulario accion={completarSolicitudAccion.bind(null, empresaId, solicitudId)} boton="Marcar completada" className="fila"><span /></Formulario>
      )}
      {/* Es el mismo bloque antes y después de enviar: así la ventana de WhatsApp se queda con su confirmación y su «Deshacer». */}
      {(estado === "completada" || estado === "entregada") && (
        <>
          <p className={`ui-nota ${estado === "completada" ? "aviso" : "ok"}`}>{estado === "completada" ? "Lista: falta enviársela al cliente." : "Entregada al cliente."}</p>
          <div className="fila">
            {puede(permisos, "exportar") && documento && (
              <EnviarWhatsApp empresaId={empresaId} clave="entrega_solicitud" docRef={{ tipo: "entrega_solicitud", id: solicitudId }} etiqueta={estado === "completada" ? "Enviársela por WhatsApp" : "Enviarla otra vez"} />
            )}
            {registra && estado === "completada" && <Formulario accion={cambiarEstadoSolicitud.bind(null, empresaId, solicitudId, "entregada")} boton="Ya se entregó por otro medio" className="fila boton-chico"><span /></Formulario>}
          </div>
        </>
      )}

      {cambia && (
        <details open={!documento} style={{ marginTop: 12 }}>
          <summary><strong>{documento ? "Cambiar el documento" : "Cargarlo o prepararlo"}</strong></summary>
          {puede(permisos, "adjuntar") && (
            <Formulario accion={cargarDocumentoSolicitud.bind(null, empresaId, solicitudId)} boton="Cargar el documento" className="fila">
              <label style={{ flex: "2 1 280px" }}>Archivo terminado (PDF, imagen, Word o Excel, hasta 25 MB)<input type="file" data-grande name="archivo" required accept=".pdf,.jpg,.jpeg,.png,.docx,.xlsx" /></label>
            </Formulario>
          )}
          {documentos.some((d) => d.id !== documentoId) && (
            <Formulario accion={usarDocumentoSolicitud.bind(null, empresaId, solicitudId)} boton="Usar este" className="fila">
              <label style={{ flex: "2 1 280px" }}>O uno que ya está en su expediente
                <select name="documento" required defaultValue="">
                  <option value="" disabled>Elige el documento…</option>
                  {documentos.filter((d) => d.id !== documentoId).map((d) => <option key={d.id} value={d.id}>{d.descripcion ? `${d.descripcion} · ` : ""}{d.nombre}</option>)}
                </select>
              </label>
            </Formulario>
          )}
          {plantillas.length > 0 && (
            <form method="get" action={`/firma/${firmaId}/plantillas/generar`} className="fila">
              <input type="hidden" name="empresa" value={empresaId} />
              <input type="hidden" name="solicitud" value={solicitudId} />
              <label style={{ flex: "2 1 280px" }}>O prepararlo con un formato, con los datos del cliente ya puestos
                <SelectorFormato name="plantilla" formatos={plantillas} tipos={tiposDeFormatos} inicial={tipo?.plantilla_id ?? ""} requerido />
              </label>
              <button type="submit" className="ui-boton">Abrir el formato</button>
            </form>
          )}
          <p className="sub" style={{ marginBottom: 0 }}>Los demás formatos están en <Link href={`/firma/${firmaId}/formatos`}>Formatos guardados</Link>.</p>
        </details>
      )}
    </Panel>
  );
}
