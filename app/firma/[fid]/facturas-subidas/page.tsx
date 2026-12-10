import Link from "next/link";
import { Chip, Cifra, Cifras, Pagina, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { CampoRnc } from "@/app/campo-rnc";
import { Formulario } from "@/app/formulario";
import { SelectorClienteRapido } from "@/app/selector-cliente-rapido";
import { accesoFirma } from "@/lib/acceso";
import { TIPOS_GASTO } from "@/lib/compras";
import { conEmpresa } from "@/lib/db";
import { ESTADOS_SUBIDA, FORMAS_SUBIDA, listarSubidas, type Subida } from "@/lib/facturas-subidas";
import { clientesDeFirma } from "@/lib/firma";
import { iaDisponible } from "@/lib/lectura-ia";
import { verMonto } from "@/lib/montos";
import { CATEGORIAS, ESTADOS, listarRecepciones, type Recepcion } from "@/lib/recepciones";
import { subirFacturaAccion } from "@/app/e/[id]/facturas-subidas-acciones";
import { CampoItbis, RevisarSubida } from "@/app/e/[id]/facturas-subidas/revisar";
import { SubirFactura } from "@/app/e/[id]/facturas-subidas/subir";
import { subirDocumentos } from "@/app/e/[id]/recepcion-acciones";
import { elegirClienteYSeguir } from "../../cliente-rapido-acciones";
import { descartarDocumento, marcarDocumentoProcesado, procesarDocumento } from "../../documentos-acciones";
import { BotonLeerDocumento } from "./leer-ia";

export const metadata = { title: "Facturas y documentos · Empire Tax & Legal" };

const fechaHora = (d: Date) => d.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "medium", timeStyle: "short" });
const ES_FACTURA = ["application/pdf", "image/jpeg", "image/png"];
const VISTAS = { revisar: "Por revisar", registrar: "Por registrar", aprobados: "Aprobados y procesados", rechazados: "Rechazados y descartados" } as const;
type Vista = keyof typeof VISTAS;
// Los enlaces de antes traían el estado de la factura.
const ANTES: Record<string, Vista> = { recibida: "revisar", aprobada: "aprobados", rechazada: "rechazados", desestimada: "rechazados" };

type Borrador = { id: string; tipo: "compras" | "facturas"; ncf: string | null; quien: string; total: string; creado: Date };

