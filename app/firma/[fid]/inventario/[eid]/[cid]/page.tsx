import Link from "next/link";
import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoEmpresa, accesoFirma, esUuid, soloCliente } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { detalleConteo, ESTADOS_CONTEO, FILTROS_ARTICULOS, LIMITE_ARTICULOS, verCantidad } from "@/lib/inventario";
import { verFecha } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { cambiarEstadoConteoAccion, deshacerLecturaAccion, fijarTotalAccion, registrarLecturaAccion } from "../../../../inventario-acciones";
import { LectorConteo } from "../../lector";

export const metadata = { title: "Conteo de inventario · Empire Tax & Legal" };

const fechaHora = (d: Date) => d.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "short", timeStyle: "short" });

// Un conteo: el lector, lo contado, los códigos que no estaban en el listado y el listado con su total contado. Mientras el conteo está abierto no se muestra lo que dice el listado
// (conteo a ciegas, para no influir en quien cuenta); al cerrarlo salen la existencia y la diferencia.
export default async function Conteo({ params, searchParams }: {
  params: Promise<{ fid: string; eid: string; cid: string }>; searchParams: Promise<{ creado?: string; q?: string; ver?: string }>;
}) {
  const { fid, eid, cid } = await params;
  const sp = await searchParams;
  if (!esUuid(eid) || !esUuid(cid)) notFound();
  const { usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const { empresa, permisos } = await accesoEmpresa(eid);
  if (empresa.firma_id !== fid) notFound();
  const c = await conEmpresa(eid, (tx) => detalleConteo(tx, cid, { q: sp.q, ver: sp.ver }));
  if (!c) notFound();

  const cerrado = c.estado === "cerrado";
  const edita = puede(permisos, "registrar") && !cerrado;
  const ver = sp.ver && sp.ver in FILTROS_ARTICULOS ? sp.ver : "todos";
  const base = `/firma/${fid}/inventario/${eid}/${cid}`;
  const enlace = (v: string) => `${base}?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ver: v })}`;

  return (
    <Pagina
      migas={[{ texto: "Inventario" }, { texto: "Conteos de inventario", href: `/firma/${fid}/inventario` }, { texto: c.nombre }]}
      titulo={c.nombre}
      descripcion={<>
        {empresa.nombre} · conteo n.º {c.numero}{c.ubicacion && ` · ${c.ubicacion}`} · {verFecha(c.fecha)} · abierto por {c.creado_por}
        {c.archivo_id && <> · <a href={`/e/${eid}/documentos/${c.archivo_id}`} target="_blank" rel="noreferrer">Excel original</a></>}
      </>}
      acciones={cerrado ? <Link className="ui-boton primario" href={`${base}/reporte`}><Icono nombre="documento" />Reporte de diferencias</Link> : undefined}
    >
      {sp.creado && (
        <p className="ui-nota ok" role="status">
          Conteo abierto con {sp.creado} artículos.
          {c.con_nombre === 0 && " El listado no trae nombre: solo se verá el código."}
          {c.con_costo === 0 && " El listado no trae costo: el reporte de diferencias saldrá en cantidades, sin pesos."}
          {" "}Empieza a escanear o escribir los códigos.
        </p>
      )}

      <Cifras>
        <Cifra etiqueta="Estado" valor={ESTADOS_CONTEO[c.estado]} tono={cerrado ? "ok" : "neutro"}
          nota={cerrado && c.cerrado_en ? `${c.cerrado_por ? `por ${c.cerrado_por} · ` : ""}${fechaHora(c.cerrado_en)}` : undefined} />
        <Cifra etiqueta="Artículos contados" valor={`${c.contados} de ${c.total_articulos}`} />
        <Cifra etiqueta="Lecturas" valor={c.lecturas} nota={`${verCantidad(c.unidades)} unidades`} />
        <Cifra etiqueta="Códigos sin listado" valor={c.sin_listado.length} tono={c.sin_listado.length ? "peligro" : "neutro"} />
      </Cifras>

      <Panel titulo="Estado del conteo">
        <div className="fila" style={{ alignItems: "center", gap: 8 }}>
          <Chip tono={cerrado ? "ok" : "info"}>{ESTADOS_CONTEO[c.estado]}</Chip>
          {!cerrado && puede(permisos, "cerrar") && <Formulario accion={cambiarEstadoConteoAccion.bind(null, fid, eid, cid, "cerrado")} boton="Cerrar el conteo" className="fila"><></></Formulario>}
          {cerrado && puede(permisos, "reabrir") && <Formulario accion={cambiarEstadoConteoAccion.bind(null, fid, eid, cid, "abierto")} boton="Reabrir el conteo" className="fila"><></></Formulario>}
        </div>
        <p className="sub" style={{ marginBottom: 0 }}>
          {cerrado ? "Cerrado, no se cambia nada hasta reabrirlo. Abajo se ve lo que decía el listado y la diferencia."
            : "Mientras está abierto no se muestra lo que dice el listado, para no influir en quien cuenta. Al cerrarlo salen la existencia y la diferencia."}
        </p>
      </Panel>

      {edita && (
        <Panel titulo="Contar">
          <LectorConteo accion={registrarLecturaAccion.bind(null, fid, eid, cid)} />
        </Panel>
      )}

      {c.sin_listado.length > 0 && (
        <Panel titulo="Códigos que no están en el listado">
          <p className="sub" style={{ marginTop: 0 }}>Se anotaron pero no existen en el Excel del cliente: pueden ser sobrantes de mercancía que el sistema del cliente no tiene, o un código mal escaneado.</p>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {c.sin_listado.map((s) => <li key={s.codigo}><strong>{s.codigo}</strong> · {verCantidad(s.cantidad)} unidad{s.cantidad === 10n ** 4n ? "" : "es"} ({s.lecturas} lectura{s.lecturas > 1 ? "s" : ""})</li>)}
          </ul>
        </Panel>
      )}

      <Panel titulo="Últimas lecturas">
        <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 6 }}>
          {c.recientes.map((l) => (
            <li key={l.id} className="fila" style={{ alignItems: "center", gap: 8, ...(l.anulada ? { color: "var(--suave)", textDecoration: "line-through" } : {}) }}>
              <span>
                <strong>{l.nombre || l.codigo}</strong> {l.nombre && <span className="sub">({l.codigo})</span>} · {l.cantidad > 0n ? "+" : ""}{verCantidad(l.cantidad)}
                {l.origen === "ajuste" && " (total fijado a mano)"}{l.nota && ` · ${l.nota}`}
                <span className="sub"> · {l.quien}, {fechaHora(l.creado_en)}{l.anulada && " · deshecha"}</span>
              </span>
              {edita && !l.anulada && <Formulario accion={deshacerLecturaAccion.bind(null, fid, eid, cid, l.id)} boton="Deshacer" className="fila boton-chico"><></></Formulario>}
            </li>
          ))}
          {c.recientes.length === 0 && <li className="sub">Todavía no hay lecturas.</li>}
        </ul>
      </Panel>

      <section>
        <h2 style={{ fontSize: "1.05rem", margin: "16px 0 10px" }}>Artículos del listado</h2>
        <form method="get" action={base} className="ui-filtros">
          <input type="search" name="q" defaultValue={sp.q ?? ""} maxLength={60} placeholder="Buscar por código, nombre o código de barras" aria-label="Buscar por código, nombre o código de barras" />
          <input type="hidden" name="ver" value={ver} />
          <button className="ui-boton" type="submit"><Icono nombre="buscar" />Buscar</button>
          {(sp.q || ver !== "todos") && <Link href={base}>Quitar filtros</Link>}
        </form>
        <div className="ui-pastillas" style={{ marginBottom: 14 }} role="navigation" aria-label="Mostrar">
          {Object.entries(FILTROS_ARTICULOS).map(([k, n]) => <Link key={k} className="ui-pastilla" aria-current={k === ver ? "true" : undefined} href={enlace(k)}>{n}</Link>)}
        </div>
        <div className="ui-tabla">
          <table>
            <thead>
              <tr>
                <th>Código</th><th>Nombre</th><th>Unidad</th><th style={{ textAlign: "right" }}>Contado</th>
                {cerrado && <><th style={{ textAlign: "right" }}>Listado</th><th style={{ textAlign: "right" }}>Diferencia</th></>}
                {edita && <th>Fijar el total a mano</th>}
              </tr>
            </thead>
            <tbody>
              {c.articulos.map((a) => {
                const dif = a.contado - a.existencia;
                return (
                  <tr key={a.id}>
                    <td><strong>{a.codigo}</strong>{a.barras && <div className="sub" style={{ margin: 0 }}>barras {a.barras}</div>}</td>
                    <td>{a.nombre || <span className="sub">—</span>}</td>
                    <td>{a.unidad || <span className="sub">—</span>}</td>
                    <td style={{ textAlign: "right" }}>{a.lecturas ? verCantidad(a.contado) : <span className="sub">sin contar</span>}</td>
                    {cerrado && (
                      <>
                        <td style={{ textAlign: "right" }}>{verCantidad(a.existencia)}</td>
                        <td style={{ textAlign: "right", fontWeight: dif === 0n ? undefined : 600, color: dif === 0n ? undefined : dif < 0n ? "var(--peligro)" : "var(--dorado-texto, #8a6424)" }}>
                          {dif === 0n ? "0" : `${dif > 0n ? "+" : ""}${verCantidad(dif)}`}
                        </td>
                      </>
                    )}
                    {edita && (
                      <td>
                        <Formulario accion={fijarTotalAccion.bind(null, fid, eid, cid, a.id)} boton="Fijar" className="fila">
                          <label style={{ width: 120 }}><span className="sub">Total contado</span><input name="total" inputMode="decimal" required defaultValue={a.lecturas ? verCantidad(a.contado).replaceAll(",", "") : ""} /></label>
                          <label style={{ width: 150 }}><span className="sub">Nota</span><input name="nota" maxLength={300} /></label>
                        </Formulario>
                      </td>
                    )}
                  </tr>
                );
              })}
              
            </tbody>
          </table>
        </div>
        {c.articulos.length === 0 && <div className="ui-panel"><Vacio icono="buscar" titulo="No hay artículos con ese filtro" /></div>}
        {c.hay_mas && <p className="sub">Se muestran los primeros {LIMITE_ARTICULOS}. Usa la búsqueda para encontrar uno en particular.</p>}
      </section>
    </Pagina>
  );
}
