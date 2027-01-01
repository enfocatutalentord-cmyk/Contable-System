import Link from "next/link";
import { CUADROS, ELEGIBLES, estadoItem, masUrgentes, nombreCategoria, OTRAS, resumenDe, saludoDe, type Item } from "@/lib/inicio-tarjetas";
import { Formulario } from "@/app/formulario";
import { devolverPendiente } from "../pendientes-hechos-acciones";
import { guardarCuadrosInicio } from "../inicio-acciones";
import { Panel, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoEmpresa, accesoFirma, soloCliente } from "@/lib/acceso";
import { listarAprobaciones } from "@/lib/aprobaciones";
import { conEmpresa, conUsuario, db } from "@/lib/db";
import { hoyISO, verFecha } from "@/lib/montos";
import { veAlertas } from "@/lib/alertas-resumen";
import { citasCercanas } from "@/lib/citas-cercanas";
import { generarTareas } from "@/lib/tareas";
import { puede } from "@/lib/permisos";
import { clientesDeFirma, equipoDe } from "@/lib/firma";
import { propiaConCobros } from "@/lib/cobranza-acceso";
import { estadoPadron } from "@/lib/padron-db";
import { esDuenaPlataforma } from "@/lib/plataforma";
import { pendientesDelInicio } from "./inicio-datos";
import { ListaPendientes } from "./inicio-lista";
import { fichas } from "./mi-agenda/datos";
import type { Contexto } from "./mi-agenda/comun";

export const metadata = { title: "Inicio de la firma · Empire Tax & Legal" };

