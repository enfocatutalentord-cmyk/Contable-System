// Modelos visuales de la representación impresa del e-CF. Todos respetan lo que pide la DGII:
// emisor y fecha de emisión a la izquierda, tipo, e-NCF y vencimiento (solo donde corresponde) a la derecha,
// y el QR con el código de seguridad y la fecha y hora de firma digital debajo de él.
import { limpiar } from "./pdf-analisis.ts";

export type Datos = {
  tipo: string; nombreTipo: string; encf: string; rncEmisor: string; razonEmisor: string; direccionEmisor: string;
  rncComprador: string | null; razonComprador: string | null; fechaEmision: string; vencimiento: string | null;
  fechaFirma: string; codigo: string; total: string; gravado: string | null; exento: string | null; itbis: string | null;
  referencia: { ncf: string; fecha: string; razon: string | null } | null;
  items: { n: string; nombre: string; cantidad: string; precio: string; monto: string }[];
};
export type Recursos = { qr: string; logo: string | null; logoInverso: string | null };
export type Estilo = "diagonal" | "ejecutivo" | "editorial" | "lateral";

const VERDE = "#003D19", VERDE2 = "#0b5a2b", DORADO = "#B88A40", MARFIL = "#F6F3EC", GRIS = "#6b6b62", TINTA = "#1d1d1b", CLARO = "#d9e4dc";
const m = (s: string | null) => (s === null ? "" : Number(s).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

function partes(d: Datos) {
  const totales: [string, string][] = [
    ...(d.gravado ? [["Monto gravado", m(d.gravado)] as [string, string]] : []),
    ...(d.exento ? [["Monto exento", m(d.exento)] as [string, string]] : []),
    ...(d.itbis ? [["ITBIS", m(d.itbis)] as [string, string]] : []),
  ];
  return { totales };
}

// ───────────────────────── Modelo 1 · Ejecutivo: banda verde completa arriba ─────────────────────────
function ejecutivo(d: Datos, r: Recursos, conVenc: boolean) {
  const { totales } = partes(d);
  const dato = (a: string, b: string | null) => (b ? { text: [{ text: `${a}  `, color: CLARO, fontSize: 8 }, { text: limpiar(b), color: "#ffffff", bold: true }], margin: [0, 1.5, 0, 1.5] } : null);
  const cab = (x: string, al = "left") => ({ text: x.toUpperCase(), bold: true, color: VERDE, alignment: al, fontSize: 7.5, characterSpacing: 0.8, fillColor: MARFIL, margin: [0, 3, 0, 3] });
  return {
    pageSize: "LETTER", pageMargins: [44, 34, 44, 60], defaultStyle: { font: "Helvetica", fontSize: 9, color: TINTA },
    background: () => [{ canvas: [{ type: "rect", x: 0, y: 0, w: 612, h: 160, color: VERDE }, { type: "rect", x: 0, y: 160, w: 612, h: 4, color: DORADO }, { type: "rect", x: 0, y: 770, w: 612, h: 22, color: VERDE }] }],
    footer: () => ({ text: "Representación impresa de comprobante fiscal electrónico", alignment: "center", fontSize: 7.5, color: "#ffffff", margin: [0, 25, 0, 0] }),
    content: [
      { columns: [
        { width: 92, stack: [r.logoInverso ? { image: r.logoInverso, fit: [84, 88] } : { text: "" }] },
        { width: "*", margin: [6, 6, 0, 0], stack: [
          { text: limpiar(d.razonEmisor), bold: true, fontSize: 15, color: "#ffffff", margin: [0, 0, 0, 5] },
          dato("RNC", d.rncEmisor), dato("Dirección", d.direccionEmisor), dato("Fecha de emisión", d.fechaEmision),
        ] },
        { width: 215, margin: [0, 4, 0, 0], stack: [
          { text: limpiar(d.nombreTipo).toUpperCase(), bold: true, fontSize: 7.5, color: DORADO, alignment: "right", characterSpacing: 0.4 },
          { text: "e-NCF", color: CLARO, fontSize: 8, alignment: "right", margin: [0, 12, 0, 0] },
          { text: d.encf, bold: true, fontSize: 16, color: "#ffffff", alignment: "right", margin: [0, 3, 0, 0] },
          ...(conVenc ? [{ text: [{ text: "Vence  ", color: CLARO, fontSize: 8 }, { text: d.vencimiento!, color: "#ffffff", bold: true }], alignment: "right", margin: [0, 5, 0, 0] }] : []),
        ] },
      ] },
      { margin: [0, 62, 0, 0], columns: [
        { width: 3, canvas: [{ type: "rect", x: 0, y: 0, w: 3, h: 44, color: DORADO }] },
        { width: "*", margin: [10, 0, 0, 0], stack: [
          { text: "FACTURADO A", color: DORADO, bold: true, fontSize: 7.5, characterSpacing: 1 },
          { text: limpiar(d.razonComprador ?? "Consumidor final"), bold: true, fontSize: 12.5, color: VERDE, margin: [0, 2, 0, 2] },
          ...(d.rncComprador ? [{ text: `RNC / identificación  ${d.rncComprador}`, color: GRIS }] : []),
          ...(d.referencia ? [{ text: `Modifica: ${d.referencia.ncf} (${d.referencia.fecha})${d.referencia.razon ? " · " + limpiar(d.referencia.razon) : ""}`, color: GRIS, margin: [0, 2, 0, 0] }] : []),
        ] },
      ] },
      { margin: [0, 22, 0, 0], table: { headerRows: 1, widths: [22, "*", 46, 74, 84], body: [
        [cab("#"), cab("Descripción"), cab("Cant.", "right"), cab("Precio", "right"), cab("Monto", "right")],
        ...d.items.map((i) => [{ text: i.n, color: GRIS }, { text: limpiar(i.nombre), bold: true }, { text: i.cantidad, alignment: "right" }, { text: m(i.precio), alignment: "right" }, { text: m(i.monto), alignment: "right", bold: true }]),
      ] }, layout: { hLineWidth: (i: number) => (i < 2 ? 0 : 0.4), vLineWidth: () => 0, hLineColor: () => "#dcd6c8", paddingTop: () => 6, paddingBottom: () => 6 } },
      { margin: [0, 16, 0, 0], columns: [
        { width: 196, unbreakable: true, stack: [
          { table: { widths: ["auto"], body: [[{ image: r.qr, width: 112, margin: [6, 6, 6, 6] }]] }, layout: { hLineWidth: () => 0.8, vLineWidth: () => 0.8, hLineColor: () => DORADO, vLineColor: () => DORADO } },
          { text: `Código de seguridad: ${d.codigo}`, bold: true, fontSize: 8.5, margin: [0, 4, 0, 1] },
          { text: `Fecha y hora de firma digital: ${d.fechaFirma}`, fontSize: 8, color: GRIS },
        ] },
        { width: "*", text: "" },
        { width: 214, stack: [
          ...(totales.length ? [{ table: { widths: ["*", 90], body: totales.map(([a, b]) => [{ text: a, color: GRIS }, { text: b, alignment: "right" }]) }, layout: "noBorders" }] : []),
          { canvas: [{ type: "line", x1: 0, y1: 6, x2: 214, y2: 6, lineWidth: 1.2, lineColor: DORADO }] },
          { columns: [{ width: 50, text: "TOTAL", bold: true, color: VERDE, fontSize: 10, margin: [0, 8, 0, 0] }, { width: "*", text: `RD$ ${m(d.total)}`, bold: true, color: VERDE, fontSize: 17, alignment: "right" }] },
        ] },
      ] },
    ],
  };
}

// ───────────────────────── Modelo 2 · Editorial: blanco, tipografía fina y mucho aire ─────────────────────────
function editorial(d: Datos, r: Recursos, conVenc: boolean) {
  const { totales } = partes(d);
  const et = (x: string) => ({ text: x.toUpperCase(), color: DORADO, bold: true, fontSize: 7, characterSpacing: 1.2, margin: [0, 0, 0, 3] });
  const cab = (x: string, al = "left") => ({ text: x.toUpperCase(), color: GRIS, fontSize: 7, characterSpacing: 1, alignment: al, margin: [0, 0, 0, 3] });
  return {
    pageSize: "LETTER", pageMargins: [52, 46, 52, 64], defaultStyle: { font: "Helvetica", fontSize: 9, color: TINTA },
    background: () => [{ canvas: [{ type: "rect", x: 0, y: 0, w: 612, h: 9, color: VERDE }, { type: "rect", x: 0, y: 9, w: 612, h: 2, color: DORADO }, { type: "rect", x: 0, y: 772, w: 612, h: 20, color: VERDE }] }],
    footer: () => ({ text: "Representación impresa de comprobante fiscal electrónico", alignment: "center", fontSize: 7.5, color: "#ffffff", margin: [0, 24, 0, 0] }),
    content: [
      { columns: [
        { width: 64, stack: [r.logo ? { image: r.logo, fit: [58, 60] } : { text: "" }] },
        { width: "*", margin: [6, 14, 0, 0], text: limpiar(d.razonEmisor), bold: true, fontSize: 13, color: VERDE },
        { width: 210, stack: [
          { text: limpiar(d.nombreTipo).toUpperCase(), alignment: "right", color: GRIS, fontSize: 7.5, characterSpacing: 1 },
          { text: d.encf, alignment: "right", bold: true, fontSize: 21, color: VERDE, margin: [0, 3, 0, 0] },
          ...(conVenc ? [{ text: `Válido hasta ${d.vencimiento}`, alignment: "right", color: GRIS, margin: [0, 2, 0, 0] }] : []),
        ] },
      ] },
      { canvas: [{ type: "line", x1: 0, y1: 0, x2: 508, y2: 0, lineWidth: 0.6, lineColor: "#cfc8b8" }], margin: [0, 16, 0, 16] },
      { columns: [
        { width: "*", stack: [et("Emisor"), { text: limpiar(d.razonEmisor), bold: true }, { text: `RNC ${d.rncEmisor}`, color: GRIS }, { text: limpiar(d.direccionEmisor), color: GRIS }, { text: [{ text: "Fecha de emisión  ", color: GRIS }, { text: d.fechaEmision, bold: true }], margin: [0, 5, 0, 0] }] },
        { width: "*", stack: [et("Facturado a"), { text: limpiar(d.razonComprador ?? "Consumidor final"), bold: true }, ...(d.rncComprador ? [{ text: `RNC / ID ${d.rncComprador}`, color: GRIS }] : []),
          ...(d.referencia ? [{ text: `Modifica ${d.referencia.ncf} (${d.referencia.fecha})`, color: GRIS, margin: [0, 4, 0, 0] }, ...(d.referencia.razon ? [{ text: limpiar(d.referencia.razon), color: GRIS }] : [])] : [])] },
      ] },
      { margin: [0, 30, 0, 0], table: { headerRows: 1, widths: [22, "*", 46, 74, 84], body: [
        [cab("#"), cab("Descripción"), cab("Cant.", "right"), cab("Precio", "right"), cab("Importe", "right")],
        ...d.items.map((i) => [{ text: i.n, color: GRIS }, { text: limpiar(i.nombre) }, { text: i.cantidad, alignment: "right" }, { text: m(i.precio), alignment: "right" }, { text: m(i.monto), alignment: "right" }]),
      ] }, layout: { hLineWidth: (i: number, n: { table: { body: unknown[] } }) => (i === 1 ? 1 : i === n.table.body.length ? 0.6 : 0.3), vLineWidth: () => 0, hLineColor: (i: number) => (i === 1 ? VERDE : "#d6d0c2"), paddingTop: () => 7, paddingBottom: () => 7, paddingLeft: () => 0, paddingRight: () => 0 } },
      { margin: [0, 14, 0, 0], columns: [
        { width: "*", text: "" },
        { width: 230, stack: [
          ...(totales.length ? [{ table: { widths: ["*", 90], body: totales.map(([a, b]) => [{ text: a, color: GRIS }, { text: b, alignment: "right" }]) }, layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 0, paddingRight: () => 0 } }] : []),
          { text: "TOTAL A PAGAR", color: DORADO, bold: true, fontSize: 7, characterSpacing: 1.2, margin: [0, 12, 0, 0], alignment: "right" },
          { text: `RD$ ${m(d.total)}`, bold: true, fontSize: 26, color: VERDE, alignment: "right" },
        ] },
      ] },
      { margin: [0, 26, 0, 0], unbreakable: true, columns: [
        { width: 128, table: { widths: ["*"], body: [[{ image: r.qr, width: 112, alignment: "center", margin: [0, 5, 0, 5] }]] }, layout: { hLineWidth: () => 0.6, vLineWidth: () => 0.6, hLineColor: () => "#cfc8b8", vLineColor: () => "#cfc8b8" } },
        { width: "*", margin: [14, 0, 0, 0], stack: [
          { text: "Código de seguridad", color: GRIS, fontSize: 7.5, margin: [0, 0, 0, 1] },
          { text: d.codigo, bold: true, fontSize: 14, color: VERDE, characterSpacing: 1 },
          { text: "Fecha y hora de firma digital", color: GRIS, fontSize: 7.5, margin: [0, 6, 0, 1] },
          { text: d.fechaFirma, bold: true },
        ] },
      ] },
    ],
  };
}

