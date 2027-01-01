import { BotonesLista } from "@/app/botones-lista";
import Link from "next/link";
import { Descargar } from "@/app/descargar";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Panel, Vacio, type Tono } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoEmpresa, misFirmas } from "@/lib/acceso";
import { listarCuentas } from "@/lib/cuentas";
import { conEmpresa } from "@/lib/db";
import { listarUnidades, UNIDAD_A_LA_VISTA } from "@/lib/empresa-propia";
import { CATEGORIAS } from "@/lib/ficha";
import { listarImpuestos } from "@/lib/fiscal";
import { aCentavos, hoyISO, verFecha, verMonto } from "@/lib/montos";
import { horasEnCampo } from "@/lib/rentabilidad";
import { verTiempo } from "@/lib/bitacora";
import { puede } from "@/lib/permisos";
import { CATEGORIAS_PRECIO, GRUPOS_SERVICIO, preciosVigentes } from "@/lib/precios";
import { LISTA_P01 } from "@/lib/lista-p01";
import { requisitosDeServicio } from "@/lib/trabajos";
import { PestanasFacturacion } from "../facturacion-pestanas";
import { cargarLista, guardarServicio } from "../ventas-acciones";
import { agregarRequisitoServicio, quitarRequisitoServicio } from "../trabajo-acciones";

export const metadata = { title: "Catálogo de servicios · Empire Tax & Legal" };

type Servicio = {
  id: string; nombre: string; precio: string; impuesto_id: string | null; impuesto_adicional_id: string | null;
  cuenta_ingreso_id: string | null; activo: boolean; cuenta: string | null; codigo: string | null; grupo: string | null;
  unidad_id: string | null; unidad: string | null; minutos: number | null;
};

const TONO_GRUPO: Record<string, Tono> = { contabilidad: "info", control_interno: "espera", auditoria: "aviso", laboral_tss: "ok", tributario: "peligro", otros: "neutro" };

