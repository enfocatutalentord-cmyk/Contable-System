// Fase 2, entrega 13b: cada persona elige sus cuadros del Inicio.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ELEGIBLES, ocultosDe } from "../lib/inicio-tarjetas.ts";

test("se guarda lo que se desmarca; con todo marcado no se esconde nada", () => {
  const todos = ELEGIBLES.map((c) => c.clave);
  assert.deepEqual(ocultosDe(todos), []);
  assert.deepEqual(ocultosDe(todos.filter((c) => c !== "impuestos")), ["impuestos"]);
  assert.deepEqual(ocultosDe([...todos, "inventado"]), []);
  assert.deepEqual(ocultosDe([]), todos);
});
