import { grupoDeAlerta, type GrupoAlerta } from "./alertas.ts";
import { paraHoy } from "./pendientes-reglas.ts";

// Lo que muestran los dos íconos de alertas de la barra de arriba (reconstrucción, entrega 1): cuántas hay de cada grupo y las primeras para
// leerlas sin salir de la pantalla. Parte pura: el cálculo de las alertas y su copia temporal están en lib/resumen-alertas.ts.

export type ItemAlerta = { cliente: string; texto: string; enlace: string; urgente: boolean };
export type GrupoResumen = { total: number; urgentes: number; items: ItemAlerta[] };
export type ResumenAlertas = { impuestos: GrupoResumen; pendientes: GrupoResumen };

export const MAX_ITEMS = 8;

// Las alertas son solo de la dueña: administradora que ve el negocio (lista de pendientes del 10-dic-2026).
export const veAlertas = (f: { administrador: boolean; sin_negocio: boolean }) => f.administrador && !f.sin_negocio;

// Arma el resumen a partir de alertas ya calculadas (pura, para probarla).
export function resumir(todas: { tipo: string; nivel: "urgente" | "aviso"; texto: string; enlace: string; cliente: string; orden?: string }[], hoy?: string): ResumenAlertas {
  // Con la fecha de hoy, el ícono cuenta solo lo urgente: lo de hoy y lo vencido.
  const alertas = hoy ? todas.filter((a) => paraHoy(a, hoy)) : todas;
  const vacio = (): GrupoResumen => ({ total: 0, urgentes: 0, items: [] });
  const r: Record<GrupoAlerta, GrupoResumen> = { impuestos: vacio(), pendientes: vacio() };
  for (const a of alertas) {
    const g = r[grupoDeAlerta(a.tipo)];
    g.total++;
    if (a.nivel === "urgente") g.urgentes++;
  }
  // Primero las citas y la agenda de la propia persona; después lo urgente. Dentro de cada nivel se respeta el orden en que llegan.
  for (const k of ["impuestos", "pendientes"] as const) {
    r[k].items = [...alertas.filter((a) => grupoDeAlerta(a.tipo) === k)]
      .sort((x, y) => Number(y.tipo === "cita") - Number(x.tipo === "cita") || Number(y.tipo === "agenda") - Number(x.tipo === "agenda") || Number(y.nivel === "urgente") - Number(x.nivel === "urgente"))
      .slice(0, MAX_ITEMS).map((a) => ({ cliente: a.cliente, texto: a.texto, enlace: a.enlace, urgente: a.nivel === "urgente" }));
  }
  return r;
}

