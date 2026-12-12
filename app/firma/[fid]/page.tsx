import Link from "next/link";
import { claveDe, GRUPOS_PENDIENTES, grupoDePendiente, paraHoy } from "@/lib/pendientes-reglas";
import { pendientesDeUsuario } from "@/lib/pendientes";
import { Formulario } from "@/app/formulario";
import { devolverPendiente, terminarPendiente } from "../pendientes-hechos-acciones";
import { Cifra, Cifras, Pagina, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoEmpresa, accesoFirma, soloCliente } from "@/lib/acceso";
import { listarAprobaciones } from "@/lib/aprobaciones";
import { conEmpresa, conUsuario, db } from "@/lib/db";
import { hoyISO, verFecha } from "@/lib/montos";
import { veAlertas } from "@/lib/alertas-resumen";
import { citasCercanas } from "@/lib/citas-cercanas";
import { generarTareas, misPendientes } from "@/lib/tareas";
import { puede } from "@/lib/permisos";
import { clientesDeFirma } from "@/lib/firma";
import { estadoPadron } from "@/lib/padron-db";
import { esDuenaPlataforma } from "@/lib/plataforma";

export const metadata = { title: "Inicio de la firma · Empire Tax & Legal" };

// El resumen de todo lo que se está trabajando: solo el saludo, «+ Nuevo cliente» y los contadores (rediseño por menú, entrega A).
// Las alertas, las normas, la lista de clientes y la actividad tienen su propia pantalla.
export default async function InicioFirma({ params, searchParams }: {
  params: Promise<{ fid: string }>;
  searchParams: Promise<{ bienvenida?: string; sin_permiso?: string }>;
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
  // Lo que le toca hoy a esta persona (entrega D). La primera vez que alguien entra en el mes, las tareas del cronograma se generan aquí,
  // para que le salgan sin abrir otra pantalla; después las mantiene «Tareas del mes».
  const hoy = hoyISO();
  const { misTareas } = await conUsuario(usuario.id, async (tx) => {
    const [ya] = await tx`SELECT 1 FROM tareas WHERE firma_id = ${fid} AND tipo = 'cronograma' AND to_char(desde, 'YYYY-MM') = ${hoy.slice(0, 7)} LIMIT 1`;
    if (!ya) await generarTareas(tx, fid, hoy.slice(0, 7));
    return { misTareas: await misPendientes(tx, fid, usuario.id, hoy) };
  });
  // Las citas de hoy y de mañana, a la vista de la dueña.
  const citas = veAlertas(firma) ? await citasCercanas(clientes, hoy) : [];
  // Solicitudes nuevas de Vendario (aviso al equipo contable, acuerdo §11).
  const [vendario] = await soloCliente(fid, usuario.id) ? [{ n: 0 }] : await db()<{ n: number }[]>`
    SELECT count(*)::int AS n FROM vendario_clientes WHERE firma_id = ${fid} AND estado = 'solicitud'`;
  // Padrón de la DGII (P2c.3): solo la dueña de la plataforma lo carga, y es a ella a quien se le recuerda cada mes.
  const padron = await esDuenaPlataforma(usuario.email) ? await estadoPadron() : null;
  // La lista de pendientes, agrupada (ajustes del 11-dic-2026): la administradora ve todo; cada quien, lo suyo.
  const equipo = !(await soloCliente(fid, usuario.id));
  const pendientes = equipo ? await pendientesDeUsuario(fid, usuario.id, veAlertas(firma), hoy) : [];
  const terminados = equipo ? await db()<{ id: string; cliente: string; texto: string; comentario: string; con_foto: boolean; quien: string | null }[]>`
    SELECT p.id, p.cliente, p.texto, p.comentario, p.foto IS NOT NULL AS con_foto, u.nombre AS quien
      FROM pendientes_terminados p LEFT JOIN usuarios u ON u.id = p.usuario_id
     WHERE p.firma_id = ${fid} AND p.creado > now() - interval '7 days' AND (${veAlertas(firma)} OR p.usuario_id = ${usuario.id}) ORDER BY p.creado DESC` : [];
  return (
    <Pagina
      migas={[{ texto: "Firma" }, { texto: "Inicio de la firma" }]}
      titulo="Inicio de la firma"
      descripcion={`Hola, ${usuario.nombre}. Para trabajar en un cliente, entra por el menú Clientes.`}
      acciones={firma.crear_clientes && <Link className="ui-boton primario" href={`/firma/${fid}/clientes/nuevo`}><Icono nombre="mas" />Nuevo cliente</Link>}
    >
      <div className="ui-avisos">
        {citas.map((c) => (
          <p key={c.id} className="ui-nota aviso">
            Tienes cita {c.fecha === hoy ? "hoy" : `mañana (${verFecha(c.fecha)})`} a las {c.hora} con <strong>{c.cliente}</strong>: {c.titulo}.{" "}
            <Link href={`/firma/${fid}/agenda?dia=${c.fecha}`}>Ver la agenda</Link>
          </p>
        ))}
        {sp.bienvenida && <p className="ui-nota ok">Listo, tu contraseña quedó guardada. Desde ahora entras con tu correo y esa contraseña.</p>}
        {sp.sin_permiso && <p className="ui-nota aviso">Esa sección es solo para administradores de la firma.</p>}
        {firma.administrador && !firma.rnc && (
          <p className="ui-nota aviso">
            Faltan el nombre y el RNC de la firma (salen en los correos, los reportes y las facturas de Empire).{" "}
            <Link href={`/firma/${fid}/clientes#datos-firma`}>Completarlos en Empresas Empire › Datos de la firma</Link>.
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

      <div className="ui-pila">
        {pendientes.length === 0 && <p className="ui-nota ok">No tienes pendientes.</p>}
        {GRUPOS_PENDIENTES.map((g) => {
          const lista = pendientes.filter((a) => grupoDePendiente(a.tipo, a.texto) === g.clave);
          if (!lista.length) return null;
          const urgentes = lista.filter((a) => paraHoy(a, hoy)).length;
          return (
            <details key={g.clave} className="ui-panel pendientes-grupo">
              <summary><strong>{g.titulo}</strong> <span className="ui-chip">{lista.length}</span>{urgentes > 0 && <span className="ui-chip peligro">{urgentes} para hoy</span>}</summary>
              <ul className="pendientes-lista">
                {lista.map((a) => (
                  <li key={claveDe(a)}>
                    <p><small>{a.cliente}</small><Link href={a.enlace}>{a.texto}</Link></p>
                    <div className="pendiente-acciones">
                      <details>
                        <summary>Marcar terminado</summary>
                        <Formulario accion={terminarPendiente.bind(null, fid, claveDe(a))} boton="Terminar" className="formulario">
                          <label>Qué se hizo<input name="comentario" required maxLength={500} /></label>
                          <label>Foto o PDF de constancia (opcional)<input type="file" name="foto" accept="image/*,application/pdf" /></label>
                        </Formulario>
                      </details>
                    </div>
                  </li>
                ))}
              </ul>
            </details>
          );
        })}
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

      <Cifras>
        <Cifra etiqueta="Clientes activos" valor={activos} />
        <Cifra etiqueta="Por aprobar" valor={porAprobar} href={`/firma/${fid}/aprobaciones`} tono={porAprobar ? "aviso" : "neutro"} />
        <Cifra etiqueta="Mis tareas para hoy" valor={misTareas} href={`/firma/${fid}/tareas?mias=1`} tono={misTareas ? "aviso" : "neutro"} />
      </Cifras>

      {clientes.length === 0 && (
        <div className="ui-panel">
          {firma.administrador
            ? <Vacio icono="usuarios" titulo="Todavía no hay clientes" texto="Crea el primero para empezar a trabajar." accion={<Link className="ui-boton primario" href={`/firma/${fid}/clientes/nuevo`}><Icono nombre="mas" />Nuevo cliente</Link>} />
            : <Vacio icono="usuarios" titulo="Todavía no tienes clientes asignados" texto="Pídele a un administrador de la firma que te asigne en «Personas y accesos»." />}
        </div>
      )}
    </Pagina>
  );
}
