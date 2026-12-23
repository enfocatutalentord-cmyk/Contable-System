import Link from "next/link";
import { Cajas, Chip, Cifra, Cifras, Pagina, Vacio, type Tono } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoEmpresa } from "@/lib/acceso";
import { PestanasFacturacion } from "../facturacion-pestanas";
import { conEmpresa } from "@/lib/db";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { ESTADOS_PROPUESTA } from "@/lib/propuestas";

export const metadata = { title: "Propuestas · Empire Tax & Legal" };

const TONO: Record<string, Tono> = { borrador: "aviso", enviada: "info", aceptada: "ok", rechazada: "peligro", vencida: "peligro" };

// Propuestas de servicios: se cotiza con la lista de precios y el descuento a la vista; aceptada, pasa a factura o iguala.
export default async function Propuestas({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { permisos, pestanas } = await accesoEmpresa(id);
  const hoy = hoyISO();
  const filas = await conEmpresa(id, (tx) => tx<{
    id: string; numero: number; cliente: string; fecha: string; valida_hasta: string; estado: string; final: string; descuento: string;
    factura_id: string | null; acuerdo_id: string | null;
  }[]>`
    SELECT p.id, p.numero, c.nombre AS cliente, to_char(p.fecha, 'YYYY-MM-DD') AS fecha, to_char(p.valida_hasta, 'YYYY-MM-DD') AS valida_hasta, p.estado,
           COALESCE(sum(round(l.cantidad * (l.precio_lista - l.descuento), 2)), 0)::text AS final,
           COALESCE(sum(round(l.cantidad * l.descuento, 2)), 0)::text AS descuento, p.factura_id, p.acuerdo_id
      FROM propuestas p JOIN clientes c ON c.id = p.cliente_id LEFT JOIN lineas_propuesta l ON l.propuesta_id = p.id
     GROUP BY p.id, c.nombre ORDER BY p.numero DESC`);
  const claveDe = (f: (typeof filas)[number]) => ((f.estado === "borrador" || f.estado === "enviada") && f.valida_hasta < hoy ? "vencida" : f.estado);
  const textoDe = (f: (typeof filas)[number]) => (claveDe(f) === "vencida" ? "Vencida" : ESTADOS_PROPUESTA[f.estado]);
  const cuenta = (c: string) => filas.filter((f) => claveDe(f) === c).length;

  return (
    <Pagina
      migas={[{ texto: "Facturación" }, { texto: "Propuestas" }]}
      titulo="Propuestas"
      descripcion="Cotizaciones de servicios: el precio sale de la lista según la categoría del cliente y el descuento se ve aparte. Llevan requisitos, anticipo, forma de pago y fecha de entrega. Aceptada, se convierte en factura o en iguala."
      acciones={puede(permisos, "registrar") ? <Link className="ui-boton primario" href={`/e/${id}/propuestas/nueva`}><Icono nombre="mas" />Nueva propuesta</Link> : undefined}
    >
      <PestanasFacturacion id={id} actual="propuestas" pestanas={pestanas} />
      <Cifras>
        <Cifra etiqueta="Borradores" valor={cuenta("borrador")} tono={cuenta("borrador") ? "aviso" : "neutro"} />
        <Cifra etiqueta="Enviadas" valor={cuenta("enviada")} />
        <Cifra etiqueta="Aceptadas" valor={cuenta("aceptada")} tono="ok" />
        <Cifra etiqueta="Vencidas" valor={cuenta("vencida")} tono={cuenta("vencida") ? "peligro" : "neutro"} />
      </Cifras>

      {filas.length === 0 ? (
        <div className="ui-panel">
          <Vacio icono="documento" titulo="Todavía no hay propuestas" texto="Cotiza un servicio con la lista de precios y, si el cliente acepta, conviértela en factura o iguala."
            accion={puede(permisos, "registrar") ? <Link className="ui-boton chico primario" href={`/e/${id}/propuestas/nueva`}>Nueva propuesta</Link> : undefined} />
        </div>
      ) : (
        <Cajas filas={filas} abierto={false}
          grupo={textoDe}
          total={(parte) => `RD$ ${verMonto(parte.reduce((a, f) => a + Number(f.final), 0))}`}>
          {(parte) => (
        <div className="ui-tabla">
          <table>
            <thead><tr><th>N.º</th><th>Cliente</th><th>Fecha</th><th>Válida hasta</th><th>Estado</th><th className="num">Descuento</th><th className="num">Precio final (sin ITBIS)</th></tr></thead>
            <tbody>
              {parte.map((f) => (
                <tr key={f.id}>
                  <td><Link href={`/e/${id}/propuestas/${f.id}`}><strong>{f.numero}</strong></Link></td>
                  <td>{f.cliente}</td>
                  <td>{verFecha(f.fecha)}</td>
                  <td>{verFecha(f.valida_hasta)}</td>
                  <td>
                    <Chip tono={TONO[claveDe(f)] ?? "neutro"}>{textoDe(f)}</Chip>
                    {f.factura_id && <> <Chip tono="info">Facturada</Chip></>}{f.acuerdo_id && <> <Chip tono="info">Iguala</Chip></>}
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
      )}
    </Pagina>
  );
}
