import Link from "next/link";
import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoFirma, soloCliente } from "@/lib/acceso";
import { fechaLarga } from "@/lib/agenda";
import { clientesDeFirma } from "@/lib/firma";
import { veTarea } from "@/lib/tareas";
import { hechoEnElMes, loQueAsigne, miAgenda, paraQuienes, type Item } from "@/lib/mi-agenda";
import { hoyISO, verFecha } from "@/lib/montos";
import { eliminarPendienteAccion } from "../../adjuntos-acciones";
import { anotarPendienteAccion, cargarPendienteAccion } from "../../auxiliar-acciones";

export const metadata = { title: "Mi agenda · Empire Tax & Legal" };

const SEMANA = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const DIA_LARGO = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const COLOR: Record<Item["clase"], string> = { tarea: "cal-declaracion", trabajo: "cal-tramite", cita: "cal-renovacion" };
const mas = (mes: string, n: number) => { const d = new Date(`${mes}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };

// El calendario propio de cada persona (correcciones del 12-dic-2026): pendientes, trámites, solicitudes y citas en un solo lugar.
export default async function MiAgenda({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ mes?: string; dia?: string }> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const hoy = hoyISO();
  const dia = /^\d{4}-\d{2}-\d{2}$/.test(sp.dia ?? "") && !Number.isNaN(Date.parse(`${sp.dia}T00:00:00Z`)) ? sp.dia! : hoy;
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.mes ?? "") ? sp.mes! : dia.slice(0, 7);
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => c.estado_cliente !== "retirado");
  const [items, asignado, personas, hechos] = await Promise.all([
    miAgenda(fid, usuario.id, clientes.map((c) => c.id)), loQueAsigne(fid, usuario.id), paraQuienes(fid, usuario.id, firma.administrador),
    hechoEnElMes(fid, usuario.id, clientes.map((c) => c.id), mes),
  ]);
  const atrasados = items.filter((i) => i.fecha < hoy);
  const delDia = items.filter((i) => i.fecha === dia);

  const primero = new Date(`${mes}-01T00:00:00Z`);
  const total = new Date(Date.UTC(primero.getUTCFullYear(), primero.getUTCMonth() + 1, 0)).getUTCDate();
  const celdas = [...Array<null>((primero.getUTCDay() + 6) % 7).fill(null), ...Array.from({ length: total }, (_, i) => `${mes}-${String(i + 1).padStart(2, "0")}`)];
  while (celdas.length % 7) celdas.push(null);
  const base = `/firma/${fid}/mi-agenda`;

  const lista = (l: Item[], conFecha: boolean) => (
    <ul style={{ margin: 0, paddingLeft: 18 }}>
      {l.map((i) => <li key={i.clave}>{conFecha && `${verFecha(i.fecha)} · `}<Link href={i.enlace}>{i.titulo}</Link>{i.detalle && <span className="sub"> · {i.detalle}</span>}</li>)}
    </ul>
  );

  return (
    <Pagina
      migas={[{ texto: "Mi agenda" }]}
      titulo="Mi agenda"
      descripcion="Tus pendientes, los pasos y entregas de tus trámites y solicitudes, y tus citas. Lo que otra persona te asigne sale aquí."
      acciones={<Link className="ui-boton" href={`/firma/${fid}/auxiliar?persona=${usuario.id}`}>Marcar mis pendientes de hoy</Link>}
    >
      <div className="ui-pila">
        <details className="ui-panel">
          <summary><strong>Anotar un pendiente</strong></summary>
          <div className="cuerpo">
            <Formulario accion={cargarPendienteAccion.bind(null, fid)} boton="Anotar" className="fila">
              <label style={{ flex: "3 1 280px" }}>Qué hay que hacer<input name="que" required maxLength={200} /></label>
              <label>Para quién<select name="persona" defaultValue={usuario.id}>{personas.map((p) => <option key={p.id} value={p.id}>{p.id === usuario.id ? "Para mí" : p.nombre}</option>)}</select></label>
              <label style={{ flex: "2 1 220px" }}>Cliente (si aplica)
                <select name="empresa" defaultValue=""><option value="">Ninguno</option>{clientes.filter((c) => !c.propia).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select>
              </label>
              <label>Fecha<input type="date" name="fecha" min={hoy} defaultValue={dia < hoy ? hoy : dia} required /></label>
              <label>Hora (opcional)<input type="time" name="hora" /></label>
            </Formulario>
          </div>
        </details>

        {atrasados.length > 0 && <Panel titulo={`Atrasado`} total={atrasados.length}>{lista(atrasados, true)}</Panel>}

        <nav className="ui-filtros" aria-label="Mes">
          <Link className="ui-boton chico" href={`${base}?mes=${mas(mes, -1)}`}>← Mes anterior</Link>
          <strong>{MESES[primero.getUTCMonth()]} {primero.getUTCFullYear()}</strong>
          <Link className="ui-boton chico" href={`${base}?mes=${mas(mes, 1)}`}>Mes siguiente →</Link>
          {(mes !== hoy.slice(0, 7) || dia !== hoy) && <Link className="ui-boton chico" href={base}>Hoy</Link>}
        </nav>
        <div className="cal-rejilla">
          {SEMANA.map((d) => <div key={d} className="cal-semana">{d}</div>)}
          {celdas.map((f, n) => {
            if (!f) return <div key={n} className="cal-dia fuera vacio" />;
            const del = items.filter((i) => i.fecha === f);
            return (
              <div key={f} className={`cal-dia${f === hoy ? " hoy" : ""}${del.length ? "" : " vacio"}`}>
                <Link href={`${base}?dia=${f}#dia`} className="cal-numero" data-nombre={DIA_LARGO[new Date(`${f}T00:00:00Z`).getUTCDay()]}>{Number(f.slice(8))}</Link>
                {del.slice(0, 4).map((i) => <Link key={i.clave} href={i.enlace} className={`cal-chip ${COLOR[i.clase]}`} title={`${i.titulo} · ${i.detalle}`}>{i.titulo}<small>{i.detalle}</small></Link>)}
                {del.length > 4 && <Link href={`${base}?dia=${f}#dia`} className="cal-chip">y {del.length - 4} más</Link>}
              </div>
            );
          })}
        </div>

        <details className="ui-panel">
          <summary><strong>Realizado en {MESES[primero.getUTCMonth()].toLowerCase()}: {hechos.length}</strong></summary>
          <div className="cuerpo">
            {hechos.length === 0 ? <p className="sub" style={{ margin: 0 }}>Nada todavía.</p> : (
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {hechos.map((h) => (
                  <li key={h.id}>
                    {verFecha(h.fecha)} · {h.titulo}{h.cliente && <span className="sub"> · {h.cliente}</span>}
                    {h.clase === "cita" ? <> · <Link href={`/firma/${fid}/agenda?dia=${h.fecha}`}>Abrir la cita</Link></> : veTarea(h, usuario.id, firma.administrador) && (
                      <Formulario accion={anotarPendienteAccion.bind(null, fid, h.id, "pendiente")} boton="Reabrir" className="fila boton-chico"><span /></Formulario>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {hechos.length > 0 && <p className="sub" style={{ marginBottom: 0 }}>Al reabrir un pendiente vuelve a tu agenda y ahí se puede modificar.</p>}
          </div>
        </details>

        <Panel id="dia" titulo={`${fechaLarga(dia).replace(/^./, (c) => c.toUpperCase())}${dia === hoy ? " · hoy" : ""}`}>
          {delDia.length ? lista(delDia, false) : <Vacio icono="calendario" titulo="Nada para este día" />}
        </Panel>

        {asignado.length > 0 && (
          <Panel titulo={`Lo que asigné`} total={asignado.length}>
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {asignado.map((a) => <li key={a.id}>{verFecha(a.fecha)} · {a.titulo} <span className="sub">· para {a.para}{a.estado === "en_proceso" ? " · en proceso" : a.estado === "en_espera" ? " · en espera" : ""}</span>
                <details style={{ display: "inline-block", marginLeft: 8 }}>
                  <summary>Eliminar</summary>
                  <Formulario accion={eliminarPendienteAccion.bind(null, fid, a.id)} boton="Sí, eliminar" className="fila boton-chico"><span /></Formulario>
                </details>
              </li>)}
            </ul>
          </Panel>
        )}
      </div>
    </Pagina>
  );
}
