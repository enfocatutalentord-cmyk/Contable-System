// Las pantallas del presupuesto (fase 2, entrega 3): cada una está en el menú, debajo de «Presupuesto».
export const VISTAS_PRESUPUESTO = [
  ["resumen", "Resumen del mes"], ["presupuesto", "Presupuesto"], ["por-pagar", "Por pagar"], ["movimientos", "Movimientos"], ["ahorro", "Ahorro y metas"],
] as const;
export type Vista = (typeof VISTAS_PRESUPUESTO)[number][0];
