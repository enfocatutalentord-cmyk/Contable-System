import { agregarCartasDeEjemplo, CARTAS } from "./cartas-trabajo.ts";
import { db } from "./db.ts";
import { agregarFormatosDeEmpresa, formatosDe, type Grupo } from "./formatos-empresa.ts";

// Correcciones del 12-dic, punto 5: los formatos que entregó Patricia aparecen solos, sin pulsar «Cargar». Uno que se haya quitado no vuelve
// (se mira también el nombre de las plantillas quitadas).
const GRUPOS: Grupo[] = ["documentos", "cartas", "empire"];

export async function asegurarFormatos(firmaId: string, usuarioId: string): Promise<void> {
  const nombres = [...CARTAS.map((c) => c.nombre), ...GRUPOS.flatMap((g) => formatosDe(g).map((f) => f.nombre))].map((n) => n.toLowerCase());
  const faltan = async (tx: ReturnType<typeof db>) => {
    const ya = new Set((await tx<{ n: string }[]>`SELECT lower(nombre) AS n FROM plantillas_documento WHERE firma_id = ${firmaId}`).map((r) => r.n));
    return nombres.filter((n) => !ya.has(n)).length;
  };
  if (!(await faltan(db()))) return;
  try {
    // Un candado por firma: dos pantallas abiertas a la vez no cargan dos veces.
    await db().begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(hashtext(${"formatos:" + firmaId}))`;
      if (!(await faltan(tx as unknown as ReturnType<typeof db>))) return;
      const quitadas = new Set((await tx<{ n: string }[]>`SELECT lower(nombre) AS n FROM plantillas_documento WHERE firma_id = ${firmaId} AND NOT activa`).map((r) => r.n));
      await agregarCartasDeEjemplo(firmaId, usuarioId, quitadas);
      for (const g of GRUPOS) await agregarFormatosDeEmpresa(firmaId, usuarioId, g, quitadas);
    });
  } catch (e) {
    console.error(e); // la pantalla se abre igual; queda el botón «Cargar los formatos»
  }
}
