import { pendientesAl } from "./cxc.ts";
import type { Tx } from "./db";
import type { Celda, Tabla } from "./exportar.ts";
import { deCentavos, verFecha } from "./montos.ts";

// El estado de cuenta que acompaña el cobro de una iguala (rediseño por menú, entrega B): las facturas que el cliente tiene pendientes
// a la fecha, con lo ya pagado descontado. Corre en conEmpresa (la empresa que factura).
export async function tablaEstadoCuenta(tx: Tx, clienteId: string, corte: string, base: { empresa: string; generado: string }): Promise<Tabla | null> {
  const [c] = await tx<{ nombre: string; rnc: string | null }[]>`SELECT nombre, rnc FROM clientes WHERE id = ${clienteId}`;
  if (!c) return null;
  const pendientes = await pendientesAl(tx, corte, clienteId);
  const monedas = [...new Set(pendientes.map((f) => f.moneda))].sort();
  const filas: Celda[][] = [];
  const negritas: number[] = [];
  for (const f of pendientes) {
    filas.push([f.ncf, verFecha(f.fecha), verFecha(f.vence), f.dias > 0 ? `Vencida hace ${f.dias} día${f.dias === 1 ? "" : "s"}` : "Por vencer",
      f.moneda === "USD" ? "US$" : "RD$", f.total, deCentavos(f.saldo)]);
  }
  for (const m of monedas) {
    negritas.push(filas.length);
    filas.push([`Total pendiente ${m === "USD" ? "US$" : "RD$"}`, "", "", "", "", "", deCentavos(pendientes.filter((f) => f.moneda === m).reduce((s, f) => s + f.saldo, 0n))]);
  }
  if (!pendientes.length) filas.push(["No tiene facturas pendientes", "", "", "", "", "", "0.00"]);
  return {
    ...base, titulo: "Estado de cuenta", negritas, filas,
    detalle: `Cliente ${c.nombre}${c.rnc ? ` (RNC ${c.rnc})` : ""} · al ${verFecha(corte)} · lo pagado hasta esa fecha ya está descontado`,
    columnas: [
      { titulo: "Comprobante", ancho: 16 }, { titulo: "Fecha" }, { titulo: "Vence" }, { titulo: "Situación", ancho: 18 }, { titulo: "Moneda" },
      { titulo: "Total", num: true }, { titulo: "Pendiente", num: true },
    ],
  };
}
