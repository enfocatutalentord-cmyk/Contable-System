import Link from "next/link";
import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { SubirPresupuesto } from "@/app/subir-presupuesto";
import { puedeSubirPresupuesto } from "@/lib/regla-presupuesto";
import { accesoEmpresa, esUuid } from "@/lib/acceso";
import { NOMBRE_TIPO } from "@/lib/archivos-banco";
import { cuentaBancaria, listarImportaciones, listarMovimientos } from "@/lib/bancos";
import { detalleConciliado, lineasPendientes, listarReglas, sugerir, type Sugerencia } from "@/lib/conciliacion";
import { conEmpresa } from "@/lib/db";
import { aCentavos, verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import {
  conciliarMovimiento, desconciliarMovimiento, deshacer, guardarCuentaBancaria, registrarDesdeBanco, reincluirMovimiento, subirEstadoCuenta,
} from "../../bancos-acciones";
import { CamposUso } from "../campos-uso";

export const metadata = { title: "Cuenta bancaria · Empire Tax & Legal" };

const ESTADOS: Record<string, string> = { pendiente: "Por conciliar", conciliado: "Conciliado", excluido: "Excluido" };
const FILTROS: Record<string, string> = { pendiente: "Por conciliar", conciliado: "Conciliados", excluido: "Excluidos", todos: "Todos" };
const AVISOS: Record<string, string> = {
  conciliado: "Movimiento conciliado.", registrado: "Asiento registrado y movimiento conciliado.",
  desconciliado: "Movimiento desconciliado: vuelve a estar por conciliar.", excluido: "Movimiento excluido.", reincluido: "El movimiento vuelve a estar por conciliar.",
};
const fechaHora = (d: Date) => d.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "medium", timeStyle: "short" });

