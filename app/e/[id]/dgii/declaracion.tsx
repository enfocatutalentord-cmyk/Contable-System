import Link from "next/link";
import { Descargar } from "@/app/descargar";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Panel } from "@/app/ui/componentes";
import { accesoEmpresa } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { FORMULARIOS, manualesDe, type Formulario as Form } from "@/lib/declaraciones";
import { periodoAnterior, periodoDe } from "@/lib/formatos-dgii";
import { esRelleno, type Columna, type Resultado } from "@/lib/it1";
import type { FilaIr6 } from "@/lib/ir17";
import { deCentavos, hoyISO, verFecha, verMonto } from "@/lib/montos";
import { puede, puedeOPide } from "@/lib/permisos";
import { montoSugerido, tieneAcuse } from "@/lib/impuestos-mes";
import { cargarAcuse, guardarDeclaracion, presentarDeclaracion, quitarDeclaracion } from "../dgii-acciones";

type Envio = { referencia: string | null; huella: string; enviado_en: Date; quien: string | null; monto_pagar: string | null;
  fecha_limite: string | null; constancia_id: string | null; notificacion_id: string | null; en_cero: boolean };

// Cómo se ve y cómo se escribe cada valor: montos con dos decimales, cantidades enteras, porcentajes con dos decimales.
const texto = (col: Columna, v: bigint) => (col.tipo === "cantidad" ? String(v / 100n) : deCentavos(v));
const ver = (col: Columna, v: bigint) =>
  col.tipo === "cantidad" ? String(v / 100n) : col.tipo === "porcentaje" ? `${deCentavos(v)} %` : verMonto(deCentavos(v));
const fechaHora = (d: Date) => d.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "short", timeStyle: "short" });