// ───────────────────────── Modelo 3 · Lateral: barra verde a la izquierda con emisor y QR ─────────────────────────
function lateral(d: Datos, r: Recursos, conVenc: boolean) {
  const { totales } = partes(d);
  const L = 190;
  const b = (a: string, v: string | null) => (v ? { text: [{ text: `${a}\n`, color: DORADO, fontSize: 7, bold: true, characterSpacing: 0.8 }, { text: limpiar(v), color: "#ffffff", fontSize: 9 }], margin: [0, 0, 0, 8] } : null);
  const cab = (x: string, al = "left") => ({ text: x, bold: true, color: "#ffffff", fillColor: VERDE, alignment: al, fontSize: 8, margin: [0, 3, 0, 3] });
  return {
    pageSize: "LETTER", pageMargins: [0, 0, 0, 0], defaultStyle: { font: "Helvetica", fontSize: 9, color: TINTA },
    background: () => [{ canvas: [{ type: "rect", x: 0, y: 0, w: L, h: 792, color: VERDE }, { type: "rect", x: L, y: 0, w: 4, h: 792, color: DORADO }] }],
    content: [{ columns: [
      { width: L, margin: [24, 34, 20, 0], stack: [
        r.logoInverso ? { image: r.logoInverso, fit: [96, 100], margin: [0, 0, 0, 14] } : { text: "" },
        { text: limpiar(d.razonEmisor), bold: true, fontSize: 12.5, color: "#ffffff", margin: [0, 0, 0, 12] },
        b("RNC", d.rncEmisor), b("DIRECCIÓN", d.direccionEmisor), b("FECHA DE EMISIÓN", d.fechaEmision),
        { margin: [0, 120, 0, 0], unbreakable: true, stack: [
          { table: { widths: ["auto"], body: [[{ image: r.qr, width: 118, margin: [4, 4, 4, 4] }]] }, layout: { hLineWidth: () => 0, vLineWidth: () => 0, fillColor: () => "#ffffff" } },
          { text: "CÓDIGO DE SEGURIDAD", color: DORADO, bold: true, fontSize: 7, characterSpacing: 0.8, margin: [0, 8, 0, 1] },
          { text: d.codigo, color: "#ffffff", bold: true, fontSize: 13 },
          { text: "FECHA Y HORA DE FIRMA DIGITAL", color: DORADO, bold: true, fontSize: 7, characterSpacing: 0.8, margin: [0, 7, 0, 1] },
          { text: d.fechaFirma, color: "#ffffff", fontSize: 8.5 },
        ] },
      ] },
      { width: "*", margin: [34, 40, 40, 0], stack: [
        { text: limpiar(d.nombreTipo), bold: true, fontSize: 17, color: VERDE },
        { canvas: [{ type: "rect", x: 0, y: 4, w: 46, h: 3, color: DORADO }], margin: [0, 0, 0, 8] },
        { columns: [
          { stack: [{ text: "e-NCF", color: GRIS, fontSize: 8 }, { text: d.encf, bold: true, fontSize: 15, color: TINTA }] },
          ...(conVenc ? [{ stack: [{ text: "Fecha de vencimiento", color: GRIS, fontSize: 8 }, { text: d.vencimiento!, bold: true, fontSize: 11, margin: [0, 3, 0, 0] }], alignment: "right" }] : []),
        ], margin: [0, 0, 0, 18] },
        { table: { widths: ["*"], body: [[{ stack: [
          { text: "FACTURADO A", color: DORADO, bold: true, fontSize: 7, characterSpacing: 1, margin: [0, 0, 0, 3] },
          { text: limpiar(d.razonComprador ?? "Consumidor final"), bold: true, fontSize: 11.5, color: VERDE },
          ...(d.rncComprador ? [{ text: `RNC / identificación  ${d.rncComprador}`, color: GRIS, margin: [0, 2, 0, 0] }] : []),
          ...(d.referencia ? [{ text: `Modifica ${d.referencia.ncf} (${d.referencia.fecha})${d.referencia.razon ? " · " + limpiar(d.referencia.razon) : ""}`, color: GRIS, margin: [0, 3, 0, 0] }] : []),
        ], margin: [12, 10, 12, 10] }]] }, layout: { hLineWidth: () => 0, vLineWidth: () => 0, fillColor: () => MARFIL } },
        { margin: [0, 20, 0, 0], table: { headerRows: 1, widths: [18, "*", 34, 56, 64], body: [
          [cab("#"), cab("Descripción"), cab("Cant.", "right"), cab("Precio", "right"), cab("Monto", "right")],
          ...d.items.map((i, n) => { const f = n % 2 ? MARFIL : undefined; return [{ text: i.n, color: GRIS, fillColor: f }, { text: limpiar(i.nombre), bold: true, fillColor: f }, { text: i.cantidad, alignment: "right", fillColor: f }, { text: m(i.precio), alignment: "right", fillColor: f }, { text: m(i.monto), alignment: "right", fillColor: f }]; }),
        ] }, layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingTop: () => 6, paddingBottom: () => 6 } },
        { margin: [0, 18, 0, 0], stack: [
          ...(totales.length ? [{ table: { widths: ["*", 90], body: totales.map(([a, v]) => [{ text: a, color: GRIS }, { text: v, alignment: "right" }]) }, layout: "noBorders" }] : []),
          { table: { widths: ["*", "auto"], body: [[{ text: "TOTAL", bold: true, color: "#ffffff", fontSize: 10, margin: [0, 6, 0, 6] }, { text: `RD$ ${m(d.total)}`, bold: true, color: "#ffffff", fontSize: 16, alignment: "right", margin: [0, 2, 0, 2] }]] }, layout: { hLineWidth: () => 0, vLineWidth: () => 0, fillColor: () => VERDE2, paddingLeft: () => 12, paddingRight: () => 12 }, margin: [0, 8, 0, 0] },
        ] },
        { text: "Representación impresa de comprobante fiscal electrónico", color: "#9a9a90", fontSize: 7.5, margin: [0, 24, 0, 0] },
      ] },
    ] }],
  };
}


