// El Inicio de la firma (rediseño, entrega 7): cinco cuadros con lo vencido y lo de hoy, lo más urgente y los próximos días. Parte pura,
// para probarla.
import { CON_FECHA, grupoDePendiente, type Pendiente } from "./pendientes-reglas.ts";

export const CUADROS = [
  { clave: "formalizacion", titulo: "Formalización de clientes" },
  { clave: "pedir", titulo: "Pedir información al cliente" },
  { clave: "tramites", titulo: "Trámites y solicitudes" },
  { clave: "impuestos", titulo: "Impuestos" },
  { clave: "tareas", titulo: "Mis tareas para hoy" },
] as const;
export const OTRAS: Record<string, string> = { cobros: "Cobros", otros: "Otros avisos" };
export const nombreCategoria = (c: string) => CUADROS.find((x) => x.clave === c)?.titulo ?? OTRAS[c] ?? c;

// Lo que cada persona puede quitar de su Inicio (fase 2, entrega 13b). «Lo más urgente» no se quita: es la red de seguridad.
export const ELEGIBLES: { clave: string; titulo: string }[] = [...CUADROS, ...Object.entries(OTRAS).map(([clave, titulo]) => ({ clave, titulo })), { clave: "aprobar", titulo: "Por aprobar" }];
// Lo desmarcado en «Elegir mis cuadros».
export const ocultosDe = (marcados: string[]) => ELEGIBLES.map((x) => x.clave).filter((c) => !marcados.includes(c));

export type Item = {
  id: string; categoria: string; texto: string; cliente: string; fecha: string | null; enEspera: boolean;
  responsableId: string | null; responsable: string | null; enlace: string | null;
  fuente: "aviso" | "agenda" | "cronograma"; ref: string;
};
export type EstadoItem = "vencido" | "hoy" | "espera" | "proximo";

export function estadoItem(x: Pick<Item, "fecha" | "enEspera">, hoy: string): EstadoItem {
  if (x.enEspera) return "espera";
  if (!x.fecha || x.fecha > hoy) return "proximo";
  return x.fecha < hoy ? "vencido" : "hoy";
}

export const diasDeAtraso = (fecha: string | null, hoy: string) =>
  fecha && fecha < hoy ? Math.round((Date.parse(`${hoy}T00:00:00Z`) - Date.parse(`${fecha}T00:00:00Z`)) / 86400000) : 0;

// La fecha en que hay que actuar sobre un aviso. Los que no tienen plazo (p. ej. «sin formalizar») no se cuentan como vencidos.
export function fechaDeAviso(a: Pick<Pendiente, "tipo" | "nivel" | "orden">, hoy: string): string | null {
  const orden = /^\d{4}-\d{2}-\d{2}/.test(a.orden) ? a.orden.slice(0, 10) : null;
  if (CON_FECHA.includes(a.tipo)) return orden ?? (a.nivel === "urgente" ? hoy : null);
  if (a.nivel !== "urgente") return null;
  return orden && orden < hoy ? orden : hoy;
}

export const categoriaDeAviso = (a: Pick<Pendiente, "tipo" | "texto">) => {
  const g = grupoDePendiente(a.tipo, a.texto);
  return g === "agenda" ? "tareas" : g;
};

// Un trámite sale una sola vez aunque venga como aviso y como paso del calendario: manda la fecha más temprana.
export function sinRepetir(items: Item[]): Item[] {
  const vistos = new Map<string, Item>();
  const otros: Item[] = [];
  for (const x of items) {
    if (x.categoria !== "tramites" || !x.enlace) { otros.push(x); continue; }
    const ya = vistos.get(x.enlace);
    if (!ya || (x.fecha ?? "9999") < (ya.fecha ?? "9999")) vistos.set(x.enlace, x);
  }
  return [...otros, ...vistos.values()].sort((a, b) => (a.fecha ?? "9999").localeCompare(b.fecha ?? "9999") || a.cliente.localeCompare(b.cliente));
}

export function resumenDe(items: Item[], hoy: string) {
  let vencidos = 0, paraHoy = 0, espera = 0, masAtrasado = 0;
  for (const x of items) {
    const e = estadoItem(x, hoy);
    if (e === "vencido") { vencidos++; masAtrasado = Math.max(masAtrasado, diasDeAtraso(x.fecha, hoy)); }
    else if (e === "hoy") paraHoy++;
    else if (e === "espera") espera++;
  }
  return { vencidos, hoy: paraHoy, espera, masAtrasado };
}

// Los que más días llevan vencidos (la lista viene ordenada por fecha).
export const masUrgentes = (items: Item[], hoy: string, cuantos = 10) => items.filter((x) => estadoItem(x, hoy) === "vencido").slice(0, cuantos);

// «Sábado, 12 de diciembre» y el saludo según la hora de República Dominicana.
export function saludoDe(ahora: Date, nombre: string): { fecha: string; saludo: string } {
  const zona = "America/Santo_Domingo";
  const fecha = new Intl.DateTimeFormat("es-DO", { timeZone: zona, weekday: "long", day: "numeric", month: "long" }).format(ahora);
  const hora = Number(new Intl.DateTimeFormat("en-US", { timeZone: zona, hour: "2-digit", hourCycle: "h23" }).format(ahora));
  const parte = hora < 12 ? "Buenos días" : hora < 19 ? "Buenas tardes" : "Buenas noches";
  return { fecha: fecha.charAt(0).toUpperCase() + fecha.slice(1), saludo: `${parte}, ${nombre.trim().split(/\s+/)[0]}` };
}
