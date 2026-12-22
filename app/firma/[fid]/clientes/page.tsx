import { BotonesLista } from "@/app/botones-lista";
import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Cajas, Chip, Cifra, Cifras, ListaDetalle, Pagina, Panel, Vacio, type Tono } from "@/app/ui/componentes";
import { Confirmar } from "@/app/ui/confirmar";
import { Icono } from "@/app/ui/icono";
import { accesoFirma } from "@/lib/acceso";
import { urlApp } from "@/lib/enlaces";
import { db } from "@/lib/db";
import { CATEGORIAS, COMO_LLEGO, ESTADOS_CLIENTE, MODALIDADES, ORIGENES, TIPOS_CLIENTE } from "@/lib/ficha";
import { clientesDeFirma, resumenCliente, textoRnc, type ClienteFirma } from "@/lib/firma";
import { tieneIgualaActiva } from "@/lib/condiciones";
import { clientesEliminados } from "@/lib/eliminar-cliente";
import { filtrarClientes, leerFiltrosLista, resumenLista } from "@/lib/lista-maestra";
import { hoyISO } from "@/lib/montos";
import { empresasSuspendidas } from "@/lib/suspensiones";
import { asignarResponsable, cambiarActivoCliente, cambiarTipoCliente, guardarFirma } from "../../acciones";

export const metadata = { title: "Clientes · Empire Tax & Legal" };

const TONO_ESTADO: Record<string, Tono> = { activo: "ok", prospecto: "dorado", en_cero: "aviso", sin_operaciones: "aviso", retirado: "peligro" };
const PASTILLAS: [string, string][] = [["", "Todos"], ["activo", "Activos"], ["prospecto", "Prospectos"], ["en_cero", "En cero"], ["retirado", "Retirados"]];

const estadoDe = (c: ClienteFirma) => (c.activa ? c.estado_cliente : "retirado");
const etiquetaEstado = (c: ClienteFirma) => (c.activa ? ESTADOS_CLIENTE[c.estado_cliente] : "Inactivo");

