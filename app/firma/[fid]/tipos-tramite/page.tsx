import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoFirma } from "@/lib/acceso";
import { db } from "@/lib/db";
import { serviciosDeLaFirma } from "@/lib/formularios";
import { hoyISO, verFecha } from "@/lib/montos";
import { formatosParaElegir } from "@/lib/formatos";
import { requisitosEnTexto } from "@/lib/tipos-solicitud";
import { tiposDeTramite, type TipoTramite } from "@/lib/tipos-tramite";
import { INSTITUCIONES } from "@/lib/tramites";
import { cambiarActivoTipoTramiteAccion, guardarTipoTramiteAccion } from "../../tipos-tramite-acciones";
import { agregarFeriadoAccion, quitarFeriadoAccion } from "../../tramites-acciones";
import { PestanasTramites } from "../tramites/pestanas";
import { PasosDelTipo } from "./pasos-del-tipo";

export const metadata = { title: "Configuración de trámites · Empire Tax & Legal" };

const cuantos = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

// Los tipos de trámite de la firma (reconstrucción 6a): pasos con sus tiempos, qué documento pide cada uno y qué se le pide al cliente.
export default async function TiposDeTramite({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  await accesoFirma(fid);
  const [tipos, { formatos, tipos: tiposDeFormatos }] = await Promise.all([tiposDeTramite(fid, true), formatosParaElegir(fid)]);
  const [[f], feriados] = await Promise.all([
    db()<{ propia: string | null }[]>`SELECT empresa_propia_id AS propia FROM firmas WHERE id = ${fid}`,
    db()<{ fecha: string; nombre: string }[]>`SELECT to_char(fecha, 'YYYY-MM-DD') AS fecha, nombre FROM feriados WHERE firma_id = ${fid} AND fecha >= ${hoyISO()}::date - 31 ORDER BY fecha`,
  ]);
  const servicios = f?.propia ? await serviciosDeLaFirma(f.propia) : [];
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
      {servicios.length > 0 && (
        <label style={{ flex: "1 1 240px" }}>Servicio del catálogo con que se cobra
          <select name="servicio" defaultValue={t?.servicio_id ?? ""}>
            <option value="">Sin elegir</option>
            {servicios.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
          </select>
        </label>
      )}
      <PasosDelTipo pasos={t?.pasos ?? []} formatos={formatos} tiposDeFormato={tiposDeFormatos} />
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
      migas={[{ texto: "Trámites", href: `/firma/${fid}/tramites` }, { texto: "Configuración" }]}
      titulo="Configuración de trámites"
      descripcion="Las plantillas de los trámites que se hacen seguido (pasos, tiempos, qué se le pide al cliente y con qué servicio se cobra) y los feriados. Al crear un trámite se elige la plantilla y todo sale solo."
    >
      <PestanasTramites fid={fid} actual="config" administrador />
      <div className="ui-pila">
        <details className="ui-panel" open={activos.length === 0}>
          <summary><strong>Nueva plantilla</strong></summary>
          <div className="cuerpo"><Formulario accion={guardarTipoTramiteAccion.bind(null, fid, null)} boton="Crear la plantilla" className="fila">{campos()}</Formulario></div>
        </details>

        {activos.length === 0 ? (
          <div className="ui-panel"><Vacio icono="documento" titulo="Todavía no hay plantillas" texto="Crea la primera con sus pasos." /></div>
        ) : activos.map((t) => (
          <details key={t.id} className="ui-panel">
            <summary>
              <strong>{t.nombre}</strong>
              <span className="sub">
                {" "}· {cuantos(t.pasos.length, "paso", "pasos")}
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
              <Formulario accion={cambiarActivoTipoTramiteAccion.bind(null, fid, t.id, false)} boton="Quitar esta plantilla" className="fila boton-chico"><span /></Formulario>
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
        <Panel titulo="Feriados" total={feriados.length}>
          <p className="sub" style={{ marginTop: 0 }}><Icono nombre="calendario" /> Para contar los días laborables (lunes a viernes). Vienen los de 2026 del Ministerio de Trabajo; agrega los de 2027 cuando se publiquen.</p>
          <ul style={{ margin: "0 0 12px", paddingLeft: 18 }}>
            {feriados.map((x) => (
              <li key={x.fecha} className="fila" style={{ alignItems: "center", gap: 8 }}>
                <span>{verFecha(x.fecha)} · {x.nombre}</span>
                <Formulario accion={quitarFeriadoAccion.bind(null, fid, x.fecha)} boton="Quitar" className="fila boton-chico"><></></Formulario>
              </li>
            ))}
          </ul>
          <Formulario accion={agregarFeriadoAccion.bind(null, fid)} boton="Agregar feriado" className="fila">
            <label>Fecha<input type="date" name="fecha" required /></label>
            <label style={{ flex: "2 1 240px" }}>Nombre<input name="nombre" required maxLength={120} placeholder="Ej.: Año Nuevo" /></label>
          </Formulario>
        </Panel>
        <p className="sub">
          Cambiar una plantilla no cambia los trámites que ya se crearon. Los formatos de Word salen de <Link href={`/firma/${fid}/plantillas/configuracion`}>Documentos › plantillas</Link> y el mensaje predeterminado para
          pedir requisitos se cambia en <Link href={`/firma/${fid}/mensajes`}>Mensajes predeterminados</Link>.
        </p>
      </div>
    </Pagina>
  );
}
