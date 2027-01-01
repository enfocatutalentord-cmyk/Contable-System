import Link from "next/link";
import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Pagina } from "@/app/ui/componentes";
import { conEmpresa } from "@/lib/db";
import { costosDe, edicionAnterior, edicionesDe } from "@/lib/talleres";
import { copiarAnteriorAccion, guardarCostosAccion, partirDelExcelAccion } from "../../../../../talleres-acciones";
import { empireDe, SinEmpire } from "../../../comun";
import { Hoja } from "./hoja";

export const metadata = { title: "Costos del curso · Empire Tax & Legal" };

export default async function Costos({ params }: { params: Promise<{ fid: string; eid: string }> }) {
  const { fid, eid } = await params;
  const empresaId = await empireDe(fid, eid);
  const base = `/firma/${fid}/talleres`;
  if (!empresaId) return <SinEmpire migas={[{ texto: "Laboratorio de Imperios" }]} titulo="Costos del curso" />;
  const d = await conEmpresa(empresaId, async (tx) => ({ e: (await edicionesDe(tx, { id: eid }))[0], lineas: await costosDe(tx, eid), anterior: await edicionAnterior(tx, eid) }));
  const e = d.e;
  if (!e) notFound();
  return (
    <Pagina migas={[{ texto: "Laboratorio de Imperios" }, { texto: "Talleres", href: base }, { texto: `${e.taller} · ${e.nombre}`, href: `${base}/edicion/${e.id}` }, { texto: "Costos del curso" }]}
      titulo="Costos del curso" descripcion={`${e.taller} · ${e.nombre}`} aLaVista
      acciones={<><Link className="ui-boton" href={`${base}/edicion/${e.id}`}>Volver a la edición</Link><a className="ui-boton" href={`${base}/edicion/${e.id}/costos/archivo`}>Descargar en Excel</a></>}>
      <div className="fila acciones-secundarias" style={{ marginBottom: 12 }}>
        <Formulario accion={partirDelExcelAccion.bind(null, fid, e.id)} boton="Partir del formato del Excel" className="fila"><span /></Formulario>
        {d.anterior && <Formulario accion={copiarAnteriorAccion.bind(null, fid, e.id)} boton={`Copiar de la edición anterior (${d.anterior.nombre})`} className="fila"><span /></Formulario>}
      </div>
      <p className="sub">Antes de usar estos botones, guarda lo que hayas escrito.</p>
      <Hoja accion={guardarCostosAccion.bind(null, fid, e.id)} curso={e.taller} lineas={d.lineas} sesiones={e.fechas.length} cupo={e.cupo} cobro={e.cobro} precio={e.precio} margen={e.margen} />
    </Pagina>
  );
}
