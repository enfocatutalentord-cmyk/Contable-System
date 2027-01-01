// Rediseño por menú (entrega C) y reconstrucción (entrega 1): dieciséis menús independientes, sin el selector «Viendo». Se prueba la estructura (sin base).
import assert from "node:assert/strict";
import { test } from "node:test";
import { accesosDirectos, armarMenus, enlaceActivo, seccionActual } from "../lib/menu.ts";
import { veAlertas } from "../lib/alertas-resumen.ts";
import { PESTANAS_CLIENTE, PESTANAS_CONTABLES, PESTANAS_PRIVADAS, PESTANAS_SOLO_PROPIA, pestanasEn } from "../lib/pestanas.ts";

const empire = { id: "emp", nombre: "Empire Tax & Legal", empire: true };
const admin = { firmaId: "f", empresaId: null, admin: true, crearClientes: true, auditoria: true, pestanas: null, propias: [empire], pestanasPropia: null };
const enlacesDe = (menus, clave) => (menus.find((s) => s.clave === clave)?.grupos ?? []).flatMap((g) => g.enlaces);
const nombresDe = (menus, clave) => enlacesDe(menus, clave).map((x) => x.nombre);
const enlace = (menus, clave, nombre) => enlacesDe(menus, clave).find((x) => x.nombre === nombre);
const todos = (menus) => menus.flatMap((s) => s.grupos.flatMap((g) => g.enlaces));
const delCliente = pestanasEn(null, false, false); // lo que ve una administradora en un cliente

test("quince menús: Trámites y solicitudes entre los tres primeros (ajustes del 11-dic-2026)", () => {
  assert.deepEqual(armarMenus(admin).map((s) => s.titulo), ["Firma", "Clientes", "Trámites y solicitudes", "Facturación", "Facturas y documentos", "Impuestos", "Reportes y análisis",
    "Documentos", "Laboral", "Auditoría", "Inventario", "Vendario", "Contabilidad", "Administración", "Laboratorio de Imperios"]);
});

test("cada menú despliega lo suyo: el chat no está en ninguno, la ficha va en Clientes y la rentabilidad en Firma", () => {
  const m = armarMenus(admin);
  // Las alertas ya no están en el menú: van en los dos íconos de la barra de arriba.
  assert.deepEqual(nombresDe(m, "firma"), ["Inicio de la firma", "Por aprobar", "Tareas del mes", "Reportes del mes",
    "Bitácora de la firma", "Mensajes predeterminados", "Rentabilidad por cliente"]);
  assert.deepEqual(nombresDe(m, "clientes"), ["Lista de clientes", "Nuevo cliente", "Reportes de clientes", "Configuración de clientes"]);
  assert.deepEqual(nombresDe(m, "facturacion"), ["Nueva factura", "Facturas emitidas", "Propuestas", "Abonos y pagos", "Reportes de facturación", "Configuración de facturación", "Tareas de cobro", "Mensajes de cobro", "Cargo por la aplicación"]);
  assert.deepEqual(nombresDe(m, "impuestos"), ["Impuestos del mes", "Calculado contra presentado", "Calendario fiscal", "Reportes DGII", "Facturas fuera del 606", "Consultas DGII", "Notificaciones y pago de impuestos", "Comprobantes NCF",
    "Perfil fiscal", "Firmantes de e-CF", "Tasas", "Retenciones"]);
  assert.deepEqual(nombresDe(m, "tramites"), ["Trámites abiertos", "Solicitudes", "Calendario de trabajo", "Documentos de los trámites", "Formularios", "Configuración de trámites", "Tipos de solicitud"]);
  assert.deepEqual(nombresDe(m, "documentos"), ["Ver documentos del cliente", "Documentos y plantillas", "Documentos de empresa", "Cartas", "Documentos de Empire", "Formatos guardados", "Firma digital"]);
  assert.equal(todos(m).some((x) => x.nombre === "Alertas"), false);
  assert.ok(nombresDe(m, "contabilidad").includes("Reportes"));
  assert.deepEqual(nombresDe(m, "reportes"), ["Estados financieros", "Dictamen y estados", "Estados financieros a mano", "Análisis financiero"]);
  assert.equal(todos(m).some((x) => x.href.endsWith("/chat")), false);
  assert.equal(nombresDe(m, "administracion").includes("Ficha del cliente"), false);
  assert.ok(nombresDe(m, "administracion").includes("Mi cuenta"));
  assert.equal(nombresDe(m, "administracion").includes("Empresas Empire"), false);
  for (const n of ["Probar cálculo", "Centro de reportes"]) assert.equal(todos(m).some((x) => x.nombre === n), false);
});

