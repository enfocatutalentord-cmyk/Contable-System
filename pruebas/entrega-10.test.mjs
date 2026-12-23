import assert from "node:assert/strict";
import { test } from "node:test";
import { leerFiltrosPagos } from "../lib/listas.ts";
import { armarMenus, enlaceActivo } from "../lib/menu.ts";
import { REPORTES_FACTURACION } from "../lib/reportes-facturacion.ts";

const menu = armarMenus({ firmaId: "f", empresaId: null, admin: true, crearClientes: true, sinNegocio: false, auditoria: true,
  propias: [{ id: "emp", nombre: "Empire", empire: true }], pestanas: null, pestanasPropia: null });
const activos = (ruta) => [...enlaceActivo(menu, ruta)];

test("lo que se abre desde Configuración o Reportes de facturación marca esa entrada", () => {
  for (const r of ["/e/emp/igualas", "/e/emp/recurrentes", "/e/emp/servicios", "/e/emp/comprobantes"]) assert.ok(activos(r).includes("/e/emp/facturas/configuracion") || activos(r).includes(r), r);
  assert.ok(activos("/e/emp/facturas/reportes").includes("/e/emp/facturas/reportes"));
});

test("los filtros de pagos leen el rango y la forma, y no aceptan fechas mal escritas", () => {
  const f = leerFiltrosPagos({ desde: "2026-12-01", hasta: "ayer", forma: "cheque", q: " ana " });
  assert.deepEqual([f.desde, f.hasta, f.forma, f.q], ["2026-12-01", undefined, "cheque", "ana"]);
});

test("cada reporte de facturación tiene su clave y su grupo", () => {
  assert.equal(new Set(REPORTES_FACTURACION.map((r) => r.clave)).size, REPORTES_FACTURACION.length);
  assert.ok(REPORTES_FACTURACION.every((r) => r.grupo === "Ventas" || r.grupo === "Cobros"));
});
