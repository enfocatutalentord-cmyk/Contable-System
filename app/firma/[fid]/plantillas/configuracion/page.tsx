import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoFirma } from "@/lib/acceso";
import { verTamano } from "@/lib/documentos";
import { CARPETAS } from "@/lib/expediente";
import { tiposDeFormato } from "@/lib/formatos";
import { asegurarFormatos } from "@/lib/formatos-de-inicio";
import { nombreDeCampo } from "@/lib/nombres-campos";
import { plantillasDeFirma } from "@/lib/plantillas-documento";
import { CLAVES_ESPACIOS, ESPACIOS } from "@/lib/plantillas-word";
import { actualizarPlantillaAccion, quitarPlantillaAccion, subirPlantilla } from "../../../plantillas-acciones";

export const metadata = { title: "Plantillas · Empire Tax & Legal" };

// Las plantillas de Word de la firma (fase 2, entrega 12): se crean, se modifican y se quitan aquí. Solo administradoras.
export default async function ConfigurarPlantillas({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const { usuario } = await accesoFirma(fid);
  await asegurarFormatos(fid, usuario.id);
  const [plantillas, tipos] = await Promise.all([plantillasDeFirma(fid), tiposDeFormato(fid)]);
  const grupos = [...new Set(ESPACIOS.map((e) => e.grupo))];

  const campos = (p?: (typeof plantillas)[number]) => (
    <>
      <label style={{ flex: "2 1 260px" }}>Nombre<input name="nombre" required maxLength={120} defaultValue={p?.nombre} placeholder="Carta de ingresos" /></label>
      <label>Código (XX)<input name="codigo" required maxLength={3} defaultValue={p?.codigo} placeholder="CA" style={{ width: 80, textTransform: "uppercase" }} /></label>
      <label>Se guarda en
        <select name="carpeta" defaultValue={p?.carpeta ?? "06"}>{Object.entries(CARPETAS).map(([k, v]) => <option key={k} value={k}>{k} · {v.nombre}</option>)}</select>
      </label>
      <label>Tipo
        <select name="tipo" defaultValue={p?.tipo_id ?? ""}>
          <option value="">Sin tipo</option>
          {tipos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
          {p?.tipo_id && !tipos.some((t) => t.id === p.tipo_id) && <option value={p.tipo_id}>{p.tipo}</option>}
        </select>
      </label>
      <label style={{ flex: "1 1 100%" }}>Para qué sirve (opcional)<input name="descripcion" maxLength={500} defaultValue={p?.descripcion ?? ""} /></label>
      <label style={{ flex: "1 1 100%" }}>
        {p ? "Otro documento de Word (solo si cambia el texto)" : "Documento de Word (.docx, hasta 4 MB)"}
        <input type="file" name="archivo" accept=".docx" required={!p} />
      </label>
    </>
  );

  return (
    <Pagina
      migas={[{ texto: "Documentos" }, { texto: "Plantillas" }]}
      titulo="Plantillas"
      descripcion={<>Cada plantilla es un documento de Word con espacios escritos entre llaves dobles, como {"{{nombre_empresa}}"}. Para cambiar su texto, bájala, edítala en Word y súbela de nuevo.</>}
      acciones={<><Link className="ui-boton" href={`/firma/${fid}/formatos`}>Formatos de respaldo</Link><Link className="ui-boton primario" href={`/firma/${fid}/plantillas`}>Generar documento</Link></>}
    >
      <details className="ui-panel" style={{ marginBottom: 14 }}>
        <summary><strong><Icono nombre="mas" /> Subir una plantilla</strong></summary>
        <div className="cuerpo">
          <Formulario accion={subirPlantilla.bind(null, fid)} boton="Guardar la plantilla" className="fila">{campos()}</Formulario>
        </div>
      </details>

      {plantillas.length === 0 ? (
        <div className="ui-panel"><Vacio icono="documento" titulo="No hay plantillas" /></div>
      ) : plantillas.map((p) => {
        const aMano = p.campos.filter((c) => !CLAVES_ESPACIOS.has(c));
        return (
          <details key={p.id} className="ui-panel" style={{ marginBottom: 8 }}>
            <summary><strong>{p.nombre}</strong> <Chip>{p.codigo}</Chip> <span className="sub">{p.tipo ?? "Sin tipo"}</span></summary>
            <div className="cuerpo">
              <p className="sub" style={{ marginTop: 0 }}>{p.archivo_nombre} · {verTamano(p.tamano)} · subida el {p.creado} · <a href={`/firma/${fid}/plantillas/${p.id}/archivo`}>Bajar el Word</a></p>
              {aMano.length > 0 && <p className="sub">Al generar se escribe a mano: {aMano.map(nombreDeCampo).join(", ")}.</p>}
              <Formulario accion={actualizarPlantillaAccion.bind(null, fid, p.id)} boton="Guardar cambios" className="fila">{campos(p)}</Formulario>
              <Formulario accion={quitarPlantillaAccion.bind(null, fid, p.id)} boton="Quitar esta plantilla" className="fila boton-chico"><span /></Formulario>
            </div>
          </details>
        );
      })}

      <Panel titulo="Datos que el sistema llena solo">
        <p className="sub" style={{ marginTop: 0 }}>Se escriben en el Word tal cual, con dos llaves a cada lado.</p>
        <details>
          <summary>Ver la lista</summary>
          <div className="ui-tabla">
            <table>
              <tbody>
                {grupos.map((g) => (
                  <tr key={g}>
                    <th style={{ whiteSpace: "nowrap", verticalAlign: "top" }}>{g}</th>
                    <td>{ESPACIOS.filter((e) => e.grupo === g).map((e) => <div key={e.clave}><code>{`{{${e.clave}}}`}</code> <span className="sub">{e.nombre}</span></div>)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </Panel>
    </Pagina>
  );
}
