import test from "node:test";
import assert from "node:assert/strict";
import { armarAcecf, leerAprobaciones } from "../lib/ecf-aprobaciones.ts";
import fs from "node:fs";
const ruta = process.env.ACECF_XLSX;
test("armarAcecf sigue el orden del XSD", () => {
  const x = armarAcecf({ encf: "E310000000001", emisor: "131880681", fecha: "01-04-2020", monto: "7080.00", comprador: "133097346", estado: 1, motivo: null, hora: "22-12-2026 12:20:27" }, new Date("2026-12-22T16:31:53Z"));
  assert.match(x, /<RNCEmisor>131880681<\/RNCEmisor><eNCF>E310000000001<\/eNCF><FechaEmision>01-04-2020<\/FechaEmision><MontoTotal>7080.00<\/MontoTotal><RNCComprador>133097346<\/RNCComprador><Estado>1<\/Estado><FechaHoraAprobacionComercial>22-12-2026 12:20:27</);
});
test("lee el Excel real si existe", { skip: !ruta }, async () => {
  const f = await leerAprobaciones(fs.readFileSync(ruta));
  assert.equal(f.length, 11);
  assert.equal(f[0].monto, "7080.00");
  assert.equal(f[0].hora, "22-12-2026 12:20:27");
  fs.writeFileSync(process.env.ACECF_SALIDA, f.map((r, i) => armarAcecf(r, new Date())).join("\n###\n"));
});
