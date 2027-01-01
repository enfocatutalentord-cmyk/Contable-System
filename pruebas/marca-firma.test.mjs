// Fase 2, entrega 13a: logo y colores de cada firma.
import assert from "node:assert/strict";
import { test } from "node:test";
import { contraste, estiloDeMarca, revisarColores } from "../lib/marca-firma.ts";

test("los colores tienen que poder leerse", () => {
  assert.doesNotThrow(() => revisarColores("#003d19", "#b88a40")); // los de Empire
  assert.doesNotThrow(() => revisarColores("#0b2a5b", "#f0b429"));
  assert.throws(() => revisarColores("#ffe066", "#f0b429"), /muy claro/);
  assert.throws(() => revisarColores("#0b2a5b", "#1a1a1a"), /muy oscuro/);
  assert.throws(() => revisarColores("#2f6f4f", "#6fae8f"), /se parece/);
  assert.throws(() => revisarColores("rojo", "#f0b429"), /no son válidos/);
  assert.ok(contraste("#000000", "#ffffff") > 20);
});

test("sin colores guardados no se cambia nada, y solo entran valores de color", () => {
  assert.equal(estiloDeMarca({ logo: null, color: null, acento: null }), null);
  assert.equal(estiloDeMarca({ logo: null, color: "#0b2a5b}</style>", acento: "#f0b429" }), null);
  assert.match(estiloDeMarca({ logo: null, color: "#0b2a5b", acento: "#f0b429" }), /--verde:#0b2a5b;--dorado:#f0b429/);
});
