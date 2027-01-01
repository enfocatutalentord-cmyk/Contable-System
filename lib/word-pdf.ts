import { DOMParser } from "@xmldom/xmldom";
import { strFromU8 } from "fflate";
import { imagenLegible } from "./imagenes-pdf.ts";
import { abrirDocx } from "./plantillas-word.ts";

// Fase 2, entrega 12: el mismo documento de Word, en PDF. No es un conversor completo: pasa párrafos (tamaño, negrita, cursiva, subrayado,
// alineación y sangría), listas numeradas, tablas, imágenes, saltos de página, encabezado y pie. Para el formato exacto, se baja el Word.

type Nodo = Record<string, unknown>;
type Element = NonNullable<ReturnType<DOMParser["parseFromString"]>["documentElement"]>;
type Estilo = { tam?: number; negrita?: boolean; cursiva?: boolean; alinear?: string; antes?: number; despues?: number; interlineado?: number };

const hijos = (e: Element | null | undefined, nombre?: string): Element[] =>
  e ? (Array.from(e.childNodes) as unknown as Element[]).filter((h) => h.nodeType === 1 && (!nombre || h.nodeName === nombre)) : [];
const hijo = (e: Element | null | undefined, nombre: string) => hijos(e, nombre)[0];
const val = (e: Element | undefined, atributo = "w:val") => e?.getAttribute(atributo) || "";
const activo = (e: Element | undefined) => !!e && !["0", "false", "none"].includes(val(e));
const pt = (twips: string) => (twips ? Number(twips) / 20 : undefined);
const xml = (b: Uint8Array | undefined) => (b ? new DOMParser().parseFromString(strFromU8(b), "text/xml").documentElement : null);

// Lo que la letra estándar del PDF sabe dibujar.
const limpiar = (t: string) => t.replaceAll("\t", "    ").replaceAll("☐", "[ ]").replaceAll("☒", "[x]").replaceAll("−", "-").replaceAll("→", "->").replace(/[▶►➤➔]\uFE0F? ?/g, "")
  .replace(/[^\n\u0020-\u007E\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026\u20AC\u2122]/g, "?");

const ALINEAR: Record<string, string> = { center: "center", right: "right", end: "right", both: "justify", distribute: "justify", left: "left", start: "left" };

function estiloDe(pPr: Element | undefined, rPr: Element | undefined): Estilo {
  const e: Estilo = {};
  const sz = val(hijo(rPr, "w:sz"));
  if (sz) e.tam = Number(sz) / 2;
  if (hijo(rPr, "w:b")) e.negrita = activo(hijo(rPr, "w:b"));
  if (hijo(rPr, "w:i")) e.cursiva = activo(hijo(rPr, "w:i"));
  const jc = ALINEAR[val(hijo(pPr, "w:jc"))];
  if (jc) e.alinear = jc;
  const sp = hijo(pPr, "w:spacing");
  if (sp?.getAttribute("w:before")) e.antes = pt(val(sp, "w:before"));
  if (sp?.getAttribute("w:after")) e.despues = pt(val(sp, "w:after"));
  if (sp?.getAttribute("w:line") && (val(sp, "w:lineRule") || "auto") === "auto") e.interlineado = Number(val(sp, "w:line")) / 240;
  return e;
}

const PAGINA = "%%PAGINA%%";
const aRomano = (n: number) => ([["x", 10], ["ix", 9], ["v", 5], ["iv", 4], ["i", 1]] as const).reduce((r, [s, v]) => { while (n >= v) { r += s; n -= v; } return r; }, "");
const aLetra = (n: number) => String.fromCharCode(97 + ((n - 1) % 26));
const cifra = (n: number, formato: string) => formato === "lowerLetter" ? aLetra(n) : formato === "upperLetter" ? aLetra(n).toUpperCase()
  : formato === "lowerRoman" ? aRomano(n) : formato === "upperRoman" ? aRomano(n).toUpperCase() : String(n);

