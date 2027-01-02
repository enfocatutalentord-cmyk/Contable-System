import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Panel, Vacio } from "@/app/ui/componentes";
import { certificadosDe } from "@/lib/certificado";
import { conEmpresa } from "@/lib/db";
import { hoyISO, verFecha } from "@/lib/montos";
import { reglasDe, type Edicion } from "@/lib/talleres";
import { asistenciaDe, cumplimientoDe, entregaDe, entregasDe, equiposDe, formatosDe, participantesDe, tareasDe, type Entrega, type Tarea } from "@/lib/talleres-aula";
import { encuestaDe, enviosDe } from "@/lib/talleres-encuestas";
import {
  asignarTareaAccion, asistenciaAccion, cargarEntregaAccion, correoCertificadoAccion, correoEncuestaAccion, formarEquiposAccion,
  generarCertificadoAccion, quitarCertificadoAccion, quitarTareaAccion, whatsappCertificadoAccion, whatsappEncuestaAccion, whatsappTareaAccion,
} from "../../../aula-acciones";
import { codigoPuesto, materialesDe } from "@/lib/talleres-portal";
import { agregarMaterialAccion, codigoAccion, quitarMaterialAccion } from "../../../portal-estudiante-acciones";
import { AbrirWhatsApp } from "./abrir";

type Props = { fid: string; empresaId: string; edicion: Edicion; base: string };

// Lo que los participantes de esta fecha ven y bajan desde su enlace.
export async function Materiales({ fid, empresaId, edicion }: Props) {
  const lista = await conEmpresa(empresaId, (tx) => materialesDe(tx, edicion.id));
  return (
    <div className="ui-pila">
      {lista.length === 0 ? <div className="ui-panel"><Vacio titulo="Todavía no hay materiales" texto="Sube presentaciones, PDF o enlaces: los ven quienes ya reservaron." /></div> : (
        lista.map((m) => (
          <div key={m.id} className="ui-panel"><div className="cuerpo fila">
            <span>{m.enlace ? <a href={m.enlace} target="_blank" rel="noreferrer">{m.titulo}</a> : <>{m.titulo} <span className="sub">({m.archivo_nombre})</span></>}</span>
            <Formulario accion={quitarMaterialAccion.bind(null, fid, m.id)} boton="Quitar" className="fila"><span /></Formulario>
          </div></div>
        ))
      )}
      <Panel titulo="Agregar material" total="+">
        <Formulario accion={agregarMaterialAccion.bind(null, fid, edicion.id)} boton="Agregar">
          <label>Título<input name="titulo" required maxLength={160} /></label>
          <label>Archivo (PDF, foto, Word o Excel, hasta 4 MB)<input type="file" name="archivo" /></label>
          <label>O un enlace<input type="url" name="enlace" placeholder="https://…" maxLength={500} /></label>
        </Formulario>
      </Panel>
    </div>
  );
}
const SinGente = ({ base, edicion }: { base: string; edicion: Edicion }) => (
  <div className="ui-panel"><Vacio titulo="Todavía nadie ha reservado en esta fecha" accion={<Link className="ui-boton primario" href={`${base}/inscripciones?edicion=${edicion.id}`}>Ver inscripciones</Link>} /></div>
);