// Facturas y documentos (rediseño por menú, entrega F): en una sola pantalla se sube, se completa, se revisa y se aprueba lo que mandan
// los clientes o trae la oficina. Lo aprobado queda en el 606 (gastos) o el 607 (ventas) de su cliente.
export default async function FacturasYDocumentos({ params, searchParams }: {
  params: Promise<{ fid: string }>;
  searchParams: Promise<{ cliente?: string; estado?: string; subir?: string; hecho?: string; borrador?: string }>;
}) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  const todos = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => !c.propia);
  const activos = todos.filter((c) => c.activa);
  const uno = todos.find((c) => c.id === sp.cliente) ?? null;
  const vista: Vista = sp.estado && sp.estado in VISTAS ? (sp.estado as Vista) : ANTES[sp.estado ?? ""] ?? "revisar";
  const clientes = uno ? [uno] : todos;
  const ia = iaDisponible();
  const borrador = sp.borrador && /^\/e\/[0-9a-f-]{36}\/(compras|facturas)\/[0-9a-f-]{36}$/.test(sp.borrador) ? sp.borrador : null;
  const formulario607 = borrador?.includes("/facturas/");

  const datos = await Promise.all(clientes.map((c) => conEmpresa(c.id, async (tx) => ({
    cliente: c,
    facturas: await listarSubidas(tx, "recibida"),
    documentos: await listarRecepciones(tx, "pendientes"),
    borradores: await tx<Borrador[]>`
      SELECT c.id, 'compras' AS tipo, c.ncf, p.nombre AS quien, c.total::text, c.creado FROM compras c JOIN proveedores p ON p.id = c.proveedor_id WHERE c.estado = 'borrador'
      UNION ALL
      SELECT f.id, 'facturas', COALESCE(f.ncf_externo, f.ncf), cl.nombre, f.total::text, f.creado FROM facturas f JOIN clientes cl ON cl.id = f.cliente_id WHERE f.estado = 'borrador'`,
    revisadas: vista === "aprobados" ? await listarSubidas(tx, "aprobada")
      : vista === "rechazados" ? [...await listarSubidas(tx, "rechazada"), ...await listarSubidas(tx, "desestimada")] : [] as Subida[],
    cerrados: vista === "aprobados" ? await listarRecepciones(tx, "procesado") : vista === "rechazados" ? await listarRecepciones(tx, "descartado") : [] as Recepcion[],
  }))));

  // Lo que falta revisar, de todos, lo más antiguo primero.
  const porRevisar = datos.flatMap((d) => [
    ...d.facturas.map((f) => ({ cliente: d.cliente, fecha: f.subido_en, factura: f, documento: null as Recepcion | null })),
    ...d.documentos.map((r) => ({ cliente: d.cliente, fecha: r.subido_en, factura: null as Subida | null, documento: r })),
  ]).sort((a, b) => a.fecha.getTime() - b.fecha.getTime());
  const borradores = datos.flatMap((d) => d.borradores.map((b) => ({ ...b, cliente: d.cliente }))).sort((a, b) => a.creado.getTime() - b.creado.getTime());
  const historia = datos.flatMap((d) => [
    ...d.revisadas.map((f) => ({
      clave: f.id, cliente: d.cliente, fecha: f.subido_en, que: `Factura n.º ${f.numero} · ${f.tipo === "gasto" ? "Gasto" : "Venta"}`,
      detalle: `${f.ncf ?? "Sin NCF"}${f.total ? ` · RD$${verMonto(f.total)}` : ""}${f.nombre_contraparte ? ` · ${f.nombre_contraparte}` : ""}`,
      estado: ESTADOS_SUBIDA[f.estado], nota: f.motivo, quien: f.revisado_por,
      registro: f.compra_id ? `/e/${d.cliente.id}/compras/${f.compra_id}` : f.factura_id ? `/e/${d.cliente.id}/facturas/${f.factura_id}` : null,
    })),
    ...d.cerrados.map((r) => ({
      clave: r.id, cliente: d.cliente, fecha: r.subido_en, que: CATEGORIAS[r.categoria], detalle: r.nombre, estado: ESTADOS[r.estado], nota: r.respuesta, quien: r.procesador,
      registro: r.compra_id ? `/e/${d.cliente.id}/compras/${r.compra_id}` : null,
    })),
  ]).sort((a, b) => b.fecha.getTime() - a.fecha.getTime()).slice(0, 300);

  const enlace = (v: Vista) => `/firma/${fid}/facturas-subidas?${new URLSearchParams({ ...(uno ? { cliente: uno.id } : {}), estado: v })}`;
  const filtro = uno?.id ?? "";
  const deQuien = uno ? ` de ${uno.nombre}` : "";

  const aviso = (texto: React.ReactNode) => <p className="ui-nota ok" role="status">{texto}</p>;
  const hayAviso = ["registrada", "aprobada", "rechazada", "desestimada", "descartado", "procesado"].includes(sp.hecho ?? "");

  return (
    <Pagina
      migas={[{ texto: "Facturas y documentos" }]}
      titulo="Facturas y documentos"
      descripcion={`Aquí se trabaja todo lo que mandan los clientes y lo que trae la oficina: se sube, se completa, se revisa y se aprueba. Lo aprobado queda en el 606 (gastos) o el 607 (ventas) de su cliente, con su archivo.`}
    >
      <Cifras>
        <Cifra etiqueta="Por revisar" valor={porRevisar.length} tono={porRevisar.length ? "aviso" : "neutro"} href={enlace("revisar")} activa={vista === "revisar"} />
        <Cifra etiqueta="Por registrar" valor={borradores.length} tono={borradores.length ? "info" : "neutro"} href={enlace("registrar")} activa={vista === "registrar"} nota="Ya revisadas" />
        <Cifra etiqueta="Aprobados y procesados" valor="Ver" href={enlace("aprobados")} activa={vista === "aprobados"} />
        <Cifra etiqueta="Rechazados y descartados" valor="Ver" href={enlace("rechazados")} activa={vista === "rechazados"} />
      </Cifras>

      {hayAviso && (
        <div style={{ display: "grid", gap: 8, marginBottom: 14 }}>
          {(sp.hecho === "registrada" || sp.hecho === "aprobada") && aviso(<>
            {sp.hecho === "registrada" ? `Aprobada y registrada en el ${formulario607 ? "607" : "606"}.` : "Aprobada: quedó pendiente de registrar."}{" "}
            {borrador && <Link href={borrador}>{sp.hecho === "registrada" ? `Ver el registro y anotar ${formulario607 ? "el cobro" : "el pago"}` : "Revisarla y registrarla"}</Link>}
          </>)}
          {sp.hecho === "rechazada" && aviso("Rechazada: el cliente ve el motivo y la sube de nuevo.")}
          {sp.hecho === "desestimada" && aviso("Desestimada: queda anotada y no entra.")}
          {sp.hecho === "descartado" && aviso("Documento descartado. El cliente ve el motivo.")}
          {sp.hecho === "procesado" && aviso("Documento marcado como procesado.")}
        </div>
      )}

      <form className="ui-filtros" aria-label="Elegir cliente">
        <label style={{ flex: "1 1 260px", maxWidth: 420 }}>Cliente
          <select key={filtro} name="cliente" defaultValue={filtro}>
            <option value="">Todos los clientes</option>
            {todos.map((c) => <option key={c.id} value={c.id}>{c.nombre}{c.activa ? "" : " (inactivo)"}</option>)}
          </select>
        </label>
        <input type="hidden" name="estado" value={vista} />
        <button className="ui-boton"><Icono nombre="buscar" />Ver</button>
        {uno && <Link href={enlace(vista).replace(/cliente=[^&]*&?/, "")}>Ver todos</Link>}
      </form>

      <details className="ui-panel" style={{ marginBottom: 14 }} open={!!uno && sp.subir === "1"}>
        <summary><strong><Icono nombre="mas" /> Subir facturas o documentos{uno ? ` de ${uno.nombre}` : " de un cliente (o de uno nuevo)"}</strong></summary>
        <div className="cuerpo">
          {uno ? (
            <div style={{ display: "grid", gap: 16 }}>
              <div>
                <h3 style={{ marginTop: 0 }}>Una factura (de gasto o de venta)</h3>
                <SubirFactura key={uno.id} accion={subirFacturaAccion.bind(null, uno.id)} equipo />
              </div>
              <div>
                <h3>Varios archivos u otro documento</h3>
                <Formulario key={`d-${uno.id}`} accion={subirDocumentos.bind(null, uno.id)} boton="Subir" className="fila">
                  <label style={{ flex: "2 1 280px" }}>Archivos (PDF, JPG o PNG, hasta 25 MB cada uno; los estados bancarios también en Excel, CSV u OFX)
                    <input type="file" data-grande name="archivos" accept="application/pdf,image/jpeg,image/png,.xlsx,.csv,.ofx" multiple required />
                  </label>
                  <label style={{ flex: "1 1 200px" }}>Qué es
                    <select name="categoria" defaultValue="gasto">{Object.entries(CATEGORIAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                  </label>
                  <label style={{ flex: "2 1 240px" }}>Nota (opcional)<input name="nota" maxLength={500} /></label>
                </Formulario>
              </div>
            </div>
          ) : (
            <>
              <p className="sub">Elige el cliente o créalo aquí para subir sus facturas o documentos.</p>
              <Formulario accion={elegirClienteYSeguir.bind(null, fid, "revisar")} boton="Seguir a subir" className="fila">
                <SelectorClienteRapido clientes={activos.map((c) => ({ id: c.id, nombre: c.nombre }))} crearClientes={firma.crear_clientes} />
              </Formulario>
            </>
          )}
        </div>
      </details>

      <h2 style={{ fontSize: "1.05rem", margin: "4px 0 10px" }}>{VISTAS[vista]}{deQuien}</h2>

      {vista === "revisar" && (
        porRevisar.length === 0 ? (
          <div className="ui-panel"><Vacio icono="check" titulo={`No hay nada por revisar${deQuien}`} texto="Cuando un cliente suba una factura o un documento, aparece aquí." /></div>
        ) : (
          <div style={{ display: "grid", gap: 12 }}>
            {porRevisar.map(({ cliente, factura: f, documento: r }) => f ? (
              <section key={f.id} className="ui-panel">
                <header>
                  <h2>{cliente.nombre} · {f.tipo === "gasto" ? "Gasto" : "Venta"} n.º {f.numero}</h2>
                  <div className="ui-acciones"><Chip tono="aviso">Por revisar</Chip><Chip>Factura · {FORMAS_SUBIDA[f.forma]}</Chip></div>
                </header>
                <div className="cuerpo">
                  <p style={{ margin: 0 }}>
                    <strong>{f.ncf ?? "Sin NCF"}</strong> · {f.total ? `RD$${verMonto(f.total)}` : "sin monto"}{f.nombre_contraparte ? ` · ${f.nombre_contraparte}` : ""}
                  </p>
                  <p className="sub" style={{ margin: "4px 0 8px" }}>
                    Subida{f.subido_por ? ` por ${f.subido_por}` : ""} el {fechaHora(f.subido_en)}
                    {f.documento && <> · <a href={`/e/${cliente.id}/documentos/${f.documento}`} target="_blank" rel="noreferrer">Ver el archivo</a></>}
                    {f.qr_url && <> · <a href={f.qr_url} target="_blank" rel="noreferrer">Consultar el timbre en la DGII</a></>}
                    {f.sin_credito && <> · sin crédito fiscal</>}
                    {cliente.responsable && <> · responsable {cliente.responsable}</>}
                  </p>
                  {f.marcas.length > 0 && (
                    <ul style={{ margin: "0 0 8px", paddingLeft: 20 }}>{f.marcas.map((m, i) => <li key={i} className={m.nivel === "error" ? "error" : undefined}>{m.texto}</li>)}</ul>
                  )}
                  <details open={porRevisar.length === 1}>
                    <summary>Completar y aprobar para el {f.tipo === "gasto" ? "606" : "607"}</summary>
                    <div style={{ marginTop: 10 }}>
                      <RevisarSubida empresaId={cliente.id} f={f} registra={firma.administrador} ia={ia} deLaFirma={{ filtroCliente: filtro }} />
                    </div>
                  </details>
                </div>
              </section>
            ) : r && (
              <section key={r.id} className="ui-panel">
                <header>
                  <h2>{cliente.nombre} · {CATEGORIAS[r.categoria]}</h2>
                  <div className="ui-acciones"><Chip tono="aviso">{ESTADOS[r.estado]}</Chip><Chip>Documento</Chip></div>
                </header>
                <div className="cuerpo">
                  <p className="sub" style={{ margin: "0 0 8px" }}>
                    <a href={`/e/${cliente.id}/recepcion/${r.id}`} target="_blank" rel="noopener">{r.nombre}</a> · subido por {r.quien ?? "—"} el {fechaHora(r.subido_en)}
                    {cliente.responsable && <> · responsable {cliente.responsable}</>}
                    {r.nota && <><br />«{r.nota}»</>}
                  </p>
                  {ES_FACTURA.includes(r.tipo) && r.categoria !== "estado_bancario" && r.categoria !== "contrato" ? (
                    <details>
                      <summary>Completar y aprobar para el 606 o el 607</summary>
                      <Formulario accion={procesarDocumento.bind(null, fid, cliente.id, r.id)} boton="Aprobar">
                        <input type="hidden" name="filtro_cliente" value={filtro} />
                        {ia && <BotonLeerDocumento empresaId={cliente.id} recepcionId={r.id} />}
                        <div className="fila">
                          <label>Es
                            <select name="tipo" defaultValue="gasto">
                              <option value="gasto">Un gasto o compra (606)</option>
                              <option value="ingreso">Una venta del cliente (607)</option>
                            </select>
                          </label>
                          <CampoRnc etiqueta="RNC o cédula de la otra parte" name="rnc" llena={{ nombre: "nombre" }} estilo={{ flex: "1 1 200px" }} />
                          <label style={{ flex: "2 1 200px" }}>Nombre<input name="nombre" maxLength={200} /></label>
                        </div>
                        <div className="fila">
                          <label style={{ flex: "1 1 160px" }}>NCF<input name="ncf" required placeholder="B0100000001" /></label>
                          <label>Fecha<input type="date" name="fecha" required /></label>
                          <label style={{ width: 140 }}>Subtotal<input name="subtotal" inputMode="decimal" required /></label>
                          <label style={{ width: 140 }}>ITBIS<input name="itbis" inputMode="decimal" defaultValue="0.00" /></label>
                          <CampoItbis />
                        </div>
                        <div className="fila">
                          <label style={{ flex: "2 1 240px" }}>Tipo de gasto del 606 (si es gasto)
                            <select name="tipo_gasto" defaultValue="02">{Object.entries(TIPOS_GASTO).map(([k, t]) => <option key={k} value={k}>{k} · {t}</option>)}</select>
                          </label>
                          <label>Es
                            <select name="clase" defaultValue="servicio"><option value="servicio">Servicio</option><option value="bien">Bien</option></select>
                          </label>
                        </div>
                        <p className="sub" style={{ margin: 0 }}>Se revisa (RNC, NCF, repetidas, crédito fiscal) y queda registrada en el 606 o el 607 con el archivo si tienes «Contabilizar»; si no, pendiente de registrar.</p>
                      </Formulario>
                    </details>
                  ) : (
                    <div className="fila" style={{ alignItems: "flex-end" }}>
                      <Formulario accion={marcarDocumentoProcesado.bind(null, fid, cliente.id, r.id)} boton="Marcar procesado" className="fila">
                        <input type="hidden" name="filtro_cliente" value={filtro} />
                        <label style={{ flex: "1 1 260px" }}>Respuesta para el cliente (opcional)<input name="respuesta" maxLength={500} /></label>
                      </Formulario>
                      <Link href={`/e/${cliente.id}/recepcion`}>Abrirlo en el cliente</Link>
                    </div>
                  )}
                  <details style={{ marginTop: 8 }}>
                    <summary>Descartar (no sirve)</summary>
                    <Formulario accion={descartarDocumento.bind(null, fid, cliente.id, r.id)} boton="Descartar" className="fila">
                      <input type="hidden" name="filtro_cliente" value={filtro} />
                      <label style={{ flex: "1 1 260px" }}>Motivo (lo ve el cliente)<input name="respuesta" required minLength={3} maxLength={500} placeholder="Ej.: la foto está borrosa" /></label>
                    </Formulario>
                  </details>
                </div>
              </section>
            ))}
          </div>
        )
      )}

      {vista === "registrar" && (
        <>
          <p className="sub">Ya revisadas, falta que las registre quien tiene el permiso «Contabilizar». Mientras tanto no entran en el 606 ni el 607.</p>
          {borradores.length === 0 ? (
            <div className="ui-panel"><Vacio icono="check" titulo={`No hay nada por registrar${deQuien}`} /></div>
          ) : (
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Cliente</th><th>Qué</th><th>NCF</th><th>De quién o a quién</th><th className="num">Total</th><th>Anotada</th><th /></tr></thead>
                <tbody>
                  {borradores.map((b) => (
                    <tr key={b.id}>
                      <td>{b.cliente.nombre}</td><td><Chip tono={b.tipo === "compras" ? "info" : "dorado"}>{b.tipo === "compras" ? "Compra (606)" : "Venta (607)"}</Chip></td><td>{b.ncf ?? "—"}</td><td>{b.quien}</td>
                      <td className="num">{verMonto(b.total)}</td><td>{fechaHora(b.creado)}</td>
                      <td><Link className="ui-boton chico" href={`/e/${b.cliente.id}/${b.tipo}/${b.id}`}>Revisar y registrar</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {(vista === "aprobados" || vista === "rechazados") && (
        historia.length === 0 ? (
          <div className="ui-panel"><Vacio titulo={`No hay nada en «${VISTAS[vista]}»${deQuien}`} /></div>
        ) : (
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Cliente</th><th>Qué</th><th>Detalle</th><th>Subido</th><th>Estado</th><th>Respuesta</th><th>Revisó</th><th /></tr></thead>
              <tbody>
                {historia.map((h) => (
                  <tr key={h.clave}>
                    <td>{h.cliente.nombre}</td><td>{h.que}</td><td>{h.detalle}</td><td>{fechaHora(h.fecha)}</td>
                    <td><Chip tono={vista === "aprobados" ? "ok" : "peligro"}>{h.estado}</Chip></td><td>{h.nota ?? "—"}</td><td>{h.quien ?? "—"}</td>
                    <td>{h.registro ? <Link href={h.registro}>Ver el registro</Link> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
    </Pagina>
  );
}
