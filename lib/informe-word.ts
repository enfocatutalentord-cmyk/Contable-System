import { strToU8, zipSync } from "fflate";
import { calcularRazones, verRazon } from "./analisis-financiero.ts";
import {
  ACTIVO_CORRIENTE, ACTIVO_NO_CORRIENTE, armarAnio, cifrasDe, flujoDe, MARCOS, PASIVO_CORRIENTE, PASIVO_NO_CORRIENTE, PATRIMONIO, patrimonioDe,
  type Anio, type Informe, type Linea,
} from "./informe-financiero.ts";
import { verFecha, verMonto, deCentavos } from "./montos.ts";
import { sumarMeses } from "./prestaciones.ts";

// Los dos documentos de Word según los formatos de Patricia: el dictamen (NIA 700 y 705) y los estados financieros con sus notas. Salen en
// Word para revisarlos y completar lo que quede entre [corchetes] antes de firmar.

export type Cliente = {
  nombre: string; rnc: string; direccion: string; ciudad: string; actividad: string; constituida: string;
  socios: { nombre: string; porcentaje: string }[]; capital: string;
};

const esc = (t: string) => t.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
type Estilo = { b?: boolean; tam?: number; al?: "left" | "center" | "right" | "both"; despues?: number; antes?: number; nueva?: boolean };
const run = (t: string, e: Estilo) => `<w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>${e.b ? "<w:b/>" : ""}<w:sz w:val="${(e.tam ?? 11) * 2}"/></w:rPr><w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
const p = (t: string, e: Estilo = {}) => `<w:p><w:pPr>${e.nueva ? "<w:pageBreakBefore/>" : ""}<w:spacing w:before="${e.antes ?? 0}" w:after="${e.despues ?? 140}"/><w:jc w:val="${e.al ?? "both"}"/></w:pPr>${run(t, e)}</w:p>`;
const h = (t: string) => p(t, { b: true, al: "left", antes: 160, despues: 100 });
const centro = (t: string, tam = 11, b = true) => p(t, { al: "center", tam, b, despues: 40 });

// Tabla: la primera columna ancha y las demás de montos. «fuertes» son los índices en negrita.
function tabla(filas: string[][], fuertes: Set<number> = new Set()) {
  const n = Math.max(...filas.map((f) => f.length));
  const ancho = 9360, resto = n === 1 ? 0 : Math.min(1800, Math.floor(5400 / (n - 1))), primero = ancho - resto * (n - 1);
  const borde = (lado: string) => `<w:${lado} w:val="single" w:sz="4" w:color="BFBFBF"/>`;
  return `<w:tbl><w:tblPr><w:tblW w:w="${ancho}" w:type="dxa"/><w:tblBorders>${borde("bottom")}${borde("insideH")}</w:tblBorders></w:tblPr><w:tblGrid>${Array.from({ length: n }, (_, i) => `<w:gridCol w:w="${i ? resto : primero}"/>`).join("")}</w:tblGrid>`
    + filas.map((f, j) => `<w:tr>${Array.from({ length: n }, (_, i) => `<w:tc><w:tcPr><w:tcW w:w="${i ? resto : primero}" w:type="dxa"/></w:tcPr>${p(f[i] ?? "", { al: i ? "right" : "left", b: fuertes.has(j), tam: 10, despues: 0 })}</w:tc>`).join("")}</w:tr>`).join("")
    + "</w:tbl>" + p("", { despues: 60 });
}

export function docx(cuerpo: string): Uint8Array {
  const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  return zipSync({
    "[Content_Types].xml": strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    "_rels/.rels": strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
    "word/_rels/document.xml.rels": strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>'),
    "word/document.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${ns}><w:body>${cuerpo}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1134" w:right="1440" w:bottom="1134" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`),
  });
}