test("sin ser administradora no salen Rentabilidad, la configuración de clientes ni lo de administrar la firma", () => {
  const m = armarMenus({ ...admin, admin: false, crearClientes: false, pestanasPropia: false });
  assert.equal(todos(m).some((x) => x.nombre === "Reportes del negocio"), false);
  assert.equal(nombresDe(m, "firma").some((n) => n === "Rentabilidad por cliente"), false);
  assert.deepEqual(nombresDe(m, "clientes"), ["Lista de clientes", "Reportes de clientes"]);
  assert.equal(armarMenus({ ...admin, admin: false, pestanasPropia: false }).some((s) => s.clave === "facturacion"), false, "sin acceso a Empire no hay Facturación");
  assert.deepEqual(nombresDe(m, "administracion"), ["Manual de uso", "Actividad", "Usuarios y permisos", "Historial de cambios", "Mi cuenta"]);
  assert.deepEqual(todos(m).filter((x) => x.href.startsWith("/e/emp")), [], "sin acceso a Empire no hay enlaces a ella");
});

test("sin un cliente abierto, lo de un cliente pide elegirlo; con uno abierto, va directo a él", () => {
  const sin = armarMenus(admin);
  assert.equal(enlace(sin, "impuestos", "Reportes DGII").href, "/firma/f/elegir?a=%2Fdgii");
  assert.equal(enlace(sin, "clientes", "Lista de clientes").href, "/firma/f/clientes");
  const con = armarMenus({ ...admin, empresaId: "c1", pestanas: delCliente });
  assert.equal(enlace(con, "impuestos", "Reportes DGII").href, "/e/c1/dgii");
  assert.equal(enlace(con, "administracion", "Historial de cambios").href, "/e/c1/historial");
  assert.equal(enlace(armarMenus({ ...admin, empresaId: "c1", pestanas: delCliente, auditoria: false }), "administracion", "Historial de cambios"), undefined);
});

test("dentro de Empire, lo de un cliente pide elegirlo y Contabilidad lleva a sus pantallas", () => {
  const m = armarMenus({ ...admin, empresaId: "emp" });
  assert.equal(enlace(m, "impuestos", "Reportes DGII").href, "/firma/f/elegir?a=%2Fdgii");
  assert.equal(enlace(m, "contabilidad", "Reportes DGII").href, "/e/emp/dgii");
  assert.deepEqual(m.find((s) => s.clave === "contabilidad").grupos.find((g) => g.titulo === "Presupuesto").enlaces.map((x) => x.nombre),
    ["Resumen del mes", "Presupuesto", "Por pagar", "Movimientos", "Ahorro y metas", "Configuración del presupuesto"]);
  assert.equal(enlace(m, "contabilidad", "Por pagar").href, "/firma/f/empire/presupuesto?ver=por-pagar");
  assert.deepEqual([...enlaceActivo(m, "/firma/f/empire/presupuesto?ver=resumen")], ["/firma/f/empire/presupuesto?ver=resumen"]);
  assert.deepEqual([...enlaceActivo(m, "/firma/f/empire/presupuesto/configuracion")], ["/firma/f/empire/presupuesto/configuracion"]);
  assert.equal(enlace(m, "facturacion", "Nueva factura").href, "/e/emp/facturas/nueva");
  assert.equal(enlace(m, "facturacion", "Configuración de facturación").href, "/e/emp/facturas/configuracion");
});

test("Facturar y Facturas emitidas no se marcan a la vez", () => {
  const m = armarMenus(admin);
  const activos = (ruta) => [...enlaceActivo(m, ruta)].sort();
  assert.deepEqual(activos("/e/emp/facturas/nueva"), ["/e/emp/facturas/nueva"]);
  assert.deepEqual(activos("/e/emp/facturas"), ["/e/emp/facturas"]);
  assert.deepEqual(activos("/e/emp/facturas/abc"), ["/e/emp/facturas"]);
});

