import assert from "node:assert/strict";
import { test } from "node:test";
import { TIPOS_CLIENTE } from "../lib/ficha.ts";
import { enEstado, grupoDe, nombresParecidos } from "../lib/lista-clientes.ts";

test("los clientes se separan por tipo y nunca se mezclan", () => {
  assert.deepEqual(Object.keys(TIPOS_CLIENTE), ["iguala", "por_trabajo"]);
  assert.equal(grupoDe({ estado_cliente: "activo", tipo_cliente: "iguala" }), "fijos");
  assert.equal(grupoDe({ estado_cliente: "activo", tipo_cliente: "por_trabajo" }), "facturacion");
  assert.equal(grupoDe({ estado_cliente: "prospecto", tipo_cliente: "iguala" }), "prospectos");
  assert.equal(grupoDe({ estado_cliente: "activo", tipo_cliente: null }), "sin_tipo");
});

test("el filtro de estado: activos, inactivos y en cero", () => {
  const c = (activa, estado_cliente) => ({ activa, estado_cliente });
  assert.equal(enEstado(c(true, "activo"), "activos"), true);
  assert.equal(enEstado(c(true, "en_cero"), "activos"), false);
  assert.equal(enEstado(c(true, "en_cero"), "cero"), true);
  assert.equal(enEstado(c(false, "activo"), "inactivos"), true);
  assert.equal(enEstado(c(true, "retirado"), "inactivos"), true);
  assert.equal(enEstado(c(false, "en_cero"), "cero"), false);
  assert.equal(enEstado(c(false, "activo"), "todos"), true);
});

test("avisa de un nombre casi igual, sin confundir nombres distintos", () => {
  assert.equal(nombresParecidos("ALL IN ONE FERRETERIA Y SERVICIOS SRL", "All in One Ferretería y Servicios, S.R.L."), true);
  assert.equal(nombresParecidos("Distribuidora del Cibao SRL", "Distribuidora del Cibaos"), true);
  assert.equal(nombresParecidos("Colmado Ana", "Colmado Eva"), false);
  assert.equal(nombresParecidos("Salón Rosa", "Ferretería Central"), false);
  assert.equal(nombresParecidos("", ""), false);
});
