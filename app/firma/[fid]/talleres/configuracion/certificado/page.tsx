import { Formulario } from "@/app/formulario";
import { Pagina } from "@/app/ui/componentes";
import { conEmpresa, db } from "@/lib/db";
import { reglasDe } from "@/lib/talleres";
import { guardarCertificadoAccion } from "../../../../aula-acciones";
import { empireDe, SinEmpire } from "../../comun";
import { ImagenSinFondo } from "./imagen";

export const metadata = { title: "Certificado · Empire Tax & Legal" };

export default async function ConfigCertificado({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const empresaId = await empireDe(fid);
  const migas = [{ texto: "Laboratorio de Imperios" }, { texto: "Configuración de talleres", href: `/firma/${fid}/talleres/configuracion` }, { texto: "Certificado" }];
  if (!empresaId) return <SinEmpire migas={migas} titulo="Certificado" />;
  const g = await conEmpresa(empresaId, (tx) => reglasDe(tx));
  const equipo = await db()<{ id: string; nombre: string }[]>`
    SELECT u.id, u.nombre FROM miembros_firma m JOIN usuarios u ON u.id = m.usuario_id WHERE m.firma_id = ${fid} ORDER BY u.nombre`;
  return (
    <Pagina migas={migas} titulo="Certificado" descripcion="Todos los certificados salen con el formato oficial de Laboratorio de Imperios. Aquí van la firma, el sello y quién firma.">
      <div className="ui-panel"><div className="cuerpo">
        <Formulario accion={guardarCertificadoAccion.bind(null, fid)} boton="Guardar">
          <ImagenSinFondo nombre="firma" etiqueta={g.con_firma ? "Cambiar firma" : "Cargar firma"} />
          {g.con_firma && <label className="ui-casilla"><input type="checkbox" name="quitar_firma" /> Quitar la firma cargada</label>}
          <ImagenSinFondo nombre="sello" etiqueta={g.con_sello ? "Cambiar sello" : "Cargar sello"} />
          {g.con_sello && <label className="ui-casilla"><input type="checkbox" name="quitar_sello" /> Quitar el sello cargado</label>}
          <label>Quién firma<input name="firma_nombre" required maxLength={80} defaultValue={g.firma_nombre} /></label>
          <label>Cargo<input name="firma_cargo" required maxLength={120} defaultValue={g.firma_cargo} /></label>
          <label>Asistencia mínima para el certificado (%)<input name="asistencia_minima" type="number" min={0} max={100} required defaultValue={g.asistencia_minima} /></label>
          <label>A quién le quedan en la agenda las acciones de seguimiento de las encuestas
            <select name="seguimiento" key={g.seguimiento_usuario_id ?? ""} defaultValue={g.seguimiento_usuario_id ?? ""}>
              <option value="">La primera administradora</option>
              {equipo.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
            </select>
          </label>
        </Formulario>
      </div></div>
    </Pagina>
  );
}
