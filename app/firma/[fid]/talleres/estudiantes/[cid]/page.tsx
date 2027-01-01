import Link from "next/link";
import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Chip, Pagina, Panel } from "@/app/ui/componentes";
import { conEmpresa } from "@/lib/db";
import { verMonto } from "@/lib/montos";
import { contactoDe, ESTADOS_INTERESADO, inscripcionesDe, TONO_INTERESADO } from "@/lib/talleres-inscripciones";
import { guardarPersonaDeTallerAccion, pasarEstudianteAClienteAccion } from "../../../../talleres-acciones";
import { empireDe } from "../../comun";
import { CamposPersona } from "../../interesados/campos-persona";

export const metadata = { title: "Estudiante · Empire Tax & Legal" };

export default async function Estudiante({ params }: { params: Promise<{ fid: string; cid: string }> }) {
  const { fid, cid } = await params;
  const empresaId = await empireDe(fid, cid);
  if (!empresaId) notFound();
  const d = await conEmpresa(empresaId, async (tx) => ({ c: await contactoDe(tx, cid), suyas: await inscripcionesDe(tx, { contactoId: cid }) }));
  const c = d.c;
  if (!c) notFound();
  const base = `/firma/${fid}/talleres`;
  return (
    <Pagina migas={[{ texto: "Laboratorio de Imperios" }, { texto: "Estudiantes y empresas", href: `${base}/estudiantes` }, { texto: c.nombre }]} titulo={c.nombre} aLaVista
      descripcion={[c.telefono, c.email, c.tiene_negocio ? `Tiene negocio: ${c.negocio_nombre ?? "sin nombre"}` : null].filter(Boolean).join(" · ")}>
      <div className="ui-tabla">
        <table>
          <thead><tr><th>Taller</th><th>Fecha</th><th>Estado</th><th className="num">Pagado</th><th className="num">Facturas</th></tr></thead>
          <tbody>
            {d.suyas.map((i) => (
              <tr key={i.id}>
                <td><Link href={`${base}/interesados/${i.id}`}>{i.taller ?? i.pide ?? "Taller a la medida"}</Link></td>
                <td>{i.edicion ?? "Sin fecha"}</td>
                <td><Chip tono={TONO_INTERESADO[i.estado]}>{ESTADOS_INTERESADO[i.estado]}</Chip></td>
                <td className="num">{verMonto(i.pagado)}</td>
                <td className="num">{i.facturas}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="ui-pila">
        <Panel titulo="Datos y negocio" total="editar">
          <Formulario key={JSON.stringify(c)} accion={guardarPersonaDeTallerAccion.bind(null, fid, c.id)} boton="Guardar">
            <CamposPersona p={c} />
            <label className="ui-casilla"><input type="checkbox" name="tiene_negocio" defaultChecked={c.tiene_negocio} /> Tiene negocio</label>
            <label>Nombre del negocio<input name="negocio_nombre" maxLength={120} defaultValue={c.negocio_nombre ?? ""} /></label>
            <label>RNC del negocio<input name="negocio_rnc" inputMode="numeric" maxLength={15} defaultValue={c.negocio_rnc ?? ""} /></label>
          </Formulario>
        </Panel>
      </div>
      {c.firma_cliente_id ? (
        <p><Link href={`/e/${c.firma_cliente_id}/empresa`}>Ya es cliente de Empire: ver su ficha</Link></p>
      ) : c.tiene_negocio && (
        <div className="fila acciones-secundarias" style={{ marginTop: 14 }}>
          <Formulario accion={pasarEstudianteAClienteAccion.bind(null, fid, c.id)} boton="Pasar a cliente de Empire" className="fila"><span /></Formulario>
        </div>
      )}
    </Pagina>
  );
}
