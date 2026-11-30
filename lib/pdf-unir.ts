import { PDFDocument } from "pdf-lib";

// Junta varios PDF en uno, en el orden dado (el cobro de la iguala: la factura y el estado de cuenta).
export async function unirPdfs(partes: Uint8Array[]): Promise<Uint8Array> {
  const salida = await PDFDocument.create();
  for (const parte of partes) {
    const doc = await PDFDocument.load(parte);
    for (const pagina of await salida.copyPages(doc, doc.getPageIndices())) salida.addPage(pagina);
  }
  return salida.save();
}
