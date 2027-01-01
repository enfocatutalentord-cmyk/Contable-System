// La base está en UTC; la aplicación le pide la hora dominicana, para que lo hecho de noche no quede con la fecha del día siguiente.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { conEmpresa, conEmpresas, conUsuario, db } from "../lib/db.ts";
import { hoyISO } from "../lib/montos.ts";

const conBase = { skip: !process.env.DATABASE_URL && "sin DATABASE_URL" };
const NADIE = "00000000-0000-0000-0000-000000000000";
after(async () => { if (process.env.DATABASE_URL) await db().end(); });

// Las 8:30 p. m. del 31 de diciembre en RD ya son 1 de enero en UTC.
const consulta = (sql) => sql`SELECT current_date::text AS hoy, ('2027-01-01T00:30:00Z'::timestamptz)::date::text AS de_noche`;

test("todas las conexiones de la aplicación fechan en hora dominicana", conBase, async () => {
  const filas = [
    await consulta(db()),
    await conEmpresa(NADIE, consulta),
    await conUsuario(NADIE, consulta),
    await conEmpresas(consulta),
  ];
  for (const [f] of filas) assert.deepEqual([f.hoy, f.de_noche], [hoyISO(), "2026-12-31"]);
});
