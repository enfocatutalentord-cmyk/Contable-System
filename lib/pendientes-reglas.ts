// Las reglas de la lista de pendientes (ajustes del 11-dic-2026). Parte pura, para probarla.

export type Pendiente = { tipo: string; nivel: "urgente" | "aviso"; texto: string; enlace: string; orden: string; clienteId: string; cliente: string; responsableId?: string | null };

export const GRUPOS_PENDIENTES = [
  { clave: "formalizacion", titulo: "Formalización de clientes", tipos: ["formalizacion", "contrato", "registro", "vencimiento", "prospecto"] },
  { clave: "pedir", titulo: "Pedir información al cliente", tipos: ["documentos", "pedido", "facturas_subidas"] },
  { clave: "cobros", titulo: "Cobros", tipos: ["cobro", "suspension", "descuento", "deuda"] },
  { clave: "agenda", titulo: "Agenda", tipos: ["agenda", "cita"] },
  { clave: "tramites", titulo: "Trámites y solicitudes", tipos: ["tramite", "solicitud"] },
  { clave: "impuestos", titulo: "Impuestos", tipos: ["declaracion", "sin_impuestos", "fuera_606", "notificacion", "ecf"] },
  { clave: "otros", titulo: "Otros", tipos: [] as string[] },
] as const;

// Una iguala atrasada es un cobro, aunque venga con los avisos de los acuerdos.
export const grupoDePendiente = (tipo: string, texto = "") => texto.startsWith("Iguala atrasada") ? "cobros" : GRUPOS_PENDIENTES.find((g) => (g.tipos as readonly string[]).includes(tipo))?.clave ?? "otros";

// Los tipos cuya fecha es la de actuar: el ícono de arriba los cuenta cuando esa fecha es hoy o ya pasó.
export const CON_FECHA = ["agenda", "cita", "tramite", "solicitud", "cobro", "deuda", "documentos", "notificacion", "declaracion", "vencimiento", "vacaciones"];
export const paraHoy = (a: { tipo: string; nivel: string; orden?: string }, hoy: string) =>
  a.nivel === "urgente" || (CON_FECHA.includes(a.tipo) && !!a.orden && a.orden.slice(0, 10) <= hoy);

// Lo que identifica un pendiente aunque mañana el texto diga que faltan menos días. Lleva el mes, así lo de cada mes vuelve el mes siguiente.
export const claveDe = (a: Pendiente) => [a.tipo, a.clienteId, a.enlace, a.orden.slice(0, 7),
  a.texto.replace(/:? (venció|vence)( sin respuesta| el plazo)?( el [\d/]+| hoy)( \(faltan? [^)]*\))?/g, "").replace(/ \(faltan? [^)]*\)/g, "")].join("|");