test("quien lleva la marca «sin negocio» conserva la facturación de Empire pero no ve Contabilidad, Laboratorio ni Rentabilidad", () => {
  const m = armarMenus({ ...admin, sinNegocio: true, pestanasPropia: ["/facturas", "/servicios", "/igualas", "/cobros", "/cxc"] });
  assert.deepEqual(m.filter((s) => ["contabilidad", "laboratorio"].includes(s.clave)), []);
  assert.equal(nombresDe(m, "firma").includes("Rentabilidad por cliente"), false);
  assert.equal(nombresDe(m, "reportes").includes("Reportes del negocio"), false);
  assert.ok(nombresDe(m, "facturacion").includes("Nueva factura") && nombresDe(m, "facturacion").includes("Configuración de facturación"));
  assert.equal(todos(m).some((x) => x.href.includes("/empire/presupuesto")), false);
});

test("Contabilidad tiene todas las herramientas de Empire, aunque se esté en otra pantalla", () => {
  const rutas = new Set(enlacesDe(armarMenus(admin), "contabilidad").filter((x) => x.base === "/e/emp").map((x) => x.ruta));
  const todas = PESTANAS_CLIENTE.filter((s) => s.grupo !== "Cliente elegido").flatMap((s) => s.enlaces.map(([r]) => r)).filter((r) => !["/cxc/estado", "/cxp/estado", "/socia"].includes(r));
  assert.ok(!rutas.has("/socia"), "la cuenta de la socia ya no está en el menú: lo personal va aparte");
  // Facturar está en el menú Facturación y comprar y pagar dentro del Presupuesto (rediseño, entrega 12).
  const enOtroLugar = ["/facturas", "/igualas", "/recurrentes", "/propuestas", "/cobros", "/anticipos", "/cxc", "/clientes", "/servicios", "/compras", "/pagos", "/cxp", "/salidas", "/usuarios", "/proveedores"]; // proveedores: en la configuración del presupuesto
  assert.deepEqual(todas.filter((r) => !rutas.has(r) && !enOtroLugar.includes(r)), ["/fiscal/retenciones"], "apagadas, las retenciones no salen");
  assert.deepEqual(enOtroLugar.filter((r) => rutas.has(r)), []);
  const con = armarMenus({ ...admin, propias: [{ ...empire, retenciones: true }] });
  assert.ok(enlacesDe(con, "contabilidad").some((x) => x.ruta === "/fiscal/retenciones"));
  assert.deepEqual(con.find((s) => s.clave === "contabilidad").grupos.filter((g) => g.plegable).map((g) => g.titulo),
    ["Presupuesto", "Bancos", "Asientos y libros", "Estados financieros", "Impuestos", "Laboral", "Configuración"]); // «Reportes» es una opción suelta, no un grupo
  assert.deepEqual(con.find((s) => s.clave === "contabilidad").grupos[0].enlaces.map((x) => x.nombre), ["Cargar gasto", "Resumen"]);
  assert.equal(enlacesDe(con, "contabilidad").some((x) => /Empire/.test(x.nombre)), false, "no se repite «Empire»");
});

test("ninguna pantalla de un cliente se queda sin su lugar en los menús", () => {
  const m = armarMenus({ ...admin, empresaId: "c1", pestanas: delCliente });
  const rutas = new Set(todos(m).filter((x) => x.base === "/e/c1").map((x) => x.ruta));
  // «Documentos recibidos» se atiende desde «Facturas y documentos»; en Clientes queda «Documentos del cliente» (los legales).
  const delMenu = delCliente.filter((r) => !["", "/empresa", "/expediente", "/bitacora", "/cxc/estado", "/cxp/estado", "/facturas-subidas", "/recepcion"].includes(r));
  assert.deepEqual(delMenu.filter((r) => !rutas.has(r)), []);
  assert.deepEqual([...rutas].filter((r) => PESTANAS_CONTABLES.includes(r) || PESTANAS_SOLO_PROPIA.includes(r)), [], "a un cliente no se le ofrece contabilidad");
  // Un cliente marcado con contabilidad (si lo hubiera) la ve en «Otros», sin perderla.
  const marcado = armarMenus({ ...admin, empresaId: "c2", pestanas: pestanasEn(null, false, true) });
  assert.ok(marcado.find((s) => s.clave === "clientes").grupos.some((g) => g.titulo === "Otros" && g.enlaces.some((x) => x.href === "/e/c2/asientos")));
});

