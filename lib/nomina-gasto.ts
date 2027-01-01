import { ErrorContable, insertarAsiento, type LineaAsiento } from "./asientos.ts";
import type { Tx } from "./db.ts";
import type { Entrada, ResultadoNomina } from "./nomina.ts";

// Fase 2, entrega 10: la nómina de Empire entra como gasto sin escribirla dos veces. Sale del banco el neto; lo retenido y lo que pone
// el empleador quedan por pagar (TSS, IR-3 e INFOTEP) y cuentan en el presupuesto cuando se paguen.

export const referenciaNomina = (periodo: string) => `NOMINA-${periodo}`;

export async function nominaRegistrada(tx: Tx, periodo: string): Promise<number | null> {
  const [a] = await tx<{ numero: number }[]>`
    SELECT a.numero FROM asientos a
     WHERE a.referencia = ${referenciaNomina(periodo)} AND a.estado = 'contabilizado' AND a.revierte_a IS NULL
       AND NOT EXISTS (SELECT 1 FROM asientos r WHERE r.revierte_a = a.id AND r.estado = 'contabilizado')`;
  return a?.numero ?? null;
}

export async function registrarNomina(tx: Tx, d: { empresaId: string; usuarioId: string; fecha: string; cuentaId: string; entrada: Entrada; r: ResultadoNomina }): Promise<number> {
  await tx`SELECT 1 FROM empresas WHERE id = ${d.empresaId} FOR UPDATE`;
  const ya = await nominaRegistrada(tx, d.entrada.periodo);
  if (ya !== null) throw new ErrorContable(`La nómina de ese mes ya está registrada (asiento ${ya}). Para corregirla, reviértelo primero.`);
  const cuentas = await tx<{ id: string; codigo: string; nombre: string; efectivo: boolean }[]>`
    SELECT c.id, c.codigo, c.nombre, (c.codigo LIKE '1101%' OR EXISTS (SELECT 1 FROM cuentas_bancarias b WHERE b.cuenta_id = c.id)) AS efectivo
      FROM cuentas c WHERE c.de_detalle AND c.activa`;
  if (!cuentas.some((c) => c.id === d.cuentaId && c.efectivo)) throw new ErrorContable("Elige de qué caja o banco se pagó.");
  const de = (codigo: string) => {
    const c = cuentas.find((x) => x.codigo === codigo);
    if (!c) throw new ErrorContable(`Falta la cuenta ${codigo} en el catálogo.`);
    return c.id;
  };
  const suma = (v: (f: ResultadoNomina["filas"][number]) => bigint) => d.r.filas.reduce((a, f) => a + v(f), 0n);
  const t = d.r.totales;
  const mes = `${d.entrada.periodo.slice(5, 7)}/${d.entrada.periodo.slice(0, 4)}`;
  const linea = (cuentaId: string, debe: bigint, haber: bigint, descripcion: string): LineaAsiento => ({ cuentaId, debe, haber, descripcion });
  const indemnizacion = suma((f) => f.indemnizacion), pension = suma((f) => f.pension);
  const cesantia = cuentas.find((c) => c.codigo.startsWith("6101") && c.nombre.toLowerCase() === "preaviso y cesantía")?.id;
  const lineas = [
    linea(de("610101"), suma((f) => f.salario + f.comisiones + f.otras), 0n, "Sueldos"),
    linea(de("610103"), suma((f) => f.vacaciones), 0n, "Vacaciones"),
    linea(de("610102"), suma((f) => f.regalia), 0n, "Regalía pascual"),
    linea(cesantia ?? de("610101"), indemnizacion, 0n, "Preaviso y cesantía"),
    linea(de("610104"), t.afpEmpleador + t.sfsEmpleador + t.srl, 0n, "Aportes del empleador a la TSS"),
    linea(de("610105"), t.infotep, 0n, "INFOTEP"),
    linea(d.cuentaId, 0n, t.neto, "Neto pagado a los empleados"),
    linea(de("210302"), 0n, t.afpTrabajador + t.sfsTrabajador + t.afpEmpleador + t.sfsEmpleador + t.srl, "TSS por pagar"),
    linea(de("210204"), 0n, t.isr, "ISR retenido (IR-3)"),
    linea(de("210303"), 0n, t.infotep, "INFOTEP por pagar"),
    linea(de("210502"), 0n, pension, "Pensión alimenticia retenida"),
  ];
  const a = await insertarAsiento(tx, {
    empresaId: d.empresaId, usuarioId: d.usuarioId, fecha: d.fecha, concepto: `Nómina de ${mes} · ${d.r.filas.length} ${d.r.filas.length === 1 ? "empleado" : "empleados"}`,
    referencia: referenciaNomina(d.entrada.periodo), origen: "manual", lineas, juntar: false,
  });
  return a.numero!;
}