// Pantalla de una declaración jurada (IT-1, IR-17, IR-2): las casillas del formulario oficial, lo sugerido desde lo
// registrado, lo escrito a mano, la revisión y la constancia de presentación. «incrustada»: dentro de otra pantalla que
// ya tiene su título y su selector de período (el IR-2, por ejercicio).
export async function Declaracion({ id, formulario, mes, incrustada }: { id: string; formulario: Form; mes?: string; incrustada?: boolean }) {
  const def = FORMULARIOS[formulario];
  const { permisos, conAprobacion } = await accesoEmpresa(id);
  const hoy = hoyISO();
  const p = periodoDe((mes ?? "").replace("-", "")) ?? periodoDe(periodoAnterior(hoy))!;
  const mesTexto = `${p.periodo.slice(0, 4)}-${p.periodo.slice(4)}`;
  const { r, manuales, envio, guardado, acuse } = await conEmpresa(id, async (tx) => {
    const manuales = await manualesDe(tx, formulario, p.periodo);
    const [d] = await tx<{ actualizado_en: Date; quien: string | null }[]>`
      SELECT d.actualizado_en, u.nombre AS quien FROM declaraciones d LEFT JOIN usuarios u ON u.id = d.actualizado_por
       WHERE d.formulario = ${formulario} AND d.periodo = ${p.periodo}`;
    const [e] = await tx<Envio[]>`
      SELECT e.referencia, e.huella, e.enviado_en, u.nombre AS quien, e.monto_pagar::text, to_char(e.fecha_limite, 'YYYY-MM-DD') AS fecha_limite,
             e.constancia_id, e.notificacion_id, e.en_cero
        FROM envios_dgii e LEFT JOIN usuarios u ON u.id = e.enviado_por
       WHERE e.formato = ${formulario} AND e.periodo = ${p.periodo}`;
    return { r: await def.calcular(tx, p, manuales), manuales, envio: e, guardado: d, acuse: !!e && await tieneAcuse(tx, formulario, p.periodo) };
  });
  const editar = puedeOPide(permisos, conAprobacion, "impuestos") && !envio;
  const errores = r.avisos.filter((a) => a.nivel === "error");
  const avisos = r.avisos.filter((a) => a.nivel === "aviso");
  const cambio = envio && envio.huella !== r.huella;
  const v = (k: string) => r.valores[k] ?? 0n;
  const vence = def.anual ? def.anual.vence(p) : `${p.vence.slice(0, 8)}${String(def.diaVence).padStart(2, "0")}`;
  const etiqueta = def.anual?.etiqueta;

  const celda = (col: Columna) => {
    if (esRelleno(col.clave)) return <td key={col.clave} />;
    const valor = v(col.clave);
    const escrito = manuales[col.clave] !== undefined;
    if (!col.editable || !editar) return <td key={col.clave} className={`num${col.editable && escrito ? " escrito" : ""}`}>{ver(col, valor)}</td>;
    const sugerido = r.sugeridos[col.clave] ?? 0n;
    return (
      <td key={col.clave} className="num">
        <input name={col.clave} defaultValue={texto(col, valor)} inputMode="decimal" aria-label={`Casilla ${col.clave}`}
          className={escrito ? "escrito" : undefined} title={r.origen[col.clave]} />
        <input type="hidden" name={`${col.clave}_auto`} value={texto(col, sugerido)} />
        {escrito && sugerido !== valor && <small className="sugerido">Sugerido: {ver(col, sugerido)}</small>}
      </td>
    );
  };

  const estadoChip = (
    <Chip tono={envio ? (cambio ? "peligro" : "ok") : errores.length ? "peligro" : "aviso"}>
      {envio ? (cambio ? "Cambió después de presentarlo" : "Presentado") : errores.length ? `${errores.length} por corregir` : "Listo para presentar"}
    </Chip>
  );

  const cuerpo = (
    <>
      <Cifras>
        {def.cifras.map(([k, t]) => <Cifra key={k} etiqueta={t} valor={verMonto(deCentavos(v(k)))} />)}
      </Cifras>

      <div className="ui-avisos">
        {errores.map((a, i) => <p key={`e${i}`} className="ui-nota error">{a.texto}{a.enlace && <> <Link href={`/e/${id}${a.enlace}`}>Corregir →</Link></>}</p>)}
        {avisos.map((a, i) => <p key={`a${i}`} className="ui-nota aviso">{a.texto}</p>)}
      </div>

      {envio && (
        <div style={{ marginBottom: 14 }}>
        <Panel titulo="Presentación">
          <p className="sub" style={{ margin: 0 }}>
            Marcado como presentado{envio.en_cero && " en cero"} el {fechaHora(envio.enviado_en)} por {envio.quien ?? "—"}{envio.referencia && <> · referencia {envio.referencia}</>}.
            {envio.monto_pagar && <> A pagar: <strong>RD${verMonto(envio.monto_pagar)}</strong> antes del {verFecha(envio.fecha_limite)}{envio.notificacion_id && <> (<Link href={`/e/${id}/notificaciones`}>notificación de pago</Link>)</>}.</>}
            {envio.constancia_id && acuse && <> <a href={`/e/${id}/documentos/${envio.constancia_id}`} target="_blank" rel="noreferrer">Ver la constancia</a>.</>}
            Su nuevo saldo a favor pasa como saldo a favor anterior al {def.anual ? "ejercicio" : "mes"} siguiente.
          </p>
          {!acuse && (
            <>
              <p className="ui-nota aviso">Falta el acuse o la notificación de la DGII: la alerta de este formulario sigue hasta cargarlo.</p>
              {puede(permisos, "adjuntar") && (
                <Formulario accion={cargarAcuse.bind(null, id, formulario, p.periodo)} boton="Guardar el acuse" className="fila">
                  <label style={{ flex: "1 1 240px" }}>Acuse (PDF, JPG o PNG)<input type="file" data-grande name="constancia" required accept="application/pdf,image/jpeg,image/png" /></label>
                </Formulario>
              )}
            </>
          )}
          {cambio && <p className="error">Después de presentarlo cambió algo de este {def.anual ? "ejercicio" : "mes"}. Si corresponde, presenta una rectificativa y vuelve a marcarlo.</p>}
          {puede(permisos, "impuestos") && <Formulario accion={quitarDeclaracion.bind(null, id, formulario, p.periodo)} boton="Quitar marca de presentado" className="fila"><span /></Formulario>}
        </Panel>
        </div>
      )}

      <Formulario accion={guardarDeclaracion.bind(null, id, formulario, p.periodo)} boton={editar ? "Guardar y recalcular" : ""} className="it1">
        {def.hojas.map(([hoja, titulo]) => (
          <section key={hoja} className="ui-panel formato-dgii">
            <header><h2>{titulo}</h2></header>
            <div className="cuerpo">
            {def.secciones.filter((s) => s.hoja === hoja).map((s) => (
              <div key={s.titulo} className="ui-tabla">
                <table className="tabla-it1">
                  <thead><tr><th>Casilla</th><th>{s.titulo}</th>{s.encabezados.map((e) => <th key={e} className="num">{e}</th>)}</tr></thead>
                  <tbody>
                    {s.renglones.map((f) => (
                      <tr key={f.n} className={f.columnas.every((col) => !col.editable) ? "calculada" : undefined}>
                        <td>{f.n}</td><td>{f.texto}</td>{f.columnas.map(celda)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
            </div>
          </section>
        ))}
        {guardado && <p className="sub">Última edición: {fechaHora(guardado.actualizado_en)} por {guardado.quien ?? "—"}.</p>}
      </Formulario>

      {editar && errores.length === 0 && (
        <div style={{ marginBottom: 14 }}>
        <Panel titulo="Marcar como presentado">
        <Formulario accion={presentarDeclaracion.bind(null, id, formulario, p.periodo)} boton="Marcar como presentado" className="ui-form-grilla">
          <label>Referencia de la Oficina Virtual (opcional)<input name="referencia" maxLength={60} /></label>
          <label>Monto a pagar (RD$)<input name="monto_pagar" inputMode="decimal" defaultValue={montoSugerido(formulario, r.valores)} /></label>
          <label>Fecha límite de pago<input type="date" name="fecha_limite" defaultValue={vence} /></label>
          <label>Constancia (PDF, JPG o PNG; opcional)<input type="file" data-grande name="constancia" accept="application/pdf,image/jpeg,image/png" /></label>
          <p className="sub completo" style={{ margin: 0 }}>Si hay monto a pagar, se crea la notificación de pago de la DGII con esta constancia, para enviarla al cliente por WhatsApp.</p>
        </Formulario>
        </Panel>
        </div>
      )}
      {"ir6" in r && <AnexoIr6 filas={(r as Resultado & { ir6: FilaIr6[] }).ir6} descarga={`/e/${id}/exportar/ir6?periodo=${p.periodo}`} />}
      <ResumenOrigen r={r} etiqueta={etiqueta} />
    </>
  );

  if (incrustada) {
    return (
      <>
        <div className="ui-fila" style={{ marginBottom: 12, justifyContent: "space-between" }}>
          <p className="sub" style={{ margin: 0 }}>Lo que sale de la contabilidad se llena solo; lo demás se escribe. Vence el {verFecha(vence)}.</p>
          {estadoChip}
        </div>
        {cuerpo}
      </>
    );
  }
  return (
    <Pagina
      migas={[{ texto: "Impuestos" }, { texto: "Reportes DGII", href: `/e/${id}/dgii?mes=${mesTexto}` }, { texto: formulario }]}
      titulo={def.nombre}
      descripcion={`Borrador con las casillas del formulario oficial de la DGII. Lo que el sistema sabe se llena solo; lo demás se escribe. Vence el ${verFecha(vence)}.`}
      acciones={<>{estadoChip}<Descargar href={`/e/${id}/exportar/${def.ruta}?periodo=${p.periodo}`} /></>}
    >
      <form className="ui-filtros">
        <label>Mes que se declara<input type="month" name="mes" defaultValue={mesTexto} /></label>
        <button className="ui-boton">Ver</button>
      </form>
      {cuerpo}
    </Pagina>
  );
}

function AnexoIr6({ filas, descarga }: { filas: FilaIr6[]; descarga: string }) {
  return (
    <div style={{ marginTop: 14 }}>
    <Panel titulo="Anexo IR-6 · Detalle de las retenciones del mes" acciones={filas.length > 0 ? <Descargar href={descarga} /> : undefined}>
      <p className="sub" style={{ marginTop: 0 }}>El formulario pide conservar este detalle por beneficiario, disponible para la DGII. Sale de los pagos con retención de ISR.</p>
      {filas.length === 0 ? <p className="sub">No hubo retenciones de ISR este mes.</p> : (
        <div className="ui-tabla"><table>
          <thead><tr><th>Fecha</th><th>Pago</th><th>Forma de pago</th><th>Beneficiario</th><th>RNC/Cédula</th><th>Código</th><th className="num">Monto del pago</th><th className="num">Sujeto a retención</th><th className="num">Tasa</th><th className="num">Retenido</th></tr></thead>
          <tbody>{filas.map((f, i) => (
            <tr key={i}>
              <td>{verFecha(f.fecha)}</td><td>{f.pagoNumero}</td><td>{f.formaPago}</td><td>{f.beneficiario}</td><td>{f.identificacion}</td>
              <td className={f.codigo === null ? "error" : undefined}>{f.codigo ?? "Sin concepto"}</td>
              <td className="num">{verMonto(deCentavos(f.montoPago))}</td><td className="num">{verMonto(deCentavos(f.sujeto))}</td>
              <td className="num">{deCentavos(f.tasa)} %</td><td className="num">{verMonto(deCentavos(f.retenido))}</td>
            </tr>))}
          </tbody>
        </table></div>
      )}
    </Panel>
    </div>
  );
}

function ResumenOrigen({ r, etiqueta }: { r: Resultado; etiqueta?: (k: string) => string }) {
  const filas = Object.entries(r.origen);
  if (!filas.length) return null;
  return (
    <details className="ui-panel" style={{ marginTop: 14 }}>
      <summary>De dónde salen los valores sugeridos</summary>
      <div className="cuerpo"><ul style={{ margin: 0 }}>{filas.map(([k, t]) => <li key={k}><b>{etiqueta ? etiqueta(k) : k.startsWith("A") ? `Anexo A ${k.slice(1)}` : `Casilla ${k.slice(1).replace(/[a-z]$/, "")}`}</b>: {t}</li>)}</ul></div>
    </details>
  );
}
