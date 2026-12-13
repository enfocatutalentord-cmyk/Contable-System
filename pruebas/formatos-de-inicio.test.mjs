// Correcciones del 12-dic: los formatos entregados aparecen solos y uno quitado no vuelve.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { db } from "../lib/db.ts";
import { crearFirma } from "../lib/empresas.ts";
import { asegurarFormatos } from "../lib/formatos-de-inicio.ts";
import { plantillasDeFirma, quitarPlantilla } from "../lib/plantillas-documento.ts";

const conBase = { skip: !process.env.DATABASE_URL };
after(async () => { if (process.env.DATABASE_URL) await db().end(); });

test("la firma recibe sus formatos una sola vez", conBase, async () => {
  const marca = Date.now();
  const [{ id: u }] = await db()`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`fi-${marca}@x.do`}, 'F', 'x') RETURNING id`;
  const firma = await db().begin((tx) => crearFirma(tx, { nombre: `Firma formatos ${marca}`, rnc: null, usuarioId: u }));
  try {
    await Promise.all([asegurarFormatos(firma, u), asegurarFormatos(firma, u)]);
    const todas = await plantillasDeFirma(firma);
    assert.ok(todas.length >= 20);
    assert.equal(new Set(todas.map((p) => p.nombre)).size, todas.length, "sin repetidos");
    await quitarPlantilla(firma, todas[0].id);
    await asegurarFormatos(firma, u);
    assert.equal((await plantillasDeFirma(firma)).length, todas.length - 1, "lo quitado no vuelve");
  } finally {
    await db()`DELETE FROM firmas WHERE id = ${firma}`;
    await db()`DELETE FROM usuarios WHERE id = ${u}`;
  }
});