const fechaLarga = (f: string) => new Date(`${f}T00:00:00Z`).toLocaleDateString("es-DO", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const o = (v: string | undefined, hueco: string) => v?.trim() || `[${hueco}]`;

export function dictamenDocx(i: Informe, c: Cliente, cierre: string, firma: { nombre: string; rnc: string }): Uint8Array {
  const t = i.textos, al = fechaLarga(cierre), marco = MARCOS[i.marco], ent = c.nombre;
  const estados = "el estado de situación financiera al " + al + ", y los estados de resultados integrales, de cambios en el patrimonio y de flujos de efectivo correspondientes al año terminado en esa fecha, así como las notas a los estados financieros, que incluyen un resumen de las políticas contables significativas";
  const independencia = "Somos independientes de la Entidad de conformidad con el Código Internacional de Ética para Profesionales de la Contabilidad (incluidas las Normas Internacionales de Independencia) del Consejo de Normas Internacionales de Ética para Contadores (Código de Ética del IESBA), junto con los requisitos de ética aplicables a nuestra auditoría de los estados financieros en la República Dominicana, y hemos cumplido las demás responsabilidades de ética de conformidad con esos requisitos y con el Código de Ética del IESBA.";
  const base = "Hemos llevado a cabo nuestra auditoría de conformidad con las Normas Internacionales de Auditoría (NIA) adoptadas en la República Dominicana por el Instituto de Contadores Públicos Autorizados de la República Dominicana (ICPARD). Nuestras responsabilidades de acuerdo con dichas normas se describen más adelante en la sección Responsabilidades del auditor en relación con la auditoría de los estados financieros de nuestro informe.";
  const suficiente = (con: string) => `Consideramos que la evidencia de auditoría que hemos obtenido proporciona una base suficiente y adecuada para nuestra opinión${con}.`;
  const situacion = `la situación financiera de ${ent} al ${al}`;
  const resto = "así como su desempeño financiero y sus flujos de efectivo correspondientes al año terminado en esa fecha";
  const fundamento = o(t.fundamento, "Describir la incorrección o la limitación, la norma incumplida y su efecto cuantificado");

  const opinion = {
    favorable: h("Opinión") + p(`Hemos auditado los estados financieros de ${ent} (la Entidad), que comprenden ${estados}.`)
      + p(`En nuestra opinión, los estados financieros adjuntos presentan razonablemente, en todos sus aspectos materiales, ${situacion}, ${resto}, de conformidad con ${marco}.`)
      + h("Fundamento de la opinión") + p(base) + p(independencia) + p(suficiente("")),
    salvedades: h("Opinión con salvedades") + p(`Hemos auditado los estados financieros de ${ent} (la Entidad), que comprenden ${estados}.`)
      + p(`En nuestra opinión, excepto por los efectos de la cuestión descrita en la sección Fundamento de la opinión con salvedades de nuestro informe, los estados financieros adjuntos presentan razonablemente, en todos sus aspectos materiales, ${situacion}, ${resto}, de conformidad con ${marco}.`)
      + h("Fundamento de la opinión con salvedades") + p(fundamento) + p(base) + p(independencia) + p(suficiente(" con salvedades")),
    desfavorable: h("Opinión desfavorable") + p(`Hemos auditado los estados financieros de ${ent} (la Entidad), que comprenden ${estados}.`)
      + p(`En nuestra opinión, debido a la significatividad de la cuestión descrita en la sección Fundamento de la opinión desfavorable de nuestro informe, los estados financieros adjuntos no presentan razonablemente ${situacion}, ni su desempeño financiero ni sus flujos de efectivo correspondientes al año terminado en esa fecha, de conformidad con ${marco}.`)
      + h("Fundamento de la opinión desfavorable") + p(fundamento) + p(base) + p(independencia) + p(suficiente(" desfavorable")),
    abstencion: h("Abstención de opinión") + p(`Fuimos contratados para auditar los estados financieros de ${ent} (la Entidad), que comprenden ${estados}. No expresamos una opinión sobre los estados financieros adjuntos de la Entidad. Debido a la significatividad de las cuestiones descritas en la sección Fundamento de la abstención de opinión de nuestro informe, no hemos podido obtener evidencia de auditoría que proporcione una base suficiente y adecuada para expresar una opinión de auditoría sobre estos estados financieros.`)
      + h("Fundamento de la abstención de opinión") + p(fundamento),
  }[i.opinion];

  const opcional = (titulo: string, texto: string | undefined) => (texto ? h(titulo) + texto.split("\n").filter(Boolean).map((x) => p(x)).join("") : "");
  const responsabilidadAuditor = i.opinion === "abstencion"
    ? p("Nuestra responsabilidad es llevar a cabo una auditoría de los estados financieros de la Entidad de conformidad con las NIA y emitir un informe de auditoría. Sin embargo, debido a las cuestiones descritas en la sección Fundamento de la abstención de opinión, no hemos podido obtener evidencia de auditoría que proporcione una base suficiente y adecuada para expresar una opinión. Somos independientes de la Entidad de conformidad con el Código de Ética del IESBA y los requisitos de ética aplicables en la República Dominicana, y hemos cumplido las demás responsabilidades de ética de conformidad con esos requisitos.")
    : p("Nuestros objetivos son obtener una seguridad razonable de que los estados financieros en su conjunto están libres de incorrección material, debida a fraude o error, y emitir un informe de auditoría que contiene nuestra opinión. Seguridad razonable es un alto grado de seguridad, pero no garantiza que una auditoría realizada de conformidad con las NIA siempre detecte una incorrección material cuando existe. Las incorrecciones pueden deberse a fraude o error y se consideran materiales si, individualmente o de forma agregada, puede preverse razonablemente que influyan en las decisiones económicas que los usuarios toman basándose en los estados financieros.")
      + p("Como parte de una auditoría de conformidad con las NIA, aplicamos nuestro juicio profesional y mantenemos una actitud de escepticismo profesional durante toda la auditoría. También:")
      + [
        "Identificamos y evaluamos los riesgos de incorrección material en los estados financieros, debida a fraude o error; diseñamos y aplicamos procedimientos de auditoría para responder a dichos riesgos, y obtenemos evidencia de auditoría suficiente y adecuada para proporcionar una base para nuestra opinión. El riesgo de no detectar una incorrección material debida a fraude es más elevado que en el caso de una incorrección material debida a error, ya que el fraude puede implicar colusión, falsificación, omisiones deliberadas, manifestaciones intencionadamente erróneas o la elusión del control interno.",
        "Obtenemos conocimiento del control interno relevante para la auditoría con el fin de diseñar procedimientos de auditoría que sean adecuados en función de las circunstancias, y no con la finalidad de expresar una opinión sobre la eficacia del control interno de la Entidad.",
        "Evaluamos la adecuación de las políticas contables aplicadas y la razonabilidad de las estimaciones contables y la correspondiente información revelada por la administración.",
        "Concluimos sobre lo adecuado de la utilización, por parte de la administración, del principio contable de empresa en funcionamiento y, basándonos en la evidencia de auditoría obtenida, sobre si existe o no una incertidumbre material relacionada con hechos o condiciones que pueden generar dudas significativas sobre la capacidad de la Entidad para continuar como empresa en funcionamiento. Si concluimos que existe una incertidumbre material, se requiere que llamemos la atención en nuestro informe de auditoría sobre la correspondiente información revelada en los estados financieros o, si dichas revelaciones no son adecuadas, que expresemos una opinión modificada. Nuestras conclusiones se basan en la evidencia de auditoría obtenida hasta la fecha de nuestro informe. Sin embargo, hechos o condiciones futuros pueden ser causa de que la Entidad deje de ser una empresa en funcionamiento.",
        "Evaluamos la presentación global, la estructura y el contenido de los estados financieros, incluida la información revelada, y si los estados financieros representan las transacciones y hechos subyacentes de un modo que logran la presentación razonable.",
      ].map((x) => p(`• ${x}`)).join("")
      + p("Nos comunicamos con los responsables del gobierno de la Entidad en relación con, entre otras cuestiones, el alcance y el momento de realización planificados de la auditoría y los hallazgos significativos de la auditoría, así como cualquier deficiencia significativa del control interno que identificamos en el transcurso de la auditoría.");

  const ciudad = o(t.ciudad || c.ciudad, "Ciudad");
  return docx(
    centro("INFORME DE LOS AUDITORES INDEPENDIENTES", 13)
    + p("A los Accionistas y al Consejo de Administración de", { antes: 240, despues: 0, al: "left" }) + p(ent, { b: true, despues: 0, al: "left" })
    + p(`RNC ${o(c.rnc, "000-00000-0")}`, { despues: 0, al: "left" }) + p(`${ciudad}, República Dominicana`, { al: "left" })
    + opinion
    + opcional("Incertidumbre material relacionada con empresa en funcionamiento", t.empresa_funcionamiento)
    + opcional("Párrafo de énfasis", t.enfasis)
    + opcional("Otras cuestiones", t.otras_cuestiones)
    + h("Responsabilidades de la administración y de los responsables del gobierno de la Entidad en relación con los estados financieros")
    + p(`La administración es responsable de la preparación y presentación razonable de los estados financieros adjuntos de conformidad con ${marco}, y del control interno que la administración considere necesario para permitir la preparación de estados financieros libres de incorrección material, debida a fraude o error.`)
    + p("En la preparación de los estados financieros, la administración es responsable de evaluar la capacidad de la Entidad para continuar como empresa en funcionamiento, revelando, según corresponda, las cuestiones relacionadas con empresa en funcionamiento y utilizando el principio contable de empresa en funcionamiento, excepto si la administración tiene la intención de liquidar la Entidad o de cesar sus operaciones, o bien no exista otra alternativa realista.")
    + p("Los responsables del gobierno de la Entidad son responsables de la supervisión del proceso de información financiera de la Entidad.")
    + h("Responsabilidades del auditor en relación con la auditoría de los estados financieros")
    + responsabilidadAuditor
    + p("______________________________", { antes: 640, despues: 0, al: "left" })
    + [`Lic. ${o(t.socio, "Nombre del socio del encargo")}, CPA`, "Socio del encargo", `No. de registro ICPARD: ${o(t.icpard, "00000")}`, `Exequátur No.: ${o(t.exequatur, "000-00")}`,
      firma.nombre, `RNC ${firma.rnc}`, `No. de registro de la firma en ICPARD: ${o(t.registro_firma, "00000")}`, `${ciudad}, República Dominicana`,
      t.fecha_informe ? fechaLarga(t.fecha_informe) : "[Fecha del informe]"].map((x) => p(x, { despues: 0, al: "left" })).join(""),
  );
}

export function estadosDocx(i: Informe, c: Cliente, cierre: string): Uint8Array {
  const a: Anio = armarAnio(i.a), b: Anio = armarAnio(i.b), hay = b.hay;
  const t = i.textos, al = fechaLarga(cierre), anio = cierre.slice(0, 4), previo = sumarMeses(cierre, -12).slice(0, 4);
  const num = (x: bigint) => (x === 0n ? "—" : x < 0n ? `(${verMonto(deCentavos(-x))})` : verMonto(deCentavos(x)));
  const cab = (titulo: string, sub: string) => p(c.nombre, { al: "center", tam: 12, b: true, despues: 40, nueva: true }) + centro(`RNC ${o(c.rnc, "000-00000-0")}`, 10, false) + centro(titulo, 12) + centro(sub, 10, false) + centro("(Valores expresados en pesos dominicanos – RD$)", 9, false) + p("", { despues: 120 });
  const firmas = p("Las notas adjuntas son parte integral de estos estados financieros.", { antes: 160, al: "left" })
    + p("", { despues: 480 })
    + tabla([["______________________", "______________________", "______________________"], [o(t.gerente, "Nombre"), o(t.contador, "Nombre"), o(t.financiero, "Nombre")], ["Gerente General", "Contador(a)", "Gerente Financiero(a)"]]);

  // Un estado de dos años: [texto, función del año, en negrita, nota]
  type F = [string, ((x: Anio) => bigint) | null, boolean?, number?];
  const estado = (filas: F[]) => {
    const cuerpo = [["", "Nota", anio, ...(hay ? [previo] : [])]];
    const fuertes = new Set([0]);
    for (const [texto, fn, fuerte, nota] of filas) {
      if (fn && !fuerte && fn(a) === 0n && (!hay || fn(b) === 0n)) continue;
      if (fuerte) fuertes.add(cuerpo.length);
      cuerpo.push([texto, nota ? String(nota) : "", fn ? num(fn(a)) : "", ...(hay ? [fn ? num(fn(b)) : ""] : [])]);
    }
    return tabla(cuerpo, fuertes);
  };
  const lineas = (ls: Linea[]): F[] => ls.map((l) => [l.nombre, (x) => x.v(l.clave), false, l.nota]);
  const V = (k: string) => (x: Anio) => x.v(k);

  const situacion = estado([
    ["ACTIVOS", null, true], ["Activos corrientes", null, true], ...lineas(ACTIVO_CORRIENTE), ["Total activos corrientes", (x) => x.activoCorriente, true],
    ["Activos no corrientes", null, true], ...lineas(ACTIVO_NO_CORRIENTE), ["Total activos no corrientes", (x) => x.activoNo, true], ["TOTAL ACTIVOS", (x) => x.activos, true],
    ["PASIVOS Y PATRIMONIO", null, true], ["Pasivos corrientes", null, true], ...lineas(PASIVO_CORRIENTE), ["Total pasivos corrientes", (x) => x.pasivoCorriente, true],
    ["Pasivos no corrientes", null, true], ...lineas(PASIVO_NO_CORRIENTE), ["Total pasivos no corrientes", (x) => x.pasivoNo, true], ["Total pasivos", (x) => x.pasivos, true],
    ["Patrimonio", null, true, 11], ...lineas(PATRIMONIO), ["Resultado del período", (x) => x.neta], ["Total patrimonio", (x) => x.patrimonio, true],
    ["TOTAL PASIVOS Y PATRIMONIO", (x) => x.pasivos + x.patrimonio, true],
  ]);
  const resultados = estado([
    ["Ingresos por ventas y servicios", V("ingresos"), false, 12], ["Costo de ventas", V("costo"), false, 12], ["Utilidad bruta", (x) => x.bruta, true],
    ["Gastos de personal", V("gastos_personal"), false, 12], ["Gastos generales y administrativos", V("gastos_generales"), false, 12], ["Gastos de ventas", V("gastos_ventas")],
    ["Depreciación y amortización", V("depreciacion"), false, 7], ["Total gastos operativos", (x) => x.gastos, true], ["Utilidad en operaciones", (x) => x.operacion, true],
    ["Ingresos financieros", V("ingresos_fin")], ["Gastos financieros", V("gastos_fin"), false, 9], ["Otros ingresos (gastos), neto", V("otros_netos")],
    ["Total otros ingresos (gastos), neto", (x) => x.otros, true], ["Utilidad antes de impuesto sobre la renta", (x) => x.antes, true],
    ["Impuesto sobre la renta corriente", V("isr"), false, 10], ["Impuesto sobre la renta diferido", V("isr_diferido"), false, 10],
    ["UTILIDAD NETA DEL PERÍODO", (x) => x.neta, true], ["Otro resultado integral", V("ori")], ["RESULTADO INTEGRAL TOTAL", (x) => x.integral, true],
  ]);

  const patrimonio = (x: Anio, anterior: Anio | null, ano: string) => {
    const r = patrimonioDe(x, anterior);
    const fila = (texto: string, v: bigint[]) => [texto, ...v.map(num), num(v[0] + v[1] + v[2])];
    const cuerpo = [["", "Capital social", "Reserva legal", "Resultados acumulados", "Total"], fila(`Saldo al 1 de enero de ${ano}`, r.inicial),
      ...r.movimientos.filter(([, v]) => v.some((y) => y !== 0n)).map(([texto, v]) => fila(texto, v)), fila(`Saldo al cierre de ${ano}`, r.final)];
    return tabla(cuerpo, new Set([0, cuerpo.length - 1]));
  };

  let flujo = p(`Para preparar el flujo de efectivo faltan los montos de ${previo}.`);
  if (hay) {
    const f = flujoDe(a, b);
    flujo = tabla([["", anio], ...f.filas.map((x) => [x.texto, x.monto === null ? "" : num(x.monto)])], new Set([0, ...f.filas.flatMap((x, j) => (x.fuerte ? [j + 1] : []))]));
  }

  // Las notas: el texto del formato con los datos del cliente; los cuadros llevan lo que sale de los estados y quedan en blanco los detalles.
  const marco = MARCOS[i.marco];
  const cuadro = (filas: [string, ((x: Anio) => bigint) | null][]) => tabla([["", anio, ...(hay ? [previo] : [])], ...filas.map(([texto, fn]) => [texto, fn ? num(fn(a)) : "", ...(hay ? [fn ? num(fn(b)) : ""] : [])])], new Set([0, filas.length]));
  const politica = (titulo: string, texto: string) => h(titulo) + p(texto);
  const notas = [
    h("1. Entidad que informa"),
    p(`${c.nombre} (la Entidad) es una sociedad constituida el ${o(c.constituida, "fecha")} bajo las leyes de la República Dominicana, con Registro Mercantil No. ${o(t.registro_mercantil, "00000")} y RNC ${o(c.rnc, "000-00000-0")}. Su domicilio social está en ${o(c.direccion, "dirección")}, ${o(t.ciudad || c.ciudad, "ciudad")}. Su actividad principal es ${o(c.actividad, "descripción de la actividad")}.`),
    h("2. Base de preparación"),
    politica("a) Declaración de cumplimiento", `Los estados financieros han sido preparados de conformidad con ${marco}, emitidas por el Consejo de Normas Internacionales de Contabilidad (IASB) y adoptadas en la República Dominicana por el ICPARD.`),
    politica("b) Aprobación", "Estos estados financieros fueron aprobados por [la Gerencia / el Consejo de Administración] el [fecha] para su emisión."),
    politica("c) Base de medición", "Los estados financieros han sido preparados sobre la base del costo histórico, excepto por [partidas medidas a valor razonable, si aplica]."),
    politica("d) Moneda funcional y de presentación", "Los estados financieros están presentados en pesos dominicanos (RD$), que es la moneda funcional de la Entidad."),
    politica("e) Uso de estimaciones y juicios", "La preparación de los estados financieros requiere que la administración realice juicios, estimaciones y supuestos que afectan la aplicación de las políticas contables y los importes de activos, pasivos, ingresos y gastos. Los resultados reales pueden diferir de estas estimaciones. Las principales estimaciones se refieren a la estimación de cuentas de dudoso cobro, la vida útil de la propiedad, planta y equipo y el impuesto sobre la renta."),
    h("3. Políticas contables significativas"),
    politica("a) Efectivo y equivalentes de efectivo", "Comprenden el efectivo en caja, los depósitos bancarios a la vista y las inversiones de alta liquidez con vencimiento original de tres meses o menos."),
    politica("b) Cuentas por cobrar", "Se reconocen al importe de la factura, neto de una estimación para cuentas de dudoso cobro, determinada sobre la base de [antigüedad de saldos / evaluación individual de clientes]."),
    politica("c) Inventarios", "Se miden al menor entre el costo y el valor neto realizable. El costo se determina por el método de [costo promedio ponderado / primeras entradas, primeras salidas]."),
    politica("d) Propiedad, planta y equipo", "Se miden al costo menos la depreciación acumulada y las pérdidas por deterioro. La depreciación se calcula por el método de línea recta sobre la vida útil estimada de los activos:"),
    tabla([["Tipo de activo", "Vida útil (años)", "Tasa (%)"], ["Edificaciones"], ["Mobiliario y equipo de oficina"], ["Equipo de cómputo"], ["Vehículos"], ["Mejoras en propiedad arrendada"]], new Set([0])),
    politica("e) Deterioro del valor de los activos", "A cada fecha de reporte, la Entidad evalúa si existen indicios de deterioro. Si existen, estima el importe recuperable del activo y reconoce una pérdida cuando el importe en libros lo excede."),
    politica("f) Provisiones", "Se reconocen cuando la Entidad tiene una obligación presente, legal o implícita, como resultado de un suceso pasado, es probable una salida de recursos y el importe puede estimarse con fiabilidad."),
    politica("g) Beneficios a empleados", "La Entidad reconoce como gasto las contribuciones a la Tesorería de la Seguridad Social (TSS), la regalía pascual y las vacaciones según el Código de Trabajo. Las prestaciones por preaviso y cesantía se reconocen como gasto cuando se incurren."),
    politica("h) Reconocimiento de ingresos", "Los ingresos por venta de bienes se reconocen cuando se transfieren el control y los riesgos significativos al cliente; los ingresos por servicios, cuando el servicio se presta. Se presentan netos de descuentos y del ITBIS facturado."),
    politica("i) Impuesto sobre la renta", "El gasto por impuesto comprende el impuesto corriente y el diferido. El impuesto corriente se calcula a la tasa vigente del 27% sobre la renta neta imponible, según el Código Tributario (Ley 11-92) y sus modificaciones."),
    politica("j) Reserva legal", "Según la Ley General de Sociedades Comerciales No. 479-08, la Entidad debe destinar al menos el 5% de su utilidad neta anual a la reserva legal, hasta que esta alcance el 10% del capital social."),
    h("4. Efectivo y equivalentes de efectivo"), cuadro([["Efectivo en caja y caja chica", null], ["Banco [nombre] – cuenta corriente", null], ["Banco [nombre] – cuenta de ahorros", null], ["Total", V("efectivo")]]),
    h("5. Cuentas por cobrar"), cuadro([["Clientes", V("cxc")], ["Otras cuentas por cobrar", V("otras_cxc")], ["Total, neto", (x) => x.v("cxc") + x.v("otras_cxc")]]),
    h("6. Inventarios"), cuadro([["Mercancías / productos terminados", null], ["Materias primas y materiales", null], ["Total", V("inventarios")]]),
    h("7. Propiedad, planta y equipo, neto"), cuadro([["Costo al final del año", null], ["Depreciación acumulada al final", null], ["Gasto de depreciación del año", V("depreciacion")], ["Valor neto en libros", V("ppe")]]),
    h("8. Cuentas por pagar y acumulaciones"), cuadro([["Proveedores", V("proveedores")], ["Acumulaciones (nómina, TSS, regalía)", V("acumulaciones")], ["Total", (x) => x.v("proveedores") + x.v("acumulaciones")]]),
    h("9. Préstamos por pagar"), p("[Banco], préstamo por RD$[monto] a una tasa de interés anual de [x]%, con vencimiento el [fecha], garantizado con [garantía]."),
    cuadro([["Porción corriente", V("prestamos_cp")], ["Porción a largo plazo", V("prestamos_lp")], ["Total préstamos por pagar", (x) => x.v("prestamos_cp") + x.v("prestamos_lp")]]),
    h("10. Impuesto sobre la renta"), p("La conciliación entre la utilidad contable y la renta neta imponible es la siguiente:"),
    cuadro([["Utilidad antes de impuesto sobre la renta", (x) => x.antes], ["Más (menos) diferencias permanentes", null], ["Más (menos) diferencias temporarias", null], ["Renta neta imponible", null], ["Impuesto del año", V("isr")], ["Menos: anticipos pagados", V("anticipo_isr")], ["Impuesto por pagar", V("isr_pagar")]]),
    h("11. Patrimonio"), p(`El capital social es de RD$${o(c.capital || (i.a.capital ? verMonto(i.a.capital) : ""), "monto")}, dividido en [número] cuotas sociales de RD$[valor] cada una, totalmente suscritas y pagadas.`),
    tabla([["Socio", "Cuotas", "Participación (%)"], ...(c.socios.length ? c.socios.map((s) => [s.nombre, "", s.porcentaje]) : [["[Socio 1]"], ["[Socio 2]"]])], new Set([0])),
    h("12. Ingresos, costos y gastos"), cuadro([["Ingresos por ventas y servicios", V("ingresos")], ["Gastos de personal", V("gastos_personal")], ["Gastos generales y administrativos", V("gastos_generales")]]),
    h("13. Saldos y transacciones con partes relacionadas"), p("Las transacciones con partes relacionadas se realizan en condiciones [de mercado / acordadas entre las partes]. Los saldos al cierre son:"),
    cuadro([["Cuentas por pagar a partes relacionadas", V("relacionadas")]]),
    h("14. Compromisos y contingencias"), p(`[Describir contratos de arrendamiento, litigios, reclamaciones fiscales u otros compromisos. Si no existen: «Al ${al}, la Entidad no mantiene compromisos ni contingencias significativas que requieran revelación.»]`),
    h("15. Hechos posteriores"), p(`[Describir los hechos ocurridos entre la fecha de cierre y la fecha de aprobación de los estados financieros. Si no existen: «Entre el ${al} y la fecha de aprobación de estos estados financieros no han ocurrido hechos que requieran ajuste o revelación.»]`),
  ].join("");

  const columnas = cifrasDe(i, cierre);
  const analisis = tabla([["Razón", ...columnas.map((x) => x.titulo)], ...calcularRazones(columnas).map((r) => [`${r.nombre} (${r.formula})`, ...r.valores.map((v) => ("num" in v ? verRazon(r.kind, v.num) : "—"))])], new Set([0]));

  return docx(
    p("", { despues: 1600 }) + centro(c.nombre, 18) + centro(`RNC ${o(c.rnc, "000-00000-0")}`, 12, false) + p("", { despues: 600 }) + centro("ESTADOS FINANCIEROS", 16)
    + centro(`Al ${al}${hay ? ` y ${fechaLarga(sumarMeses(cierre, -12))}` : ""}`, 12, false) + centro("Con el Informe de los Auditores Independientes", 11, false) + p("", { despues: 800 }) + centro(`${o(t.ciudad || c.ciudad, "Ciudad")}, República Dominicana`, 11, false)
    + cab("Estado de Situación Financiera", `Al ${al}`) + situacion + firmas
    + cab("Estado de Resultados Integrales", `Año terminado el ${al}`) + resultados + firmas
    + cab("Estado de Cambios en el Patrimonio", `Año terminado el ${al}`) + patrimonio(a, hay ? b : null, anio) + (hay ? patrimonio(b, null, previo) : "") + firmas
    + cab("Estado de Flujos de Efectivo", `Año terminado el ${al}`) + flujo + firmas
    + cab("Notas a los Estados Financieros", `Al ${al}`) + notas
    + cab("Análisis financiero", `Al ${verFecha(cierre)}`) + analisis,
  );
}
