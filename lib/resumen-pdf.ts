import { aPdf } from "./exportar.ts";
import { verFecha } from "./montos.ts";

// El resumen que se le puede mandar al cliente: estado, fecha de entrega y pasos. Sin comentarios ni documentos de trabajo.
export const resumenPdf = (d: { titulo: string; empresa: string; estado: string; entrega: string | null; entregada?: string | null; contacto: string | null; generado: string; pasos: { texto: string; estado: string }[] }) =>
  aPdf({
    titulo: d.titulo, empresa: d.empresa,
    detalle: [`Estado: ${d.estado}`, d.entrega && `Fecha estimada de entrega: ${verFecha(d.entrega)}`, d.entregada && `Entregada el: ${verFecha(d.entregada)}`, d.contacto && `Contacto: ${d.contacto}`].filter(Boolean).join(" · "),
    generado: d.generado,
    columnas: [{ titulo: "Paso" }, { titulo: "Estado" }],
    filas: d.pasos.length ? d.pasos.map((p) => [p.texto, p.estado]) : [["Trabajo solicitado", d.estado]],
  });
