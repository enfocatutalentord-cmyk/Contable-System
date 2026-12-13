import Link from "next/link";
import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Panel, Vacio, type Tono } from "@/app/ui/componentes";
import { accesoFirma, soloCliente } from "@/lib/acceso";
import { db } from "@/lib/db";
import { ESTADOS } from "@/lib/vendario-sobre";
import { reenviarEnvio } from "../../../vendario-acciones";

export const metadata = { title: "Salud de la integración · Empire Tax & Legal" };

const fechaHora = (d: Date | null) => d?.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo" }) ?? "—";

// Salud de la integración con Vendario: últimos mensajes recibidos y enviados, firmas fallidas y envíos fallidos (con «Reenviar»).
export default async function SaludVendario({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  // Lo recibido de los clientes de esta firma, y lo que aún no tiene cliente (esperando a la firma o a su alta).
  const recibidos = await db()<{ id: string; tipo: string; seq: string | null; recibido_en: Date; estado: string; motivo: string | null; cliente: string | null; vid: string | null; evento: string | null }[]>`
    SELECT m.id, m.tipo, m.seq::text, m.recibido_en, m.estado, m.motivo, coalesce(v.empresa_datos->>'trade_name', v.empresa_datos->>'legal_name') AS cliente,
           v.id AS vid, m.sobre->'data'->>'event_type' AS evento
      FROM vendario_mensajes m LEFT JOIN vendario_clientes v ON v.org_id = m.org_id
     WHERE v.firma_id = ${fid} OR v.id IS NULL ORDER BY m.recibido_en DESC LIMIT 50`;
  const envios = await db()<{ id: string; estado_servicio: string; estado: string; intentos: number; codigo: number | null; respuesta: string | null;
    creado_en: Date; proximo_intento: Date; cliente: string | null; vid: string }[]>`
    SELECT s.id, s.estado_servicio, s.estado, s.intentos, s.codigo, s.respuesta, s.creado_en, s.proximo_intento,
           coalesce(v.empresa_datos->>'trade_name', v.empresa_datos->>'legal_name') AS cliente, v.id AS vid
      FROM vendario_envios s JOIN vendario_clientes v ON v.id = s.vendario_cliente_id
     WHERE v.firma_id = ${fid} ORDER BY (s.estado IN ('fallido', 'rechazado')) DESC, s.creado_en DESC LIMIT 50`;
  const rechazos = await db()<{ id: string; recibido_en: Date; codigo: number; motivo: string; ip: string | null }[]>`
    SELECT id::text, recibido_en, codigo, motivo, ip FROM vendario_rechazos ORDER BY recibido_en DESC LIMIT 20`;
  const [r24] = await db()<{ recibidos: number; rechazos: number; pendientes: number; fallidos: number }[]>`
    SELECT (SELECT count(*)::int FROM vendario_mensajes WHERE recibido_en > now() - interval '24 hours') AS recibidos,
           (SELECT count(*)::int FROM vendario_rechazos WHERE recibido_en > now() - interval '24 hours') AS rechazos,
           (SELECT count(*)::int FROM vendario_mensajes WHERE estado IN ('recibido', 'pendiente')) AS pendientes,
           (SELECT count(*)::int FROM vendario_envios s JOIN vendario_clientes v ON v.id = s.vendario_cliente_id WHERE v.firma_id = ${fid} AND s.estado IN ('fallido', 'rechazado')) AS fallidos`;

  const malo = (e: string) => e === "fallido" || e === "rechazado";
  const tonoMsg = (e: string): Tono => (e === "procesado" ? "ok" : e === "error" ? "peligro" : "aviso");

  return (
    <Pagina
      migas={[{ texto: "Vendario", href: `/firma/${fid}/vendario` }, { texto: "Salud de la integración" }]}
      titulo="Salud de la integración"
      descripcion="Últimos mensajes recibidos y enviados, rechazos al llegar y envíos fallidos (con «Reenviar»). Lo que espera procesarse se reintenta cada 5 minutos."
    >
      <Cifras>
        <Cifra etiqueta="Recibidos (24 h)" valor={r24.recibidos} />
        <Cifra etiqueta="Rechazados al llegar (24 h)" valor={r24.rechazos} tono={r24.rechazos ? "aviso" : "neutro"} />
        <Cifra etiqueta="Esperan procesarse" valor={r24.pendientes} tono={r24.pendientes ? "aviso" : "neutro"} />
        <Cifra etiqueta="Envíos fallidos" valor={r24.fallidos} tono={r24.fallidos ? "peligro" : "ok"} />
      </Cifras>
      {r24.fallidos > 0 && <p className="ui-nota error" role="alert">Hay envíos a Vendario que no llegaron: el cliente no ve esos cambios hasta reenviarlos.</p>}

      <div style={{ display: "grid", gap: 14 }}>
        <Panel titulo="Enviados a Vendario" total={envios.length}>
          {envios.length === 0 ? <Vacio icono="documento" titulo="Todavía no se ha enviado nada" /> : (
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Cuándo</th><th>Cliente</th><th>Estado</th><th>Resultado</th>{firma.administrador && <th />}</tr></thead>
                <tbody>
                  {envios.map((s) => (
                    <tr key={s.id}>
                      <td>{fechaHora(s.creado_en)}</td><td><Link href={`/firma/${fid}/vendario/${s.vid}`}>{s.cliente ?? "—"}</Link></td>
                      <td>{ESTADOS[s.estado_servicio]?.texto ?? s.estado_servicio}</td>
                      <td>
                        {s.estado === "enviado" ? <Chip tono="ok">Enviado</Chip>
                          : s.estado === "pendiente" ? <Chip tono="aviso">Por enviar{s.intentos ? ` · intento ${s.intentos + 1} el ${fechaHora(s.proximo_intento)}` : ""}</Chip>
                          : s.estado === "rechazado" ? <Chip tono="peligro">Rechazado por Vendario</Chip> : <Chip tono="peligro">Falló tras 7 intentos</Chip>}
                        {s.estado !== "enviado" && (s.codigo || s.respuesta) && <div className="sub">{s.codigo ? `${s.codigo} · ` : ""}{s.respuesta}</div>}
                      </td>
                      {firma.administrador && <td>{malo(s.estado) && <Formulario accion={reenviarEnvio.bind(null, fid, s.id)} boton="Reenviar" className="fila"><span /></Formulario>}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel titulo="Recibidos de Vendario" total={recibidos.length}>
          {recibidos.length === 0 ? <Vacio icono="documento" titulo="Todavía no ha llegado nada" /> : (
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Cuándo</th><th>Cliente</th><th>Mensaje</th><th>Seq</th><th>Estado</th></tr></thead>
                <tbody>
                  {recibidos.map((m) => (
                    <tr key={m.id}>
                      <td>{fechaHora(m.recibido_en)}</td>
                      <td>{m.vid ? <Link href={`/firma/${fid}/vendario/${m.vid}`}>{m.cliente ?? "—"}</Link> : "Sin cliente todavía"}</td>
                      <td><code>{m.tipo}</code>{m.evento && <span className="sub"> · {m.evento}</span>}</td><td>{m.seq ?? "—"}</td>
                      <td><Chip tono={tonoMsg(m.estado)}>{{ recibido: "Por procesar", procesado: "Procesado", pendiente: "Pendiente", error: "Error" }[m.estado] ?? m.estado}</Chip>{m.motivo && <div className="sub">{m.motivo}</div>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel titulo="Rechazados al llegar" total={rechazos.length}>
          <p className="sub" style={{ marginTop: 0 }}>Firma que no coincide, hora fuera de los 5 minutos o mensaje inválido. No se guarda el contenido.</p>
          {rechazos.length === 0 ? <Vacio icono="check" titulo="Ninguno" /> : (
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Cuándo</th><th>Respuesta</th><th>Motivo</th><th>Desde</th></tr></thead>
                <tbody>
                  {rechazos.map((r) => <tr key={r.id}><td>{fechaHora(r.recibido_en)}</td><td>{r.codigo}</td><td>{r.motivo}</td><td>{r.ip ?? "—"}</td></tr>)}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </Pagina>
  );
}