export async function Asistencia({ fid, empresaId, edicion, base, dia }: Props & { dia?: string }) {
  const d = await conEmpresa(empresaId, async (tx) => ({ gente: await participantesDe(tx, edicion.id), marcas: await asistenciaDe(tx, edicion.id), codigo: await codigoPuesto(tx, edicion.id) }));
  if (!d.gente.length) return <SinGente base={base} edicion={edicion} />;
  const hoy = hoyISO();
  const pasadas = edicion.fechas.filter((f) => f <= hoy);
  const elegida = dia && pasadas.includes(dia) ? dia : pasadas.includes(hoy) ? hoy : null;
  return (
    <div className="ui-pila">
      <div className="ui-tabla">
        <table>
          <thead><tr><th>Estudiante</th>{edicion.fechas.map((f) => <th key={f}>{verFecha(f).slice(0, 5)}</th>)}<th>Asistió</th></tr></thead>
          <tbody>
            {d.gente.map((p) => {
              const m = d.marcas.get(p.id);
              return (
                <tr key={p.id}>
                  <td><Link href={`${base}/estudiantes/${p.contacto_id}`}>{p.nombre}</Link></td>
                  {edicion.fechas.map((f) => <td key={f}>{m?.has(f) ? <Chip tono={m.get(f) ? "ok" : "peligro"}>{m.get(f) ? "Sí" : "No"}</Chip> : "—"}</td>)}
                  <td>{[...(m?.values() ?? [])].filter(Boolean).length} de {edicion.fechas.length}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {edicion.fechas.includes(hoy) && (
        <div className="ui-panel"><div className="cuerpo">
          <p>{d.codigo ? <>Código de hoy para que cada quien marque su asistencia desde su enlace: <strong className="codigo-sesion">{d.codigo}</strong></> : "Muestra el código del día y cada participante marca su asistencia desde su enlace."}</p>
          {!d.codigo && <Formulario accion={codigoAccion.bind(null, fid, edicion.id)} boton="Mostrar el código de hoy"><span /></Formulario>}
        </div></div>
      )}
      {pasadas.length === 0 ? <p className="sub">La asistencia se marca desde el día de la primera sesión.</p> : (
        <Panel titulo={elegida === hoy ? "Marcar asistencia de hoy" : elegida ? `Asistencia del ${verFecha(elegida)}` : "Marcar asistencia"} total={elegida ? verFecha(elegida) : "elegir día"} abierto={!!dia}>
          <p className="fila acciones-secundarias">{pasadas.map((f) => <Link key={f} className="ui-pastilla" aria-current={f === elegida ? "true" : undefined} href={`${base}/asistencia?edicion=${edicion.id}&dia=${f}`}>{verFecha(f)}</Link>)}</p>
          {elegida && (
            <Formulario key={elegida} accion={asistenciaAccion.bind(null, fid, edicion.id, elegida)} boton="Guardar la asistencia">
              {d.gente.map((p) => (
                <label key={p.id} className="ui-casilla"><input type="checkbox" name="presente" value={p.id} defaultChecked={d.marcas.get(p.id)?.get(elegida) ?? false} /> {p.nombre}</label>
              ))}
            </Formulario>
          )}
        </Panel>
      )}
    </div>
  );
}

const estadoEntrega = (x: Entrega | undefined, t: Tarea) => !x ? (t.entrega < hoyISO() ? { tono: "peligro" as const, texto: "Vencida, sin entregar" } : { tono: "neutro" as const, texto: "Sin entregar" })
  : !x.calificada ? { tono: "aviso" as const, texto: "Por calificar" } : x.aprobado ? { tono: "ok" as const, texto: `Aprobado · ${Number(x.puntos)}` } : { tono: "peligro" as const, texto: `No aprobado · ${Number(x.puntos)}` };

export async function Tareas({ fid, empresaId, edicion, base }: Props) {
  const d = await conEmpresa(empresaId, async (tx) => {
    const tareas = await tareasDe(tx, { edicionId: edicion.id });
    const equipos = new Map<string, Map<string, number>>();
    for (const t of tareas) equipos.set(t.id, await equiposDe(tx, t.id));
    return { tareas, equipos, gente: await participantesDe(tx, edicion.id), entregas: await entregasDe(tx, { edicionId: edicion.id }), formatos: (await formatosDe(tx, edicion.taller_id)).filter((f) => f.activo) };
  });
  const libres = d.formatos.filter((f) => !d.tareas.some((t) => t.formato_id === f.id));
  const configurar = `${base}/configuracion/tareas?taller=${edicion.taller_id}`;
  return (
    <div className="ui-pila">
      <Panel titulo="+ Asignar tarea" total="al grupo">
        {libres.length === 0 ? <p className="sub">{d.formatos.length ? "Todas las tareas de este taller ya están asignadas." : "Este taller todavía no tiene tareas creadas."} <Link href={configurar}>Crear tareas en Configuración de talleres</Link></p> : (
          <Formulario accion={asignarTareaAccion.bind(null, fid, edicion.id)} boton="Asignar a todo el grupo">
            <label>Tarea<select name="formato" required defaultValue=""><option value="">Elige…</option>{libres.map((f) => <option key={f.id} value={f.id}>{f.nombre}</option>)}</select></label>
            <label>Fecha de entrega<input type="date" name="entrega" required /></label>
            <label className="ui-casilla"><input type="checkbox" name="en_equipo" /> En equipo (una entrega por equipo, la nota va a todos)</label>
            <label className="ui-casilla"><input type="checkbox" name="requerida" /> Necesaria para el certificado</label>
          </Formulario>
        )}
      </Panel>
      {d.tareas.map((t) => {
        const equipos = d.equipos.get(t.id)!;
        const grupos = [...new Set(equipos.values())].sort((a, b) => a - b);
        const filas = t.en_equipo
          ? grupos.map((n) => ({ clave: String(n), nombre: `Equipo ${n}: ${d.gente.filter((p) => equipos.get(p.id) === n).map((p) => p.nombre).join(", ")}`, entrega: d.entregas.find((x) => x.edicion_tarea_id === t.id && x.equipo === n), personas: d.gente.filter((p) => equipos.get(p.id) === n) }))
          : d.gente.map((p) => ({ clave: p.id, nombre: p.nombre, entrega: entregaDe(t, p.id, d.entregas, equipos), personas: [p] }));
        const entregadas = filas.filter((f) => f.entrega);
        const calificadas = entregadas.filter((f) => f.entrega!.calificada);
        const promedio = calificadas.length ? Math.round(calificadas.reduce((s, f) => s + Number(f.entrega!.puntos), 0) / calificadas.length * 10) / 10 : null;
        return (
          <Panel key={t.id} titulo={t.nombre} total={`${entregadas.length} de ${filas.length} · ${verFecha(t.entrega)}`}>
            <Cifras>
              <Cifra etiqueta="Entregaron" valor={entregadas.length} />
              <Cifra etiqueta="Faltan" valor={filas.length - entregadas.length} tono={filas.length > entregadas.length ? "aviso" : "neutro"} />
              <Cifra etiqueta="Por calificar" valor={entregadas.length - calificadas.length} tono={entregadas.length > calificadas.length ? "info" : "neutro"} />
              <Cifra etiqueta={`Promedio (de ${t.puntos})`} valor={promedio ?? "—"} />
            </Cifras>
            <p className="sub">{t.en_equipo ? "En equipo. " : ""}{t.requerida ? "Necesaria para el certificado. " : ""}{t.instrucciones}</p>
            <p className="fila acciones-secundarias">
              {t.tiene_archivo && <a className="ui-boton" href={`${base}/asistencia/archivo?tipo=formato&id=${t.formato_id}`}>Descargar el formato</a>}
              {entregadas.length > 0 && <a className="ui-boton" href={`${base}/asistencia/archivo?tipo=grupo&id=${t.id}`}>Descargar todo el grupo</a>}
            </p>
            {t.en_equipo && (
              <Panel titulo="Formar equipos" total={`${grupos.length} equipos`}>
                <Formulario key={[...equipos].join()} accion={formarEquiposAccion.bind(null, fid, t.id)} boton="Guardar equipos">
                  {d.gente.map((p) => <label key={p.id}>{p.nombre}<input name={`equipo_${p.id}`} type="number" min={1} max={99} defaultValue={equipos.get(p.id) ?? ""} placeholder="Número de equipo" /></label>)}
                </Formulario>
              </Panel>
            )}
            {filas.map((f) => {
              const e = estadoEntrega(f.entrega, t);
              return (
                <div key={f.clave} className="ui-panel" style={{ marginBottom: 8 }}>
                  <div className="cuerpo">
                    <p><strong>{f.nombre}</strong> <Chip tono={e.tono}>{e.texto}</Chip> {f.entrega?.tarde && <Chip tono="peligro">Tarde</Chip>} {f.entrega && <span className="sub">{verFecha(f.entrega.fecha)} {f.entrega.hora}</span>}</p>
                    <div className="fila acciones-secundarias">
                      {f.entrega && <Link className="ui-boton primario" href={`${base}/asistencia/entrega/${f.entrega.id}`}>{f.entrega.calificada ? "Ver la nota" : "Calificar"}</Link>}
                      {!f.entrega && f.personas.map((p) => <AbrirWhatsApp key={p.id} texto={`Recordar a ${p.nombre.split(" ")[0]}`} obtener={whatsappTareaAccion.bind(null, fid, edicion.id, p.id, t.id)} />)}
                    </div>
                    <Panel titulo={f.entrega ? "Cargar de nuevo" : "Cargar por él"} total="archivo">
                      <Formulario accion={cargarEntregaAccion.bind(null, fid, t.id, f.clave)} boton="Cargar el trabajo">
                        <label>Archivo (PDF, foto, Word o Excel, hasta 4 MB)<input type="file" name="archivo" required accept=".pdf,.jpg,.jpeg,.png,.docx,.xlsx" /></label>
                      </Formulario>
                    </Panel>
                  </div>
                </div>
              );
            })}
            {!filas.length && <p className="sub">{t.en_equipo ? "Forma primero los equipos." : "Todavía no hay participantes."}</p>}
            {!entregadas.length && <Formulario accion={quitarTareaAccion.bind(null, fid, t.id)} boton="Quitar esta tarea del grupo" className="fila acciones-secundarias"><span /></Formulario>}
          </Panel>
        );
      })}
    </div>
  );
}

export async function Encuestas({ fid, empresaId, edicion, base }: Props) {
  const d = await conEmpresa(empresaId, async (tx) => ({ gente: await participantesDe(tx, edicion.id), encuesta: await encuestaDe(tx, edicion.taller_id), envios: await enviosDe(tx, edicion.id) }));
  const configurar = `${base}/configuracion/encuestas?taller=${edicion.taller_id}`;
  if (!d.encuesta?.preguntas.length) return <div className="ui-panel"><Vacio titulo="Este taller todavía no tiene encuesta" accion={<Link className="ui-boton primario" href={configurar}>Crear la encuesta</Link>} /></div>;
  if (!d.gente.length) return <SinGente base={base} edicion={edicion} />;
  const suyos = d.envios.filter((v) => d.gente.some((p) => p.id === v.inscripcion_id));
  const respondidos = suyos.filter((v) => v.respondida_en);
  const nombre = (letra: string) => d.encuesta!.resultados.find((r) => r.letra === letra)?.nombre ?? `Letra ${letra}`;
  const reparto = [...respondidos.reduce((m, v) => m.set(v.resultado!, (m.get(v.resultado!) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
  return (
    <div className="ui-pila">
      <Cifras>
        <Cifra etiqueta="Respondieron" valor={`${respondidos.length} de ${d.gente.length}`} />
        {reparto.map(([l, n]) => <Cifra key={l} etiqueta={nombre(l)} valor={n} />)}
      </Cifras>
      {respondidos.length < d.gente.length && (
        <Formulario accion={correoEncuestaAccion.bind(null, fid, edicion.id)} boton="Enviar encuesta a todo el grupo (correo)" className="fila acciones-secundarias"><span /></Formulario>
      )}
      <div className="ui-tabla">
        <table>
          <thead><tr><th>Estudiante</th><th>Encuesta</th><th /></tr></thead>
          <tbody>
            {d.gente.map((p) => {
              const v = suyos.find((x) => x.inscripcion_id === p.id);
              return (
                <tr key={p.id}>
                  <td><Link href={`${base}/estudiantes/${p.contacto_id}`}>{p.nombre}</Link></td>
                  <td>{v?.respondida_en ? <Chip tono="ok">{nombre(v.resultado!)}</Chip> : v ? <Chip tono="aviso">Enviada, sin responder</Chip> : <Chip>Sin enviar</Chip>}</td>
                  <td>{!v?.respondida_en && <AbrirWhatsApp texto={v ? "Recordar por WhatsApp" : "Enviar por WhatsApp"} obtener={whatsappEncuestaAccion.bind(null, fid, edicion.id, p.id)} />}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p><Link href={configurar}>Cambiar las preguntas</Link></p>
    </div>
  );
}

export async function Certificados({ fid, empresaId, edicion, base }: Props) {
  const d = await conEmpresa(empresaId, async (tx) => {
    const reglas = await reglasDe(tx);
    return { reglas, gente: await participantesDe(tx, edicion.id), cumple: await cumplimientoDe(tx, edicion.id, reglas.asistencia_minima), hechos: await certificadosDe(tx, edicion.id) };
  });
  if (!d.gente.length) return <SinGente base={base} edicion={edicion} />;
  return (
    <div className="ui-pila">
      <p className="sub">Se pide asistir al menos al {d.reglas.asistencia_minima} % de las sesiones y aprobar las tareas marcadas como necesarias. <Link href={`${base}/configuracion/certificado`}>Firma, sello y reglas</Link></p>
      {d.gente.map((p) => {
        const c = d.hechos.find((x) => x.inscripcion_id === p.id);
        const r = d.cumple.get(p.id)!;
        return (
          <div key={p.id} className="ui-panel">
            <div className="cuerpo">
              <p><strong>{p.nombre}</strong> · {r.asistio} de {r.sesiones} sesiones {c ? <Chip tono={c.enviado ? "ok" : "info"}>{c.enviado ? "Enviado" : "Generado"}</Chip> : r.cumple ? <Chip tono="info">Cumple</Chip> : <Chip>{r.falta}</Chip>}</p>
              {c ? (
                <div className="fila acciones-secundarias">
                  <a className="ui-boton primario" href={`${base}/asistencia/archivo?tipo=certificado&id=${c.id}`} target="_blank">Ver el PDF</a>
                  <AbrirWhatsApp texto="WhatsApp" obtener={whatsappCertificadoAccion.bind(null, fid, edicion.id, p.id, c.id)} />
                  <Formulario accion={correoCertificadoAccion.bind(null, fid, edicion.id, p.id, c.id)} boton="Enviar por correo" className="fila"><span /></Formulario>
                  <Formulario accion={quitarCertificadoAccion.bind(null, fid, c.id)} boton="Anular" className="fila"><span /></Formulario>
                </div>
              ) : r.cumple && (
                <Formulario accion={generarCertificadoAccion.bind(null, fid, edicion.id, p.id)} boton="Generar certificado" className="fila acciones-secundarias"><span /></Formulario>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
