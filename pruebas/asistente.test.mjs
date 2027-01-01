// Fase 2, entrega 13c: la guía de arranque.
import assert from "node:assert/strict";
import { test } from "node:test";
import { armarPasos } from "../lib/asistente.ts";

const vacia = { rnc: false, marca: false, clientes: 0, sinTipo: 0, servicios: 0, sinPrecio: 0, fijos: 0, fijosSinIguala: 0, tiposSolicitud: 0, tiposTramite: 1, equipo: 1 };

test("en una firma nueva no hay nada hecho y sin Empire los enlaces van a los datos de la firma", () => {
  const p = armarPasos(vacia, "F", null);
  assert.equal(p.filter((x) => x.hecho).length, 0);
  for (const c of ["servicios", "igualas"]) assert.equal(p.find((x) => x.clave === c).enlace, "/firma/F/clientes/configuracion#datos-firma");
});

test("cada paso se marca solo cuando de verdad está hecho", () => {
  const lista = { rnc: true, marca: true, clientes: 3, sinTipo: 0, servicios: 5, sinPrecio: 0, fijos: 2, fijosSinIguala: 0, tiposSolicitud: 4, tiposTramite: 1, equipo: 2 };
  assert.ok(armarPasos(lista, "F", "E").every((x) => x.hecho));
  const falta = armarPasos({ ...lista, sinTipo: 1, sinPrecio: 2, fijosSinIguala: 1 }, "F", "E");
  assert.deepEqual(falta.filter((x) => !x.hecho).map((x) => x.clave), ["tipo", "servicios", "igualas"]);
});
