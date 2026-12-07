import Link from "next/link";
import { notFound } from "next/navigation";
import { Chip, Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoFirma, soloCliente } from "@/lib/acceso";
import { moverMes, nombreMes } from "@/lib/bitacora";
import { calendarioDeFirma, finDeMes, nombreDelMes, type Estado, type Evento } from "@/lib/calendario-fiscal";
import { db } from "@/lib/db";
import { clientesDeFirma } from "@/lib/firma";
import { hoyISO, verFecha } from "@/lib/montos";
import { nombreCorto } from "@/lib/nombre-corto";

export const metadata = { title: "Calendario fiscal · Empire Tax & Legal" };

const SEMANA = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const DIA_LARGO = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const VER: Record<string, string> = { todo: "Todo", impuestos: "Declaraciones y pagos", renovaciones: "Renovaciones", tramites: "Trámites" };
const DE_CADA: Record<string, (t: string) => boolean> = {
  impuestos: (t) => t === "declaracion" || t === "pago", tramites: (t) => t === "tramite", renovaciones: (t) => !["declaracion", "pago", "tramite"].includes(t),
};

// Lo que dice cada estado según qué es: una declaración se presenta; un pago se paga; una renovación se renueva.
function textoEstado(e: Evento): string {
  const hecha = e.tipo === "declaracion" ? "Presentada" : e.tipo === "pago" ? "Pagada" : e.tipo === "tramite" ? "Entregado" : "Renovada";
  const vigente = e.tipo === "declaracion" || e.tipo === "tramite" ? "Pendiente" : "Vigente";
  return ({ hecho: hecha, vencido: e.tipo === "declaracion" || e.tipo === "pago" ? "Vencida" : "Vencido", por_vencer: "Por vencer", pendiente: vigente, recordatorio: "Recordatorio" } as Record<Estado, string>)[e.estado];
}