export default async function CuentaBanco({ params, searchParams }: {
  params: Promise<{ id: string; cid: string }>;
  searchParams: Promise<{ estado?: string; importados?: string; repetidos?: string; deshecha?: string; aviso?: string }>;
}) {
  const { id, cid } = await params;
  const sp = await searchParams;
  if (!esUuid(cid)) notFound();
  const { permisos, autorizaDescuentos, empire } = await accesoEmpresa(id);
  const firmaId = empire ? (await conEmpresa(id, (tx) => tx<{ firma_id: string }[]>`SELECT firma_id FROM empresas WHERE id = ${id}`))[0]?.firma_id : null;
  const subir = await conEmpresa(id, (tx) => puedeSubirPresupuesto(tx, autorizaDescuentos));
  const filtro = FILTROS[sp.estado ?? ""] ? sp.estado! : "pendiente";
  const datos = await conEmpresa(id, async (tx) => {
    const c = await cuentaBancaria(tx, cid).catch(() => null);
    if (!c) return null;
    const movimientos = await listarMovimientos(tx, cid, { estado: filtro === "todos" ? null : filtro, desde: null, hasta: null });
    const pendientes = movimientos.filter((m) => m.estado === "pendiente")
      .map((m) => ({ id: m.id, fecha: m.fecha, descripcion: m.descripcion, referencia: m.referencia, monto: aCentavos(m.monto), cuenta_bancaria_id: cid }));
    const sugerencias = pendientes.length ? sugerir(pendientes, await lineasPendientes(tx, cid), await listarReglas(tx)) : new Map<string, Sugerencia>();
    const conciliado = await detalleConciliado(tx, movimientos.filter((m) => m.estado === "conciliado").map((m) => m.id));
    return { c, movimientos, sugerencias, conciliado, importaciones: await listarImportaciones(tx, cid) };
  });
  if (!datos) notFound();
  const { c, movimientos, sugerencias, conciliado, importaciones } = datos;
  const registra = puede(permisos, "registrar");
  const contabiliza = puede(permisos, "contabilizar");
  const revierte = puede(permisos, "revertir");
  const configura = puede(permisos, "catalogo");
  const usd = c.moneda === "USD" ? "US$ " : "";

  return (
    <Pagina
      migas={[{ texto: "Contabilidad" }, { texto: "Bancos", href: `/e/${id}/bancos` }, { texto: c.nombre }]}
      titulo={c.nombre}
      aLaVista
      descripcion={`${c.banco}${c.numero ? ` · ****${c.numero}` : ""} · ${c.moneda} · cuenta contable ${c.codigo} ${c.cuenta} · se concilia desde el ${verFecha(c.fecha_inicial)}`}
      acciones={<Link className="ui-boton primario" href={`/e/${id}/bancos/${cid}/conciliacion`}>Reporte y cierre del mes</Link>}
    >
      {sp.importados && (
        <p className="ui-nota ok" role="status">
          Se importaron {sp.importados} movimiento{sp.importados === "1" ? "" : "s"}{sp.repetidos && sp.repetidos !== "0" ? ` (${sp.repetidos} ya estaban y no se repitieron)` : ""}.
        </p>
      )}
      {sp.deshecha && <p className="ui-nota ok" role="status">Importación deshecha: se quitaron sus movimientos.</p>}
      {sp.aviso && AVISOS[sp.aviso] && <p className="ui-nota ok" role="status">{AVISOS[sp.aviso]}</p>}
      <Cifras>
        <Cifra etiqueta="Saldo según banco" valor={`${usd}${verMonto(c.saldo_banco)}`} />
        <Cifra etiqueta={`Saldo en libros${c.moneda === "USD" ? " (RD$)" : ""}`} valor={verMonto(c.saldo_libros)} />
        <Cifra etiqueta="Por conciliar" valor={c.pendientes} tono={c.pendientes ? "aviso" : "ok"} />
      </Cifras>

      <div style={{ display: "grid", gap: 14 }}>
      {registra && c.activa && (
        <Panel titulo="Importar estado de cuenta">
          <Formulario accion={subirEstadoCuenta.bind(null, id, cid)} boton="Subir y ver la vista previa" className="fila">
            <label style={{ flex: "2 1 320px" }}>Archivo del banco (Excel .xlsx, CSV u OFX, hasta 4 MB)
              <input type="file" name="archivo" required accept=".xlsx,.csv,.txt,.ofx,.qfx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" />
            </label>
          </Formulario>
          <p className="sub" style={{ marginBottom: 0 }}>
            {c.formato ? "Se usará el mismo formato de la última vez; puedes cambiarlo en la vista previa." : "La primera vez se indica qué columna es cada dato; queda guardado para esta cuenta."}
          </p>
        </Panel>
      )}

      <Panel titulo="Movimientos del banco" total={movimientos.length} abierto>
      <nav className="ui-pastillas" aria-label="Filtro" style={{ marginBottom: 10 }}>
        {Object.entries(FILTROS).map(([k, v]) => (
          <Link key={k} className="ui-pastilla" aria-current={k === filtro ? "true" : undefined} href={`/e/${id}/bancos/${cid}?estado=${k}`}>{v}</Link>
        ))}
      </nav>
      <p className="sub" style={{ marginTop: 0 }}>
        Para cada movimiento se sugiere el cobro, pago o asiento que lo explica (mismo monto, fecha cercana o misma referencia)
        o, si no hay nada registrado, la regla que le aplica. Nada se concilia solo: revisa y confirma.
        {puede(permisos, "catalogo") && <> <Link href={`/e/${id}/bancos/reglas`}>Reglas</Link>.</>}
      </p>
      {movimientos.length === 0 ? <Vacio icono="check" titulo={filtro === "pendiente" ? "No hay movimientos por conciliar" : "No hay movimientos"} /> : (
      <div className="ui-tabla">
        <table>
          <thead><tr><th>Fecha</th><th>Descripción</th><th className="num">Entra</th><th className="num">Sale</th><th>Conciliación</th></tr></thead>
          <tbody>
            {movimientos.map((m) => {
              const s = sugerencias.get(m.id);
              return (
                <tr key={m.id} className={m.estado === "excluido" ? "anulado" : undefined}>
                  <td>{verFecha(m.fecha)}</td>
                  <td>{m.descripcion}{m.referencia && <div className="sub" style={{ margin: 0 }}>Ref. {m.referencia}</div>}</td>
                  <td className="num">{Number(m.monto) > 0 ? <>{usd}{verMonto(m.monto)}</> : ""}</td>
                  <td className="num">{Number(m.monto) < 0 ? <>{usd}{verMonto(m.monto.slice(1))}</> : ""}</td>
                  <td style={{ minWidth: 280 }}>
                    {m.estado === "pendiente" && (
                      <div className="conciliar">
                        {s?.tipo === "lineas" && (
                          <>
                            <div><Chip tono={s.confianza === "alta" ? "ok" : "aviso"}>{s.confianza === "alta" ? "Coincide" : "Posible"}</Chip> {s.motivo}</div>
                            <ul className="conciliar-lineas">
                              {s.lineas.map((l) => <li key={l.id}>{l.documento ?? l.concepto} · asiento {l.numero} del {verFecha(l.fecha)}{s.lineas.length > 1 && <> · {verMonto(l.monto)}</>}</li>)}
                            </ul>
                            {contabiliza && (
                              <Formulario accion={conciliarMovimiento.bind(null, id, m.id)} boton="Confirmar" className="fila">
                                {s.lineas.map((l) => <input key={l.id} type="hidden" name="linea" value={l.id} />)}
                              </Formulario>
                            )}
                          </>
                        )}
                        {s?.tipo === "regla" && (
                          <>
                            <div><Chip tono="info">Regla</Chip> {s.regla.nombre} → {s.regla.cuenta}</div>
                            {contabiliza && (
                              <Formulario accion={registrarDesdeBanco.bind(null, id, m.id)} boton="Registrar y conciliar" className="fila">
                                <input type="hidden" name="cuenta_id" value={s.regla.cuenta_id} />
                                <input type="hidden" name="concepto" value={s.regla.concepto} />
                                {c.moneda === "USD" && <label style={{ flex: "0 1 120px" }}>Tasa<input name="tasa" inputMode="decimal" required /></label>}
                                {subir && <SubirPresupuesto />}
                              </Formulario>
                            )}
                          </>
                        )}
                        {!s && <div className="sub" style={{ margin: 0 }}>Sin sugerencia.</div>}
                        <Link href={`/e/${id}/bancos/${cid}/m/${m.id}`}>{s ? "Otra opción" : "Buscar o registrar"}</Link>
                        {firmaId && !usd && !s && (
                          <Link href={`/firma/${firmaId}/empire/presupuesto?registrar=${Number(m.monto) < 0 ? "gasto" : "ingreso"}&monto=${encodeURIComponent(verMonto(m.monto.replace("-", "")))}&fecha=${m.fecha}&banco=${c.cuenta_id}`}>Registrar en el presupuesto</Link>
                        )}
                      </div>
                    )}
                    {m.estado === "conciliado" && (
                      <div className="conciliar">
                        <ul className="conciliar-lineas">
                          {(conciliado.get(m.id) ?? []).map((l) => (
                            <li key={l.asiento_id}>{l.documento ?? l.concepto} · <Link href={`/e/${id}/asientos/${l.asiento_id}`}>asiento {l.asiento}</Link></li>
                          ))}
                        </ul>
                        {revierte && <Formulario accion={desconciliarMovimiento.bind(null, id, m.id)} boton="Desconciliar" className="fila"><span /></Formulario>}
                      </div>
                    )}
                    {m.estado === "excluido" && (
                      <div className="conciliar">
                        <div>Excluido: {m.motivo_exclusion}</div>
                        {contabiliza && <Formulario accion={reincluirMovimiento.bind(null, id, m.id)} boton="Volver a incluir" className="fila"><span /></Formulario>}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      )}
      </Panel>

      <Panel titulo="Archivos importados" total={importaciones.length}>
      {importaciones.length === 0 ? <p className="sub" style={{ margin: 0 }}>Todavía no se ha importado ningún archivo.</p> : (
      <div className="ui-tabla">
        <table>
          <thead><tr><th>Archivo</th><th>Período</th><th className="num">Nuevos</th><th className="num">Ya estaban</th><th>Quién</th><th>Estado</th>{registra && <th />}</tr></thead>
          <tbody>
            {importaciones.map((i) => (
              <tr key={i.id} className={i.estado === "deshecha" ? "anulado" : undefined}>
                <td>{i.nombre}<div className="sub" style={{ margin: 0 }}>{NOMBRE_TIPO[i.tipo]}{i.recepcion_id && " · enviado por el cliente"}</div></td>
                <td>{i.desde ? `${verFecha(i.desde)} al ${verFecha(i.hasta)}` : ""}</td>
                <td className="num">{i.nuevos ?? ""}</td>
                <td className="num">{i.repetidos ?? ""}</td>
                <td>{i.quien}<div className="sub" style={{ margin: 0 }}>{fechaHora(i.importado_en ?? i.creado)}</div></td>
                <td><Chip tono={i.estado === "borrador" ? "aviso" : i.estado === "importada" ? "ok" : "neutro"}>{i.estado === "borrador" ? "Sin terminar" : i.estado === "importada" ? "Importado" : "Deshecho"}</Chip></td>
                {registra && (
                  <td>
                    {i.estado === "borrador" && <Link className="ui-boton chico" href={`/e/${id}/bancos/${cid}/importar/${i.id}`}>Seguir</Link>}
                    {i.estado === "importada" && i.conciliados === 0 && (
                      <Formulario accion={deshacer.bind(null, id, i.id)} boton="Deshacer importación" className="fila"><span /></Formulario>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}
      </Panel>

      {configura && (
        <details className="ui-panel">
          <summary><strong>Datos de la cuenta</strong></summary>
          <div className="cuerpo">
          <Formulario accion={guardarCuentaBancaria.bind(null, id, cid)} boton="Guardar" className="fila">
            <label style={{ flex: "1 1 180px" }}>Banco<input name="banco" required maxLength={80} defaultValue={c.banco} /></label>
            <label style={{ flex: "1 1 180px" }}>Nombre<input name="nombre" required maxLength={80} defaultValue={c.nombre} /></label>
            <label style={{ flex: "0 1 120px" }}>Últimos 4 dígitos<input name="numero" inputMode="numeric" pattern="\d{4}" maxLength={4} defaultValue={c.numero ?? ""} /></label>
            <input type="hidden" name="moneda" value={c.moneda} />
            <label style={{ flex: "0 1 170px" }}>Conciliar desde<input type="date" name="fecha_inicial" required defaultValue={c.fecha_inicial} /></label>
            <label style={{ flex: "0 1 170px" }}>Saldo del banco ese día<input name="saldo_inicial" inputMode="decimal" required defaultValue={c.saldo_inicial} /></label>
            <CamposUso uso={c.uso} nota={c.uso_nota} />
            <label className="casilla" style={{ flex: "0 1 140px" }}><input type="checkbox" name="activa" defaultChecked={c.activa} /> Activa</label>
          </Formulario>
          </div>
        </details>
      )}
      </div>
    </Pagina>
  );
}
