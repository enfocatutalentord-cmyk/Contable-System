import Link from "next/link";
import { accesoEmpresa } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { Descargar } from "@/app/descargar";
import { Cajas, Chip, Cifra, Cifras, Pagina, Vacio, type Tono } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { consultaFiltros, estadoCompra, ESTADOS_COMPRA as ESTADOS, leerFiltrosDocumentos, listarCompras } from "@/lib/listas";
import { verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";

export const metadata = { title: "Compras y gastos · Empire Tax & Legal" };

const TONO: Record<string, Tono> = { Borrador: "aviso", Pagada: "ok", Vencida: "peligro", "Por pagar": "info" };

export default async function Compras({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ mes?: string; estado?: string; q?: string; descartada?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { permisos } = await accesoEmpresa(id);
  const filtros = leerFiltrosDocumentos(sp, ESTADOS);
  const { mes, estado, q, hoy } = filtros;
  const filas = await conEmpresa(id, (tx) => listarCompras(tx, filtros));
  const vigentes = filas.filter((f) => f.estado === "registrada" && !f.anulada && f.origen === null && f.moneda === "DOP");
  const porCorregir = filas.filter((f) => f.revision === "corregir" && !f.anulada).length;

  return (
    <Pagina
      migas={[{ texto: "Contabilidad" }, { texto: "Compras y gastos" }]}
      titulo="Compras y gastos"
      descripcion="Facturas de proveedores, gastos y sus notas de crédito. El borrador no tiene asiento; al registrarse se contabiliza."
      acciones={
        <>
          {puede(permisos, "exportar") && <Descargar href={`/e/${id}/exportar/compras?${consultaFiltros(filtros)}`} />}
          {puede(permisos, "registrar") && <Link className="ui-boton primario" href={`/e/${id}/compras/nueva`}><Icono nombre="mas" />Nueva compra</Link>}
        </>
      }
    >
      {sp.descartada && <p className="ui-nota ok" style={{ marginBottom: 12 }}>Borrador descartado. Queda constancia en el historial de cambios.</p>}
      <Cifras>
        <Cifra etiqueta="Registradas en pesos" valor={`RD$ ${verMonto(vigentes.reduce((s, f) => s + Number(f.total), 0))}`} nota={`${vigentes.length} ${vigentes.length === 1 ? "compra" : "compras"}`} />
        <Cifra etiqueta="Saldo por pagar" valor={`RD$ ${verMonto(vigentes.reduce((s, f) => s + Number(f.saldo ?? 0), 0))}`} nota="De las compras de esta lista" />
        <Cifra etiqueta="Por corregir" valor={porCorregir} tono={porCorregir ? "peligro" : "neutro"} />
      </Cifras>

      <form className="ui-filtros" aria-label="Filtros">
        <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>Mes<input type="month" name="mes" defaultValue={mes} /></label>
        <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>Estado
          <select name="estado" defaultValue={estado}>
            {Object.entries(ESTADOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <input type="search" name="q" defaultValue={q} placeholder="NCF, proveedor o RNC" aria-label="Buscar por NCF, proveedor o RNC" />
        <button className="ui-boton"><Icono nombre="buscar" />Ver</button>
        <Link className="ui-boton" href={`/e/${id}/compras?mes=&estado=pendientes`}>Todas las por pagar</Link>
      </form>

      {filas.length === 0 ? (
        <div className="ui-panel"><Vacio icono="factura" titulo="No hay compras con esos filtros" texto="Cambia el mes o el estado para ver otras." /></div>
      ) : (
        <Cajas filas={filas} abierto={!!(q || (estado && estado !== "todas"))}
          grupo={(f) => f.estado === "borrador" ? "Borradores" : f.anulada ? "Anuladas" : f.origen !== null ? "Notas de crédito" : Number(f.saldo ?? 0) > 0 ? "Por pagar" : "Pagadas"}
          total={(parte) => `RD$ ${verMonto(parte.filter((f) => f.moneda === "DOP").reduce((a, f) => a + Number(f.total), 0))}`}>
          {(parte) => (
        <div className="ui-tabla">
          <table>
            <thead><tr><th>NCF</th><th>Fecha</th><th>Proveedor</th><th>Vence</th><th className="num">Total</th><th className="num">Saldo</th><th>Estado</th><th>Revisión</th></tr></thead>
            <tbody>
              {parte.map((f) => {
                const esNota = f.origen !== null;
                const borrador = f.estado === "borrador";
                const texto = estadoCompra(f, hoy);
                return (
                  <tr key={f.id} className={f.anulada ? "anulado" : borrador ? "borrador" : undefined}>
                    <td><Link href={`/e/${id}/compras/${f.id}`}><strong>{f.ncf ?? `Borrador ${f.tipo_comprobante}`}</strong></Link></td>
                    <td>{verFecha(f.fecha)}</td>
                    <td>{f.proveedor}</td>
                    <td>{esNota ? "" : verFecha(f.vence)}</td>
                    <td className="num">{f.moneda === "USD" && "US$ "}{verMonto(esNota ? -Number(f.total) : f.total)}</td>
                    <td className="num">{esNota || f.anulada || borrador ? "" : verMonto(f.saldo)}</td>
                    <td><Chip tono={TONO[texto] ?? "neutro"}>{texto}</Chip></td>
                    <td>
                      {borrador || f.anulada ? "" : f.revision === "revisada" ? <Chip tono="ok">Revisada</Chip>
                        : f.revision === "corregir" ? <Chip tono="peligro">Por corregir</Chip> : <Chip>Sin revisar</Chip>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
          )}
        </Cajas>
      )}
    </Pagina>
  );
}