// Calendario fiscal y renovaciones (Prioridad 3, P3a): lo que vence cada mes de todos los clientes, o de uno que se elige adentro. No guarda nada:
// se arma con el calendario fiscal de la firma (Normas y tasas), lo presentado y lo que cada cliente tiene registrado.
export default async function CalendarioFiscal({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ mes?: string; cliente?: string; ver?: string }> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound(); // solo el equipo de la firma
  const hoy = hoyISO();
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.mes ?? "") ? sp.mes! : hoy.slice(0, 7);
  const ver = sp.ver && sp.ver in VER ? sp.ver : "todo";
  const todos = (await clientesDeFirma(fid, usuario.id, firma.administrador))
    .filter((c) => c.activa && !c.propia && c.estado_cliente !== "prospecto" && c.estado_cliente !== "retirado");
  const elegido = todos.find((c) => c.id === sp.cliente) ?? null;
  const clientes = elegido ? [elegido] : todos;
  const todosLosEventos = await calendarioDeFirma(fid, clientes.map((c) => ({ id: c.id, nombre: c.nombre, creada: c.creada })), mes, hoy);
  const eventos = todosLosEventos.filter((e) => ver === "todo" || DE_CADA[ver](e.tipo));
  const [tss] = await db()<{ dia: number | null }[]>`SELECT dia FROM calendario_fiscal WHERE firma_id = ${fid} AND formato = 'TSS'`;

  const desde = `${mes}-01`, hasta = finDeMes(mes);
  const delMes = eventos.filter((e) => e.fecha >= desde && e.fecha <= hasta);
  const atrasados = eventos.filter((e) => e.fecha < desde);
  const porDia = new Map<string, Evento[]>();
  for (const e of delMes) porDia.set(e.fecha, [...(porDia.get(e.fecha) ?? []), e]);

  const anio = Number(mes.slice(0, 4)), nMes = Number(mes.slice(5, 7));
  const inicio = (new Date(Date.UTC(anio, nMes - 1, 1)).getUTCDay() + 6) % 7; // la semana empieza en lunes
  const ultimoDia = Number(hasta.slice(8));
  const celdas: (string | null)[] = [...Array(inicio).fill(null), ...Array.from({ length: ultimoDia }, (_, i) => `${mes}-${String(i + 1).padStart(2, "0")}`)];
  while (celdas.length % 7) celdas.push(null);

  const cuenta = {
    vencidas: eventos.filter((e) => e.estado === "vencido").length,
    porVencer: eventos.filter((e) => e.estado === "por_vencer").length,
    delMes: delMes.length,
    hechas: delMes.filter((e) => e.estado === "hecho").length,
  };
  const enlace = (extra: Record<string, string>) => `/firma/${fid}/calendario?${new URLSearchParams({ mes, ver, ...(elegido ? { cliente: elegido.id } : {}), ...extra })}`;
  const chip = (e: Evento, i: number) => (
    <Link key={i} href={e.enlace} className={`cal-chip cal-${e.tipo} cal-${e.estado}`} title={`${e.titulo} · ${e.empresa} · ${textoEstado(e)}${e.detalle ? ` · ${e.detalle}` : ""}`}>
      {e.estado === "hecho" && <Icono nombre="check" />}{elegido ? e.titulo : e.corto}{!elegido && <small>{nombreCorto(e.empresa)}</small>}
    </Link>
  );
  const porCliente = clientes.map((c) => ({ c, ev: eventos.filter((e) => e.empresaId === c.id) })).filter((x) => x.ev.length > 0);

  return (
    <Pagina
      migas={[{ texto: "Impuestos" }, { texto: "Calendario fiscal" }]}
      titulo="Calendario fiscal"
      descripcion={`Lo que vence en ${nombreMes(mes)} ${elegido ? `de ${elegido.nombre}` : "de todos los clientes"}: declaraciones, pagos, renovaciones y las entregas y pasos de los trámites. Las fechas salen del calendario fiscal de Normas y tasas y de lo que cada cliente tiene registrado; lo hecho queda marcado.`}
    >
      <Cifras>
        <Cifra etiqueta="Vencen este mes" valor={cuenta.delMes} />
        <Cifra etiqueta="Presentadas, renovadas o entregadas" valor={cuenta.hechas} tono={cuenta.hechas ? "ok" : "neutro"} />
        <Cifra etiqueta="Por vencer (7 días o aviso)" valor={cuenta.porVencer} tono={cuenta.porVencer ? "aviso" : "neutro"} />
        <Cifra etiqueta="Vencidas" valor={cuenta.vencidas} tono={cuenta.vencidas ? "peligro" : "neutro"} />
      </Cifras>

      <div className="ui-filtros" role="navigation" aria-label="Mes">
        <Link className="ui-boton chico" href={enlace({ mes: moverMes(mes, -1) })}><Icono nombre="atras" />{nombreMes(moverMes(mes, -1))}</Link>
        <strong style={{ textTransform: "capitalize" }}>{nombreMes(mes)}</strong>
        <Link className="ui-boton chico" href={enlace({ mes: moverMes(mes, 1) })}>{nombreMes(moverMes(mes, 1))}<Icono nombre="flecha" /></Link>
        {mes !== hoy.slice(0, 7) && <Link className="ui-boton chico" href={enlace({ mes: hoy.slice(0, 7) })}>Este mes</Link>}
        <span className="ui-pastillas" style={{ marginLeft: 8 }}>
          {Object.entries(VER).map(([k, v]) => <Link key={k} className="ui-pastilla" aria-current={ver === k ? "true" : undefined} href={enlace({ ver: k })}>{v}</Link>)}
        </span>
      </div>
      <form method="get" action={`/firma/${fid}/calendario`} className="ui-filtros">
        <input type="hidden" name="mes" value={mes} />
        <input type="hidden" name="ver" value={ver} />
        <label style={{ flex: "1 1 260px", maxWidth: 420 }}>Cliente
          <select name="cliente" defaultValue={elegido?.id ?? ""}>
            <option value="">Todos los clientes</option>
            {todos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </label>
        <button className="ui-boton" type="submit"><Icono nombre="buscar" />Ver</button>
      </form>

      {tss?.dia == null && (
        <p className="ui-nota aviso" style={{ marginBottom: 14 }}>
          El pago a la TSS no sale en el calendario porque todavía no tiene día. {firma.administrador ? <>Escríbelo en <Link href={`/firma/${fid}/normas#calendario`}>Normas y tasas</Link>.</> : "Pídele a una administradora que lo escriba en Normas y tasas."}
        </p>
      )}

      <div className="cal-leyenda" aria-label="Leyenda">
        <span className="cal-chip cal-declaracion">Declaración</span><span className="cal-chip cal-pago">Anticipo o TSS</span>
        <span className="cal-chip cal-renovacion">Renovación</span><span className="cal-chip cal-comprobantes">Comprobantes o certificado</span>
        <span className="cal-chip cal-tramite">Trámite</span>
        <span className="cal-chip cal-hecho"><Icono nombre="check" />Hecha</span><span className="cal-chip cal-por_vencer">Por vencer</span>
        <span className="cal-chip cal-vencido">Vencida</span><span className="cal-chip cal-recordatorio">Recordatorio</span>
      </div>

      <div className="cal-rejilla">
        {SEMANA.map((d) => <div key={d} className="cal-semana">{d}</div>)}
        {celdas.map((f, i) => {
          if (!f) return <div key={i} className="cal-dia fuera vacio" />;
          const ev = porDia.get(f) ?? [];
          const nombre = DIA_LARGO[new Date(`${f}T00:00:00Z`).getUTCDay()];
          return (
            <div key={f} className={`cal-dia${f === hoy ? " hoy" : ""}${ev.length ? "" : " vacio"}`}>
              <span className="cal-numero" data-nombre={nombre}>{Number(f.slice(8))}</span>
              {ev.map(chip)}
            </div>
          );
        })}
      </div>
      {delMes.length === 0 && <p className="sub" style={{ marginTop: 12 }}>No hay vencimientos en {nombreMes(mes)} con ese filtro.</p>}

      {atrasados.length > 0 && (
        <div style={{ marginTop: 14 }}><Panel titulo="Atrasado de meses anteriores">
          <p className="sub" style={{ marginTop: 0 }}>Declaraciones de los últimos 90 días que siguen sin presentar, renovaciones vencidas que no se han renovado y trámites atrasados.</p>
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Venció</th>{!elegido && <th>Cliente</th>}<th>Qué</th><th>Estado</th><th></th></tr></thead>
              <tbody>
                {atrasados.map((e, i) => (
                  <tr key={i}>
                    <td style={{ whiteSpace: "nowrap" }}>{verFecha(e.fecha)}</td>
                    {!elegido && <td>{e.empresa}</td>}
                    <td>{e.titulo}{e.detalle && <div className="sub" style={{ margin: 0 }}>{e.detalle}</div>}</td>
                    <td><Chip tono="peligro">{textoEstado(e)}</Chip></td>
                    <td><Link href={e.enlace}>Abrir</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel></div>
      )}

      <div style={{ marginTop: 14 }}>
        <h2 style={{ fontSize: "1.05rem" }}>Por cliente en {nombreMes(mes)}</h2>
        {porCliente.length === 0 && <div className="ui-panel"><Vacio icono="calendario" titulo="Ningún cliente tiene vencimientos con ese filtro" /></div>}
        {porCliente.map(({ c, ev }) => (
          <div key={c.id} style={{ marginBottom: 16 }}>
            <h3><Link href={`/e/${c.id}`}>{c.nombre}</Link></h3>
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Vence</th><th>Qué</th><th>Estado</th><th></th></tr></thead>
                <tbody>
                  {ev.map((e, i) => (
                    <tr key={i}>
                      <td style={{ whiteSpace: "nowrap" }}>{verFecha(e.fecha)}</td>
                      <td>{e.titulo}{e.detalle && <div className="sub" style={{ margin: 0 }}>{e.detalle}</div>}</td>
                      <td><Chip tono={e.estado === "vencido" ? "peligro" : e.estado === "hecho" ? "ok" : e.estado === "por_vencer" ? "aviso" : "neutro"}>{textoEstado(e)}</Chip></td>
                      <td><Link href={e.enlace}>Abrir</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>
      <p className="sub" style={{ marginTop: 12 }}>
        Un recordatorio es una fecha que el sistema no puede comprobar (el anticipo del ISR, o la TSS cuando no hay notificación de pago registrada).
        Las alertas del Inicio de la firma siguen avisando antes de cada vencimiento.
      </p>
    </Pagina>
  );
}
