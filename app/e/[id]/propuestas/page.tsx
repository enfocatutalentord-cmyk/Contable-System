import Link from "next/link";
import { Cajas, Chip, Cifra, Cifras, Pagina, Vacio, type Tono } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoEmpresa } from "@/lib/acceso";
import { PestanasFacturacion } from "../facturacion-pestanas";
import { conEmpresa, conEmpresas } from "@/lib/db";
import { rastroDePropuestas } from "@/lib/propuestas-flujo";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { ESTADOS_PROPUESTA } from "@/lib/propuestas";

export const metadata = { title: "Propuestas · Empire Tax & Legal" };

const TONO: Record<string, Tono> = { borrador: "aviso", enviada: "info", aceptada: "ok", rechazada: "neutro", vencida: "peligro" };
const PESTANAS = [["borrador", "Borradores"], ["enviada", "Enviadas"], ["aceptada", "Aceptadas"], ["rechazada", "Rechazadas"], ["vencida", "Vencidas"]] as const;
const dias = (desde: string, hasta: string) => Math.round((Date.parse(hasta) - Date.parse(desde)) / 86400000);

// Propuestas de servicios: se cotiza con la lista de precios y el descuento a la vista; aceptada, pasa a factura o iguala.
export default async function Propuestas({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ estado?: string }> }) {
  const { id } = await params;
  const { estado } = await searchParams;
  const { permisos, pestanas } = await accesoEmpresa(id);
  const hoy = hoyISO();
  const filas = await conEmpresa(id, (tx) => tx<{
    id: string; numero: number; cliente: string; fecha: string; valida_hasta: string; estado: string; final: string; descuento: string;
    factura_id: string | null; acuerdo_id: string | null; vinculada: string | null; servicios: string | null;
  }[]>`
    SELECT p.id, p.numero, c.nombre AS cliente, to_char(p.fecha, 'YYYY-MM-DD') AS fecha, to_char(p.valida_hasta, 'YYYY-MM-DD') AS valida_hasta, p.estado,
           COALESCE(sum(round(l.cantidad * (l.precio_lista - l.descuento), 2)), 0)::text AS final,
           COALESCE(sum(round(l.cantidad * l.descuento, 2)), 0)::text AS descuento, p.factura_id, p.acuerdo_id,
           c.empresa_vinculada_id AS vinculada, string_agg(l.descripcion, ' · ' ORDER BY l.orden) AS servicios
      FROM propuestas p JOIN clientes c ON c.id = p.cliente_id LEFT JOIN lineas_propuesta l ON l.propuesta_id = p.id
     GROUP BY p.id, c.nombre, c.empresa_vinculada_id ORDER BY p.numero DESC`);
  const rastro = await conEmpresas((tx, en) => rastroDePropuestas(tx, en, id, filas));
  const claveDe = (f: (typeof filas)[number]) => ((f.estado === "borrador" || f.estado === "enviada") && f.valida_hasta < hoy ? "vencida" : f.estado);
  const textoDe = (f: (typeof filas)[number]) => (claveDe(f) === "vencida" ? "Vencida" : ESTADOS_PROPUESTA[f.estado]);
  const cuenta = (c: string) => filas.filter((f) => claveDe(f) === c).length;
  const elegido = PESTANAS.some(([c]) => c === estado) ? estado! : "";
  const visibles = elegido ? filas.filter((f) => claveDe(f) === elegido) : filas;

  return (
    <Pagina
      migas={[{ texto: "Facturación" }, { texto: "Propuestas" }]}
      titulo="Propuestas"
      descripcion="Cotizaciones de servicios: el precio sale de la lista según la categoría del cliente y el descuento se ve aparte. Llevan requisitos, anticipo, forma de pago y fecha de entrega. Aceptada, se convierte en factura o en iguala."
      acciones={puede(permisos, "registrar") ? <Link className="ui-boton primario" href={`/e/${id}/propuestas/nueva`}><Icono nombre="mas" />Nueva propuesta</Link> : undefined}
    >
      <PestanasFacturacion id={id} actual="propuestas" pestanas={pestanas} />
      <Cifras>
        {PESTANAS.map(([c, texto]) => (
          <Cifra key={c} etiqueta={texto} valor={cuenta(c)} tono={TONO[c]} activa={elegido === c}
            href={elegido === c ? `/e/${id}/propuestas` : `/e/${id}/propuestas?estado=${c}`} />
        ))}
      </Cifras>

      {filas.length === 0 ? (
        <div className="ui-panel">
          <Vacio icono="documento" titulo="Todavía no hay propuestas" texto="Cotiza un servicio con la lista de precios y, si el cliente acepta, conviértela en factura o iguala."
            accion={puede(permisos, "registrar") ? <Link className="ui-boton chico primario" href={`/e/${id}/propuestas/nueva`}>Nueva propuesta</Link> : undefined} />
        </div>
      ) : (
        visibles.length === 0 ? <div className="ui-panel"><Vacio icono="documento" titulo="No hay propuestas en este estado" texto="Toca otra vez el cuadro para verlas todas." /></div> : (
        <Cajas filas={visibles} abierto={!!elegido}
          grupo={textoDe}
          total={(parte) => `RD$ ${verMonto(parte.reduce((a, f) => a + Number(f.final), 0))}`}>
          {(parte) => (
        <div className="ui-tabla">
          <table>
            <thead><tr><th>N.º</th><th>Cliente</th><th>Servicios</th><th>Viene de</th><th>Válida hasta</th><th>Estado y qué pasó</th><th className="num">Descuento</th><th className="num">Precio final (sin ITBIS)</th></tr></thead>
            <tbody>
              {parte.map((f) => (
                <tr key={f.id}>
                  <td><Link href={`/e/${id}/propuestas/${f.id}`}><strong>{f.numero}</strong></Link></td>
                  <td>{f.cliente}</td>
                  <td>{f.servicios}</td>
                  <td>{rastro.get(f.id)!.origen}</td>
                  <td>
                    {verFecha(f.valida_hasta)}
                    {(f.estado === "borrador" || f.estado === "enviada") && f.valida_hasta >= hoy && <span className="sub" style={{ display: "block", margin: 0 }}>
                      {f.valida_hasta === hoy ? "vence hoy" : `faltan ${dias(hoy, f.valida_hasta)} días`}</span>}
                  </td>
                  <td>
                    <Chip tono={TONO[claveDe(f)] ?? "neutro"}>{textoDe(f)}</Chip>
                    {rastro.get(f.id)!.anticipo && <> <Chip tono="info">Anticipo facturado</Chip></>}
                    {f.factura_id && <> <Chip tono="info">Facturada</Chip></>}{f.acuerdo_id && <> <Chip tono="info">Iguala creada</Chip></>}
                    {rastro.get(f.id)!.abierta && <> <Chip tono="info">Solicitud abierta</Chip></>}
                  </td>
                  <td className="num">{verMonto(f.descuento, true)}</td>
                  <td className="num">{verMonto(f.final)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
          )}
        </Cajas>
        )
      )}
    </Pagina>
  );
}
