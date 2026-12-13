import { BotonesLista } from "@/app/botones-lista";
import Link from "next/link";
import { Descargar } from "@/app/descargar";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, ListaDetalle, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoEmpresa, misFirmas } from "@/lib/acceso";
import { listarCuentas } from "@/lib/cuentas";
import { conEmpresa } from "@/lib/db";
import { listarUnidades } from "@/lib/empresa-propia";
import { CATEGORIAS } from "@/lib/ficha";
import { listarImpuestos } from "@/lib/fiscal";
import { hoyISO, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { CATEGORIAS_PRECIO, GRUPOS_SERVICIO, preciosVigentes } from "@/lib/precios";
import { LISTA_P01 } from "@/lib/lista-p01";
import { requisitosDeServicio } from "@/lib/trabajos";
import { cargarLista, guardarServicio } from "../ventas-acciones";
import { agregarRequisitoServicio, quitarRequisitoServicio } from "../trabajo-acciones";

export const metadata = { title: "Catálogo de servicios · Empire Tax & Legal" };

type Servicio = {
  id: string; nombre: string; precio: string; impuesto_id: string | null; impuesto_adicional_id: string | null;
  cuenta_ingreso_id: string | null; activo: boolean; cuenta: string | null; codigo: string | null; grupo: string | null;
  unidad_id: string | null; unidad: string | null;
};

// Catálogo de servicios con su lista de precios: precio general y uno por categoría de cliente, con fecha de vigencia.
// La factura toma el de la categoría del cliente. Lista a la izquierda; a la derecha se edita o se crea uno nuevo.
export default async function Servicios({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ editar?: string; nuevo?: string; grupo?: string }>;
}) {
  const { id } = await params;
  const { editar, nuevo, grupo } = await searchParams;
  const { permisos, usuario } = await accesoEmpresa(id);
  const esPropia = (await misFirmas(usuario.id)).some((f) => f.empresa_propia_id === id);
  const puedeCargar = puede(permisos, "empresa") && esPropia;
  const totalP01 = Object.values(LISTA_P01).flat().length;
  const hoy = hoyISO();
  const { servicios, ingresos, impuestos, precios, unidades } = await conEmpresa(id, async (tx) => ({
    impuestos: (await listarImpuestos(tx)).filter((i) => i.activo),
    servicios: await tx<Servicio[]>`
      SELECT s.id, s.nombre, s.precio::text, s.impuesto_id, s.impuesto_adicional_id, s.cuenta_ingreso_id, s.activo, s.codigo, s.grupo,
             s.unidad_id, u.nombre AS unidad, c.codigo || ' · ' || c.nombre AS cuenta
        FROM servicios s LEFT JOIN cuentas c ON c.id = s.cuenta_ingreso_id LEFT JOIN unidades_negocio u ON u.id = s.unidad_id
       ORDER BY s.activo DESC, s.grupo NULLS LAST, s.codigo NULLS LAST, s.nombre`,
    ingresos: (await listarCuentas(tx)).filter((c) => c.tipo === "ingreso" && c.de_detalle && c.activa),
    precios: await preciosVigentes(tx, hoy),
    unidades: await listarUnidades(tx),
  }));
  const editable = puede(permisos, "registrar");
  const nombreImpuesto = new Map(impuestos.map((i) => [i.id, i.nombre]));
  const principales = impuestos.filter((i) => i.tipo === "itbis" || i.tipo === "exento");
  const adicionales = impuestos.filter((i) => i.tipo !== "itbis" && i.tipo !== "exento");
  const enEdicion = editable ? servicios.find((s) => s.id === editar) : undefined;
  const creando = editable && !enEdicion && nuevo === "1";
  const vigentes = enEdicion ? precios.get(enEdicion.id) ?? {} : {};
  // Requisitos del servicio: lo que se le pide al cliente; se copian a cada trabajo nuevo de este servicio.
  const requisitos = enEdicion && esPropia ? await conEmpresa(id, (tx) => requisitosDeServicio(tx, enEdicion.id)) : [];
  const visibles = grupo ? servicios.filter((s) => (s.grupo ?? "ninguno") === grupo) : servicios;
  const conPrecios = servicios.some((s) => precios.has(s.id));
  const sinImpuesto = servicios.filter((s) => s.activo && !s.impuesto_id).length;
  const base = `/e/${id}/servicios`;
  const enlace = (cambios: Record<string, string | null>) => {
    const q = new URLSearchParams();
    if (grupo) q.set("grupo", grupo);
    for (const [k, v] of Object.entries(cambios)) { if (v) q.set(k, v); else q.delete(k); }
    const s = q.toString();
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
        <label className="completo">Cuenta de ingreso
          <select name="cuenta_ingreso" defaultValue={enEdicion?.cuenta_ingreso_id ?? ""}>
            <option value="">La de la unidad o la de Configuración de ventas</option>
            {ingresos.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}
          </select>
        </label>
        {unidades.length > 0 && (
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
      <div className="ui-fila ui-aparte"><Link className="ui-boton chico" href={enlace({ editar: null, nuevo: null })}>Cancelar</Link></div>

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

  return (
    <Pagina
      migas={[{ texto: "Facturación" }, { texto: "Catálogo de servicios" }]}
      titulo="Catálogo de servicios"
      descripcion="Lo que vendes, con un precio general y, si quieres, uno por categoría de cliente. La factura toma el de la categoría del cliente. Los precios no incluyen ITBIS."
      acciones={
        <>
          {puede(permisos, "exportar") && <Descargar href={`/e/${id}/exportar/lista-precios`} />}
          <BotonesLista tipo="servicios" destino={id} importar={editable ? `/e/${id}/servicios/importar` : null} />
          {editable && <Link className="ui-boton primario" href={enlace({ nuevo: "1", editar: null })}><Icono nombre="mas" />Nuevo servicio</Link>}
        </>
      }
    >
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

      <ListaDetalle
        hayDetalle={!!(enEdicion || creando)}
        volver={{ href: enlace({ editar: null, nuevo: null }), texto: "Volver a la lista" }}
        lista={
          <>
            <div className="ui-ld-cab">
              <nav className="ui-pastillas" aria-label="Grupo">
                <Link className="ui-pastilla" href={enlace({ grupo: null })} aria-current={!grupo ? "true" : undefined}>Todos</Link>
                {Object.entries(GRUPOS_SERVICIO).filter(([k]) => servicios.some((s) => s.grupo === k)).map(([k, v]) => (
                  <Link key={k} className="ui-pastilla" href={enlace({ grupo: k, editar: null, nuevo: null })} aria-current={grupo === k ? "true" : undefined}>{v}</Link>
                ))}
              </nav>
            </div>
            {visibles.length ? (
              <div className="items" role="list">
                {visibles.map((s) => {
                  const p = precios.get(s.id) ?? {};
                  const impuestosDe = [s.impuesto_id, s.impuesto_adicional_id].filter(Boolean).map((i) => nombreImpuesto.get(i!) ?? "—").join(" + ");
                  const ficha = (
                    <>
                      <span className="linea"><span className="nombre">{s.codigo && <span className="sub-item">{s.codigo} · </span>}{s.nombre}</span><span className="precio">{verMonto(s.precio)}</span></span>
                      {s.grupo && <span className="sub-item">{GRUPOS_SERVICIO[s.grupo]}{s.unidad ? ` · ${s.unidad}` : ""}</span>}
                      <span className="chips">
                        {!s.activo && <Chip>Inactivo</Chip>}
                        {impuestosDe ? <Chip>{impuestosDe}</Chip> : <Chip tono="aviso">Sin impuesto</Chip>}
                        {conPrecios && CATEGORIAS_PRECIO.filter((c) => p[c] !== undefined).map((c) => <Chip key={c} tono="info">{CATEGORIAS[c]} {verMonto(p[c]!)}</Chip>)}
                      </span>
                    </>
                  );
                  return editable ? (
                    <Link key={s.id} role="listitem" href={enlace({ editar: s.id, nuevo: null })} className={`ui-item${s.activo ? "" : " apagado"}`} aria-current={enEdicion?.id === s.id ? "true" : undefined}>{ficha}</Link>
                  ) : (
                    <div key={s.id} role="listitem" className={`ui-item${s.activo ? "" : " apagado"}`}>{ficha}</div>
                  );
                })}
              </div>
            ) : (
              <Vacio icono="documento" titulo="Todavía no hay productos ni servicios" texto="Crea el primero para poder facturarlo."
                accion={editable ? <Link className="ui-boton chico primario" href={enlace({ nuevo: "1" })}>Nuevo servicio</Link> : undefined} />
            )}
          </>
        }
        detalle={formulario || (
          <Panel>
            <Vacio icono="editar" titulo={editable ? "Elige un servicio para editarlo" : "Catálogo de servicios"}
              texto={editable ? "O crea uno nuevo con el botón de arriba." : "Aquí ves los servicios y sus precios por categoría."} />
          </Panel>
        )}
      />
    </Pagina>
  );
}
