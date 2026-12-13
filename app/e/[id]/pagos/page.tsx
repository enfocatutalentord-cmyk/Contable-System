import Link from "next/link";
import { accesoEmpresa } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { Descargar } from "@/app/descargar";
import { Cajas, Chip, Cifra, Cifras, Pagina, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { consultaFiltros, leerFiltrosPagos, listarPagos } from "@/lib/listas";
import { verFecha, verMonto } from "@/lib/montos";
import { FORMAS_PAGO } from "@/lib/compras";
import { puede } from "@/lib/permisos";

export const metadata = { title: "Pagos a proveedores · Empire Tax & Legal" };

export default async function Pagos({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ mes?: string; q?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { permisos } = await accesoEmpresa(id);
  const filtros = leerFiltrosPagos(sp);
  const { mes, q } = filtros;
  const filas = await conEmpresa(id, (tx) => listarPagos(tx, filtros));
  const vigentes = filas.filter((f) => !f.anulado && f.moneda === "DOP");
  const anulados = filas.filter((f) => f.anulado).length;
  const total = (campo: "pagado" | "retenciones") => vigentes.reduce((s, f) => s + Number(f[campo]), 0);

  return (
    <Pagina
      migas={[{ texto: "Contabilidad" }, { texto: "Pagos a proveedores" }]}
      titulo="Pagos a proveedores"
      descripcion="Un pago puede saldar varias compras del mismo proveedor, con las retenciones que le hagas."
      acciones={
        <>
          {puede(permisos, "exportar") && <Descargar href={`/e/${id}/exportar/pagos?${consultaFiltros(filtros)}`} />}
          {puede(permisos, "contabilizar") && <Link className="ui-boton primario" href={`/e/${id}/pagos/nuevo`}><Icono nombre="mas" />Registrar pago</Link>}
        </>
      }
    >
      <Cifras>
        <Cifra etiqueta="Pagado" valor={`RD$ ${verMonto(total("pagado"))}`} nota={`${vigentes.length} ${vigentes.length === 1 ? "pago" : "pagos"} en pesos`} />
        <Cifra etiqueta="Retenido" valor={`RD$ ${verMonto(total("retenciones"))}`} nota="Por pagar a la DGII" />
        <Cifra etiqueta="Anulados" valor={anulados} tono={anulados ? "aviso" : "neutro"} />
      </Cifras>

      <form className="ui-filtros" aria-label="Filtros">
        <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>Mes<input type="month" name="mes" defaultValue={mes} /></label>
        <input type="search" name="q" defaultValue={q} placeholder="Proveedor, referencia o n.º" aria-label="Buscar por proveedor, referencia o número" />
        <button className="ui-boton"><Icono nombre="buscar" />Ver</button>
        {(q || !mes) && <Link href={`/e/${id}/pagos`}>Quitar filtros</Link>}
      </form>

      {filas.length === 0 ? (
        <div className="ui-panel"><Vacio icono="factura" titulo={q ? "Ningún pago cumple la búsqueda" : "No hay pagos en este mes"} texto="Los pagos a proveedores que registres aparecen aquí." /></div>
      ) : (
        <Cajas filas={filas} abierto={!!q}
          grupo={(f) => f.anulado ? "Anulados" : FORMAS_PAGO[f.forma_pago]}
          total={(parte) => `RD$ ${verMonto(parte.filter((f) => f.moneda === "DOP").reduce((a, f) => a + Number(f.pagado), 0))}`}>
          {(parte) => (
        <div className="ui-tabla">
          <table>
            <thead><tr><th>Pago</th><th>Fecha</th><th>Proveedor</th><th>Compras</th><th>Forma</th><th className="num">Pagado</th><th className="num">Retenido</th></tr></thead>
            <tbody>
              {parte.map((f) => (
                <tr key={f.numero} className={f.anulado ? "anulado" : undefined}>
                  <td><Link href={`/e/${id}/pagos/${f.numero}`}><strong>{f.numero}</strong></Link>{f.anulado && <> <Chip>Anulado</Chip></>}</td>
                  <td>{verFecha(f.fecha)}</td>
                  <td>{f.proveedor}</td>
                  <td>{f.compras}</td>
                  <td>{FORMAS_PAGO[f.forma_pago]}</td>
                  <td className="num">{f.moneda === "USD" && "US$ "}{verMonto(f.pagado)}</td>
                  <td className="num">{verMonto(f.retenciones, true)}</td>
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
