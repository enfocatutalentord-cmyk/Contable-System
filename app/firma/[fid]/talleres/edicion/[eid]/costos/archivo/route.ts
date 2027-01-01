import { NextResponse } from "next/server";
import { conEmpresa } from "@/lib/db";
import { aXlsx, type Tabla } from "@/lib/exportar";
import { hoyISO, verFecha, deCentavos } from "@/lib/montos";
import { costosDe, edicionesDe } from "@/lib/talleres";
import { calcular, COMO } from "@/lib/talleres-calculo";
import { empireDe } from "../../../../comun";

export async function GET(_: Request, { params }: { params: Promise<{ fid: string; eid: string }> }) {
  const { fid, eid } = await params;
  const empresaId = await empireDe(fid, eid);
  if (!empresaId) return new NextResponse("No encontrado", { status: 404 });
  const d = await conEmpresa(empresaId, async (tx) => ({ e: (await edicionesDe(tx, { id: eid }))[0], lineas: await costosDe(tx, eid) }));
  const e = d.e;
  if (!e) return new NextResponse("No encontrado", { status: 404 });
  const r = calcular({ lineas: d.lineas, sesiones: e.fechas.length, cupo: e.cupo, cobro: e.cobro, precio: e.precio, margen: e.margen });
  const m = (v: bigint | null) => (v === null ? null : deCentavos(v));
  const tabla: Tabla = {
    titulo: "Costos del curso", empresa: "Laboratorio de Imperios",
    detalle: `${e.taller} · ${e.nombre} · cupo ${e.cupo} · ${e.fechas.length} sesiones (${e.fechas.map(verFecha).join(", ")})`,
    generado: `Generado el ${verFecha(hoyISO())}`,
    columnas: [{ titulo: "Costo", ancho: 40 }, { titulo: "Cómo se cobra", ancho: 18 }, { titulo: "Monto o %", num: true }, { titulo: "Total", num: true }],
    filas: [
      ...d.lineas.map((l, i) => [l.concepto, COMO[l.como], l.monto, deCentavos(r.porLinea[i])]),
      ["Total costos del curso", "", null, m(r.costo)],
      ["Costo por estudiante a cupo lleno", "", null, m(r.porEstudiante)],
      ["Margen de ganancia deseado (%)", "", e.margen, null],
      ["Precio de venta sugerido", "", null, m(r.sugerido)],
      [e.cobro === "grupo" ? "Precio a utilizar (por grupo)" : "Precio a utilizar (por persona)", "", null, e.precio],
      ["Ingreso proyectado a cupo lleno", "", null, m(r.ingreso)],
      ["Utilidad proyectada", "", null, m(r.utilidad)],
      [r.equilibrio === null ? "Punto de equilibrio: sin calcular" : `Punto de equilibrio: ${r.equilibrio} estudiantes`, "", null, null],
    ],
    negritas: [d.lineas.length],
  };
  return new NextResponse(new Uint8Array(await aXlsx(tabla)), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="Costos_del_curso_${e.fechas[0] ?? hoyISO()}.xlsx"`,
    },
  });
}
