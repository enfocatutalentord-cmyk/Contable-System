import Link from "next/link";
import { Descargar } from "@/app/descargar";
import { Cajas, Chip, Cifra, Cifras, Pagina, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoEmpresa } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { consultaFiltros, leerFiltrosPagos, listarCobros } from "@/lib/listas";
import { verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { usaRetenciones } from "@/lib/uso-retenciones";

export const metadata = { title: "Abonos y pagos · Empire Tax & Legal" };

// Abonos y pagos de los clientes: recibos de ingreso. Un cobro puede saldar varias facturas del mismo cliente.
export default async function Cobros({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ mes?: string; q?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { permisos, empire } = await accesoEmpresa(id);
  const filtros = leerFiltrosPagos(sp);
  const { mes, q } = filtros;
  const { filas, retiene } = await conEmpresa(id, async (tx) => ({ filas: await listarCobros(tx, filtros), retiene: await usaRetenciones(tx, id, !!empire) }));
  const vigentes = filas.filter((f) => !f.anulado && f.moneda === "DOP");
  const anulados = filas.filter((f) => f.anulado).length;
  const total = (campo: "recibido" | "retenciones") => vigentes.reduce((s, f) => s + Number(f[campo]), 0);
  const conRetenciones = retiene || filas.some((f) => Number(f.retenciones) > 0); // lo ya guardado se sigue viendo

  return (
    <Pagina
      migas={[{ texto: "Facturación" }, { texto: "Abonos y pagos" }]}
      titulo="Abonos y pagos"
      descripcion="Recibos de ingreso. Un cobro puede saldar varias facturas del mismo cliente."
      acciones={
        <>
          {puede(permisos, "exportar") && <Descargar href={`/e/${id}/exportar/cobros?${consultaFiltros(filtros)}`} />}
          {puede(permisos, "contabilizar") && <Link className="ui-boton primario" href={`/e/${id}/cobros/nuevo`}><Icono nombre="mas" />Registrar cobro</Link>}
        </>
      }
    >
      <Cifras>
        <Cifra etiqueta="Recibido" valor={`RD$ ${verMonto(total("recibido"))}`} nota={`${vigentes.length} ${vigentes.length === 1 ? "cobro" : "cobros"} en pesos`} tono="ok" />
        {conRetenciones && <Cifra etiqueta="Retenciones" valor={`RD$ ${verMonto(total("retenciones"))}`} nota="Descontadas por los clientes" />}
        <Cifra etiqueta="Anulados" valor={anulados} tono={anulados ? "aviso" : "neutro"} />
      </Cifras>

      <form className="ui-filtros" aria-label="Filtros">
        <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>Mes<input type="month" name="mes" defaultValue={mes} /></label>
        <input type="search" name="q" defaultValue={q} placeholder="Buscar por cliente, referencia o n.º" aria-label="Buscar por cliente, referencia o número" />
        <button className="ui-boton"><Icono nombre="buscar" />Ver</button>
        {(q || !mes) && <Link href={`/e/${id}/cobros`}>Quitar filtros</Link>}
      </form>

      {filas.length === 0 ? (
        <div className="ui-panel"><Vacio icono="factura" titulo={q ? "Ningún cobro cumple la búsqueda" : "No hay cobros en este mes"} texto="Los recibos de ingreso que registres aparecen aquí." /></div>
      ) : (
        <Cajas filas={filas} abierto={!!q}
          grupo={(f) => f.anulado ? "Anulados" : f.forma_pago.charAt(0).toUpperCase() + f.forma_pago.slice(1)}
          total={(parte) => `RD$ ${verMonto(parte.filter((f) => f.moneda === "DOP").reduce((a, f) => a + Number(f.recibido), 0))}`}>
          {(parte) => (
        <div className="ui-tabla">
          <table>
            <thead><tr><th>Recibo</th><th>Fecha</th><th>Cliente</th><th>Facturas</th><th>Forma</th><th className="num">Recibido</th>{conRetenciones && <th className="num">Retenciones</th>}</tr></thead>
            <tbody>
              {parte.map((f) => (
                <tr key={f.numero} className={f.anulado ? "anulado" : undefined}>
                  <td><Link href={`/e/${id}/cobros/${f.numero}`}><strong>{f.numero}</strong></Link>{f.anulado && <> <Chip>Anulado</Chip></>}</td>
                  <td>{verFecha(f.fecha)}</td>
                  <td>{f.cliente}</td>
                  <td>{f.facturas}</td>
                  <td style={{ textTransform: "capitalize" }}>{f.forma_pago}</td>
                  <td className="num">{f.moneda === "USD" && "US$ "}{verMonto(f.recibido)}</td>
                  {conRetenciones && <td className="num">{verMonto(f.retenciones, true)}</td>}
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