// Catálogo de servicios en tarjetas (rediseño, entrega 10): al tocar una se ve su precio por categoría y su historial.
// La factura toma el precio de la categoría del cliente; los fijos usan sus precios acordados.
export default async function Servicios({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ editar?: string; nuevo?: string; grupo?: string; ver?: string; q?: string; vista?: string }>;
}) {
  const { id } = await params;
  const { editar, nuevo, grupo, ver, q = "", vista } = await searchParams;
  const { permisos, usuario, pestanas, empire, autorizaDescuentos } = await accesoEmpresa(id);
  const esPropia = (await misFirmas(usuario.id)).some((f) => f.empresa_propia_id === id);
  const puedeCargar = puede(permisos, "empresa") && esPropia;
  const totalP01 = Object.values(LISTA_P01).flat().length;
  const hoy = hoyISO();
  const { servicios, ingresos, impuestos, precios, unidades } = await conEmpresa(id, async (tx) => ({
    impuestos: (await listarImpuestos(tx)).filter((i) => i.activo),
    servicios: await tx<Servicio[]>`
      SELECT s.id, s.nombre, s.precio::text, s.impuesto_id, s.impuesto_adicional_id, s.cuenta_ingreso_id, s.activo, s.codigo, s.grupo,
             s.unidad_id, s.minutos_estandar AS minutos, u.nombre AS unidad, c.codigo || ' · ' || c.nombre AS cuenta
        FROM servicios s LEFT JOIN cuentas c ON c.id = s.cuenta_ingreso_id LEFT JOIN unidades_negocio u ON u.id = s.unidad_id
       ORDER BY s.activo DESC, s.grupo NULLS LAST, s.codigo NULLS LAST, s.nombre`,
    ingresos: (await listarCuentas(tx)).filter((c) => c.tipo === "ingreso" && c.de_detalle && c.activa),
    precios: await preciosVigentes(tx, hoy),
    unidades: await listarUnidades(tx),
  }));
  const editable = puede(permisos, "registrar") && (!empire || !!autorizaDescuentos);
  const nombreImpuesto = new Map(impuestos.map((i) => [i.id, i.nombre]));
  const principales = impuestos.filter((i) => i.tipo === "itbis" || i.tipo === "exento");
  const adicionales = impuestos.filter((i) => i.tipo !== "itbis" && i.tipo !== "exento");
  const enEdicion = editable ? servicios.find((s) => s.id === editar) : undefined;
  const visto = enEdicion ? undefined : servicios.find((s) => s.id === ver);
  const historial = visto ? await conEmpresa(id, (tx) => tx<{ categoria: string; precio: string; desde: string }[]>`
    SELECT categoria, precio::text, to_char(vigente_desde, 'YYYY-MM-DD') AS desde FROM precios_servicio WHERE servicio_id = ${visto.id}
     ORDER BY vigente_desde DESC, categoria`) : [];
  const creando = editable && !enEdicion && nuevo === "1";
  const vigentes = enEdicion ? precios.get(enEdicion.id) ?? {} : {};
  // Requisitos del servicio: lo que se le pide al cliente; se copian a cada trabajo nuevo de este servicio.
  const paraRequisitos = enEdicion ?? visto;
  const requisitos = paraRequisitos && esPropia ? await conEmpresa(id, (tx) => requisitosDeServicio(tx, paraRequisitos.id)) : [];
  const llano = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const visibles = servicios.filter((s) => (!grupo || (s.grupo ?? "otros") === grupo) && (!q.trim() || llano(`${s.codigo ?? ""} ${s.nombre}`).includes(llano(q.trim()))));
  // «Desde»: el precio más bajo entre las categorías; sin ellas, el general.
  const desdeDe = (s: Servicio) => Object.values(precios.get(s.id) ?? {}).reduce<string | null>((m, p) => (m === null || aCentavos(p) < aCentavos(m) ? p : m), null);
  const sinImpuesto = servicios.filter((s) => s.activo && !s.impuesto_id).length;
  const base = `/e/${id}/servicios`;
  const enlace = (cambios: Record<string, string | null>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ grupo, q, vista, ...cambios })) { if (v) u.set(k, v); }
    const s = u.toString();
    return s ? `${base}?${s}` : base;
  };

  const formulario = (enEdicion || creando) && (
    <Panel titulo={enEdicion ? `Editar ${enEdicion.nombre}` : "Nuevo producto o servicio"}>
      <Formulario key={enEdicion?.id ?? "nuevo"} accion={guardarServicio.bind(null, id)} boton="Guardar" className="ui-form-grilla">
        {enEdicion && <input type="hidden" name="id" value={enEdicion.id} />}
        <label>Código<input name="codigo" defaultValue={enEdicion?.codigo ?? ""} maxLength={20} placeholder="Opcional" /></label>
        <label className="completo">Nombre<input name="nombre" defaultValue={enEdicion?.nombre} required /></label>
        <label>Grupo
          <select name="grupo" defaultValue={enEdicion?.grupo ?? ""}>
            <option value="">Sin grupo</option>
            {Object.entries(GRUPOS_SERVICIO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label>Precio general<input name="precio" inputMode="decimal" defaultValue={enEdicion?.precio ?? ""} required /></label>
        <label>ITBIS
          <select name="impuesto" defaultValue={enEdicion?.impuesto_id ?? principales[0]?.id} required>
            {principales.map((i) => <option key={i.id} value={i.id}>{i.nombre}</option>)}
          </select>
        </label>
        {adicionales.length > 0 && (
          <label>Otro cargo
            <select name="impuesto_adicional" defaultValue={enEdicion?.impuesto_adicional_id ?? ""}>
              <option value="">Ninguno</option>
              {adicionales.map((i) => <option key={i.id} value={i.id}>{i.nombre}</option>)}
            </select>
          </label>
        )}
        {empire && <label>Tiempo estándar (horas)<input name="tiempo_estandar" inputMode="decimal" defaultValue={horasEnCampo(enEdicion?.minutos ?? null)} placeholder="Ej.: 2 o 1:30" /></label>}
        <label className="completo">Cuenta de ingreso
          <select name="cuenta_ingreso" defaultValue={enEdicion?.cuenta_ingreso_id ?? ""}>
            <option value="">La de la unidad o la de Configuración de ventas</option>
            {ingresos.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}
          </select>
        </label>
        {!UNIDAD_A_LA_VISTA && <input type="hidden" name="unidad" defaultValue={enEdicion?.unidad_id ?? ""} />}
        {UNIDAD_A_LA_VISTA && unidades.length > 0 && (
          <label>Unidad de negocio
            <select name="unidad" defaultValue={enEdicion?.unidad_id ?? ""}>
              <option value="">Sin unidad</option>
              {unidades.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
            </select>
          </label>
        )}
        <fieldset className="completo" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="sub" style={{ margin: "0 0 8px" }}>
            Precios por categoría (sin ITBIS). Vacío: se usa el precio general. Un precio nuevo rige desde la fecha que pongas; lo ya facturado no cambia.
          </legend>
          <div className="ui-form-grilla">
            {CATEGORIAS_PRECIO.map((c) => (
              <label key={c}>{CATEGORIAS[c]}<input name={`p_${c}`} inputMode="decimal" defaultValue={vigentes[c] ?? ""} /></label>
            ))}
            <label>Vigente desde<input type="date" name="vigente_desde" defaultValue={hoy} /></label>
          </div>
        </fieldset>
        {enEdicion && (
          <label className="completo" style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <input type="checkbox" name="activo" defaultChecked={enEdicion.activo} style={{ minHeight: 0 }} /> Activo
          </label>
        )}
      </Formulario>
      <div className="ui-fila ui-aparte"><Link className="ui-boton chico" href={enlace({})}>Cancelar</Link></div>

      {enEdicion && esPropia && (
        <div className="ui-aparte">
          <h3 style={{ marginTop: 0 }}>Requisitos de este servicio</h3>
          <p className="sub">Lo que se le pide al cliente (información o documentos). Cada trabajo nuevo de este servicio los trae y no se entrega sin los obligatorios.</p>
          <ul>
            {requisitos.map((r) => (
              <li key={r.id}>{r.texto}{!r.obligatorio && <span className="sub"> (opcional)</span>} <Formulario accion={quitarRequisitoServicio.bind(null, id, r.id)} boton="Quitar" className="fila boton-chico"><span /></Formulario></li>
            ))}
            {requisitos.length === 0 && <li className="sub">Todavía no tiene requisitos.</li>}
          </ul>
          <Formulario key={`r-${requisitos.length}`} accion={agregarRequisitoServicio.bind(null, id, enEdicion.id)} boton="Agregar requisito" className="fila">
            <label style={{ flex: "2 1 280px" }}>Requisito<input name="texto" maxLength={300} required /></label>
            <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><input type="checkbox" name="opcional" style={{ minHeight: 0 }} /> Es opcional</label>
          </Formulario>
        </div>
      )}
    </Panel>
  );

  const ficha = visto && (
    <Panel titulo={visto.nombre} acciones={<Link className="ui-boton chico" href={enlace({ ver: null })}>Cerrar</Link>}>
      <p style={{ marginTop: 0 }}>
        <Chip tono={TONO_GRUPO[visto.grupo ?? "otros"]}>{GRUPOS_SERVICIO[visto.grupo ?? "otros"]}</Chip> {!visto.activo && <Chip>Inactivo</Chip>}
        {visto.codigo && <span className="sub"> · código {visto.codigo}</span>}
      </p>
      <div className="ui-tabla">
        <table>
          <thead><tr><th>Categoría</th><th className="num">Precio sin ITBIS</th></tr></thead>
          <tbody>
            {CATEGORIAS_PRECIO.map((c) => <tr key={c}><td>{CATEGORIAS[c]}</td><td className="num">{precios.get(visto.id)?.[c] !== undefined ? verMonto(precios.get(visto.id)![c]!) : "—"}</td></tr>)}
            <tr><td>General</td><td className="num">{verMonto(visto.precio)}</td></tr>
          </tbody>
        </table>
      </div>
      <p>ITBIS: {[visto.impuesto_id, visto.impuesto_adicional_id].filter(Boolean).map((x) => nombreImpuesto.get(x!) ?? "—").join(" + ") || "Sin impuesto"}</p>
      {empire && <p>Tiempo estándar: {visto.minutos ? verTiempo(visto.minutos) : "sin poner"}</p>}
      {requisitos.length > 0 && <><h3>Lo que se le pide al cliente</h3><ul>{requisitos.map((r) => <li key={r.id}>{r.texto}{!r.obligatorio && <span className="sub"> (opcional)</span>}</li>)}</ul></>}
      {historial.length > 0 && (
        <details>
          <summary>Historial de precios ({historial.length})</summary>
          <ul>{historial.map((h) => <li key={`${h.categoria}-${h.desde}`}>{verFecha(h.desde)} · {CATEGORIAS[h.categoria]}: {verMonto(h.precio)}</li>)}</ul>
        </details>
      )}
      {editable && <p style={{ marginBottom: 0 }}><Link className="ui-boton primario" href={enlace({ ver: null, editar: visto.id })}><Icono nombre="editar" />Editar</Link></p>}
    </Panel>
  );
  const panel = formulario || ficha;

  return (
    <Pagina
      migas={[{ texto: "Facturación" }, { texto: "Configuración", href: `/e/${id}/facturas/configuracion` }, { texto: "Catálogo de servicios" }]}
      titulo="Catálogo de servicios"
      descripcion="Lo que vendes, con un precio general y, si quieres, uno por categoría de cliente. La factura toma el de la categoría del cliente. Los precios no incluyen ITBIS."
      acciones={
        <>
          <details className="ui-menu-puntos">
            <summary className="ui-boton" aria-label="Más opciones">⋯</summary>
            <div>
              {puede(permisos, "exportar") && <Descargar href={`/e/${id}/exportar/lista-precios`} />}
              <BotonesLista tipo="servicios" destino={id} importar={editable ? `/e/${id}/servicios/importar` : null} />
            </div>
          </details>
          {editable && <Link className="ui-boton primario" href={enlace({ nuevo: "1", editar: null, ver: null })}><Icono nombre="mas" />Nuevo servicio</Link>}
        </>
      }
    >
      {empire && <PestanasFacturacion id={id} actual="config" pestanas={pestanas} />}
      <Cifras>
        <Cifra etiqueta="Activos" valor={servicios.filter((s) => s.activo).length} tono="ok" />
        <Cifra etiqueta="Inactivos" valor={servicios.filter((s) => !s.activo).length} />
        <Cifra etiqueta="Sin impuesto" valor={sinImpuesto} tono={sinImpuesto ? "aviso" : "neutro"} nota={sinImpuesto ? "Edítalos para poder facturarlos" : undefined} />
      </Cifras>

      {puedeCargar && (
        <details className="ui-panel" style={{ marginBottom: 16 }}>
          <summary style={{ padding: "12px 16px", cursor: "pointer" }}><strong>Lista de Precios EMP-P01 · edición octubre 2026</strong></summary>
          <div className="cuerpo" style={{ padding: "0 16px 14px" }}>
            <p className="sub">
              Carga los {totalP01} servicios con sus precios por categoría, sin ITBIS. Se puede repetir: no duplica nada y lo que hayas cambiado después
              de la edición se queda como está. El precio general queda en 0, para que a un cliente sin categoría no se le cobre otra columna por error.
            </p>
            <Formulario accion={cargarLista.bind(null, id)} boton="Cargar la lista EMP-P01" className="fila"><span /></Formulario>
          </div>
        </details>
      )}

      <nav className="ui-pastillas" aria-label="Categoría" style={{ marginBottom: 10 }}>
        <Link className="ui-pastilla" href={enlace({ grupo: null })} aria-current={!grupo ? "true" : undefined}>Todos</Link>
        {Object.entries(GRUPOS_SERVICIO).map(([k, v]) => <Link key={k} className="ui-pastilla" href={enlace({ grupo: k })} aria-current={grupo === k ? "true" : undefined}>{v}</Link>)}
      </nav>
      <form className="ui-filtros" aria-label="Buscar">
        {grupo && <input type="hidden" name="grupo" value={grupo} />}
        {vista && <input type="hidden" name="vista" value={vista} />}
        <input type="search" name="q" defaultValue={q} placeholder="Buscar un servicio" aria-label="Buscar un servicio" />
        <button className="ui-boton"><Icono nombre="buscar" />Buscar</button>
        <Link href={enlace({ vista: vista === "lista" ? null : "lista" })}>{vista === "lista" ? "Ver en tarjetas" : "Ver en lista"}</Link>
      </form>
      <div className={`ui-catalogo${panel ? " con-panel" : ""}`}>
        {visibles.length === 0 ? (
          <div className="ui-panel"><Vacio icono="documento" titulo={servicios.length ? "Ningún servicio con ese filtro" : "Todavía no hay servicios"} /></div>
        ) : vista === "lista" ? (
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Servicio</th><th>Categoría</th><th className="num">Desde</th></tr></thead>
              <tbody>
                {visibles.map((s) => (
                  <tr key={s.id} className={s.activo ? undefined : "anulado"}>
                    <td><Link href={enlace({ ver: s.id, editar: null, nuevo: null })}>{s.nombre}</Link></td>
                    <td>{GRUPOS_SERVICIO[s.grupo ?? "otros"]}</td>
                    <td className="num">{verMonto(desdeDe(s) ?? s.precio)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="ui-tarjetas">
            {visibles.map((s) => (
              <Link key={s.id} className="ui-tarjeta" href={enlace({ ver: s.id, editar: null, nuevo: null })} aria-current={ver === s.id || editar === s.id ? "true" : undefined}>
                <strong>{s.nombre}</strong>
                <span className="desde">{desdeDe(s) ? "Desde " : ""}RD$ {verMonto(desdeDe(s) ?? s.precio)}</span>
                <span className="chips">
                  <Chip tono={TONO_GRUPO[s.grupo ?? "otros"]}>{GRUPOS_SERVICIO[s.grupo ?? "otros"]}</Chip>
                  {!s.impuesto_id ? <Chip tono="aviso">Sin impuesto</Chip> : impuestos.find((x) => x.id === s.impuesto_id)?.tipo === "itbis" && <Chip>Con ITBIS</Chip>}
                  {!s.activo && <Chip>Inactivo</Chip>}
                </span>
              </Link>
            ))}
          </div>
        )}
        {panel && <div className="panel-servicio">{panel}</div>}
      </div>
    </Pagina>
  );
}