// Lo que requiere atención (rediseño, entrega 7): cinco cuadros con lo vencido y lo de hoy, la lista del cuadro que se toca, lo más
// urgente y los próximos días. La administradora ve lo de todos y los pendientes de los demás.
export default async function InicioFirma({ params, searchParams }: {
  params: Promise<{ fid: string }>;
  searchParams: Promise<{ bienvenida?: string; sin_permiso?: string; ver?: string; pestana?: string; u?: string; estado?: string; cat?: string }>;
}) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  // Al cliente retirado ya no se le lleva nada: no cuenta.
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => !c.propia && c.estado_cliente !== "retirado");
  const activos = clientes.filter((c) => c.estado_cliente === "activo").length; // la misma cifra de Empresas Empire
  // Lo que espera el visto bueno de esta persona (Prioridad 2.1): en cualquier empresa donde pueda aprobar, sin contar lo que ella preparó.
  const porAprobar = (await Promise.all((await clientesDeFirma(fid, usuario.id, firma.administrador)).map(async (c) => {
    if (!puede((await accesoEmpresa(c.id)).permisos, "aprobar")) return 0;
    return (await conEmpresa(c.id, (tx) => listarAprobaciones(tx, ["pendiente"]))).filter((a) => a.solicitadoPorId !== usuario.id).length;
  }))).reduce((a, b) => a + b, 0);
  // La primera vez que alguien entra en el mes, las tareas del cronograma se generan aquí; después las mantiene «Tareas del mes».
  const hoy = hoyISO();
  await conUsuario(usuario.id, async (tx) => {
    const [ya] = await tx`SELECT 1 FROM tareas WHERE firma_id = ${fid} AND tipo = 'cronograma' AND to_char(desde, 'YYYY-MM') = ${hoy.slice(0, 7)} LIMIT 1`;
    if (!ya) await generarTareas(tx, fid, hoy.slice(0, 7));
  });
  // Las citas de hoy y de mañana, a la vista de la dueña.
  const citas = veAlertas(firma) ? await citasCercanas(clientes, hoy) : [];
  // Solicitudes nuevas de Vendario (aviso al equipo contable, acuerdo §11).
  const [vendario] = await soloCliente(fid, usuario.id) ? [{ n: 0 }] : await db()<{ n: number }[]>`
    SELECT count(*)::int AS n FROM vendario_clientes WHERE firma_id = ${fid} AND estado = 'solicitud'`;
  // Padrón de la DGII (P2c.3): solo la dueña de la plataforma lo carga, y es a ella a quien se le recuerda cada mes.
  const padron = await esDuenaPlataforma(usuario.email) ? await estadoPadron() : null;
  const equipo = !(await soloCliente(fid, usuario.id));
  const administra = veAlertas(firma);
  const todosClientes = equipo ? await clientesDeFirma(fid, usuario.id, firma.administrador) : [];
  const empresas = todosClientes.filter((c) => c.estado_cliente !== "retirado").map((c) => c.id);
  const personas = equipo ? await equipoDe(fid) : [];
  const { items: todos, abiertas } = equipo
    ? await pendientesDelInicio({ firmaId: fid, usuarioId: usuario.id, administrador: administra, empresas, personas, hoy })
    : { items: [] as Item[], abiertas: new Map() };
  const terminados = equipo ? await db()<{ id: string; cliente: string; texto: string; comentario: string; con_foto: boolean; quien: string | null }[]>`
    SELECT p.id, p.cliente, p.texto, p.comentario, p.foto IS NOT NULL AS con_foto, u.nombre AS quien
      FROM pendientes_terminados p LEFT JOIN usuarios u ON u.id = p.usuario_id
     WHERE p.firma_id = ${fid} AND p.creado > now() - interval '7 days' AND (${veAlertas(firma)} OR p.usuario_id = ${usuario.id}) ORDER BY p.creado DESC` : [];
  const { fecha, saludo } = saludoDe(new Date(), usuario.nombre);
  const ruta = `/firma/${fid}`;
  const pestana = sp.pestana === "dias" ? "dias" : sp.pestana === "otros" && administra ? "otros" : "hoy";
  // La administradora puede mirar el tablero de una sola persona.
  const u = administra && personas.some((p) => p.id === sp.u) ? sp.u! : "";
  const items = u ? todos.filter((x) => x.responsableId === u) : todos;
  const ver = sp.ver && (sp.ver in OTRAS || CUADROS.some((c) => c.clave === sp.ver)) ? sp.ver : "";
  const deCategoria = (c: string) => items.filter((x) => x.categoria === c);
  const tocaYa = (x: Item) => ["vencido", "hoy"].includes(estadoItem(x, hoy));
  const lista = ver ? deCategoria(ver).filter((x) => estadoItem(x, hoy) !== "proximo") : [];
  const urgentes = masUrgentes(items, hoy);
  const proximos = items.filter((x) => estadoItem(x, hoy) === "proximo");
  const conFecha = proximos.filter((x) => x.fecha && x.fecha <= new Date(Date.parse(`${hoy}T00:00:00Z`) + 14 * 86400000).toISOString().slice(0, 10));
  const sinFecha = proximos.filter((x) => !x.fecha);
  // Pendientes de los demás, separados por persona.
  const fEstado = ["vencido", "hoy", "espera"].includes(sp.estado ?? "") ? sp.estado! : "";
  const fCat = sp.cat && (sp.cat in OTRAS || CUADROS.some((c) => c.clave === sp.cat)) ? sp.cat : "";
  const ajenos = items.filter((x) => x.responsableId !== usuario.id && estadoItem(x, hoy) !== "proximo" && (!fEstado || estadoItem(x, hoy) === fEstado) && (!fCat || x.categoria === fCat));
  const porPersona = [...personas.filter((p) => p.id !== usuario.id), { id: "", nombre: "Sin responsable" }]
    .map((p) => ({ ...p, items: ajenos.filter((x) => (x.responsableId ?? "") === p.id) })).filter((p) => p.items.length);
  const visibles = pestana === "otros" ? ajenos : pestana === "dias" ? [...conFecha, ...sinFecha] : [...lista, ...urgentes];
  const propia = equipo ? await propiaConCobros(fid, usuario.id, firma.administrador) : null;
  const ctx: Contexto = {
    fid, hoy, usuarioId: usuario.id, administrador: firma.administrador, propia,
    personas: [...personas].sort((a, b) => Number(b.id === usuario.id) - Number(a.id === usuario.id)),
    clientes: todosClientes.filter((c) => !c.propia && c.estado_cliente !== "retirado").map((c) => ({ id: c.id, nombre: c.nombre })),
    ...(await fichas(fid, visibles.flatMap((x) => (x.fuente === "agenda" ? abiertas.get(x.ref) ?? [] : [])))),
  };
  const enlace = (extra: Record<string, string>) => {
    const q = new URLSearchParams({ ...(u ? { u } : {}), ...extra }).toString();
    return q ? `${ruta}?${q}` : ruta;
  };
  // Los cuadros que esta persona escondió (entrega 13b). Lo escondido que tenga algo vencido o de hoy sigue nombrado debajo, para que no se pierda.
  const [mio] = equipo ? await db()<{ inicio_ocultos: string[] }[]>`SELECT inicio_ocultos FROM miembros_firma WHERE firma_id = ${fid} AND usuario_id = ${usuario.id}` : [];
  const ocultos = new Set(mio?.inicio_ocultos ?? []);
  const cuadros = CUADROS.filter((c) => !ocultos.has(c.clave));
  const otrasCuentas = Object.keys(OTRAS).map((c) => ({ clave: c, n: deCategoria(c).filter(tocaYa).length })).filter((x) => x.n > 0 && !ocultos.has(x.clave));
  const escondidos = ELEGIBLES.filter((c) => ocultos.has(c.clave))
    .map((c) => ({ ...c, n: c.clave === "aprobar" ? porAprobar : deCategoria(c.clave).filter(tocaYa).length })).filter((c) => c.n > 0);
  const lineas = (l: Item[]) => <ListaPendientes items={l} abiertas={abiertas} ctx={ctx} />;
  return (
    <>
      <div className="inicio-banda">
        <div>
          <p className="inicio-fecha">{fecha}</p>
          <h1>{saludo}</h1>
          <p>Esto es lo que necesita tu atención hoy.</p>
        </div>
        <div className="ui-acciones">
          {veAlertas(firma) && <Link className="ui-boton" href={`/firma/${fid}/alertas`}>Ver todas las alertas</Link>}
          {firma.crear_clientes && <Link className="ui-boton inicio-principal" href={`/firma/${fid}/clientes/nuevo`}><Icono nombre="mas" />Nuevo cliente</Link>}
        </div>
      </div>
      <div className="ui-avisos">
        {citas.map((c) => (
          <p key={c.id} className="ui-nota aviso">
            Tienes cita {c.fecha === hoy ? "hoy" : `mañana (${verFecha(c.fecha)})`} a las {c.hora} con <strong>{c.cliente}</strong>: {c.titulo}.{" "}
            <Link href={`/firma/${fid}/mi-agenda?dia=${c.fecha}`}>Ver la agenda</Link>
          </p>
        ))}
        {sp.bienvenida && <p className="ui-nota ok">Listo, tu contraseña quedó guardada. Desde ahora entras con tu correo y esa contraseña.</p>}
        {sp.sin_permiso && <p className="ui-nota aviso">Esa sección es solo para administradores de la firma.</p>}
        {firma.administrador && !firma.rnc && (
          <p className="ui-nota aviso">
            Faltan el nombre y el RNC de la firma (salen en los correos, los reportes y las facturas de Empire).{" "}
            <Link href={`/firma/${fid}/clientes/configuracion#datos-firma`}>Completarlos en Clientes › Configuración › Datos de la firma</Link>.
          </p>
        )}
        {vendario.n > 0 && (
          <p className="ui-nota aviso">
            {vendario.n === 1 ? "Hay 1 solicitud nueva" : `Hay ${vendario.n} solicitudes nuevas`} desde Vendario.{" "}
            <Link href={`/firma/${fid}/vendario`}>Verlas</Link>
          </p>
        )}
        {padron && (padron.dias === null || padron.dias > 40) && (
          <p className="ui-nota aviso">
            {padron.dias === null ? "El padrón de la DGII todavía no está cargado: al escribir un RNC, el sistema no puede completar el nombre." : `El padrón de la DGII se cargó hace ${padron.dias} días.`}{" "}
            <Link href="/plataforma/padron">Cargar el archivo de este mes</Link>
          </p>
        )}
      </div>

      {equipo && (
        <>
          <nav className="ui-pestanas" aria-label="Inicio">
            <Link href={enlace({})} aria-current={pestana === "hoy" ? "page" : undefined}>Para hoy</Link>
            <Link href={enlace({ pestana: "dias" })} aria-current={pestana === "dias" ? "page" : undefined}>Próximos días</Link>
            {administra && <Link href={enlace({ pestana: "otros" })} aria-current={pestana === "otros" ? "page" : undefined}>Pendientes de otros usuarios</Link>}
          </nav>
          {administra && (
            <form className="ui-filtros" method="get" action={ruta}>
              {pestana !== "hoy" && <input type="hidden" name="pestana" value={pestana} />}
              <label>Usuario
                <select name="u" defaultValue={u}>
                  <option value="">Todos</option>
                  {personas.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                </select>
              </label>
              {pestana === "otros" && (
                <>
                  <label>Estado
                    <select name="estado" defaultValue={fEstado}>
                      <option value="">Todos</option><option value="vencido">Vencidos</option><option value="hoy">Para hoy</option><option value="espera">En espera</option>
                    </select>
                  </label>
                  <label>Categoría
                    <select name="cat" defaultValue={fCat}>
                      <option value="">Todas</option>
                      {[...CUADROS.map((c) => c.clave as string), ...Object.keys(OTRAS)].map((c) => <option key={c} value={c}>{c === "tareas" ? "Tareas del día" : nombreCategoria(c)}</option>)}
                    </select>
                  </label>
                </>
              )}
              <button type="submit" className="ui-boton chico">Ver</button>
            </form>
          )}
        </>
      )}

      {equipo && pestana === "hoy" && (
        <>
          <div className="inicio-tarjetas">
            {cuadros.map((c) => {
              const r = resumenDe(deCategoria(c.clave), hoy);
              const titulo = c.clave === "tareas" && administra && u !== usuario.id ? (u ? "Tareas para hoy" : "Tareas del equipo para hoy") : c.titulo;
              return (
                <Link key={c.clave} href={`${enlace({ ver: c.clave })}#lista`} className={`inicio-tarjeta cuadro${r.vencidos ? " rojo" : r.hoy ? " amarillo" : " verde"}`} aria-current={ver === c.clave ? "true" : undefined}>
                  <strong>{titulo}</strong>
                  {r.vencidos + r.hoy === 0 ? <span className="val">Al día</span> : (
                    <span className="dos">
                      <span className="v"><b>{r.vencidos}</b> {r.vencidos === 1 ? "vencido" : "vencidos"}</span>
                      <span className="h"><b>{r.hoy}</b> para hoy</span>
                    </span>
                  )}
                  {r.masAtrasado > 0 && <span className="det">El más atrasado: {r.masAtrasado === 1 ? "1 día" : `${r.masAtrasado} días`}</span>}
                </Link>
              );
            })}
          </div>
          {(otrasCuentas.length > 0 || (porAprobar > 0 && !ocultos.has("aprobar"))) && (
            <p className="inicio-otras">
              <span className="sub">También:</span>
              {otrasCuentas.map((o) => <Link key={o.clave} className="ui-pastilla" aria-current={ver === o.clave} href={`${enlace({ ver: o.clave })}#lista`}>{OTRAS[o.clave]} {o.n}</Link>)}
              {porAprobar > 0 && !ocultos.has("aprobar") && <Link className="ui-pastilla" href={`${ruta}/aprobaciones`}>Por aprobar {porAprobar}</Link>}
            </p>
          )}
          {escondidos.length > 0 && (
            <p className="inicio-otras">
              <span className="sub">Con pendientes en cuadros que escondiste:</span>
              {escondidos.map((o) => <Link key={o.clave} className="ui-pastilla" href={o.clave === "aprobar" ? `${ruta}/aprobaciones` : `${enlace({ ver: o.clave })}#lista`}>{o.titulo} {o.n}</Link>)}
            </p>
          )}
          <details className="inicio-elegir">
            <summary className="ui-boton chico">Elegir mis cuadros</summary>
            <p className="sub">Marca lo que quieres ver en tu Inicio. Solo cambia el tuyo.</p>
            <Formulario accion={guardarCuadrosInicio.bind(null, fid)} boton="Guardar mi Inicio" className="fila">
              {ELEGIBLES.map((c) => (
                <label key={c.clave} style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: "1 1 100%" }}>
                  <input type="checkbox" name="cuadro" value={c.clave} defaultChecked={!ocultos.has(c.clave)} style={{ minHeight: 0 }} /> {c.titulo}
                </label>
              ))}
            </Formulario>
          </details>
        </>
      )}

      <div className="ui-pila">
        {equipo && pestana === "hoy" && ver && (
          <Panel id="lista" titulo={ver === "tareas" ? "Tareas para hoy" : nombreCategoria(ver)} acciones={<Link className="ui-boton chico" href={enlace({})}>Cerrar</Link>}>
            {lista.length ? lineas(lista) : <p className="ui-nota ok">Al día: no queda nada vencido ni para hoy.</p>}
          </Panel>
        )}
        {equipo && pestana === "hoy" && !ver && (
          <Panel titulo="Lo más urgente">
            {urgentes.length ? lineas(urgentes) : <p className="ui-nota ok">No hay nada vencido.</p>}
          </Panel>
        )}
        {equipo && pestana === "dias" && (
          <>
            <Panel titulo="Próximos 14 días">{conFecha.length ? lineas(conFecha) : <p className="ui-nota">No hay nada con fecha en los próximos 14 días.</p>}</Panel>
            {sinFecha.length > 0 && <Panel titulo="Sin fecha" total={sinFecha.length}>{lineas(sinFecha)}</Panel>}
          </>
        )}
        {equipo && pestana === "otros" && (porPersona.length === 0
          ? <p className="ui-nota ok">Los demás no tienen nada vencido, para hoy ni en espera.</p>
          : porPersona.map((p) => {
            const r = resumenDe(p.items, hoy);
            return (
              <Panel key={p.id || "nadie"} titulo={p.nombre} total={`${r.vencidos} vencidos · ${r.hoy} hoy · ${r.espera} en espera`} abierto={porPersona.length === 1 || p.id === u}>
                {lineas(p.items)}
              </Panel>
            );
          }))}
        {terminados.length > 0 && (
          <details className="ui-panel pendientes-grupo">
            <summary><strong>Terminados a mano (7 días)</strong> <span className="ui-chip">{terminados.length}</span></summary>
            <ul className="pendientes-lista">
              {terminados.map((t) => (
                <li key={t.id}>
                  <p><small>{t.cliente} · {t.quien ?? "—"}</small>{t.texto}<br /><em>{t.comentario}</em>{t.con_foto && <> · <a href={`/firma/${fid}/pendientes-foto/${t.id}`} target="_blank" rel="noreferrer">Ver constancia</a></>}</p>
                  <Formulario accion={devolverPendiente.bind(null, fid, t.id)} boton="Devolver a la lista" className="fila"><span /></Formulario>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>

      {clientes.length === 0 && (
        <div className="ui-panel">
          {firma.administrador
            ? <Vacio icono="usuarios" titulo="Todavía no hay clientes" texto="Crea el primero para empezar a trabajar." accion={<div className="ui-acciones"><Link className="ui-boton primario" href={`/firma/${fid}/arranque`}>Asistente de arranque</Link><Link className="ui-boton" href={`/firma/${fid}/clientes/nuevo`}><Icono nombre="mas" />Nuevo cliente</Link></div>} />
            : <Vacio icono="usuarios" titulo="Todavía no tienes clientes asignados" texto="Pídele a un administrador de la firma que te asigne en «Personas y accesos»." />}
        </div>
      )}
    </>
  );
}
