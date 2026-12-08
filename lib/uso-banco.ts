// Reconstrucción, entrega 4c: para qué es cada cuenta de banco, y con eso cuál se sugiere al pagar y al ahorrar. Sin dependencias del
// servidor: también la usan los formularios del navegador.

export const USOS_BANCO = {
  operacion: "Cobros y pagos del día a día",
  ahorro: "Ahorro",
  aplicacion: "La aplicación (el 10 %)",
  impuestos: "Impuestos",
  otro: "Otro",
} as const;
export type UsoBanco = keyof typeof USOS_BANCO;
export const esUsoBanco = (v: string): v is UsoBanco => Object.hasOwn(USOS_BANCO, v);

export type CuentaConUso = { id: string; codigo: string; nombre: string; uso?: string | null };

// De dónde se paga: la marcada para el día a día; si no hay, el primer banco que no sea de ahorro ni de la aplicación.
export function cuentaParaPagar(cuentas: CuentaConUso[]): string {
  const apartada = (c: CuentaConUso) => c.uso === "ahorro" || c.uso === "aplicacion" || /ahorro/i.test(c.nombre);
  return (cuentas.find((c) => c.uso === "operacion")
    ?? cuentas.find((c) => !apartada(c) && /banco|popular|banreservas|bhd/i.test(c.nombre))
    ?? cuentas.find((c) => !apartada(c))
    ?? cuentas[0])?.id ?? "";
}

// A dónde va el ahorro: la cuenta marcada como ahorro; si no hay, la «110104» del catálogo.
export const cuentaDeAhorro = (cuentas: CuentaConUso[]): string =>
  (cuentas.find((c) => c.uso === "ahorro") ?? cuentas.find((c) => c.codigo === "110104"))?.id ?? "";