test("una persona con pocas pantallas solo ve esas en el cliente y en Empire", () => {
  const m = armarMenus({ ...admin, admin: false, empresaId: "c1", pestanas: ["", "/expediente"], pestanasPropia: ["", "/cobros"] });
  assert.deepEqual(todos(m).filter((x) => x.base === "/e/c1").map((x) => x.ruta), []);
  assert.deepEqual([...new Set(todos(m).filter((x) => x.base === "/e/emp").map((x) => x.ruta))].sort(), ["/cobros"]);
  assert.deepEqual(nombresDe(m, "contabilidad"), [], "quien no administra no ve la contabilidad ni el presupuesto");
  assert.equal(enlace(m, "facturacion", "Pagos de clientes"), undefined, "registrar pagos pide también Cuentas por cobrar");
  for (const r of PESTANAS_PRIVADAS) assert.equal(todos(m).some((x) => x.ruta === r), false);
});

test("Empire no se elige: Contabilidad no ofrece agregar ni quitar empresas, y sin RNC de la firma lo explica", () => {
  assert.equal(todos(armarMenus(admin)).some((x) => /Agregar/.test(x.nombre)), false);
  const a = armarMenus({ ...admin, propias: [], pestanasPropia: false });
  assert.deepEqual(nombresDe(a, "contabilidad"), ["Reportes"]);
  assert.match(a.find((s) => s.clave === "contabilidad").nota, /RNC de la firma/);
  const b = armarMenus({ ...admin, admin: false, propias: [], pestanasPropia: false });
  assert.match(b.find((s) => s.clave === "contabilidad").nota, /quienes tienen acceso/);
});

test("se marca la pantalla abierta y su menú", () => {
  const con = armarMenus({ ...admin, empresaId: "c1", pestanas: delCliente });
  const activos = (menus, ruta) => [...enlaceActivo(menus, ruta)].sort();
  assert.deepEqual(activos(con, "/e/c1/dgii/it1"), ["/e/c1/dgii"]);
  assert.deepEqual(activos(con, "/e/c1/fiscal/impuestos"), ["/e/c1/fiscal/impuestos"], "no marca también Perfil fiscal");
  assert.equal(seccionActual(con, enlaceActivo(con, "/e/c1/dgii"), false), "impuestos");
  assert.equal(seccionActual(con, enlaceActivo(con, "/e/c1"), false), "clientes");
  const sin = armarMenus(admin);
  assert.deepEqual(activos(sin, "/firma/f"), ["/firma/f"]);
  assert.deepEqual(activos(sin, "/firma/f/vendario/salud"), ["/firma/f/vendario/salud"]);
  assert.deepEqual(activos(sin, "/firma/f/tramites/abc/123"), ["/firma/f/tramites"]);
  assert.equal(seccionActual(sin, enlaceActivo(sin, "/firma/f/cartas"), false), "laboral");
  const dentro = armarMenus({ ...admin, empresaId: "emp" });
  assert.deepEqual(activos(dentro, "/e/emp/cxc/pagar"), ["/e/emp/cobros"], "registrar un pago se marca como Abonos y pagos");
  assert.equal(seccionActual(dentro, enlaceActivo(dentro, "/e/emp/cxc/pagar"), true), "facturacion", "cobrar está en Facturación (entrega 12)");
  assert.equal(seccionActual(dentro, enlaceActivo(dentro, "/e/emp/igualas"), true), "facturacion");
  assert.equal(seccionActual(dentro, enlaceActivo(dentro, "/e/emp/documentos/x"), true), "contabilidad");
});

test("la agenda y la bandeja de envíos están a la vista, fuera de los menús", () => {
  assert.deepEqual(accesosDirectos("f").map((x) => x.href), ["/firma/f/mi-agenda", "/firma/f/envios"]);
  assert.equal(todos(armarMenus(admin)).some((x) => x.href === "/firma/f/envios" || x.href === "/firma/f/auxiliar"), false);
});

test("las alertas son solo de la administradora que ve el negocio", () => {
  assert.equal(veAlertas({ administrador: true, sin_negocio: false }), true);
  assert.equal(veAlertas({ administrador: true, sin_negocio: true }), false);
  assert.equal(veAlertas({ administrador: false, sin_negocio: false }), false);
});
