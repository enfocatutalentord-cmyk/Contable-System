import Link from "next/link";
import { accesoEmpresa, accesoFirma, soloCliente } from "@/lib/acceso";
import { listarAprobaciones } from "@/lib/aprobaciones";
import { conEmpresa, conUsuario, db } from "@/lib/db";
import { hoyISO } from "@/lib/montos";
import { generarTareas, misPendientes } from "@/lib/tareas";
import { puede } from "@/lib/permisos";
import { clientesDeFirma, resumenCliente } from "@/lib/firma";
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
  const filas = await Promise.all(clientes.map((c) => resumenCliente(c.id)));
  const activos = clientes.filter((c) => c.estado_cliente === "activo").length; // la misma cifra de Empresas Empire
  // Lo que espera el visto bueno de esta persona (Prioridad 2.1): en cualquier empresa donde pueda aprobar, sin contar lo que ella preparó.
  const porAprobar = (await Promise.all((await clientesDeFirma(fid, usuario.id, firma.administrador)).map(async (c) => {
    if (!puede((await accesoEmpresa(c.id)).permisos, "aprobar")) return 0;
    return (await conEmpresa(c.id, (tx) => listarAprobaciones(tx, ["pendiente"]))).filter((a) => a.solicitadoPorId !== usuario.id).length;
  }))).reduce((a, b) => a + b, 0);
  // Lo que le toca hoy a esta persona (entrega D). La primera vez que alguien entra en el mes, las tareas del cronograma se generan aquí,
  // para que le salgan sin abrir otra pantalla; después las mantiene «Tareas del mes».
  const hoy = hoyISO();
  const misTareas = await conUsuario(usuario.id, async (tx) => {
    const [ya] = await tx`SELECT 1 FROM tareas WHERE firma_id = ${fid} AND tipo = 'cronograma' AND to_char(desde, 'YYYY-MM') = ${hoy.slice(0, 7)} LIMIT 1`;
    if (!ya) await generarTareas(tx, fid, hoy.slice(0, 7));
    return misPendientes(tx, fid, usuario.id, hoy);
  });
  // Solicitudes nuevas de Vendario (aviso al equipo contable, acuerdo §11).
  const [vendario] = await soloCliente(fid, usuario.id) ? [{ n: 0 }] : await db()<{ n: number }[]>`
    SELECT count(*)::int AS n FROM vendario_clientes WHERE firma_id = ${fid} AND estado = 'solicitud'`;
  // Padrón de la DGII (P2c.3): solo la dueña de la plataforma lo carga, y es a ella a quien se le recuerda cada mes.
  const padron = await esDuenaPlataforma(usuario.email) ? await estadoPadron() : null;
  const suma = (f: (r: (typeof filas)[number]) => bigint | number) => filas.reduce((s, r) => s + BigInt(f(r)), 0n);
  return (
    <>
      {sp.bienvenida && <p className="exito">Listo, tu contraseña quedó guardada. Desde ahora entras con tu correo y esa contraseña.</p>}
      {sp.sin_permiso && <p className="aviso">Esa sección es solo para administradores de la firma.</p>}
      {firma.administrador && !firma.rnc && (
        <p className="aviso">
          Faltan el nombre y el RNC de la firma (salen en los correos, los reportes y las facturas de Empire).{" "}
          <Link href={`/firma/${fid}/clientes#datos-firma`}>Completarlos en Empresas Empire › Datos de la firma</Link>.
        </p>
      )}
      {vendario.n > 0 && (
        <p className="aviso">
          {vendario.n === 1 ? "Hay 1 solicitud nueva" : `Hay ${vendario.n} solicitudes nuevas`} desde Vendario.{" "}
          <Link href={`/firma/${fid}/vendario`}>Verlas</Link>
        </p>
      )}
      {padron && (padron.dias === null || padron.dias > 40) && (
        <p className="aviso">
          {padron.dias === null ? "El padrón de la DGII todavía no está cargado: al escribir un RNC, el sistema no puede completar el nombre." : `El padrón de la DGII se cargó hace ${padron.dias} días.`}{" "}
          <Link href="/plataforma/padron">Cargar el archivo de este mes</Link>
        </p>
      )}
      <div className="entre">
        <div>
          <h1>Inicio de la firma</h1>
          <p className="sub">Hola, {usuario.nombre}. Para trabajar en un cliente, entra por el menú Clientes.</p>
        </div>
        {firma.crear_clientes && <Link className="boton primario" href={`/firma/${fid}/clientes/nuevo`}>+ Nuevo cliente</Link>}
      </div>

      <div className="cifras">
        <a className="tarjeta cifra" href={`/firma/${fid}/tareas?mias=1`} style={{ color: "inherit", textDecoration: "none" }}>
          <div className="etiqueta">Mis tareas para hoy</div><div className="valor" style={misTareas ? { color: "var(--dorado)" } : undefined}>{misTareas}</div>
        </a>
        <div className="tarjeta cifra"><div className="etiqueta">Clientes activos</div><div className="valor">{activos}</div></div>
        <a className="tarjeta cifra" href={`/firma/${fid}/aprobaciones`} style={{ color: "inherit", textDecoration: "none" }}>
          <div className="etiqueta">Por aprobar</div><div className="valor" style={porAprobar ? { color: "var(--dorado)" } : undefined}>{porAprobar}</div>
        </a>
        <a className="tarjeta cifra" href={`/firma/${fid}/facturas-subidas`} style={{ color: "inherit", textDecoration: "none" }}>
          <div className="etiqueta">Facturas por revisar</div><div className="valor">{suma((r) => r.facturasPorRevisar + r.pendientesDeRegistrar).toString()}</div>
        </a>
        <a className="tarjeta cifra" href={`/firma/${fid}/facturas-subidas`} style={{ color: "inherit", textDecoration: "none" }}>
          <div className="etiqueta">Documentos por procesar</div><div className="valor">{suma((r) => r.documentosPorProcesar).toString()}</div>
        </a>
        <a className="tarjeta cifra" href={`/firma/${fid}/tramites`} style={{ color: "inherit", textDecoration: "none" }}>
          <div className="etiqueta">Trámites por vencer</div><div className="valor">{suma((r) => r.tramitesPorVencer).toString()}</div>
        </a>
        <a className="tarjeta cifra" href={`/firma/${fid}/solicitudes`} style={{ color: "inherit", textDecoration: "none" }}>
          <div className="etiqueta">Solicitudes abiertas</div><div className="valor">{suma((r) => r.solicitudesAbiertas).toString()}</div>
        </a>
      </div>

      {clientes.length === 0 && (
        <p className="sub">
          {firma.administrador
            ? <>Todavía no hay clientes. Crea el primero con <Link href={`/firma/${fid}/clientes/nuevo`}>+ Nuevo cliente</Link>.</>
            : "Todavía no tienes clientes asignados. Pídele a un administrador de la firma que te asigne en «Personas y accesos»."}
        </p>
      )}
    </>
  );
}