// ───────────────────────── Modelo 4 · Diagonal: banda oscura en diagonal, tarjetas redondeadas y pie con franja ─────────────────────────
const TITULO_CORTO: Record<string, string> = { "31": "FACTURA", "32": "FACTURA", "33": "NOTA DE DÉBITO", "34": "NOTA DE CRÉDITO", "41": "COMPROBANTE", "43": "COMPROBANTE", "44": "COMPROBANTE", "45": "COMPROBANTE", "46": "FACTURA", "47": "COMPROBANTE" };

function diagonal(d: Datos, r: Recursos, conVenc: boolean) {
  const { totales } = partes(d);
  const poli = (puntos: [number, number][], color: string) => ({ type: "polyline", closePath: true, color, lineWidth: 0, points: puntos.map(([x, y]) => ({ x, y })) });
  const cab = (x: string, al = "left") => ({ text: x, bold: true, color: "#ffffff", fillColor: VERDE, alignment: al, fontSize: 8, characterSpacing: 0.5, margin: [0, 3, 0, 3] });
  const titulo = TITULO_CORTO[d.tipo] ?? "COMPROBANTE";
  const lineaCompra = (a: string, v: string | null) => (v ? { text: [{ text: `${a}  `, color: GRIS, fontSize: 8 }, { text: limpiar(v) }], margin: [0, 1, 0, 1] } : null);
  return {
    pageSize: "LETTER", pageMargins: [40, 36, 40, 62], defaultStyle: { font: "Helvetica", fontSize: 9, color: TINTA },
    background: (pagina: number) => [{ canvas: [
      ...(pagina === 1 ? [
        poli([[318, 0], [612, 0], [612, 150], [366, 150]], VERDE),                 // banda oscura en diagonal
        poli([[301, 0], [313, 0], [361, 150], [349, 150]], DORADO),                // franja dorada
        { type: "rect", x: 40, y: 172, w: 296, h: 92, r: 9, color: MARFIL }, { type: "rect", x: 40, y: 182, w: 3.5, h: 72, color: DORADO },
        { type: "rect", x: 350, y: 172, w: 222, h: 92, r: 9, color: VERDE },
      ] : []),
      { type: "rect", x: 0, y: 748, w: 612, h: 3, color: DORADO }, { type: "rect", x: 0, y: 751, w: 612, h: 41, color: VERDE },
    ] }],
    footer: () => ({ columns: [
      { text: "¡Gracias por su confianza!", italics: true, bold: true, color: DORADO, fontSize: 12, margin: [40, 26, 0, 0] },
      { text: [{ text: `${limpiar(d.razonEmisor)}\n`, bold: true }, "Representación impresa de comprobante fiscal electrónico"], color: "#ffffff", fontSize: 7.5, alignment: "right", margin: [0, 26, 40, 0] },
    ] }),
    content: [
      // Izquierda: logo, emisor y fecha de emisión.
      r.logo ? { image: r.logo, fit: [66, 68], absolutePosition: { x: 40, y: 32 } } : { text: "" },
      { absolutePosition: { x: 118, y: 40 }, table: { widths: [178], body: [[{ border: [false, false, false, false], margin: [0, 0, 0, 0], stack: [
        { text: limpiar(d.razonEmisor), bold: true, fontSize: d.razonEmisor.length > 30 ? 10.5 : d.razonEmisor.length > 22 ? 12 : 13.5, color: VERDE },
        { text: `RNC ${d.rncEmisor}`, color: GRIS, bold: true, margin: [0, 3, 0, 0] },
        { text: limpiar(d.direccionEmisor), color: GRIS, fontSize: 8, margin: [0, 1, 0, 0] },
        { text: [{ text: "Fecha de emisión  ", color: GRIS }, { text: d.fechaEmision, bold: true, color: VERDE }], margin: [0, 6, 0, 0] },
      ] }]] }, layout: "noBorders" },
      // Derecha, sobre la banda: tipo de comprobante, e-NCF y vencimiento.
      { absolutePosition: { x: 392, y: 30 }, width: 180, stack: [
        { text: titulo, bold: true, fontSize: titulo.length > 10 ? 18 : 31, color: "#ffffff", alignment: "right" },
        { text: limpiar(d.nombreTipo), color: CLARO, fontSize: 8.5, alignment: "right", margin: [0, 6, 0, 0] },
        { text: d.encf, bold: true, fontSize: 14, color: DORADO, alignment: "right", margin: [0, 9, 0, 0] },
        { text: "e-NCF (comprobante fiscal electrónico)", color: CLARO, fontSize: 7.5, alignment: "right", margin: [0, 1, 0, 0] },
        ...(conVenc ? [{ text: `Válido hasta  ${d.vencimiento}`, color: "#ffffff", fontSize: 8.5, bold: true, alignment: "right", margin: [0, 6, 0, 0] }] : []),
      ] },
      // Tarjetas.
      { absolutePosition: { x: 56, y: 182 }, width: 270, stack: [
        { text: "FACTURADO A", color: DORADO, bold: true, fontSize: 7.5, characterSpacing: 0.8, margin: [0, 0, 0, 3] },
        { text: limpiar(d.razonComprador ?? "Consumidor final"), bold: true, fontSize: 12.5, color: VERDE, margin: [0, 0, 0, 3] },
        lineaCompra("RNC / identificación", d.rncComprador),
        d.referencia ? lineaCompra("Modifica", `${d.referencia.ncf} (${d.referencia.fecha})`) : null,
        d.referencia?.razon ? lineaCompra("Motivo", d.referencia.razon) : null,
      ].filter((x) => x) },
      { absolutePosition: { x: 366, y: 182 }, width: 196, stack: [
        { text: "TOTAL A PAGAR", color: DORADO, bold: true, fontSize: 7.5, characterSpacing: 0.8 },
        { text: [{ text: "RD$ ", fontSize: 10, color: CLARO }, { text: m(d.total), fontSize: 22, bold: true, color: "#ffffff" }], margin: [0, 5, 0, 5] },
        ...(d.itbis ? [{ text: `ITBIS incluido: RD$ ${m(d.itbis)}`, color: CLARO, fontSize: 8 }] : []),
      ] },
      { text: " ", fontSize: 1, margin: [0, 232, 0, 0] },
      // Detalle.
      { table: { headerRows: 1, widths: [22, "*", 44, 72, 82], body: [
        [cab("#"), cab("DESCRIPCIÓN"), cab("CANT.", "right"), cab("PRECIO", "right"), cab("IMPORTE", "right")],
        ...d.items.map((i) => [{ text: i.n.padStart(2, "0"), color: GRIS }, { text: limpiar(i.nombre) }, { text: i.cantidad, alignment: "right" }, { text: m(i.precio), alignment: "right" }, { text: m(i.monto), alignment: "right", bold: true, color: VERDE }]),
      ] }, layout: { hLineWidth: (i: number, n: { table: { body: unknown[] } }) => (i === n.table.body.length ? 0.5 : 0), vLineWidth: () => 0, hLineColor: () => "#d6d0c2", paddingTop: () => 6, paddingBottom: () => 6, paddingLeft: (i: number) => (i === 0 ? 8 : 4), paddingRight: (i: number, n: { table: { widths: unknown[] } }) => (i === n.table.widths.length - 1 ? 8 : 4) } },
      { margin: [0, 10, 0, 0], columns: [
        { width: "*", text: "" },
        { width: 230, stack: [
          ...(totales.length ? [{ table: { widths: ["*", 100], body: totales.map(([a, v]) => [{ text: a, color: GRIS }, { text: `RD$ ${v}`, alignment: "right", bold: true }]) }, layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 0, paddingRight: () => 0 } }] : []),
          { margin: [0, 8, 0, 0], table: { widths: [3.5, "*", "auto"], body: [[{ text: "", fillColor: DORADO }, { text: "TOTAL", bold: true, color: "#ffffff", fontSize: 10, fillColor: VERDE, margin: [8, 7, 0, 7] }, { text: `RD$ ${m(d.total)}`, bold: true, color: "#ffffff", fontSize: 12.5, alignment: "right", fillColor: VERDE, margin: [0, 5, 10, 5] }]] }, layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0 } },
        ] },
      ] },
      // QR con su código de seguridad y fecha de firma debajo; a la derecha, la línea de firma.
      { margin: [0, 26, 0, 0], unbreakable: true, columns: [
        { width: 150, stack: [
          { image: r.qr, width: 112 },
          { text: `Código de seguridad: ${d.codigo}`, bold: true, fontSize: 8.5, color: VERDE, margin: [0, 4, 0, 1] },
          { text: `Fecha de firma: ${d.fechaFirma}`, fontSize: 8, color: GRIS },
        ] },
        { width: "*", text: "" },
        { width: 190, margin: [0, 78, 0, 0], stack: [
          { canvas: [{ type: "line", x1: 0, y1: 0, x2: 190, y2: 0, lineWidth: 0.7, lineColor: "#8a8a80" }] },
          { text: "Firma autorizada", color: GRIS, fontSize: 8.5, alignment: "center", margin: [0, 3, 0, 0] },
        ] },
      ] },
    ],
  };
}

export function documentoImpreso(estilo: Estilo, d: Datos, r: Recursos, conVencimiento: boolean) {
  return estilo === "editorial" ? editorial(d, r, conVencimiento) : estilo === "lateral" ? lateral(d, r, conVencimiento) : estilo === "ejecutivo" ? ejecutivo(d, r, conVencimiento) : diagonal(d, r, conVencimiento);
}
