import { readFile } from "node:fs/promises";
import path from "node:path";
import { notFound } from "next/navigation";
import { accesoFirma, soloCliente } from "@/lib/acceso";
import { armarPdf } from "@/lib/exportar";
import { MANUAL } from "@/lib/manual";

// El manual en PDF para imprimir: una pantalla por página.
export async function GET(_: Request, { params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const { usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const contenido: unknown[] = [
    { text: "Manual de uso", style: "portada" },
    { text: "Sistema contable · Empire Tax & Legal", style: "sub" },
    { text: "Para la secretaria, pantalla por pantalla. Las imágenes son de ejemplo, con datos inventados.", margin: [0, 8, 0, 16] },
    ...MANUAL.map((c) => ({ text: [{ text: `${c.titulo}: `, bold: true }, c.pantallas.map((p) => p.titulo).join(" · ")], margin: [0, 0, 0, 6] })),
  ];
  for (const c of MANUAL) {
    for (const p of c.pantallas) {
      const imagen = await readFile(path.join(process.cwd(), "public", "manual", `${p.imagen}.jpg`));
      contenido.push(
        { text: c.titulo.toUpperCase(), style: "capitulo", pageBreak: "before" },
        { text: p.titulo, style: "titulo" },
        { text: `${p.para} Dónde está: ${p.donde}.`, style: "sub" },
        { ol: p.pasos, margin: [0, 8, 0, 12] },
        { image: `data:image/jpeg;base64,${imagen.toString("base64")}`, width: 515 },
      );
    }
  }
  const pdf = await armarPdf({
    pageSize: "LETTER",
    pageMargins: [48, 48, 48, 48],
    content: contenido,
    footer: (n: number, total: number) => ({ text: `${n} de ${total}`, alignment: "right", margin: [0, 0, 48, 0], fontSize: 8, color: "#666666" }),
    defaultStyle: { font: "Helvetica", fontSize: 10.5, lineHeight: 1.25 },
    styles: {
      portada: { fontSize: 24, bold: true, color: "#003D19", margin: [0, 0, 0, 4] },
      capitulo: { fontSize: 9, bold: true, color: "#B88A40" },
      titulo: { fontSize: 16, bold: true, color: "#003D19", margin: [0, 2, 0, 4] },
      sub: { fontSize: 10, color: "#555555" },
    },
  });
  return new Response(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="Manual de uso.pdf"', "Cache-Control": "private, no-store" },
  });
}
