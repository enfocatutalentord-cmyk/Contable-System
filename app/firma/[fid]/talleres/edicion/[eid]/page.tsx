import Link from "next/link";
import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Panel } from "@/app/ui/componentes";
import { conEmpresa } from "@/lib/db";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";
import { costosDe, edicionesDe, equipoDeEdicion, personasDe } from "@/lib/talleres";
import { calcular, ESTADOS, estadoVisible, TONO_ESTADO } from "@/lib/talleres-calculo";
import { asignarPersonaAccion, eliminarEdicionAccion, estadoEdicionAccion, guardarEdicionAccion, sacarDeEdicionAccion } from "../../../../talleres-acciones";
import { CamposEdicion } from "../../campos-edicion";
import { empireDe, SinEmpire } from "../../comun";

export const metadata = { title: "Edición del taller · Empire Tax & Legal" };

export default async function Edicion({ params }: { params: Promise<{ fid: string; eid: string }> }) {
  const { fid, eid } = await params;
  const empresaId = await empireDe(fid, eid);
  const base = `/firma/${fid}/talleres`;
  if (!empresaId) return <SinEmpire migas={[{ texto: "Laboratorio de Imperios" }]} titulo="Edición" />;
  const d = await conEmpresa(empresaId, async (tx) => ({
    e: (await edicionesDe(tx, { id: eid }))[0], costos: await costosDe(tx, eid), equipo: await equipoDeEdicion(tx, eid), personas: await personasDe(tx),
  }));
  const e = d.e;
  if (!e) notFound();
  const estado = estadoVisible(e.estado, e.fechas, hoyISO());
  const r = calcular({ lineas: d.costos, sesiones: e.fechas.length, cupo: e.cupo, cobro: e.cobro, precio: e.precio, margen: e.margen });
  const libres = d.personas.filter((p) => p.activa && !d.equipo.some((q) => q.id === p.id));
  return (
    <Pagina migas={[{ texto: "Laboratorio de Imperios" }, { texto: "Talleres", href: base }, { texto: e.taller, href: `${base}/${e.taller_id}` }, { texto: e.nombre }]}
      titulo={`${e.taller} · ${e.nombre}`} aLaVista
      descripcion={<><Chip tono={TONO_ESTADO[estado]}>{ESTADOS[estado]}</Chip> {e.fechas.map(verFecha).join(", ")}</>}
      acciones={<><Link className="ui-boton" href={`${base}/inscripciones?edicion=${e.id}`}>Inscripciones y pagos</Link><Link className="ui-boton primario" href={`${base}/edicion/${e.id}/costos`}>Costos del curso</Link></>}>
      <Cifras>
        <Cifra etiqueta="Costo total del curso" valor={`RD$ ${verMonto(r.costo)}`} href={`${base}/edicion/${e.id}/costos`} />
        <Cifra etiqueta={`Costo por estudiante (cupo ${e.cupo})`} valor={r.porEstudiante === null ? "Falta el cupo" : `RD$ ${verMonto(r.porEstudiante)}`} />
        <Cifra etiqueta={e.cobro === "grupo" ? "Precio por grupo" : "Precio por persona"} valor={`RD$ ${verMonto(e.precio)}`} />
        <Cifra etiqueta="Ingreso esperado a cupo lleno" valor={`RD$ ${verMonto(r.ingreso)}`} tono={r.utilidad > 0n ? "ok" : r.utilidad < 0n && r.ingreso > 0n ? "peligro" : "neutro"} nota={r.ingreso > 0n ? `Queda RD$ ${verMonto(r.utilidad)}` : undefined} />
      </Cifras>
      <div className="ui-pila">
        <Panel titulo="Datos de la edición" total={`cupo ${e.cupo}`}>
          <Formulario key={e.fechas.join()} accion={guardarEdicionAccion.bind(null, fid, e.id)} boton="Guardar">
            <CamposEdicion e={e} sesiones={e.fechas.length} />
          </Formulario>
        </Panel>
        <Panel titulo="Quién trabaja en esta edición" total={d.equipo.length}>
          {d.equipo.length === 0 && <p className="sub">Todavía nadie. Lo que cobra cada persona entra solo a los costos del curso.</p>}
          {d.equipo.map((p) => (
            <div key={p.id} className="fila acciones-secundarias" style={{ justifyContent: "space-between", marginBottom: 8 }}>
              <span><strong>{p.nombre}</strong> · {p.rol}{p.cobra === "reparto" ? " · cobra por el reparto" : ""}</span>
              <Formulario accion={sacarDeEdicionAccion.bind(null, fid, e.id, p.id)} boton="Quitar" className="fila"><span /></Formulario>
            </div>
          ))}
          {libres.length > 0 ? (
            <Formulario accion={asignarPersonaAccion.bind(null, fid, e.id)} boton="Agregar a la edición">
              <label>Persona
                <select name="persona" defaultValue="">
                  <option value="">Elige…</option>
                  {libres.map((p) => <option key={p.id} value={p.id}>{p.nombre} · {p.rol}</option>)}
                </select>
              </label>
            </Formulario>
          ) : d.personas.length === 0 && <p><Link href={`${base}/configuracion?ver=equipo`}>Crea los roles y las personas en Configuración de talleres.</Link></p>}
        </Panel>
      </div>
      <div className="fila acciones-secundarias" style={{ marginTop: 14 }}>
        {e.estado !== "abierto" && <Formulario accion={estadoEdicionAccion.bind(null, fid, e.id, "abierto")} boton="Abrir inscripciones" className="fila"><span /></Formulario>}
        {e.estado === "abierto" && <Formulario accion={estadoEdicionAccion.bind(null, fid, e.id, "programado")} boton="Volver a programado" className="fila"><span /></Formulario>}
        {e.estado !== "cancelado" && <Formulario accion={estadoEdicionAccion.bind(null, fid, e.id, "cancelado")} boton="Cancelar la edición" className="fila"><span /></Formulario>}
        {e.estado === "programado" && <Formulario accion={eliminarEdicionAccion.bind(null, fid, e.id)} boton="Quitar esta fecha" className="fila"><span /></Formulario>}
      </div>
    </Pagina>
  );
}
