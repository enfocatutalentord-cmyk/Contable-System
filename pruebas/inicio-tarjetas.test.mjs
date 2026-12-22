import { test } from "node:test";
import assert from "node:assert/strict";
import { diasDeAtraso, estadoItem, fechaDeAviso, masUrgentes, resumenDe, saludoDe, sinRepetir } from "../lib/inicio-tarjetas.ts";

const item = (id, fecha, extra = {}) => ({ id, categoria: "impuestos", texto: id, cliente: "Cliente", fecha, enEspera: false, responsableId: null, responsable: null, enlace: "/x", fuente: "aviso", ref: id, ...extra });

test("cada cuadro separa lo vencido de lo de hoy y dice cuánto lleva lo más atrasado", () => {
  const lista = [item("a", "2026-12-02"), item("b", "2026-12-11"), item("c", "2026-12-12"), item("d", "2026-12-20"), item("e", null), item("f", "2026-12-01", { enEspera: true })];
  assert.deepEqual(resumenDe(lista, "2026-12-12"), { vencidos: 2, hoy: 1, espera: 1, masAtrasado: 10 });
  assert.deepEqual(lista.map((x) => estadoItem(x, "2026-12-12")), ["vencido", "vencido", "hoy", "proximo", "proximo", "espera"]);
  assert.equal(diasDeAtraso("2026-12-02", "2026-12-12"), 10);
  assert.deepEqual(masUrgentes(lista, "2026-12-12", 1).map((x) => x.id), ["a"]);
});

test("la fecha de un aviso: con plazo manda el plazo; sin plazo solo cuenta si es urgente", () => {
  const f = (tipo, orden, nivel = "aviso") => fechaDeAviso({ tipo, orden, nivel }, "2026-12-12");
  assert.equal(f("declaracion", "2026-12-20", "urgente"), "2026-12-20");
  assert.equal(f("cobro", "2026-12-10"), "2026-12-10");
  assert.equal(f("formalizacion", "2026-12-12"), null);
  assert.equal(f("comprobantes", "2026-12-30", "urgente"), "2026-12-12");
});

test("un trámite sale una sola vez, con su fecha más temprana", () => {
  const t = (id, fecha) => item(id, fecha, { categoria: "tramites", enlace: "/t/1" });
  assert.deepEqual(sinRepetir([t("x", "2026-12-20"), t("y", "2026-12-10"), item("z", null)]).map((x) => x.id), ["y", "z"]);
});

test("el saludo usa la hora de República Dominicana", () => {
  assert.deepEqual(saludoDe(new Date("2026-12-12T18:00:00Z"), "Ana María Pérez"), { fecha: "Sábado, 12 de diciembre", saludo: "Buenas tardes, Ana" });
  assert.equal(saludoDe(new Date("2026-12-12T13:00:00Z"), "Ana").saludo, "Buenos días, Ana");
});
