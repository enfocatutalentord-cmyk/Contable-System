import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";
import { plantillasDeFirma } from "@/lib/plantillas-documento";
import { requisitosEnTexto } from "@/lib/tipos-solicitud";
import { tiposDeTramite, type TipoTramite } from "@/lib/tipos-tramite";
import { pideDocumento } from "@/lib/tramites-pasos";
import { INSTITUCIONES } from "@/lib/tramites";
import { cambiarActivoTipoTramiteAccion, guardarTipoTramiteAccion } from "../../tipos-tramite-acciones";
import { PasosDelTipo } from "./pasos-del-tipo";

export const metadata = { title: "Tipos de trámite · Empire Tax & Legal" };

const cuantos = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

// Los tipos de trámite de la firma (reconstrucción 6a): pasos con sus tiempos, qué documento pide cada uno y qué se le pide al cliente.
export default async function TiposDeTramite({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  await accesoFirma(fid);
  const [tipos, plantillas] = await Promise.all([tiposDeTramite(fid, true), plantillasDeFirma(fid)]);
  const formatos = plantillas.map((p) => ({ id: p.id, nombre: p.nombre }));
  const activos = tipos.filter((t) => t.activo);
  const quitados = tipos.filter((t) => !t.activo);

  const campos = (t?: TipoTramite) => (
    <>
      <label style={{ flex: "2 1 260px" }}>Nombre del tipo<input name="nombre" required maxLength={120} defaultValue={t?.nombre} placeholder="Ej.: Cambio de correo en la DGII" /></label>
      <label style={{ flex: "1 1 200px" }}>Institución
        <select name="institucion" defaultValue={t?.institucion ?? "otra"}>
          {Object.entries(INSTITUCIONES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
      <label style={{ width: 220 }}>Tiempo estimado (días laborables)<input name="dias" type="number" min={1} max={365} defaultValue={t?.dias_estimados ?? ""} /></label>
      <PasosDelTipo pasos={t?.pasos ?? []} formatos={formatos} />
      <label style={{ flex: "1 1 100%", flexDirection: "row", alignItems: "center", gap: 6 }}>
        <input type="checkbox" name="sin_definitivo" defaultChecked={t ? !t.entrega_documento : false} style={{ minHeight: 0 }} /> Al final no entrega documento (se completa sin definitivo)
      </label>
      <label style={{ flex: "1 1 100%", flexDirection: "row", alignItems: "center", gap: 6 }}>
        <input type="checkbox" name="crea_empresa" defaultChecked={t ? t.crea_empresa : false} style={{ minHeight: 0 }} /> Crea una empresa nueva (nombre provisional y nombre aprobado; al completarlo queda como cliente por trabajo)
      </label>
      <label style={{ flex: "1 1 100%" }}>Qué se le pide al cliente (uno por línea; agrega «(opcional)» al que no sea obligatorio)
        <textarea name="requisitos" rows={4} defaultValue={t ? requisitosEnTexto(t.requisitos) : ""} placeholder={"Cédula del representante\nCorreo nuevo\nPoder (opcional)"} />
      </label>
      <label style={{ flex: "1 1 100%" }}>Mensaje para pedírselo (vacío = el predeterminado). Se llenan solos [nombre], [servicio] y [requisitos]
        <textarea name="mensaje" rows={4} maxLength={2000} defaultValue={t?.mensaje ?? ""}
          placeholder={"Buenos días, [nombre]. Para su trámite «[servicio]» necesitamos:\n[requisitos]"} />
      </label>
    </>
  );

  return (
    <Pagina
      migas={[{ texto: "Documentos y trámites" }, { texto: "Trámites abiertos", href: `/firma/${fid}/tramites` }, { texto: "Tipos de trámite" }]}
      titulo="Tipos de trámite"
      descripcion="Cada trámite definido una vez: sus pasos con sus tiempos, qué documento pide cada uno y qué se le pide al cliente. Al crear un trámite de un tipo, los pasos van en orden y no se cierran sin su documento."
      acciones={<Link className="ui-boton" href={`/firma/${fid}/tramites`}>Ver los trámites</Link>}
    >
      <div className="ui-pila">
        <details className="ui-panel" open={activos.length === 0}>
          <summary><strong>Nuevo tipo</strong></summary>
          <div className="cuerpo"><Formulario accion={guardarTipoTramiteAccion.bind(null, fid, null)} boton="Crear el tipo" className="fila">{campos()}</Formulario></div>
        </details>

        {activos.length === 0 ? (
          <div className="ui-panel"><Vacio icono="documento" titulo="Todavía no hay tipos" texto="Crea el primero con sus pasos." /></div>
        ) : activos.map((t) => (
          <details key={t.id} className="ui-panel">
            <summary>
              <strong>{t.nombre}</strong>
              <span className="sub">
                {" "}· {cuantos(t.pasos.length, "paso", "pasos")} · {t.pasos.filter(pideDocumento).length} con documento
                {t.requisitos.length > 0 && ` · ${cuantos(t.requisitos.length, "requisito", "requisitos")}`}
                {t.dias_estimados ? ` · ${cuantos(t.dias_estimados, "día laborable", "días laborables")}` : ""}
              </span>
              {!t.dias_estimados && <> <Chip tono="aviso">Sin tiempo estimado</Chip></>}
              {t.mensaje && <> <Chip tono="info">Mensaje propio</Chip></>}
              {!t.entrega_documento && <> <Chip tono="neutro">No entrega documento</Chip></>}
              {t.crea_empresa && <> <Chip tono="info">Crea una empresa</Chip></>}
            </summary>
            <div className="cuerpo">
              <Formulario accion={guardarTipoTramiteAccion.bind(null, fid, t.id)} boton="Guardar los cambios" className="fila">{campos(t)}</Formulario>
              <Formulario accion={cambiarActivoTipoTramiteAccion.bind(null, fid, t.id, false)} boton="Quitar este tipo" className="fila boton-chico"><span /></Formulario>
            </div>
          </details>
        ))}

        {quitados.length > 0 && (
          <Panel titulo="Quitados">
            {quitados.map((t) => (
              <div key={t.id} className="fila" style={{ justifyContent: "space-between" }}>
                <span>{t.nombre}</span>
                <Formulario accion={cambiarActivoTipoTramiteAccion.bind(null, fid, t.id, true)} boton="Devolver" className="fila boton-chico"><span /></Formulario>
              </div>
            ))}
          </Panel>
        )}
        <p className="sub">
          Cambiar un tipo no cambia los trámites que ya se crearon. Los formatos de Word salen de <Link href={`/firma/${fid}/plantillas`}>Documentos y plantillas</Link> y el mensaje predeterminado para
          pedir requisitos se cambia en <Link href={`/firma/${fid}/mensajes`}>Mensajes predeterminados</Link>.
        </p>
      </div>
    </Pagina>
  );
}
