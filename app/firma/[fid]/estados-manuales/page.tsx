import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoFirma, esUuid, exigirPermiso, soloCliente } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { armarEstados, estadoManualDe, LINEAS_RESULTADOS, periodosGuardados, type Linea } from "@/lib/estados-manuales";
import { clientesDeFirma } from "@/lib/firma";
import { deCentavos, hoyISO, verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { fechaValida } from "@/lib/reportes";
import { CONCEPTOS_BALANCE } from "@/lib/saldos-registro";
import { guardarEstadosEnExpediente, guardarMontosEstados } from "../../estados-manuales-acciones";

export const metadata = { title: "Estados financieros a mano · Empire Tax & Legal" };

export default async function EstadosAMano({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => c.estado_cliente !== "retirado" && c.estado_cliente !== "prospecto");
  const anio = Number(hoyISO().slice(0, 4)) - 1;
  const desde = fechaValida(sp.desde ?? "") ? sp.desde! : `${anio}-01-01`;
  const hasta = fechaValida(sp.hasta ?? "") && sp.hasta! >= desde ? sp.hasta! : `${anio}-12-31`;
  const elegido = esUuid(sp.empresa ?? "") ? clientes.find((c) => c.id === sp.empresa) : undefined;

  const detalle = elegido ? await (async () => {
    const { empresa, permisos } = await exigirPermiso(elegido.id, "ver", "/estados");
    if (empresa.firma_id !== fid) notFound();
    const r = await conEmpresa(elegido.id, async (tx) => ({ guardado: await estadoManualDe(tx, desde, hasta), periodos: await periodosGuardados(tx) }));
    return { ...r, puedeEscribir: puede(permisos, "registrar"), puedeBajar: puede(permisos, "exportar"), puedeGuardar: puede(permisos, "adjuntar") };
  })() : null;

  const consulta = elegido ? new URLSearchParams({ empresa: elegido.id, desde, hasta }).toString() : "";

  const campo = (c: { clave: string; nombre: string }) => {
    const m = detalle!.guardado.montos[c.clave];
    return (
      <label key={c.clave} style={{ flex: "1 1 260px" }}>{c.nombre}
        <input key={`${consulta}:${m ?? ""}`} name={c.clave} inputMode="decimal" readOnly={!detalle!.puedeEscribir} defaultValue={m ? verMonto(m) : ""} style={{ textAlign: "right" }} />
      </label>
    );
  };
  const tabla = (lineas: Linea[]) => (
    <div className="ui-tabla">
      <table>
        <tbody>
          {lineas.map((l, i) => (
            <tr key={i} style={l.fuerte ? { fontWeight: 700 } : undefined}>
              <td>{l.texto}</td>
              <td className="num">{l.monto === null ? "" : verMonto(deCentavos(l.monto))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <Pagina
      migas={[{ texto: "Reportes y análisis" }, { texto: "Estados financieros a mano" }]}
      titulo="Estados financieros a mano"
      descripcion="Escribe todos los montos del cliente y el sistema suma, comprueba que cuadre y arma el documento con su logo. No usa sus facturas ni cambia sus otros estados."
    >
      <form method="get" className="ui-filtros">
        <label style={{ flex: "2 1 260px" }}>Cliente
          <select name="empresa" required defaultValue={elegido?.id ?? ""}>
            <option value="" disabled>Elige el cliente</option>
            {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </label>
        <label>Desde<input type="date" name="desde" defaultValue={desde} required /></label>
        <label>Hasta<input type="date" name="hasta" defaultValue={hasta} required /></label>
        <button className="ui-boton primario" type="submit">Abrir</button>
      </form>

      {!detalle && <div className="ui-panel"><Vacio titulo="Elige un cliente y el período" texto="Después escribes sus montos." /></div>}

      {elegido && detalle && (() => {
        const { guardado } = detalle;
        const hay = Object.keys(guardado.montos).length > 0;
        const e = armarEstados(guardado.montos);
        return (
          <div className="ui-pila">
            <h2 style={{ margin: 0 }}>{elegido.nombre} · {verFecha(desde)} al {verFecha(hasta)}</h2>
            {detalle.periodos.length > 0 && (
              <p className="sub" style={{ margin: 0 }}>Períodos guardados: {detalle.periodos.map((p) => (
                <a key={`${p.desde}${p.hasta}`} href={`?${new URLSearchParams({ empresa: elegido.id, desde: p.desde, hasta: p.hasta })}`} style={{ marginRight: 12 }}>{verFecha(p.desde)} al {verFecha(p.hasta)}</a>
              ))}</p>
            )}
            <Panel titulo="Montos">
              <p className="sub" style={{ marginTop: 0 }}>En pesos. Lo que dejes vacío no sale en el documento.{!detalle.puedeEscribir && " Tu perfil solo puede verlos."}</p>
              <Formulario key={consulta} accion={guardarMontosEstados.bind(null, fid, elegido.id, desde, hasta)} boton={detalle.puedeEscribir ? "Guardar" : ""} className="">
                <h3>Estado de resultados</h3>
                <div className="fila">{LINEAS_RESULTADOS.map(campo)}</div>
                {["Activos corrientes", "Activos no corrientes", "Pasivos", "Patrimonio"].map((g) => (
                  <div key={g}>
                    <h3>{g}</h3>
                    <div className="fila">{CONCEPTOS_BALANCE.filter((c) => c.grupo === g).map(campo)}</div>
                  </div>
                ))}
                <label>Notas (opcional; salen al final del documento)
                  <textarea key={`${consulta}:${guardado.notas ?? ""}`} name="notas" rows={4} maxLength={3000} readOnly={!detalle.puedeEscribir} defaultValue={guardado.notas ?? ""} />
                </label>
              </Formulario>
            </Panel>

            {hay && (
              <>
                {e.diferencia === 0n
                  ? <p className="ui-nota" role="status">El estado cuadra: los activos son iguales a los pasivos más el patrimonio.</p>
                  : <p className="ui-nota aviso" role="status">No cuadra por RD${verMonto(deCentavos(e.diferencia < 0n ? -e.diferencia : e.diferencia))}: {e.diferencia > 0n ? "hay más activos que pasivos y patrimonio" : "hay más pasivos y patrimonio que activos"}. El documento se puede generar cuando cuadre.</p>}
                <Panel titulo="Estado de resultados">{tabla(e.resultados)}</Panel>
                <Panel titulo="Estado de situación financiera">{tabla(e.situacion)}</Panel>
                {e.diferencia === 0n && (
                  <Panel titulo="Documento">
                    <div className="fila">
                      {detalle.puedeBajar && <a className="ui-boton primario" href={`/firma/${fid}/estados-manuales/archivo?${consulta}&formato=pdf`}>Descargar en PDF</a>}
                      {detalle.puedeBajar && <a className="ui-boton" href={`/firma/${fid}/estados-manuales/archivo?${consulta}&formato=xlsx`}>Descargar en Excel</a>}
                    </div>
                    {detalle.puedeGuardar && <Formulario accion={guardarEstadosEnExpediente.bind(null, fid, elegido.id, desde, hasta)} boton="Guardar en el expediente" className="fila"><></></Formulario>}
                  </Panel>
                )}
              </>
            )}
          </div>
        );
      })()}
    </Pagina>
  );
}
