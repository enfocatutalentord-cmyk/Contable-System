// Fase 2, entrega 11: accesos por módulo («Acceso» o «Solo ver»).
import assert from "node:assert/strict";
import { test } from "node:test";
import { accesosDe, leerModulos, moduloDeFirma, nivelDePestana } from "../lib/modulos.ts";
import { armarMenus } from "../lib/menu.ts";
import { leerNiveles } from "../lib/permisos.ts";

const sin = { aprobar: false, conAprobacion: false };
const F = "11111111-1111-1111-1111-111111111111";

test("el formulario solo acepta módulos y niveles conocidos", () => {
  const fd = new FormData();
  for (const [k, v] of [["modulo|tramites", "acceso"], ["modulo|impuestos", "ver"], ["modulo|contabilidad", "acceso"], ["modulo|laboral", "todo"]]) fd.append(k, v);
  assert.deepEqual(leerModulos(fd), { tramites: "acceso", impuestos: "ver" });
});

test("cada pestaña y cada pantalla de la firma pertenece a su módulo", () => {
  const m = { tramites: "acceso", impuestos: "ver" };
  assert.equal(nivelDePestana(m, "/solicitudes"), "acceso");
  assert.equal(nivelDePestana(m, "/dgii"), "ver");
  assert.equal(nivelDePestana(m, "/facturas"), null);
  assert.equal(nivelDePestana(m, ""), "acceso", "el resumen es de todos");
  assert.equal(nivelDePestana({ documentos: "ver", tramites: "acceso" }, "/expediente"), "acceso", "manda el mayor");
  assert.equal(moduloDeFirma(`/firma/${F}/nomina/hoja`), "laboral");
  assert.equal(moduloDeFirma(`/firma/${F}`), null);
  assert.equal(moduloDeFirma(`/firma/${F}/mi-agenda`), null);
});

test("lo que se guarda: solo lo marcado, sin contabilidad de Empire ni usuarios", () => {
  const a = accesosDe({ impuestos: "ver" }, { aprobar: true, conAprobacion: true });
  assert.deepEqual(leerNiveles(a.permisosClientes).permisos.sort(), ["aprobar", "exportar", "ver"]);
  assert.ok(a.pestanasClientes.includes("/dgii") && !a.pestanasClientes.includes("/facturas") && !a.pestanasClientes.includes("/salidas"));
  assert.equal(a.permisosEmpire, null);
  const b = accesosDe({ facturacion: "acceso" }, sin);
  assert.ok(leerNiveles(b.permisosEmpire).permisos.includes("contabilizar"));
  for (const r of ["/asientos", "/bancos", "/compras", "/salidas"]) assert.ok(!b.pestanasEmpire.includes(r), r);
  const c = accesosDe({ clientes: "acceso" }, { aprobar: false, conAprobacion: true });
  assert.ok(leerNiveles(c.permisosClientes).conAprobacion.includes("contabilizar"));
  for (const p of ["usuarios", "reabrir", "catalogo"]) assert.ok(!leerNiveles(c.permisosClientes).permisos.includes(p), p);
});

test("el menú muestra solo los módulos marcados; Administración sin roles ni usuarios", () => {
  const base = { firmaId: F, empresaId: null, crearClientes: false, auditoria: false, pestanas: null, propias: [], pestanasPropia: false };
  const menu = armarMenus({ ...base, admin: false, modulos: { tramites: "ver" } });
  assert.deepEqual(menu.map((s) => s.clave), ["firma", "tramites", "administracion", "laboratorio"]);
  assert.deepEqual(menu[0].grupos[0].enlaces.map((x) => x.nombre), ["Inicio de la firma"]);
  const admin = armarMenus({ ...base, admin: true }).find((s) => s.clave === "administracion").grupos[0].enlaces.map((x) => x.nombre);
  assert.deepEqual(admin, ["Personas y accesos", "Normas y tasas", "Respaldo y descarga", "Asistente de arranque", "Manual de uso", "Historial de cambios", "Mi cuenta"]);
});