export function docDeWord(bytes: Uint8Array): Nodo {
  const partes = abrirDocx(bytes);
  const documento = xml(partes["word/document.xml"])!;
  const estilos = xml(partes["word/styles.xml"]);
  const porDefecto = estiloDe(
    hijo(hijo(hijo(estilos, "w:docDefaults"), "w:pPrDefault"), "w:pPr"), hijo(hijo(hijo(estilos, "w:docDefaults"), "w:rPrDefault"), "w:rPr"));
  const definidos = new Map(hijos(estilos, "w:style").map((s) => [s.getAttribute("w:styleId") ?? "", s]));
  const deEstilo = (id: string, vistos = 0): Estilo => {
    const s = definidos.get(id);
    if (!s || vistos > 5) return {};
    return { ...deEstilo(val(hijo(s, "w:basedOn")), vistos + 1), ...estiloDe(hijo(s, "w:pPr"), hijo(s, "w:rPr")) };
  };

  // Listas: cada nivel de cada numeración con su formato, y un contador que avanza.
  const numeracion = xml(partes["word/numbering.xml"]);
  const abstractos = new Map(hijos(numeracion, "w:abstractNum").map((a) => [a.getAttribute("w:abstractNumId") ?? "", a]));
  const numeros = new Map(hijos(numeracion, "w:num").map((n) => [n.getAttribute("w:numId") ?? "", abstractos.get(val(hijo(n, "w:abstractNumId")))]));
  const cuentas = new Map<string, number[]>();
  const marca = (numPr: Element): string => {
    const id = val(hijo(numPr, "w:numId")), nivel = Number(val(hijo(numPr, "w:ilvl")) || 0);
    const niveles = hijos(numeros.get(id), "w:lvl");
    const lvl = niveles.find((l) => Number(l.getAttribute("w:ilvl")) === nivel);
    if (!lvl) return "";
    const formato = val(hijo(lvl, "w:numFmt"));
    if (formato === "bullet") return "•";
    const c = cuentas.get(id) ?? [];
    c[nivel] = (c[nivel] ?? Number(val(hijo(lvl, "w:start")) || 1) - 1) + 1;
    c.length = nivel + 1;
    cuentas.set(id, c);
    return val(hijo(lvl, "w:lvlText")).replace(/%(\d)/g, (_: string, n: string) => {
      const i = Number(n) - 1, f = val(hijo(niveles.find((l) => Number(l.getAttribute("w:ilvl")) === i), "w:numFmt"));
      return cifra(c[i] ?? 1, f);
    });
  };

  const relaciones = (parte: string) => new Map(hijos(xml(partes[`word/_rels/${parte}.rels`])).map((r) => [r.getAttribute("Id") ?? "", r.getAttribute("Target") ?? ""]));

  const imagen = (dibujo: Element, rels: Map<string, string>): Nodo | null => {
    const blip = dibujo.getElementsByTagName("a:blip")[0];
    const destino = rels.get(blip?.getAttribute("r:embed") ?? "");
    const datos = destino ? partes[`word/${destino.replace(/^\/?(word\/)?/, "")}`] : undefined;
    if (!datos) return null;
    const tipo = datos[0] === 0x89 ? "image/png" : datos[0] === 0xff ? "image/jpeg" : null;
    const buffer = Buffer.from(datos);
    if (!tipo || !imagenLegible(tipo, buffer)) return null;
    const ext = dibujo.getElementsByTagName("wp:extent")[0];
    const ancho = Number(ext?.getAttribute("cx") ?? 0) / 12700, alto = Number(ext?.getAttribute("cy") ?? 0) / 12700;
    return { image: `data:${tipo};base64,${buffer.toString("base64")}`, ...(ancho && alto ? { fit: [Math.min(ancho, 480), Math.min(alto, 640)] } : { width: 120 }) };
  };

  // Un párrafo puede dar varios bloques: texto, imagen y saltos de página.
  const parrafo = (p: Element, rels: Map<string, string>): Nodo[] => {
    const pPr = hijo(p, "w:pPr");
    const base: Estilo = { tam: 11, ...porDefecto, ...deEstilo(val(hijo(pPr, "w:pStyle")) || "Normal"), ...estiloDe(pPr, undefined) };
    const alinear = base.alinear ?? "left";
    const bloques: Nodo[] = [];
    let tramos: Nodo[] = [], salto = activo(hijo(pPr, "w:pageBreakBefore"));
    const numPr = hijo(pPr, "w:numPr");
    const prefijo = numPr ? marca(numPr) : "";
    const sangria = (pt(val(hijo(pPr, "w:ind"), "w:left")) ?? 0) + (numPr ? 18 * (Number(val(hijo(numPr, "w:ilvl")) || 0) + 1) : 0);
    const cerrar = (ultimo: boolean) => {
      if (!tramos.length && !ultimo) return;
      const vacio = !tramos.length;
      if (vacio && bloques.length) return;
      bloques.push({
        text: vacio ? " " : prefijo && !bloques.length ? [{ text: `${limpiar(prefijo)}  ` }, ...tramos] : tramos,
        fontSize: base.tam, alignment: alinear, lineHeight: base.interlineado ?? 1.1, margin: [sangria, base.antes ?? 0, 0, base.despues ?? 0], ...(salto ? { pageBreak: "before" } : {}),
      });
      tramos = []; salto = false;
    };
    // Campos de Word: del número de página se pone el de verdad; de los demás queda lo último que Word calculó.
    let campo: "" | "instruccion" | "pagina" = "";
    const recorrer = (e: Element) => {
      for (const h of hijos(e)) {
        if (h.nodeName === "w:pPr" || h.nodeName === "w:del") continue;
        if (h.nodeName === "w:fldSimple" && /^\s*PAGE\b/.test(val(h, "w:instr"))) { tramos.push({ text: PAGINA, fontSize: base.tam }); continue; }
        if (h.nodeName !== "w:r") { recorrer(h); continue; }
        const rPr = hijo(h, "w:rPr");
        const s = { ...base, ...deEstilo(val(hijo(rPr, "w:rStyle"))), ...estiloDe(undefined, rPr) };
        const color = val(hijo(rPr, "w:color"));
        const con = (t: string) => tramos.push({
          text: limpiar(t), bold: !!s.negrita, italics: !!s.cursiva, fontSize: s.tam,
          ...(activo(hijo(rPr, "w:u")) ? { decoration: "underline" } : {}), ...(/^[0-9a-f]{6}$/i.test(color) ? { color: `#${color}` } : {}),
        });
        for (const x of hijos(h)) {
          if (x.nodeName === "w:instrText" && /^\s*PAGE\b/.test(x.textContent ?? "")) { con(PAGINA); campo = "pagina"; }
          else if (x.nodeName === "w:fldChar" && val(x, "w:fldCharType") === "end") campo = "";
          else if (x.nodeName === "w:t") { if (campo !== "pagina") con(x.textContent ?? ""); }
          else if (x.nodeName === "w:tab") con("    ");
          else if (x.nodeName === "w:br" && val(x, "w:type") === "page") { cerrar(false); salto = true; }
          else if (x.nodeName === "w:br") con("\n");
          else if (x.nodeName === "w:drawing") {
            const img = imagen(x, rels);
            if (img) { cerrar(false); bloques.push({ ...img, alignment: alinear === "justify" ? "left" : alinear, margin: [0, 0, 0, 4] }); }
          }
        }
      }
    };
    recorrer(p);
    cerrar(true);
    return bloques;
  };

  const tabla = (t: Element, rels: Map<string, string>): Nodo => {
    const columnas = hijos(hijo(t, "w:tblGrid"), "w:gridCol").map((g) => Number(val(g, "w:w") || 1));
    const total = columnas.reduce((a, b) => a + b, 0) || 1;
    const filas = hijos(t, "w:tr").map((tr) => {
      const fila: Nodo[] = [];
      for (const tc of hijos(tr, "w:tc")) {
        const tcPr = hijo(tc, "w:tcPr");
        const span = Number(val(hijo(tcPr, "w:gridSpan")) || 1), fondo = val(hijo(tcPr, "w:shd"), "w:fill");
        fila.push({ stack: bloquesDe(tc, rels), ...(span > 1 ? { colSpan: span } : {}), ...(/^[0-9a-f]{6}$/i.test(fondo) ? { fillColor: `#${fondo}` } : {}) });
        for (let i = 1; i < span; i++) fila.push({});
      }
      return fila;
    });
    const ancho = Math.max(columnas.length, ...filas.map((f) => f.length), 1);
    for (const f of filas) while (f.length < ancho) f.push({});
    const conBordes = !!t.getElementsByTagName("w:tblBorders")[0] || !!t.getElementsByTagName("w:tcBorders")[0] || !!val(hijo(hijo(t, "w:tblPr"), "w:tblStyle"));
    return {
      table: { widths: columnas.length === ancho ? columnas.map((c) => `${Math.floor((c / total) * 96)}%`) : Array(ancho).fill("*"), body: filas.length ? filas : [[""]] },
      layout: conBordes ? undefined : "noBorders", margin: [0, 2, 0, 6],
    };
  };

  function bloquesDe(e: Element, rels: Map<string, string>): Nodo[] {
    return hijos(e).flatMap((h) => h.nodeName === "w:p" ? parrafo(h, rels) : h.nodeName === "w:tbl" ? [tabla(h, rels)]
      : h.nodeName === "w:sdt" ? bloquesDe(hijo(h, "w:sdtContent")!, rels) : []);
  }

  const cuerpo = hijo(documento, "w:body")!;
  const sec = hijo(cuerpo, "w:sectPr");
  const tam = hijo(sec, "w:pgSz"), mar = hijo(sec, "w:pgMar");
  const margen = (lado: string) => pt(val(mar, `w:${lado}`)) ?? 72;
  const rels = relaciones("document.xml");
  // Encabezado (en la primera página) y pie (en todas) del documento.
  const deSeccion = (tipo: "header" | "footer") => {
    const ref = hijos(sec, `w:${tipo}Reference`).find((r) => val(r, "w:type") === "default") ?? hijo(sec, `w:${tipo}Reference`);
    const destino = rels.get(ref?.getAttribute("r:id") ?? "")?.replace(/^\/?(word\/)?/, "");
    const raiz = destino ? xml(partes[`word/${destino}`]) : null;
    return raiz && destino ? bloquesDe(raiz, relaciones(destino)) : [];
  };
  const pie = deSeccion("footer").filter((b) => b.text !== " ");
  return {
    pageSize: { width: pt(val(tam, "w:w")) ?? 612, height: pt(val(tam, "w:h")) ?? 792 },
    pageMargins: [margen("left"), Math.max(margen("top"), 28), margen("right"), Math.max(margen("bottom"), pie.length ? 56 : 28)],
    defaultStyle: { font: "Helvetica", fontSize: 11 },
    content: [...deSeccion("header").filter((b) => b.text !== " "), ...bloquesDe(cuerpo, rels)],
    ...(pie.length ? { footer: (pagina: number) => ({ stack: JSON.parse(JSON.stringify(pie).replaceAll(PAGINA, String(pagina))), margin: [margen("left"), 8, margen("right"), 0] }) } : {}),
  };
}
