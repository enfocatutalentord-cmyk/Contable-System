import Link from "next/link";
import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Chip, Pagina, Panel } from "@/app/ui/componentes";
import { accesoFirma, esUuid, soloCliente } from "@/lib/acceso";
import { db } from "@/lib/db";
import { hoyISO, verMonto } from "@/lib/montos";
import { NOMBRE_EVENTO } from "@/lib/vendario-contable";
import type { Comparacion, Fila } from "@/lib/vendario-cuadre";
import { cuadrarMes } from "../../../../vendario-acciones";

export const metadata = { title: "Cuadre con Vendario · Empire Tax & Legal" };

const fechaHora = (d: Date) => d.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo" });

// Cuadre mensual con Vendario (acuerdo, sección 10): lo que Vendario dice que mandó contra lo que llegó a Empire.
export default async function CuadreVendario({ params, searchParams }: {
  params: Promise<{ fid: string; vid: string }>; searchParams: Promise<{ mes?: string }>;
}) {
  const { fid, vid } = await params;
  const sp = await searchParams;
  if (!esUuid(vid)) notFound();
  const { usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const [c] = await db()<{ nombre: string | null; rnc: string | null }[]>`
    SELECT coalesce(empresa_datos->>'trade_name', empresa_datos->>'legal_name') AS nombre, rnc FROM vendario_clientes WHERE id = ${vid} AND firma_id = ${fid}`;
  if (!c) notFound();
  const hoy = hoyISO();
  const anterior = (() => { const m = Number(hoy.slice(5, 7)); return m === 1 ? `${Number(hoy.slice(0, 4)) - 1}-12` : `${hoy.slice(0, 4)}-${String(m - 1).padStart(2, "0")}`; })();
  const mes = sp.mes && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.mes) ? sp.mes : anterior;
  const historial = await db()<{ id: string; mes: string; cuadra: boolean | null; error: string | null; consultado_en: Date; quien: string | null; comparacion: Comparacion | null }[]>`
    SELECT q.id, to_char(q.desde, 'YYYY-MM') AS mes, q.cuadra, q.error, q.consultado_en, u.nombre AS quien, q.comparacion
      FROM vendario_cuadres q LEFT JOIN usuarios u ON u.id = q.consultado_por
     WHERE q.vendario_cliente_id = ${vid} ORDER BY q.consultado_en DESC LIMIT 24`;
  const ultimo = historial.find((h) => h.mes === mes) ?? null;
  const q = ultimo?.comparacion ?? null;
  const tabla = (filas: Fila[], titulo: string, cols: [string, string], nombre: (k: string) => string) => (
    <div className="ui-tabla">
      <table>
        <thead><tr><th>{titulo}</th><th className="num">{cols[0]} según Vendario</th><th className="num">{cols[0]} en Empire</th><th className="num">{cols[1]} según Vendario</th><th className="num">{cols[1]} en Empire</th></tr></thead>
        <tbody>
          {filas.map((f) => (
            <tr key={f.clave} style={f.igual ? undefined : { color: "var(--peligro)", fontWeight: 600 }}>
              <td>{nombre(f.clave)}</td>
              <td className="num">{cols[0] === "Cantidad" ? f.vendario[0] : verMonto(f.vendario[0])}</td><td className="num">{cols[0] === "Cantidad" ? f.empire[0] : verMonto(f.empire[0])}</td>
              <td className="num">{verMonto(f.vendario[1])}</td><td className="num">{verMonto(f.empire[1])}</td>
            </tr>
          ))}
          {filas.length === 0 && <tr><td colSpan={5} className="sub">Sin movimientos en el mes.</td></tr>}
        </tbody>
      </table>
    </div>
  );

  return (
    <Pagina
      migas={[{ texto: "Vendario", href: `/firma/${fid}/vendario` }, { texto: c.nombre ?? "Cliente de Vendario", href: `/firma/${fid}/vendario/${vid}` }, { texto: "Cuadre" }]}
      titulo="Cuadre con Vendario"
      descripcion="Se le pregunta a Vendario qué operaciones tiene del mes (por tipo, por cuenta y una por una) y se compara con lo que llegó a Empire. Si falta algo, se le pide a Vendario que lo reenvíe desde su panel."
    >
      {!c.rnc && <p className="ui-nota aviso" role="status">Este cliente llegó sin RNC: Vendario busca el cuadre por RNC y no lo va a encontrar.</p>}
      <Panel titulo="Consultar un mes">
        <Formulario accion={cuadrarMes.bind(null, fid, vid)} boton="Consultar a Vendario" className="fila">
          <label>Mes<input type="month" name="mes" defaultValue={mes} required /></label>
        </Formulario>
      </Panel>

      <div style={{ display: "grid", gap: 14, marginTop: 14 }}>
        {!ultimo && <p className="sub">Todavía no se ha consultado el cuadre de {mes}.</p>}
        {ultimo?.error && <p className="ui-nota error" role="alert">La consulta del {fechaHora(ultimo.consultado_en)} no salió: {ultimo.error}</p>}
        {q && (
          <>
            <p className={q.cuadra ? "ui-nota ok" : "ui-nota aviso"} role="status">
              {q.cuadra ? `Cuadra: Empire tiene todo lo que Vendario registró en ${mes}.` : `No cuadra en ${mes}: revisa lo marcado en rojo.`}
              {" "}Consultado el {fechaHora(ultimo!.consultado_en)}{ultimo!.quien && ` por ${ultimo!.quien}`}.
            </p>
            {q.faltan.length > 0 && (
              <Panel titulo={`Vendario los tiene y no llegaron a Empire`} total={q.faltan.length}>
                <p className="sub" style={{ marginTop: 0 }}>Pídele a Vendario que reenvíe estos eventos (los identificadores son los de su bandeja).</p>
                <ul>{q.faltan.slice(0, 100).map((id) => <li key={id}><code>{id}</code></li>)}</ul>
              </Panel>
            )}
            {q.sobran.length > 0 && (
              <Panel titulo={`Llegaron a Empire y Vendario no los cuenta`} total={q.sobran.length}>
                <p className="sub" style={{ marginTop: 0 }}>Puede ser un evento de otro mes en Vendario o uno que Vendario descartó. Revísalos en la lista de eventos.</p>
                <ul>{q.sobran.slice(0, 100).map((id) => <li key={id}><code>{id}</code></li>)}</ul>
              </Panel>
            )}
            <Panel titulo="Por tipo de operación">{tabla(q.eventos, "Operación", ["Cantidad", "Total"], (k) => NOMBRE_EVENTO[k] ?? k)}</Panel>
            <Panel titulo="Por cuenta">{tabla(q.cuentas, "Cuenta de Vendario", ["Débitos", "Créditos"], (k) => k)}</Panel>
          </>
        )}

        {historial.length > 0 && (
          <Panel titulo="Consultas anteriores">
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Mes</th><th>Cuándo</th><th>Quién</th><th>Resultado</th></tr></thead>
                <tbody>
                  {historial.map((h) => (
                    <tr key={h.id}>
                      <td><Link href={`/firma/${fid}/vendario/${vid}/cuadre?mes=${h.mes}`}>{h.mes}</Link></td><td>{fechaHora(h.consultado_en)}</td>
                      <td>{h.quien ?? "—"}</td>
                      <td><Chip tono={h.error ? "aviso" : h.cuadra ? "ok" : "peligro"}>{h.error ? "No salió" : h.cuadra ? "Cuadra" : "No cuadra"}</Chip></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        )}
      </div>
    </Pagina>
  );
}
