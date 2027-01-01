import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Pagina } from "@/app/ui/componentes";
import { conEmpresa } from "@/lib/db";
import { MODALIDADES, talleresDe } from "@/lib/talleres";
import { activarTallerAccion, eliminarTallerAccion, guardarTallerAccion } from "../../../../talleres-acciones";
import { empireDe, SinEmpire } from "../../comun";

export const metadata = { title: "Taller · Configuración · Empire Tax & Legal" };

export default async function TallerConfig({ params }: { params: Promise<{ fid: string; tid: string }> }) {
  const { fid, tid } = await params;
  const nuevo = tid === "nuevo";
  const empresaId = await empireDe(fid, ...(nuevo ? [] : [tid]));
  const base = `/firma/${fid}/talleres`;
  if (!empresaId) return <SinEmpire migas={[{ texto: "Laboratorio de Imperios" }]} titulo="Taller" />;
  const t = nuevo ? null : (await conEmpresa(empresaId, (tx) => talleresDe(tx, tid)))[0];
  if (!nuevo && !t) notFound();
  const titulo = t?.nombre ?? "Crear taller";
  return (
    <Pagina migas={[{ texto: "Laboratorio de Imperios" }, { texto: "Configuración de talleres", href: `${base}/configuracion` }, { texto: titulo }]} titulo={titulo}>
      <div className="ui-panel"><div className="cuerpo">
        <Formulario accion={guardarTallerAccion.bind(null, fid, t?.id ?? null)} boton={t ? "Guardar" : "Crear taller"}>
          <label>Nombre<input name="nombre" defaultValue={t?.nombre} maxLength={120} /></label>
          <label>Descripción<textarea name="descripcion" defaultValue={t?.descripcion ?? ""} maxLength={2000} rows={3} /></label>
          <label>Descripción corta para el certificado<input name="descripcion_certificado" defaultValue={t?.descripcion_certificado ?? ""} maxLength={300} /></label>
          <fieldset className="fechas-taller">
            <legend>Modalidades</legend>
            {Object.entries(MODALIDADES).map(([k, v]) => <label key={k} className="casilla"><input type="checkbox" name="modalidades" value={k} defaultChecked={t?.modalidades.includes(k)} style={{ width: "auto" }} /> {v}</label>)}
          </fieldset>
          <label>Cantidad de sesiones<input name="sesiones" type="number" min={1} max={60} defaultValue={t?.sesiones ?? 1} /></label>
          <label>Duración de cada sesión<input name="duracion" defaultValue={t?.duracion ?? ""} maxLength={80} placeholder="3 horas" /></label>
          <label>Días y horario de costumbre<input name="horario" defaultValue={t?.horario ?? ""} maxLength={120} placeholder="Sábados de 9:00 a. m. a 12:00 m." /></label>
          <label>Cupo<input name="cupo" type="number" min={0} max={10000} defaultValue={t?.cupo ?? 0} /></label>
          <label>Precio base<input name="precio_base" inputMode="decimal" defaultValue={t?.precio_base ?? ""} /></label>
          <label className="casilla"><input type="checkbox" name="publicar_web" value="si" defaultChecked={t?.publicar_web} style={{ width: "auto" }} /> Publicar en la web (cuando se conecte la web)</label>
        </Formulario>
      </div></div>
      {t && (
        <div className="fila acciones-secundarias" style={{ marginTop: 14 }}>
          <Formulario accion={activarTallerAccion.bind(null, fid, t.id, !t.activo)} boton={t.activo ? "Inactivar" : "Activar"} className="fila"><span /></Formulario>
          {t.ediciones === 0 && <Formulario accion={eliminarTallerAccion.bind(null, fid, t.id)} boton="Eliminar" className="fila"><span /></Formulario>}
        </div>
      )}
    </Pagina>
  );
}
