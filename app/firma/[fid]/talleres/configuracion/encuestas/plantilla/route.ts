import ExcelJS from "exceljs";
import { accesoFirma } from "@/lib/acceso";

// La plantilla de la carga masiva de encuestas.
export async function GET(_: Request, { params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  await accesoFirma(fid, true, true);
  const libro = new ExcelJS.Workbook();
  const hoja = (nombre: string, titulos: string[], anchos: number[]) => {
    const h = libro.addWorksheet(nombre);
    h.addRow(titulos).font = { bold: true };
    anchos.forEach((a, i) => { h.getColumn(i + 1).width = a; });
  };
  hoja("Preguntas", ["Pregunta", "Opción A", "Opción B", "Opción C", "Opción D", "Opción E"], [50, 25, 25, 25, 25, 25]);
  hoja("Resultados", ["Letra", "Nombre del resultado", "Qué significa", "Acciones de seguimiento (separadas por ;)"], [8, 30, 60, 60]);
  return new Response(new Uint8Array(await libro.xlsx.writeBuffer()), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="Plantilla de encuesta.xlsx"',
    },
  });
}