// Clientes: lista a la izquierda y la ficha resumida del elegido a la derecha. Los datos salen de la ficha de cada cliente.
export default async function Clientes({ params, searchParams }: {
  params: Promise<{ fid: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid);
  const origen = await urlApp();
  const [todos, equipo, [{ arranque }], eliminados] = await Promise.all([
    clientesDeFirma(fid, usuario.id, true, true),
    db()<{ id: string; nombre: string }[]>`
      SELECT u.id, u.nombre FROM miembros_firma mf JOIN usuarios u ON u.id = mf.usuario_id WHERE mf.firma_id = ${fid} ORDER BY u.nombre`,
    db()<{ arranque: string | null }[]>`SELECT to_char(fecha_arranque, 'YYYY-MM-DD') AS arranque FROM firmas WHERE id = ${fid}`,
    clientesEliminados(fid),
  ]);
  const suspendidos = await empresasSuspendidas(fid);
  const f = leerFiltrosLista(sp);
  const filtrando = Object.values(f).some(Boolean);
  // Las empresas de la dueña no son clientes: se trabajan en Contabilidad.
  const lista = filtrarClientes(todos.filter((c) => !c.propia), f);
  const r = resumenLista(todos, hoyISO());
  const propias = todos.filter((c) => c.propia);
  // Los clientes de hoy (sin los inactivos ni retirados) divididos por tipo.
  const actuales = todos.filter((x) => !x.propia && x.activa && x.estado_cliente !== "retirado");
  const porTipo: [string, string, number][] = [...Object.entries(TIPOS_CLIENTE), ["ninguno", "Sin tipo"]]
    .map(([k, v]) => [k, v, actuales.filter((x) => (x.tipo_cliente ?? "ninguno") === k).length]);
  const elegido = lista.find((c) => c.id === sp.c) ?? null;
  const resumen = elegido ? await resumenCliente(elegido.id) : null;
  const conIguala = elegido ? await tieneIgualaActiva(firma.empresa_propia_id, elegido.id) : false;
  const sinIgualaPuesta = !!elegido && (elegido.tipo_cliente !== "iguala" || !conIguala);

  // Los enlaces conservan los filtros que ya están puestos.
  const base = `/firma/${fid}/clientes`;
  const enlace = (cambios: Record<string, string | null>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (v && k !== "eliminado" && k !== "fijo") q.set(k, v);
    for (const [k, v] of Object.entries(cambios)) { if (v) q.set(k, v); else q.delete(k); }
    const s = q.toString();
    return s ? `${base}?${s}` : base;
  };
  const opciones = (mapa: Record<string, string>) => Object.entries(mapa).map(([k, v]) => <option key={k} value={k}>{v}</option>);

  const detalle = elegido && resumen ? (
    <Panel
      titulo={elegido.nombre}
      acciones={<Link className="ui-boton chico primario" href={`/e/${elegido.id}`}>Abrir cliente <Icono nombre="flecha" /></Link>}
    >
      <div className="ui-fila" style={{ marginBottom: 14 }}>
        <Chip tono={TONO_ESTADO[estadoDe(elegido)] ?? "neutro"}>{etiquetaEstado(elegido)}</Chip>
        {suspendidos.has(elegido.id) && <Chip tono="peligro">Suspendido</Chip>}
        <Chip tono={elegido.formalizado ? "ok" : "aviso"}>{elegido.formalizado ? "Formalizado" : "Sin formalizar"}</Chip>
        <Chip titulo="De dónde llegan los datos de este cliente">{ORIGENES[elegido.origen]}</Chip>
      </div>

      <Cifras>
        <Cifra etiqueta="Documentos por procesar" valor={resumen.documentosPorProcesar} tono={resumen.documentosPorProcesar ? "aviso" : "neutro"} />
        <Cifra etiqueta="Facturas por revisar" valor={resumen.facturasPorRevisar} tono={resumen.facturasPorRevisar ? "aviso" : "neutro"} />
        <Cifra etiqueta="Trámites por vencer" valor={resumen.tramitesPorVencer} tono={resumen.tramitesPorVencer ? "peligro" : "neutro"} />
        <Cifra etiqueta="Solicitudes abiertas" valor={resumen.solicitudesAbiertas} />
      </Cifras>

      <dl className="ui-datos">
        <dt>RNC</dt><dd>{textoRnc(elegido)}</dd>
        <dt>Categoría</dt><dd>{elegido.categoria ? CATEGORIAS[elegido.categoria] : "—"}</dd>
        <dt>Tipo de cliente</dt>
        <dd>
          <Formulario key={`${elegido.id}:${elegido.tipo_cliente}`} accion={cambiarTipoCliente.bind(null, fid, elegido.id)} boton="Guardar" className="ui-fila">
            <select name="tipo" defaultValue={elegido.tipo_cliente ?? ""} aria-label={`Tipo de cliente de ${elegido.nombre}`}>
              <option value="">Sin tipo</option>
              {opciones(TIPOS_CLIENTE)}
            </select>
          </Formulario>
        </dd>
        <dt>Cómo llegó</dt><dd>{elegido.como_llego ? COMO_LLEGO[elegido.como_llego] : "—"}{elegido.referido_por && ` · por ${elegido.referido_por}`}</dd>
        <dt>Modalidad</dt><dd>{elegido.modalidad ? MODALIDADES[elegido.modalidad].replace(/^\d · /, "") : "—"}</dd>
        <dt>Inicio del contrato</dt><dd>{elegido.fecha_inicio_contrato ?? "—"}</dd>
        <dt>Responsable</dt>
        <dd>
          <Formulario accion={asignarResponsable.bind(null, fid, elegido.id)} boton="Guardar" className="ui-fila">
            <select name="responsable" defaultValue={elegido.responsable_id ?? ""} aria-label={`Responsable de ${elegido.nombre}`}>
              <option value="">Sin responsable</option>
              {equipo.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
          </Formulario>
        </dd>
      </dl>

      {sinIgualaPuesta && (
        <p className={elegido.tipo_cliente === "iguala" || conIguala ? "ui-nota aviso" : "sub"}>
          {elegido.tipo_cliente === "iguala" ? "Está como fijo pero todavía no tiene iguala: no se le factura." : conIguala ? "Tiene una iguala activa pero no está como fijo: no se le factura." : "Sin iguala."}{" "}
          <Link href={`${base}/${elegido.id}/fijo`}>{elegido.tipo_cliente === "iguala" ? "Poner la iguala" : "Pasar a fijo"}</Link>
        </p>
      )}

      <div className="ui-fila ui-aparte">
        <Link className="ui-boton chico" href={`/e/${elegido.id}/empresa`}><Icono nombre="editar" />Ficha</Link>
        <Link className="ui-boton chico" href={`/e/${elegido.id}/expediente/legales`}><Icono nombre="documento" />Documentos</Link>
        {firma.empresa_propia_id && <Link className="ui-boton chico" href={`/e/${firma.empresa_propia_id}/cxc/lista?empresa=${elegido.id}`}><Icono nombre="documento" />Cobros</Link>}
        <Link className="ui-boton chico" href={`/e/${elegido.id}/expediente`}><Icono nombre="carpeta" />Expediente</Link>
        <Link className="ui-boton chico" href={`/e/${elegido.id}/bitacora`}><Icono nombre="documento" />Bitácora</Link>
        <span style={{ flex: 1 }} />
        {elegido.activa && elegido.estado_cliente !== "retirado" ? (
          <Confirmar etiqueta="Inactivar" titulo={`¿Inactivar a ${elegido.nombre}?`} peligro textoConfirmar="Inactivar"
            mensaje="Deja de generar iguala y avisos. Sus datos se conservan y se puede activar de nuevo."
            accion={cambiarActivoCliente.bind(null, fid, elegido.id, false)} />
        ) : (
          <Confirmar etiqueta="Activar" titulo={`¿Activar a ${elegido.nombre}?`} textoConfirmar="Activar"
            mensaje="Vuelve a generar iguala y avisos."
            accion={cambiarActivoCliente.bind(null, fid, elegido.id, true)} />
        )}
        <Link className="ui-boton chico peligro" href={`/firma/${fid}/clientes/${elegido.id}/eliminar`}><Icono nombre="papelera" />Eliminar</Link>
      </div>
    </Panel>
  ) : (
    <Panel>
      <Vacio icono="usuarios" titulo="Elige un cliente de la lista" texto="Aquí ves su resumen, cambias su responsable y entras a su ficha, expediente y bitácora." />
    </Panel>
  );

  return (
    <Pagina
      migas={[{ texto: "Firma", href: `/firma/${fid}` }, { texto: "Clientes" }]}
      titulo="Clientes"
      descripcion="Todos los clientes de la firma. Un cliente inactivo no genera iguala ni avisos y sus datos se conservan."
      acciones={<>
        <BotonesLista tipo="clientes-firma" destino={fid} importar={firma.crear_clientes ? `/firma/${fid}/clientes/importar` : null} />
        <Link className="ui-boton primario" href={`/firma/${fid}/clientes/nuevo`}><Icono nombre="mas" />Nuevo cliente</Link>
      </>}
    >
      {sp.fijo && <p className="exito" role="status">Listo: quedó como cliente fijo y su iguala se prepara sola desde su día de facturación.</p>}
      {sp.eliminado && <p className="exito" role="status">«{sp.eliminado.slice(0, 200)}» se eliminó.</p>}

      <Cifras>
        <Cifra etiqueta="Clientes activos" valor={r.activos} tono="ok" href={enlace({ estado: "activo", c: null })} activa={f.estado === "activo"} />
        <Cifra etiqueta="Nuevos este mes" valor={r.nuevos} />
        <Cifra etiqueta="Retirados o en cero" valor={r.retiradosOEnCero} href={enlace({ estado: "en_cero", c: null })} activa={f.estado === "en_cero"} />
        <Cifra etiqueta="Sin formalizar" valor={r.noFormalizados} tono={r.noFormalizados ? "aviso" : "neutro"} nota="De los activos: falta ficha, hoja de acuerdo o contrato firmados"
          href={enlace({ formalizacion: "no", estado: "activo", c: null })} activa={f.formalizacion === "no"} />
        {r.prospectos > 0 && <Cifra etiqueta="Prospectos" valor={r.prospectos} tono="aviso" href={enlace({ estado: "prospecto", c: null })} activa={f.estado === "prospecto"} />}
      </Cifras>

      <nav className="ui-pastillas" aria-label="Clientes por tipo" style={{ marginBottom: 12 }}>
        {porTipo.map(([valor, texto, n]) => (
          <Link key={valor} className="ui-pastilla" href={enlace({ tipo: f.tipo === valor ? null : valor, c: null })} aria-current={f.tipo === valor ? "true" : undefined}>{texto} ({n})</Link>
        ))}
        {!firma.sin_negocio && <Link href={`/firma/${fid}/negocio/clientes`}>Ver el reporte por tipo</Link>}
      </nav>

      <form className="ui-filtros" aria-label="Buscar clientes">
        {f.categoria && <input type="hidden" name="categoria" value={f.categoria} />}
        <input type="search" name="buscar" defaultValue={f.buscar} placeholder="Buscar por nombre o RNC" aria-label="Buscar por nombre o RNC" />
        {f.estado && <input type="hidden" name="estado" value={f.estado} />}
        {f.tipo && <input type="hidden" name="tipo" value={f.tipo} />}
        <button className="ui-boton"><Icono nombre="buscar" />Buscar</button>
        <nav className="ui-pastillas" aria-label="Estado">
          {PASTILLAS.map(([valor, texto]) => (
            <Link key={valor || "todos"} className="ui-pastilla" href={enlace({ estado: valor || null, c: null })} aria-current={f.estado === valor ? "true" : undefined}>{texto}</Link>
          ))}
        </nav>
        {filtrando && <Link href={base}>Quitar filtros</Link>}
      </form>

      <details className="ui-mas-filtros">
        <summary>Más filtros</summary>
        <form className="rejilla" aria-label="Más filtros">
          {f.buscar && <input type="hidden" name="buscar" value={f.buscar} />}
          {f.estado && <input type="hidden" name="estado" value={f.estado} />}
          <label>Categoría<select name="categoria" defaultValue={f.categoria}><option value="">Todas</option>{opciones(CATEGORIAS)}<option value="ninguno">Sin categoría</option></select></label>
          <label>Tipo de cliente<select name="tipo" defaultValue={f.tipo}><option value="">Todos</option>{opciones(TIPOS_CLIENTE)}<option value="ninguno">Sin tipo</option></select></label>
          <label>Cómo llegó<select name="llego" defaultValue={f.llego}><option value="">Todos</option>{opciones(COMO_LLEGO)}<option value="ninguno">Sin registrar</option></select></label>
          <label title="De dónde llegan sus datos">Origen de los datos<select name="origen" defaultValue={f.origen}><option value="">Todos</option>{opciones(ORIGENES)}</select></label>
          <label>Modalidad<select name="modalidad" defaultValue={f.modalidad}><option value="">Todas</option>{opciones(MODALIDADES)}<option value="ninguno">Sin modalidad</option></select></label>
          <label>Formalización<select name="formalizacion" defaultValue={f.formalizacion}><option value="">Todas</option><option value="si">Formalizados</option><option value="no">Sin formalizar</option></select></label>
          <label>Responsable
            <select name="responsable" defaultValue={f.responsable}>
              <option value="">Todos</option>
              {equipo.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              <option value="ninguno">Sin responsable</option>
            </select>
          </label>
          <button className="ui-boton">Aplicar</button>
        </form>
      </details>

      <ListaDetalle
        hayDetalle={!!elegido}
        volver={{ href: enlace({ c: null }), texto: "Volver a la lista" }}
        lista={
          lista.length ? (
            <Cajas filas={lista} grupo={(c) => (c.tipo_cliente ? TIPOS_CLIENTE[c.tipo_cliente] : "Sin tipo")}
              abierto={(parte) => filtrando || parte.some((c) => c.id === elegido?.id)}>{(parte) => (
            <div className="items" role="list">
              {parte.map((c) => (
                <Link key={c.id} role="listitem" href={enlace({ c: c.id })} className={`ui-item${c.activa ? "" : " apagado"}`} aria-current={elegido?.id === c.id ? "true" : undefined}>
                  <span className="nombre">{c.nombre}</span>
                  <span className="sub-item">{textoRnc(c)}{c.responsable ? ` · ${c.responsable}` : ""}</span>
                  <span className="chips">
                    <Chip tono={TONO_ESTADO[estadoDe(c)] ?? "neutro"}>{etiquetaEstado(c)}</Chip>
                    {suspendidos.has(c.id) && <Chip tono="peligro">Suspendido</Chip>}
                    {c.categoria && <Chip>{CATEGORIAS[c.categoria]}</Chip>}
                    <Chip>{ORIGENES[c.origen]}</Chip>
                  </span>
                </Link>
              ))}
            </div>
            )}</Cajas>
          ) : (
            <Vacio icono="usuarios" titulo={filtrando ? "Ningún cliente cumple los filtros" : "Todavía no hay clientes"}
              texto={filtrando ? "Prueba quitando algún filtro." : "Crea el primero y se arma su ficha, su catálogo y su configuración de impuestos."}
              accion={filtrando ? <Link className="ui-boton chico" href={base}>Quitar filtros</Link> : <Link className="ui-boton chico primario" href={`${base}/nuevo`}>Nuevo cliente</Link>} />
          )
        }
        detalle={detalle}
      />

      {eliminados.length > 0 && (
        <details className="ui-panel" style={{ marginTop: 16, maxWidth: 640 }}>
          <summary style={{ padding: "12px 16px", cursor: "pointer" }}><strong>Clientes eliminados</strong> · {eliminados.length}</summary>
          <ul style={{ margin: 0, padding: "0 16px 14px 34px" }}>
            {eliminados.map((e, i) => (
              <li key={i}>{e.nombre}{e.rnc && ` (${e.rnc})`} · {e.en.toLocaleDateString("es-DO", { timeZone: "America/Santo_Domingo" })}{e.por && ` · ${e.por}`}</li>
            ))}
          </ul>
        </details>
      )}

      <div style={{ display: "grid", gap: 14, marginTop: 24, maxWidth: 720 }}>
        <Panel titulo="Tus empresas" id="empresa-propia">
          <p className="sub" style={{ marginBottom: 12 }}>
            Tus empresas no son clientes: llevan contabilidad completa y se trabajan en «Contabilidad»
            {propias.length ? `: ${propias.map((p) => p.nombre).join(", ")}.` : "."} Ahí se agregan, se pasan desde esta lista o se elige cuál factura a los clientes.
          </p>
          <Link className="ui-boton" href={`/firma/${fid}/contabilidad`}>Ir a Contabilidad</Link>
        </Panel>

        <Panel titulo="Datos de la firma" id="datos-firma">
          <p className="sub">El nombre sale arriba en todas las pantallas y en los correos de acceso.</p>
          {!firma.rnc && <p className="aviso">Falta el RNC de la firma. Para Empire: 133-09734-6.</p>}
          <Formulario accion={guardarFirma.bind(null, fid)} boton="Guardar datos de la firma" className="fila">
            <label style={{ flex: "2 1 260px" }}>Nombre<input name="nombre" defaultValue={firma.nombre} required /></label>
            <label style={{ flex: "1 1 160px" }}>RNC<input name="rnc" defaultValue={firma.rnc ?? ""} inputMode="numeric" /></label>
            <label style={{ flex: "1 1 160px" }}>Trabajar desde<input type="date" name="fecha_arranque" defaultValue={arranque ?? ""} /></label>
            <p className="sub" style={{ flex: "1 1 100%", margin: 0 }}>
              Las declaraciones, tareas y reportes que vencían antes de «Trabajar desde» no se avisan. Lo que sigue pendiente hoy (documentos
              vencidos, pagos, trámites) sí. Vacío: no se corta nada.
            </p>
            <p className="sub" style={{ flex: "1 1 100%", margin: 0 }}>La verificación en dos pasos es obligatoria para todo el equipo: quien no la tenga, la activa al entrar.</p>
            <label style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: "1 1 100%" }}>
              <input type="checkbox" name="alta_clientes" defaultChecked={firma.alta_clientes} style={{ minHeight: 0 }} />
              Abrir la página «Crear mi cuenta» de la aplicación: quien se registre queda como prospecto
            </label>
            {firma.alta_clientes && <p className="sub" style={{ flex: "1 1 100%", margin: 0 }}>Dirección para compartir (web, redes, WhatsApp): <code>{`${origen}/unirse/${fid}`}</code></p>}
          </Formulario>
        </Panel>
      </div>
    </Pagina>
  );
}
