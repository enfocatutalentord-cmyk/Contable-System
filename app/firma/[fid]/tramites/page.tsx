import Link from "next/link";
import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Cajas, Chip, Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoFirma, esUuid, soloCliente } from "@/lib/acceso";
import { conEmpresa, db } from "@/lib/db";
import { laborablesEntre } from "@/lib/dias-laborables";
import { clientesDeFirma, equipoDe } from "@/lib/firma";
import { datosParaCobrar } from "@/lib/cobro-al-crear";
import { hoyISO, verFecha } from "@/lib/montos";
import { empresasSuspendidas } from "@/lib/suspensiones";
import { tiposDeTramite } from "@/lib/tipos-tramite";
import { ETAPAS, feriadosDe, INSTITUCIONES, porEntregar, resumenTramites } from "@/lib/tramites";
import { agregarFeriadoAccion, crearTramiteAccion, quitarFeriadoAccion } from "../../tramites-acciones";
import { NuevoTramite } from "./nuevo-tramite";

export const metadata = { title: "Trámites abiertos · Empire Tax & Legal" };

// Trámites de todos los clientes (bloque 5a; Prioridad 1.5 del prompt de Patricia): se crean aquí con «+ Nuevo trámite», con su tiempo en
// días laborables, su estado, sus pendientes y su cronología. Los que vencen primero arriba.
export default async function TramitesAbiertos({ params, searchParams }: {
  params: Promise<{ fid: string }>; searchParams: Promise<{ ver?: string; nuevo?: string; cliente?: string; nombre?: string; solicitud?: string }>;
}) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const hoy = hoyISO();
  const todos = sp.ver === "todos";
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => !c.propia);
  const [filas, tipos, equipo, feriados, listaFeriados] = await Promise.all([
    Promise.all(clientes.map(async (c) => (await conEmpresa(c.id, (tx) => resumenTramites(tx, !todos))).map((t) => ({ c, t })))).then((x) => x.flat()),
    tiposDeTramite(fid), equipoDe(fid), feriadosDe(fid),
    db()<{ fecha: string; nombre: string }[]>`SELECT to_char(fecha, 'YYYY-MM-DD') AS fecha, nombre FROM feriados WHERE firma_id = ${fid} AND fecha >= ${hoy}::date - 31 ORDER BY fecha`,
  ]);
  const suspendidos = await empresasSuspendidas(fid);
  filas.sort((a, b) => (a.t.estado === b.t.estado ? a.t.plazo.localeCompare(b.t.plazo) : a.t.estado === "abierto" ? -1 : 1));
  const listos = filas.filter((f) => porEntregar(f.t));
  const enTabla = todos ? filas : filas.filter((f) => f.t.estado === "abierto");
  const abiertos = filas.filter((f) => f.t.estado === "abierto");
  // Para dar de alta al cliente con todos sus datos desde aquí: las condiciones llevan precios y solo las pone la administración.
  const propiaId = firma.administrador && firma.crear_clientes ? firma.empresa_propia_id : null;
  const servicios = propiaId ? await conEmpresa(propiaId, (tx) => tx<{ id: string; nombre: string; precio: string }[]>`
    SELECT id, nombre, precio::text FROM servicios WHERE activo AND NOT pago_sistema ORDER BY nombre`) : [];
  const condiciones = firma.administrador ? { hayPropia: !!propiaId, servicios: servicios.map((s) => ({ ...s })) } : null;
  const cobrar = await datosParaCobrar(fid, usuario.id, firma.administrador);
  // Se llega con el cliente y el nombre ya puestos desde la agenda o desde una solicitud.
  const inicial = {
    cliente: clientes.some((c) => c.id === sp.cliente) ? sp.cliente! : "", nombre: (sp.nombre ?? "").slice(0, 120),
    solicitud: esUuid(sp.solicitud ?? "") ? sp.solicitud! : "",
  };
  const vencidos = abiertos.filter((f) => f.t.plazo < hoy).length;
  const faltan = (hasta: string) => {
    const n = laborablesEntre(hoy, hasta, feriados);
    return n < 0 ? `venció hace ${-n} día${n === -1 ? "" : "s"} laborable${n === -1 ? "" : "s"}` : n === 0 ? "vence hoy" : `faltan ${n} día${n === 1 ? "" : "s"} laborable${n === 1 ? "" : "s"}`;
  };

  return (
    <Pagina
      migas={[{ texto: "Trámites y solicitudes" }, { texto: "Trámites abiertos" }]}
      titulo="Trámites abiertos"
      descripcion="Cada trámite con su cliente, su tiempo en días laborables (lunes a viernes, sin feriados), su estado, sus pendientes y sus notas. Avisa en Alertas antes del plazo, cuando termina la espera y cuando toca un paso."
      acciones={<>
        {firma.administrador && <Link className="ui-boton" href={`/firma/${fid}/tipos-tramite`}>Tipos de trámite</Link>}
        <a className="ui-boton primario" href="?nuevo=1#nuevo-tramite"><Icono nombre="mas" />Nuevo trámite</a>
      </>}
    >
      <details className="ui-panel" id="nuevo-tramite" style={{ marginBottom: 14 }} open={sp.nuevo === "1" || undefined}>
        <summary><strong><Icono nombre="mas" /> Nuevo trámite</strong></summary>
        <div className="cuerpo">
          <NuevoTramite accion={crearTramiteAccion.bind(null, fid)} tipos={tipos.map((t) => ({ ...t }))} clientes={clientes.map((c) => ({ id: c.id, nombre: c.nombre }))}
            equipo={equipo} instituciones={INSTITUCIONES} etapas={ETAPAS} crearClientes={firma.crear_clientes} hoy={hoy} inicial={inicial} condiciones={condiciones} cobrar={cobrar} />
        </div>
      </details>

      <Cifras>
        <Cifra etiqueta="Abiertos" valor={abiertos.length} />
        <Cifra etiqueta="Vencidos" valor={vencidos} tono={vencidos ? "peligro" : "neutro"} />
        <Cifra etiqueta="Listos por entregar" valor={listos.length} tono={listos.length ? "dorado" : "neutro"} />
      </Cifras>

      <div className="ui-pastillas" style={{ marginBottom: 14 }} role="navigation" aria-label="Qué trámites ver">
        <Link className="ui-pastilla" aria-current={!todos ? "true" : undefined} href={`/firma/${fid}/tramites`}>Solo los abiertos</Link>
        <Link className="ui-pastilla" aria-current={todos ? "true" : undefined} href={`/firma/${fid}/tramites?ver=todos`}>Con los completados</Link>
      </div>

      {listos.length > 0 && (
        <Panel titulo="Listos por entregar" id="listos" total={listos.length}>
          <p className="sub" style={{ marginTop: 0 }}>Ya están terminados: falta enviarlos al cliente.</p>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {listos.map(({ c, t }) => <li key={t.id}><Link href={`/firma/${fid}/tramites/${c.id}/${t.id}`}><strong>{t.tipo}</strong></Link> · {c.nombre}</li>)}
          </ul>
        </Panel>
      )}

      {enTabla.length === 0 ? (
        <div className="ui-panel">
          <Vacio icono="carpeta" titulo={todos ? "No hay trámites" : "No hay trámites abiertos"} texto="Crea uno con «Nuevo trámite»: se le pone cliente, plazo en días laborables y pasos."
            accion={<a className="ui-boton chico primario" href="?nuevo=1#nuevo-tramite">Nuevo trámite</a>} />
        </div>
      ) : (
        <Cajas filas={enTabla} grupo={({ t }) => ETAPAS[t.etapa]}>{(parte) => (
<div className="ui-tabla">
          <table>
            <thead><tr><th>Trámite</th><th>Cliente</th><th>Estado</th><th>Entrega</th><th>Pasos</th><th>Responsable</th></tr></thead>
            <tbody>
              {parte.map(({ c, t }) => {
                const urgente = t.estado === "abierto" && laborablesEntre(hoy, t.plazo, feriados) <= 2;
                return (
                  <tr key={t.id}>
                    <td>
                      <Link href={`/firma/${fid}/tramites/${c.id}/${t.id}`}><strong>{t.tipo}</strong></Link>
                      <div className="sub" style={{ margin: 0 }}>{t.institucion !== "otra" && `${INSTITUCIONES[t.institucion]} · `}desde el {verFecha(t.fecha)}{t.numero && ` · n.º ${t.numero}`}</div>
                    </td>
                    <td>{c.nombre}{suspendidos.has(c.id) && <div><Chip tono="peligro">Suspendido</Chip></div>}</td>
                    <td>
                      <Chip tono={t.estado !== "abierto" ? "ok" : t.etapa === "en_espera" ? "aviso" : "info"}>{ETAPAS[t.etapa]}</Chip>
                      {t.etapa_avisada !== t.etapa && <div style={{ margin: "4px 0 0" }}><Chip tono="peligro">Sin avisar al cliente</Chip></div>}
                      {t.etapa === "en_espera" && t.espera_motivo && <div className="sub" style={{ margin: 0 }}>{t.espera_motivo}{t.espera_hasta && ` · hasta el ${verFecha(t.espera_hasta)}`}</div>}
                    </td>
                    <td style={urgente ? { color: "var(--peligro)", fontWeight: 600 } : undefined}>
                      {verFecha(t.plazo)}{t.estado === "abierto" && <div className="sub" style={{ margin: 0, color: "inherit" }}>{faltan(t.plazo)}</div>}
                    </td>
                    <td>
                      {t.pendientes ? `${t.hechos} de ${t.pendientes} hechos` : <span className="sub">—</span>}
                      {t.proximo && <div className="sub" style={{ margin: 0 }}>Sigue: {t.proximo}{t.proximo_vence && ` (${verFecha(t.proximo_vence)})`}</div>}
                      {t.estado === "abierto" && t.proximo_estado === "espera_cliente" && <div style={{ margin: "4px 0 0" }}><Chip tono="dorado">Esperando al cliente</Chip></div>}
                      {t.estado === "abierto" && t.proximo_estado === "en_proceso" && <div className="sub" style={{ margin: 0 }}>En proceso</div>}
                    </td>
                    <td>{t.responsable ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
)}</Cajas>
      )}

      {firma.administrador && (
        <details className="ui-panel" style={{ marginTop: 14 }}>
          <summary><strong><Icono nombre="calendario" /> Feriados</strong> · para contar los días laborables</summary>
          <div className="cuerpo">
            <p className="sub" style={{ marginTop: 0 }}>Vienen los de 2026 según el calendario del Ministerio de Trabajo (Ley 139-97, con los traslados). Agrega los de 2027 cuando se publiquen.</p>
            <ul style={{ margin: "0 0 12px", paddingLeft: 18 }}>
              {listaFeriados.map((f) => (
                <li key={f.fecha} className="fila" style={{ alignItems: "center", gap: 8 }}>
                  <span>{verFecha(f.fecha)} · {f.nombre}</span>
                  <Formulario accion={quitarFeriadoAccion.bind(null, fid, f.fecha)} boton="Quitar" className="fila boton-chico"><></></Formulario>
                </li>
              ))}
            </ul>
            <Formulario accion={agregarFeriadoAccion.bind(null, fid)} boton="Agregar feriado" className="fila">
              <label>Fecha<input type="date" name="fecha" required /></label>
              <label style={{ flex: "2 1 240px" }}>Nombre<input name="nombre" required maxLength={120} placeholder="Ej.: Año Nuevo" /></label>
            </Formulario>
          </div>
        </details>
      )}
    </Pagina>
  );
}
