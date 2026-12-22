import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Panel } from "@/app/ui/componentes";
import type { NombreDeEmpresa } from "@/lib/empresa-nueva";
import { aprobarNombreAccion, cambiarNombreAccion, guardarRncAccion } from "../../../../tramites-acciones";

const fechaHora = (d: Date) => d.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "short", timeStyle: "short" });

// 6c: el nombre de la empresa que crea este trámite. Provisional hasta que ONAPI lo apruebe; al cargar el nombre aprobado con su certificado
// pasa a ser el formal. El RNC se lleva aparte, en la ficha, cuando la DGII lo da.
export function NombreEmpresa({ fid, eid, tid, n, edita, completado, administradora }: {
  fid: string; eid: string; tid: string; n: NombreDeEmpresa; edita: boolean; completado: boolean; administradora: boolean;
}) {
  return (
    <Panel titulo="Nombre de la empresa">
      <p style={{ marginTop: 0 }}>
        <strong>{n.nombre}</strong>{" "}
        {n.provisional ? <Chip tono="aviso">Nombre provisional · falta que ONAPI lo apruebe</Chip> : <Chip tono="ok">Nombre aprobado</Chip>}
      </p>
      <p className="sub" style={{ marginTop: 0 }}>
        {n.rnc ? <>RNC: {n.rnc}.</> : <>Todavía no tiene RNC. Con el nombre definitivo y el RNC pasa a ser cliente sola.</>}
      </p>
      {!n.rnc && edita && (
        <Formulario accion={guardarRncAccion.bind(null, fid, eid, tid)} boton="Guardar el RNC" className="fila boton-chico">
          <label>RNC que dio la DGII<input name="rnc" required inputMode="numeric" maxLength={13} /></label>
        </Formulario>
      )}

      {n.provisional && edita && (
        <div style={{ display: "grid", gap: 14 }}>
          <Formulario accion={cambiarNombreAccion.bind(null, fid, eid, tid)} boton="Cambiar el nombre propuesto" className="fila">
            <label style={{ flex: "2 1 260px" }}>Si ONAPI no aceptó este nombre, escribe el nuevo<input name="nombre" required minLength={2} maxLength={200} defaultValue={n.nombre} /></label>
          </Formulario>
          <Formulario accion={aprobarNombreAccion.bind(null, fid, eid, tid)} boton="Cargar el nombre aprobado" className="fila">
            <label style={{ flex: "2 1 260px" }}>Nombre aprobado por ONAPI<input name="nombre" required minLength={2} maxLength={200} defaultValue={n.nombre} /></label>
            <label style={{ flex: "2 1 260px" }}>Certificado de ONAPI (PDF o foto)<input type="file" data-grande name="certificado" required accept="application/pdf,image/jpeg,image/png" /></label>
          </Formulario>
          <p className="sub" style={{ margin: 0 }}>Al cargarlo, ese pasa a ser el nombre formal, el certificado queda en Documentos del cliente y el trámite sigue con los pasos que faltan.</p>
        </div>
      )}
      {n.provisional && !edita && <p className="sub" style={{ marginBottom: 0 }}>Quien tenga «Registrar» sobre este cliente cambia el nombre o carga el aprobado.</p>}

      {n.historia.length > 1 && (
        <details style={{ marginTop: 12 }}>
          <summary>Nombres que ha tenido ({n.historia.length})</summary>
          <ol style={{ margin: "8px 0 0", paddingLeft: 20 }}>
            {n.historia.map((h) => (
              <li key={h.id}>
                {h.nombre} {h.aprobado && <Chip tono="ok">Aprobado</Chip>}
                <span className="sub"> · {fechaHora(h.creado)}{h.quien && ` · ${h.quien}`}
                  {h.documento_id && <> · <a href={`/e/${eid}/documentos/${h.documento_id}`} target="_blank" rel="noreferrer">{h.documento ?? "certificado"}</a></>}</span>
              </li>
            ))}
          </ol>
        </details>
      )}

      {completado && (
        <p className="ui-nota ok" style={{ marginBottom: 0, marginTop: 12 }}>
          El trámite de la empresa quedó completado; sus documentos están en <Link href={`/e/${eid}/expediente/legales`}>Documentos del cliente</Link>.
          {administradora && n.tipo_cliente !== "iguala" && <> Si contrata la iguala, <Link href={`/firma/${fid}/clientes/${eid}/fijo`}>pásala a fija</Link>.</>}
        </p>
      )}
    </Panel>
  );
}
