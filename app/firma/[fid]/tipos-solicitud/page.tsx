import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";
import { db } from "@/lib/db";
import { equipoDe } from "@/lib/firma";
import { serviciosDeLaFirma } from "@/lib/formularios";
import { formatosParaElegir } from "@/lib/formatos";
import { SelectorFormato } from "@/app/selector-formato";
import { requisitosEnTexto, tiposDe, type TipoSolicitud } from "@/lib/tipos-solicitud";
import { cambiarActivoTipoAccion, guardarTipoAccion, unirTiposAccion } from "../../tipos-solicitud-acciones";
import { PestanasSolicitudes } from "../solicitudes/pestanas";

export const metadata = { title: "Tipos de solicitud · Empire Tax & Legal" };

// Los tipos de solicitud de la firma (reconstrucción 5b): cada uno dice a quién le toca, qué se le pide al cliente, con qué mensaje y con qué formato.
export default async function TiposDeSolicitud({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const { firma } = await accesoFirma(fid);
  const [{ propia }] = await db()<{ propia: string | null }[]>`SELECT empresa_propia_id AS propia FROM firmas WHERE id = ${fid}`;
  const [tipos, equipo, { formatos: plantillas, tipos: tiposDeFormatos }, servicios] = await Promise.all([
    tiposDe(fid, true), equipoDe(fid), formatosParaElegir(fid), propia ? serviciosDeLaFirma(propia) : Promise.resolve([]),
  ]);
  const activos = tipos.filter((t) => t.activo);
  const quitados = tipos.filter((t) => !t.activo);

  const campos = (t?: TipoSolicitud) => (
    <>
      <label style={{ flex: "2 1 260px" }}>Nombre del tipo<input name="nombre" required maxLength={120} defaultValue={t?.nombre} placeholder="Ej.: Carta laboral" /></label>
      <label style={{ flex: "1 1 200px" }}>Quién la trabaja
        <select name="responsable" defaultValue={t?.responsable_id ?? ""}>
          <option value="">Quien la anote</option>
          {equipo.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
        </select>
      </label>
      <label style={{ flex: "1 1 240px" }}>Servicio del catálogo (para su precio)
        <select name="servicio" defaultValue={t?.servicio_id ?? ""}>
          <option value="">Ninguno</option>
          {servicios.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
        </select>
      </label>
      <label style={{ flex: "1 1 240px" }}>Formato de Word que se usa
        <SelectorFormato name="plantilla" formatos={plantillas} tipos={tiposDeFormatos} inicial={t?.plantilla_id ?? ""} opcional />
      </label>
      <label style={{ flex: "1 1 100%" }}>Qué se le pide al cliente (uno por línea; agrega «(opcional)» al que no sea obligatorio)
        <textarea name="requisitos" rows={4} defaultValue={t ? requisitosEnTexto(t.requisitos) : ""} placeholder={"Cédula del solicitante\nÚltimos 3 estados de cuenta\nLogo de la empresa (opcional)"} />
      </label>
      <label style={{ flex: "1 1 100%" }}>Mensaje para pedírselo (vacío = el predeterminado). Se llenan solos [nombre], [servicio] y [requisitos]
        <textarea name="mensaje" rows={4} maxLength={2000} defaultValue={t?.mensaje ?? ""}
          placeholder={"Buenos días, [nombre]. Para preparar su [servicio] necesitamos:\n[requisitos]"} />
      </label>
    </>
  );

  return (
    <Pagina
      migas={[{ texto: "Firma", href: `/firma/${fid}` }, { texto: "Solicitudes", href: `/firma/${fid}/solicitudes` }, { texto: "Configuración" }]}
      titulo="Configuración de solicitudes"
      descripcion="Lo que más piden los clientes, definido una vez: a quién le toca, qué se le pide y con qué mensaje. Una solicitud con tipo no se completa sin su documento."
    >
      <PestanasSolicitudes fid={fid} actual="config" administrador={firma.administrador} />
      <div className="ui-pila">
        <details className="ui-panel" open={activos.length === 0}>
          <summary><strong>Nuevo tipo</strong></summary>
          <div className="cuerpo"><Formulario accion={guardarTipoAccion.bind(null, fid, null)} boton="Crear el tipo" className="fila">{campos()}</Formulario></div>
        </details>

        {activos.length === 0 ? (
          <div className="ui-panel"><Vacio icono="mas" titulo="Todavía no hay tipos" texto="Crea el primero: por ejemplo, una carta o un estado financiero." /></div>
        ) : activos.map((t) => (
          <details key={t.id} className="ui-panel">
            <summary>
              <strong>{t.nombre}</strong>
              <span className="sub"> · {t.responsable ?? "quien la anote"} · {t.requisitos.length === 1 ? "1 requisito" : `${t.requisitos.length} requisitos`}{t.plantilla ? ` · formato ${t.plantilla}` : ""}</span>
              {t.mensaje && <> <Chip tono="info">Mensaje propio</Chip></>}
            </summary>
            <div className="cuerpo">
              <Formulario accion={guardarTipoAccion.bind(null, fid, t.id)} boton="Guardar los cambios" className="fila">{campos(t)}</Formulario>
              <Formulario accion={cambiarActivoTipoAccion.bind(null, fid, t.id, false)} boton="Quitar este tipo" className="fila boton-chico"><span /></Formulario>
            </div>
          </details>
        ))}

        {activos.length > 1 && (
          <details className="ui-panel">
            <summary><strong>Unir dos tipos</strong><span className="sub"> · para los que quedaron repetidos al escribirlos</span></summary>
            <div className="cuerpo">
              <Formulario accion={unirTiposAccion.bind(null, fid)} boton="Unirlos" className="fila">
                <label>Este sobra<select name="sobra" required defaultValue=""><option value="" disabled>Elige</option>{activos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}</select></label>
                <label>Se queda este<select name="queda" required defaultValue=""><option value="" disabled>Elige</option>{activos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}</select></label>
              </Formulario>
              <p className="sub">Las solicitudes del que sobra pasan al que se queda, y el que sobra se quita.</p>
            </div>
          </details>
        )}

        {quitados.length > 0 && (
          <Panel titulo="Quitados">
            {quitados.map((t) => (
              <div key={t.id} className="fila" style={{ justifyContent: "space-between" }}>
                <span>{t.nombre}</span>
                <Formulario accion={cambiarActivoTipoAccion.bind(null, fid, t.id, true)} boton="Devolver" className="fila boton-chico"><span /></Formulario>
              </div>
            ))}
          </Panel>
        )}
        <p className="sub">Los mensajes predeterminados para pedir requisitos y para entregar se cambian en <Link href={`/firma/${fid}/mensajes`}>Mensajes predeterminados</Link>.</p>
      </div>
    </Pagina>
  );
}
