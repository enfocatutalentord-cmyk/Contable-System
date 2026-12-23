import Link from "next/link";
import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Chip, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoFirma, esUuid, exigirPermiso, soloCliente } from "@/lib/acceso";
import { moverMes, nombreMes } from "@/lib/bitacora";
import { acusesDe, comparar, conArchivo, declaradoDe, esComparado, segunSistema, type Estado, type FormatoComparado, type Guardado, type Linea } from "@/lib/comparar-impuestos";
import { conEmpresa } from "@/lib/db";
import { clientesDeFirma } from "@/lib/firma";
import { MENSUALES, obligacionesActivas } from "@/lib/impuestos-mes";
import { deCentavos, hoyISO, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { guardarPresentado } from "../../../comparar-acciones";

export const metadata = { title: "Calculado contra presentado · Empire Tax & Legal" };

const ESTADOS: Record<Estado, { texto: string; tono: "ok" | "peligro" | "aviso" | "neutro" }> = {
  coincide: { texto: "Coincide", tono: "ok" }, diferencia: { texto: "Con diferencia", tono: "peligro" },
  incompleto: { texto: "Faltan cifras", tono: "aviso" }, sin_cargar: { texto: "Sin cargar", tono: "neutro" },
};
const ver = (l: Linea, v: bigint) => (l.cantidad ? String(v) : verMonto(deCentavos(v)));

// Entrega 15: lo que el sistema calcula con las facturas cargadas contra lo que se presentó en la DGII, por cliente y mes.
export default async function Comparar({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ mes?: string; empresa?: string; formato?: string }> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.mes ?? "") ? sp.mes! : moverMes(hoyISO().slice(0, 7), -1);
  const periodo = mes.replace("-", "");
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => c.activa && !c.propia && c.estado_cliente !== "prospecto" && c.estado_cliente !== "retirado");
  const elegido = esUuid(sp.empresa ?? "") ? clientes.find((c) => c.id === sp.empresa) : undefined;
  const base = `/firma/${fid}/impuestos/comparar`;
  const enlace = (extra: Record<string, string>) => `${base}?${new URLSearchParams({ mes, ...extra })}`;

  // Sin cliente: qué se ha cargado de cada uno y si cuadra. Solo se calcula lo que tiene algo cargado.
  const resumen = elegido ? [] : await Promise.all(clientes.map((c) => conEmpresa(c.id, async (tx) => {
    const cargado = await declaradoDe(tx, periodo);
    const estados: Partial<Record<FormatoComparado, Estado>> = {};
    for (const [f, d] of Object.entries(cargado) as [FormatoComparado, Guardado][]) estados[f] = comparar(f, await segunSistema(tx, f, periodo), d).estado;
    return { id: c.id, nombre: c.nombre, estados };
  })));

  let detalle: { formatos: { formato: FormatoComparado; estado: Estado; lineas: Linea[] }[]; guardado: Partial<Record<FormatoComparado, Guardado>> } | null = null;
  let puedeGuardar = false;
  if (elegido) {
    const { empresa, permisos } = await exigirPermiso(elegido.id, "ver", "/dgii");
    if (empresa.firma_id !== fid) notFound();
    puedeGuardar = puede(permisos, "impuestos");
    detalle = await conEmpresa(elegido.id, async (tx) => {
      const guardado = await declaradoDe(tx, periodo);
      const { activas } = await obligacionesActivas(tx);
      const lista = MENSUALES.filter((m) => activas.has(m.clave) || guardado[m.formato as FormatoComparado]).map((m) => m.formato as FormatoComparado);
      const formatos = [];
      for (const f of lista) formatos.push({ formato: f, ...comparar(f, await segunSistema(tx, f, periodo), guardado[f] ?? null) });
      return { formatos, guardado };
    });
  }
  const abierto = detalle?.formatos.find((f) => esComparado(sp.formato ?? "") && f.formato === sp.formato) ?? detalle?.formatos[0];
  const acuses = elegido && abierto ? await conEmpresa(elegido.id, (tx) => acusesDe(tx, abierto.formato, periodo)) : [];
  const guardado = abierto ? detalle?.guardado[abierto.formato] : undefined;
  const columnas = MENSUALES.map((m) => m.formato as FormatoComparado);

  return (
    <Pagina migas={[{ texto: "Impuestos", href: `/firma/${fid}/impuestos?mes=${mes}` }, { texto: "Calculado contra presentado" }]} titulo="Calculado contra presentado"
      descripcion="Lo que el sistema calcula con las facturas cargadas, al lado de lo que de verdad se presentó en la DGII. Se escriben las cifras de la declaración o, en el 606, 607 y 608, se sube el TXT que se envió. Lo calculado cambia si se cargan o corrigen facturas.">
      <form method="get" className="ui-filtros">
        <label style={{ flex: "2 1 260px" }}>Cliente
          <select name="empresa" defaultValue={elegido?.id ?? ""}>
            <option value="">Todos los clientes</option>
            {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </label>
        <label>Mes<input type="month" name="mes" defaultValue={mes} required /></label>
        <button className="ui-boton primario" type="submit">Ver<Icono nombre="flecha" /></button>
      </form>

      {!elegido && (resumen.length === 0 ? <div className="ui-panel"><Vacio icono="usuarios" titulo="No hay clientes" texto="Cuando haya clientes activos saldrán aquí." /></div> : (
        <div className="ui-tabla">
          <table>
            <thead><tr><th>Cliente · {nombreMes(mes)}</th>{columnas.map((f) => <th key={f}>{f}</th>)}</tr></thead>
            <tbody>
              {resumen.map((c) => (
                <tr key={c.id}>
                  <td><Link href={enlace({ empresa: c.id })}>{c.nombre}</Link></td>
                  {columnas.map((f) => {
                    const e = c.estados[f];
                    return <td key={f}><Link href={enlace({ empresa: c.id, formato: f })}>{e ? <Chip tono={ESTADOS[e].tono}>{ESTADOS[e].texto}</Chip> : <span className="sub">Sin cargar</span>}</Link></td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}

      {elegido && detalle && !abierto && <div className="ui-panel"><Vacio icono="info" titulo="Este cliente no declara estos formatos" texto="Revisa sus obligaciones en el Perfil fiscal." /></div>}
      {elegido && detalle && abierto && (
        <>
          <div className="ui-pastillas" style={{ marginBottom: 12 }}>
            {detalle.formatos.map((f) => (
              <Link key={f.formato} className="ui-pastilla" aria-current={f.formato === abierto.formato ? "true" : undefined} href={enlace({ empresa: elegido.id, formato: f.formato })}>
                {f.formato} · {ESTADOS[f.estado].texto}
              </Link>
            ))}
          </div>
          <Panel titulo={`${abierto.formato} · ${elegido.nombre} · ${nombreMes(mes)}`} acciones={<Chip tono={ESTADOS[abierto.estado].tono}>{ESTADOS[abierto.estado].texto}</Chip>}>
            <Formulario key={`${elegido.id}-${periodo}-${abierto.formato}-${guardado?.actualizado.getTime() ?? 0}`} accion={guardarPresentado.bind(null, fid, elegido.id, abierto.formato, periodo)} boton={puedeGuardar ? "Guardar lo presentado" : ""}>
              <div className="ui-tabla tabla-comparar">
                <table>
                  <thead><tr><th>Concepto</th><th className="num">Según el sistema</th><th className="num">Presentado en DGII</th><th className="num">Diferencia</th><th>Motivo de la diferencia</th></tr></thead>
                  <tbody>
                    {abierto.lineas.map((l) => (
                      <tr key={l.clave}>
                        <td>{l.nombre}</td>
                        <td className="num" data-rotulo="Según el sistema">{ver(l, l.sistema)}</td>
                        <td className="num" data-rotulo="Presentado en DGII"><input name={`v_${l.clave}`} aria-label={`Presentado: ${l.nombre}`} inputMode={l.cantidad ? "numeric" : "decimal"} disabled={!puedeGuardar}
                          defaultValue={guardado?.valores[l.clave] ?? ""} style={{ width: 140, textAlign: "right" }} /></td>
                        <td className="num" data-rotulo="Diferencia">
                          {l.diferencia === null ? "—" : l.diferencia === 0n ? <Chip tono="ok">Coincide</Chip> : <Chip tono="peligro">{l.diferencia > 0n ? "+" : ""}{ver(l, l.diferencia)}</Chip>}
                        </td>
                        <td data-rotulo="Motivo">{l.diferencia ? <input name={`m_${l.clave}`} aria-label={`Motivo: ${l.nombre}`} maxLength={300} disabled={!puedeGuardar} defaultValue={l.motivo ?? ""} style={{ minWidth: 200, width: "100%" }} /> : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="sub" style={{ margin: "6px 0" }}>Diferencia = presentado menos calculado. Lo que se deja vacío no se compara.</p>
              {puedeGuardar && (
                <div className="ui-filtros" style={{ alignItems: "flex-end" }}>
                  {conArchivo(abierto.formato) && <label style={{ flex: "1 1 260px" }}>El TXT que enviaste (llena las cifras solo)<input type="file" name="txt" accept=".txt,.TXT,text/plain" /></label>}
                  <label style={{ flex: "1 1 260px" }}>Acuse o declaración (PDF, JPG o PNG)<input type="file" data-grande name="constancia" accept="application/pdf,image/jpeg,image/png" /></label>
                </div>
              )}
            </Formulario>
            {acuses.length > 0 && <p className="sub" style={{ margin: 0 }}>Archivos: {acuses.map((a, i) => <span key={a.id}>{i ? " · " : ""}<a href={`/e/${elegido.id}/documentos/${a.id}`} target="_blank" rel="noreferrer">{a.nombre}</a></span>)}</p>}
            {guardado && <p className="sub" style={{ margin: 0 }}>Guardado por {guardado.quien ?? "—"}, {guardado.actualizado.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "short", timeStyle: "short" })}.</p>}
          </Panel>
        </>
      )}
    </Pagina>
  );
}
