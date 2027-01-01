import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { esUuid } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { talleresDe } from "@/lib/talleres";
import { formatosDe, type Formato } from "@/lib/talleres-aula";
import { activarFormatoAccion, guardarFormatoAccion } from "../../../../aula-acciones";
import { empireDe, SinEmpire } from "../../comun";

export const metadata = { title: "Tareas de los talleres · Empire Tax & Legal" };

function Campos({ f }: { f?: Formato }) {
  return (
    <>
      <label>Nombre<input name="nombre" required maxLength={120} defaultValue={f?.nombre} /></label>
      <label>Instrucciones<textarea name="instrucciones" rows={4} maxLength={2000} defaultValue={f?.instrucciones ?? ""} /></label>
      <label>Puntos<input name="puntos" type="number" min={0} max={1000} defaultValue={f?.puntos ?? 100} /></label>
      <label>Formato para descargar{f?.archivo_nombre ? ` (ahora: ${f.archivo_nombre})` : ""}<input type="file" name="archivo" accept=".pdf,.jpg,.jpeg,.png,.docx,.xlsx" /></label>
    </>
  );
}

export default async function ConfigTareas({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ taller?: string }> }) {
  const { fid } = await params;
  const { taller } = await searchParams;
  const empresaId = await empireDe(fid);
  const base = `/firma/${fid}/talleres/configuracion`;
  const migas = [{ texto: "Laboratorio de Imperios" }, { texto: "Configuración de talleres", href: base }, { texto: "Tareas" }];
  if (!empresaId) return <SinEmpire migas={migas} titulo="Tareas" />;
  const d = await conEmpresa(empresaId, async (tx) => {
    const talleres = await talleresDe(tx);
    const t = talleres.find((x) => x.id === taller && esUuid(x.id));
    return { talleres, t, formatos: t ? await formatosDe(tx, t.id) : [] };
  });
  return (
    <Pagina migas={migas} titulo={d.t ? `Tareas de ${d.t.nombre}` : "Tareas de los talleres"} descripcion="Las tareas que se pueden asignar a cada grupo.">
      <nav className="ui-pastillas" aria-label="Taller" style={{ marginBottom: 14 }}>
        {d.talleres.map((x) => <Link key={x.id} className="ui-pastilla" aria-current={d.t?.id === x.id ? "true" : undefined} href={`${base}/tareas?taller=${x.id}`}>{x.nombre}</Link>)}
      </nav>
      {!d.t ? <div className="ui-panel"><Vacio titulo={d.talleres.length ? "Elige un taller" : "Primero crea un taller"} /></div> : (
        <div className="ui-pila">
          {d.formatos.map((f) => (
            <Panel key={f.id} titulo={f.nombre} total={f.activo ? `${f.puntos} puntos` : "Inactiva"}>
              <Formulario accion={guardarFormatoAccion.bind(null, fid, d.t!.id, f.id)} boton="Guardar"><Campos f={f} /></Formulario>
              <Formulario accion={activarFormatoAccion.bind(null, fid, f.id, !f.activo)} boton={f.activo ? "Inactivar" : "Activar"} className="fila acciones-secundarias"><span /></Formulario>
            </Panel>
          ))}
          <Panel titulo="Nueva tarea" total="+">
            <Formulario accion={guardarFormatoAccion.bind(null, fid, d.t.id, null)} boton="Crear tarea"><Campos /></Formulario>
          </Panel>
        </div>
      )}
    </Pagina>
  );
}
