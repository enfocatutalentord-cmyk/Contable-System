import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Panel, Vacio, type Tono } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoEmpresa } from "@/lib/acceso";
import { nombreMes } from "@/lib/bitacora";
import { conEmpresa } from "@/lib/db";
import { contadorMes, ESTADOS_SUBIDA, FORMAS_SUBIDA, listarSubidas } from "@/lib/facturas-subidas";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { subirFacturaAccion } from "../facturas-subidas-acciones";
import { leerPendientesConIa } from "../lectura-ia-acciones";
import { iaDisponible } from "@/lib/lectura-ia";
import { RevisarSubida } from "./revisar";
import { SubirFactura } from "./subir";

const fechaHora = (d: Date) => d.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "short", timeStyle: "short" });
const FILTROS: Record<string, string> = { recibida: "Por revisar", aprobada: "Aprobadas", rechazada: "Rechazadas", desestimada: "Desestimadas", todas: "Todas" };
const tonoEstado = (e: string): Tono => (e === "aprobada" ? "ok" : e === "rechazada" ? "peligro" : e === "recibida" ? "aviso" : "neutro");

// Facturas que sube el cliente desde la aplicación (bloque 8b; documento «Sistema Empire · Fase 2», sección 3). El cliente las sube
// y ve su estado («Mis facturas»); el equipo las revisa: aprobar (pasa a borrador de compra o de venta), rechazar o desestimar.
export default async function FacturasSubidas({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ estado?: string; hecho?: string; compra?: string; venta?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { empresa, permisos, paraClientes } = await accesoEmpresa(id);
  const mes = hoyISO().slice(0, 7);
  const filtro = sp.estado && sp.estado in FILTROS ? sp.estado : paraClientes ? "todas" : "recibida";
  const { lista, contador } = await conEmpresa(id, async (tx) => ({
    lista: await listarSubidas(tx, filtro === "todas" ? null : filtro), contador: await contadorMes(tx, mes),
  }));
  const sube = puede(permisos, "adjuntar");
  const revisa = !paraClientes && puede(permisos, "registrar");
  const registra = revisa && puede(permisos, "contabilizar"); // al aprobar queda registrada en el 606 o el 607 (Prioridad 1.3)
  const doc = (did: string) => `/e/${id}/documentos/${did}`;
  const ia = revisa && iaDisponible();

  const resumen = (
    <Cifras>
      <Cifra etiqueta={`Gastos subidos en ${nombreMes(mes)}`} valor={contador.gastos} nota={`${contador.gastos_ok} aprobados`} />
      <Cifra etiqueta={`Ventas subidas en ${nombreMes(mes)}`} valor={contador.ingresos} nota={`${contador.ingresos_ok} aprobadas`} />
      <Cifra etiqueta="En revisión" valor={contador.revision} tono={contador.revision ? "aviso" : "neutro"} />
    </Cifras>
  );

  if (paraClientes) {
    return (
      <Pagina
        migas={[{ texto: "Mis facturas" }]}
        titulo="Mis facturas"
        descripcion="Sube aquí las facturas de tus gastos y de tus ventas. Con la foto basta; si es electrónica, la foto del código QR trae los datos sola."
      >
        {resumen}
        {sube && <Panel titulo="Subir una factura"><SubirFactura accion={subirFacturaAccion.bind(null, id)} /></Panel>}
        <h2 style={{ fontSize: "1.05rem", margin: "16px 0 10px" }}>Lo que he subido</h2>
        {lista.length === 0 ? (
          <div className="ui-panel"><Vacio icono="factura" titulo="Todavía no has subido facturas" texto="Cuando subas una, aquí ves si fue aprobada o si hay que corregirla." /></div>
        ) : (
          <div className="ui-tabla">
            <table>
              <thead><tr><th>N.º</th><th>Subida</th><th>Qué</th><th>NCF</th><th className="num">Total</th><th>Estado</th></tr></thead>
              <tbody>
                {lista.map((f) => (
                  <tr key={f.id}>
                    <td>{f.numero}</td>
                    <td>{fechaHora(f.subido_en)}</td>
                    <td>{f.tipo === "gasto" ? "Gasto" : "Venta"}{f.nombre_contraparte ? ` · ${f.nombre_contraparte}` : ""}</td>
                    <td>{f.ncf ?? "—"}</td>
                    <td className="num">{f.total ? verMonto(f.total) : "—"}</td>
                    <td><Chip tono={tonoEstado(f.estado)}>{ESTADOS_SUBIDA[f.estado]}</Chip>{f.motivo && <><br /><span className="sub">{f.motivo}</span></>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Pagina>
    );
  }

  return (
    <Pagina
      migas={[{ texto: "Clientes" }, { texto: "Facturas subidas" }]}
      titulo="Facturas subidas"
      descripcion={`Las facturas de gastos y de ventas que ${empresa.nombre} sube desde la aplicación. Se revisan solas al subirlas (RNC, NCF, repetidas, a nombre de otra empresa, sin crédito fiscal); aquí se completan, se aprueban (quedan registradas en el 606 o el 607), se rechazan para que la suba de nuevo o se desestiman. También se cargan aquí las que trae la oficina. Si el NCF está vencido o fuera de rango lo dice la DGII: este sistema no la consulta.`}
    >
      {(sp.hecho === "registrada" || sp.hecho === "aprobada" || sp.hecho === "rechazada" || sp.hecho === "desestimada") && (
        <div style={{ marginBottom: 14 }}>
          {sp.hecho === "registrada" && (
            <p className="ui-nota ok" role="status">
              Aprobada y registrada {sp.compra ? "en el 606" : "en el 607"}. {sp.compra ? <Link href={`/e/${id}/compras/${sp.compra}`}>Anotar el pago y las retenciones</Link>
                : sp.venta ? <Link href={`/e/${id}/facturas/${sp.venta}`}>Anotar el cobro y las retenciones</Link> : null}
            </p>
          )}
          {sp.hecho === "aprobada" && (
            <p className="ui-nota ok" role="status">
              Aprobada. {sp.compra ? <>Quedó el borrador de la compra: <Link href={`/e/${id}/compras/${sp.compra}`}>revisarlo y registrarlo</Link>.</>
                : sp.venta ? <>Quedó el borrador de la venta: <Link href={`/e/${id}/facturas/${sp.venta}`}>revisarlo y emitirlo</Link> (conserva su NCF).</> : null}
            </p>
          )}
          {sp.hecho === "rechazada" && <p className="ui-nota ok" role="status">Rechazada: el cliente ve el motivo y la sube de nuevo.</p>}
          {sp.hecho === "desestimada" && <p className="ui-nota ok" role="status">Desestimada: queda registrada y no entra.</p>}
        </div>
      )}
      {resumen}
      <div className="ui-pastillas" style={{ marginBottom: 14 }} role="navigation" aria-label="Estado">
        {Object.entries(FILTROS).map(([k, t]) => (
          <Link key={k} className="ui-pastilla" aria-current={k === filtro ? "true" : undefined} href={`/e/${id}/facturas-subidas?estado=${k}`}>{t}</Link>
        ))}
      </div>
      {sube && (
        <details className="ui-panel" style={{ marginBottom: 14 }}>
          <summary><strong><Icono nombre="mas" /> Subir una factura del cliente</strong></summary>
          <div className="cuerpo"><SubirFactura accion={subirFacturaAccion.bind(null, id)} equipo /></div>
        </details>
      )}

      {ia && filtro === "recibida" && lista.some((f) => f.documento) && (
        <div style={{ marginBottom: 12 }}><Formulario accion={leerPendientesConIa.bind(null, id)} boton="Leer las pendientes con IA" className="fila"><span className="sub">Lee hasta 8 a la vez, solo las que tienen datos vacíos. Nada se aprueba solo.</span></Formulario></div>
      )}
      {lista.length === 0 && <div className="ui-panel"><Vacio icono="factura" titulo={`No hay facturas en «${FILTROS[filtro]}»`} /></div>}
      <div style={{ display: "grid", gap: 12 }}>
        {lista.map((f) => (
          <section key={f.id} className="ui-panel">
            <header>
              <h2>N.º {f.numero} · {f.tipo === "gasto" ? "Gasto" : "Venta"}</h2>
              <div className="ui-acciones"><Chip tono={tonoEstado(f.estado)}>{ESTADOS_SUBIDA[f.estado]}</Chip><Chip>{FORMAS_SUBIDA[f.forma]}</Chip></div>
            </header>
            <div className="cuerpo">
              <p className="sub" style={{ marginTop: 0 }}>
                Subida el {fechaHora(f.subido_en)}{f.subido_por ? ` por ${f.subido_por}` : ""}
                {f.documento && <> · <a href={doc(f.documento)} target="_blank" rel="noreferrer">Ver el archivo</a></>}
                {f.qr_url && <> · <a href={f.qr_url} target="_blank" rel="noreferrer">Consultar el timbre en la DGII</a></>}
                {f.sin_credito && <> · sin crédito fiscal</>}
              </p>
              {f.marcas.length > 0 && (
                <ul style={{ margin: "0 0 8px", paddingLeft: 20 }}>
                  {f.marcas.map((m, i) => <li key={i} className={m.nivel === "error" ? "error" : undefined}>{m.texto}</li>)}
                </ul>
              )}
              {f.estado === "recibida" && revisa ? (
                <RevisarSubida empresaId={id} f={f} registra={registra} ia={ia} />
              ) : (
                <p style={{ margin: 0 }}>
                  {f.ncf ?? "Sin NCF"} · {f.fecha ? verFecha(f.fecha) : "sin fecha"} · {f.total ? `RD$${verMonto(f.total)}` : "sin monto"}
                  {f.nombre_contraparte && ` · ${f.nombre_contraparte}`}
                  {f.motivo && <> · <span className="sub">Motivo: {f.motivo}</span></>}
                  {f.revisado_por && <span className="sub"> · revisó {f.revisado_por}</span>}
                  {f.compra_id && <> · <Link href={`/e/${id}/compras/${f.compra_id}`}>Ver el registro y el pago</Link></>}
                  {f.factura_id && <> · <Link href={`/e/${id}/facturas/${f.factura_id}`}>Ver el registro y el cobro</Link></>}
                </p>
              )}
            </div>
          </section>
        ))}
      </div>
    </Pagina>
  );
}
