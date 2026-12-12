import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoFirma, esUuid, exigirPermiso, soloCliente } from "@/lib/acceso";
import { calcularRazones, verRazon } from "@/lib/analisis-financiero";
import { conEmpresa } from "@/lib/db";
import { clientesDeFirma } from "@/lib/firma";
import {
  ACTIVO_CORRIENTE, ACTIVO_NO_CORRIENTE, armarAnio, cierresGuardados, cifrasDe, informeDe, MOVIMIENTOS, OPINIONES, PASIVO_CORRIENTE, PASIVO_NO_CORRIENTE,
  PATRIMONIO, RESULTADOS, revisar, type Linea, type Texto,
} from "@/lib/informe-financiero";
import { deCentavos, hoyISO, verFecha, verMonto } from "@/lib/montos";
import { sumarMeses } from "@/lib/prestaciones";
import { puede } from "@/lib/permisos";
import { fechaValida } from "@/lib/reportes";
import { guardarInformeEnExpediente, guardarMontosInforme } from "../../informe-acciones";

export const metadata = { title: "Dictamen y estados financieros · Empire Tax & Legal" };

export default async function InformeFinanciero({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => c.estado_cliente !== "retirado" && c.estado_cliente !== "prospecto");
  const cierre = fechaValida(sp.cierre ?? "") ? sp.cierre! : `${Number(hoyISO().slice(0, 4)) - 1}-12-31`;
  const elegido = esUuid(sp.empresa ?? "") ? clientes.find((c) => c.id === sp.empresa) : undefined;

  const detalle = elegido ? await (async () => {
    const { empresa, permisos } = await exigirPermiso(elegido.id, "ver", "/estados");
    if (empresa.firma_id !== fid) notFound();
    const r = await conEmpresa(elegido.id, async (tx) => ({ ...await informeDe(tx, cierre), cierres: await cierresGuardados(tx) }));
    return { ...r, escribe: puede(permisos, "registrar"), baja: puede(permisos, "exportar"), adjunta: puede(permisos, "adjuntar") };
  })() : null;

  const anio = cierre.slice(0, 4), previo = sumarMeses(cierre, -12).slice(0, 4);
  const consulta = elegido ? new URLSearchParams({ empresa: elegido.id, cierre }).toString() : "";

  const grupo = (titulo: string, lineas: Linea[]) => (
    <>
      <tr><th colSpan={3} style={{ textAlign: "left" }}>{titulo}</th></tr>
      {lineas.map((l) => (
        <tr key={l.clave}>
          <td>{l.nombre}</td>
          {(["a", "b"] as const).map((col) => {
            const m = detalle!.datos[col][l.clave];
            return <td key={col} className="num"><input key={`${consulta}:${m ?? ""}`} name={`${col}_${l.clave}`} inputMode="decimal" readOnly={!detalle!.escribe} defaultValue={m ? verMonto(m) : ""} aria-label={`${l.nombre} ${col === "a" ? anio : previo}`} style={{ textAlign: "right", minWidth: 110 }} /></td>;
          })}
        </tr>
      ))}
    </>
  );
  const texto = (clave: Texto, etiqueta: string, filas = 0) => (
    <label style={{ flex: "1 1 260px" }}>{etiqueta}
      {filas
        ? <textarea key={`${consulta}:${detalle!.datos.textos[clave] ?? ""}`} name={clave} rows={filas} maxLength={4000} readOnly={!detalle!.escribe} defaultValue={detalle!.datos.textos[clave] ?? ""} />
        : <input key={`${consulta}:${detalle!.datos.textos[clave] ?? ""}`} name={clave} type={clave === "fecha_informe" ? "date" : "text"} maxLength={120} readOnly={!detalle!.escribe} defaultValue={detalle!.datos.textos[clave] ?? ""} />}
    </label>
  );

  return (
    <Pagina
      migas={[{ texto: "Reportes y análisis" }, { texto: "Dictamen y estados" }]}
      titulo="Dictamen y estados financieros"
      descripcion="Llena los montos del año y del anterior: salen los estados completos con sus notas y análisis (con el logo del cliente) y el dictamen (con el de Empire), en Word, según sus formatos."
    >
      <form method="get" className="ui-filtros">
        <label style={{ flex: "2 1 260px" }}>Cliente
          <select name="empresa" required defaultValue={elegido?.id ?? ""}>
            <option value="" disabled>Elige el cliente</option>
            {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </label>
        <label>Fecha de cierre<input type="date" name="cierre" defaultValue={cierre} required /></label>
        <button className="ui-boton primario" type="submit">Abrir</button>
      </form>

      {!detalle && <div className="ui-panel"><Vacio titulo="Elige un cliente y la fecha de cierre" texto="Después escribes sus montos." /></div>}

      {elegido && detalle && (() => {
        const hay = detalle.guardado && armarAnio(detalle.datos.a).hay;
        const problemas = detalle.guardado ? revisar(detalle.datos) : [];
        const columnas = hay ? cifrasDe(detalle.datos, cierre) : [];
        const documentos = [["estados", "Estados financieros"], ...(firma.administrador ? [["dictamen", "Dictamen"]] : [])] as ["estados" | "dictamen", string][];
        return (
          <div className="ui-pila">
            <h2 style={{ margin: 0 }}>{elegido.nombre} · al {verFecha(cierre)}</h2>
            {detalle.cierres.length > 0 && (
              <p className="sub" style={{ margin: 0 }}>Cierres guardados: {detalle.cierres.map((c) => <a key={c} href={`?${new URLSearchParams({ empresa: elegido.id, cierre: c })}`} style={{ marginRight: 12 }}>{verFecha(c)}</a>)}</p>
            )}
            <Panel titulo="Montos y datos">
              <p className="sub" style={{ marginTop: 0 }}>En pesos. Las pérdidas van con signo menos. El costo, los gastos y los dividendos, en positivo.{!detalle.escribe && " Tu perfil solo puede verlos."}</p>
              <Formulario key={consulta} accion={guardarMontosInforme.bind(null, fid, elegido.id, cierre)} boton={detalle.escribe ? "Guardar" : ""} className="">
                <div className="ui-tabla">
                  <table>
                    <thead><tr><th>Concepto</th><th className="num">{anio}</th><th className="num">{previo}</th></tr></thead>
                    <tbody>
                      {grupo("Activos corrientes", ACTIVO_CORRIENTE)}
                      {grupo("Activos no corrientes", ACTIVO_NO_CORRIENTE)}
                      {grupo("Pasivos corrientes", PASIVO_CORRIENTE)}
                      {grupo("Pasivos no corrientes", PASIVO_NO_CORRIENTE)}
                      {grupo("Patrimonio (sin el resultado del año)", PATRIMONIO)}
                      {grupo("Estado de resultados", RESULTADOS)}
                      {grupo("Movimientos del patrimonio", MOVIMIENTOS)}
                    </tbody>
                  </table>
                </div>
                <h3>Datos para las notas</h3>
                <div className="fila">
                  {texto("registro_mercantil", "Registro Mercantil")}{texto("ciudad", "Ciudad")}{texto("gerente", "Gerente general")}{texto("contador", "Contador(a)")}{texto("financiero", "Gerente financiero(a)")}
                </div>
                <h3>Datos del dictamen</h3>
                <div className="fila">
                  <label>Tipo de opinión
                    <select key={`${consulta}:${detalle.datos.opinion}`} name="opinion" defaultValue={detalle.datos.opinion}>{Object.entries(OPINIONES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                  </label>
                  <label>Marco contable
                    <select key={`${consulta}:${detalle.datos.marco}`} name="marco" defaultValue={detalle.datos.marco}><option value="pymes">NIIF para las PYMES</option><option value="niif">NIIF completas</option></select>
                  </label>
                  {texto("socio", "Socio del encargo")}{texto("icpard", "Registro ICPARD")}{texto("exequatur", "Exequátur")}{texto("registro_firma", "Registro ICPARD de la firma")}{texto("fecha_informe", "Fecha del informe")}
                </div>
                {texto("fundamento", "Fundamento (solo si la opinión no es favorable)", 4)}
                {texto("empresa_funcionamiento", "Empresa en funcionamiento (opcional: deja vacío si no aplica)", 3)}
                {texto("enfasis", "Párrafo de énfasis (opcional)", 3)}
                {texto("otras_cuestiones", "Otras cuestiones (opcional)", 3)}
              </Formulario>
            </Panel>

            {hay && problemas.map((x) => <p key={x} className="ui-nota aviso" role="status">{x}</p>)}

            {hay && (
              <Panel titulo="Análisis financiero">
                <div className="ui-tabla">
                  <table>
                    <thead><tr><th>Razón</th>{columnas.map((c) => <th key={c.titulo} className="num">{c.titulo}</th>)}</tr></thead>
                    <tbody>
                      <tr><td>Utilidad neta del año</td>{columnas.map((c) => <td key={c.titulo} className="num">{verMonto(deCentavos(c.utilidadNeta!))}</td>)}</tr>
                      {calcularRazones(columnas).map((r) => (
                        <tr key={r.clave}><td>{r.nombre}<div className="sub" style={{ margin: 0 }}>{r.formula}</div></td>{r.valores.map((v, i) => <td key={i} className="num">{"num" in v ? verRazon(r.kind, v.num) : "—"}</td>)}</tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>
            )}

            {hay && problemas.length === 0 && (
              <Panel titulo="Documentos">
                <p className="sub" style={{ marginTop: 0 }}>Salen en Word para revisar y completar lo que quede entre [corchetes] antes de firmar.</p>
                <div className="fila">
                  {detalle.baja && documentos.map(([k, n]) => <a key={k} className="ui-boton primario" href={`/firma/${fid}/informe/archivo?${consulta}&doc=${k}`}>Descargar {n}</a>)}
                </div>
                {detalle.adjunta && documentos.map(([k, n]) => <Formulario key={k} accion={guardarInformeEnExpediente.bind(null, fid, elegido.id, cierre, k)} boton={`Guardar ${n} en el expediente`} className="fila"><></></Formulario>)}
              </Panel>
            )}
          </div>
        );
      })()}
    </Pagina>
  );
}
