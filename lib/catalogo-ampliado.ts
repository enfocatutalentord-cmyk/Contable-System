import { nivelDeCodigo, TIPO_POR_CLASE } from "./catalogo-rd.ts";
import type { Tx } from "./db.ts";

// Fase 2, entrega 10: el catálogo completo para las empresas propias. Se agrega sobre el que ya tienen, sin cambiar ni borrar cuentas.
export const CUENTAS_AMPLIADAS: [padre: string, nombre: string][] = [
  ["1101", "Banco cuenta en dólares"],
  ["1102", "Anticipos a suplidores"],
  ["1201", "Equipo de comunicación"], ["1201", "Electrodomésticos y enseres"], ["1201", "Mejoras en local arrendado"],
  ["1202", "Marcas y patentes"], ["1202", "Amortización acumulada"],
  ["2101", "Acreedores diversos"],
  ["2103", "Preaviso y cesantía por pagar"], ["2103", "Bonificaciones por pagar"], ["2103", "Retenciones judiciales por pagar"],
  ["2104", "Tarjetas de crédito por pagar"],
  ["2105", "Dividendos por pagar"], ["2105", "Ingresos cobrados por anticipado"],
  ["2201", "Préstamos de socios"],
  ["3101", "Aportes para futura capitalización"],
  ["4101", "Ingresos por igualas contables"], ["4101", "Ingresos por trámites"], ["4101", "Ingresos por asesorías"], ["4101", "Ingresos por talleres y capacitaciones"],
  ["5101", "Servicios subcontratados"], ["5101", "Tasas y sellos de trámites"],
  ["6101", "Preaviso y cesantía"], ["6101", "Comisiones e incentivos"], ["6101", "Seguro médico y beneficios"], ["6101", "Capacitación del personal"], ["6101", "Uniformes"],
  ["6102", "Limpieza y suministros"], ["6102", "Cafetería"], ["6102", "Transporte y peajes"], ["6102", "Viáticos"], ["6102", "Atenciones y representación"],
  ["6102", "Mensajería y envíos"], ["6102", "Papelería e impresiones"], ["6102", "Cuotas y membresías"], ["6102", "Licencias y permisos"], ["6102", "Seguridad y vigilancia"], ["6102", "Donaciones"],
  ["6201", "Intereses de tarjeta de crédito"], ["6201", "Recargos y moras"],
];

const normal = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

// Las que faltan: por nombre (para no repetir una que ya se creó a mano) y con el primer código libre debajo de su grupo.
export async function completarCatalogo(tx: Tx, empresaId: string): Promise<number> {
  await tx`SELECT 1 FROM empresas WHERE id = ${empresaId} FOR UPDATE`;
  const cuentas = await tx<{ id: string; codigo: string; nombre: string }[]>`SELECT id, codigo, nombre FROM cuentas`;
  const porCodigo = new Map(cuentas.map((c) => [c.codigo, c.id]));
  const nombres = new Set(cuentas.map((c) => normal(c.nombre)));
  let nuevas = 0;
  for (const [padre, nombre] of CUENTAS_AMPLIADAS) {
    const padreId = porCodigo.get(padre);
    if (!padreId || nombres.has(normal(nombre))) continue;
    let codigo = "";
    for (let n = 1; n <= 99 && !codigo; n++) {
      const prueba = padre + String(n).padStart(2, "0");
      if (!porCodigo.has(prueba)) codigo = prueba;
    }
    if (!codigo) continue;
    const [{ id }] = await tx<{ id: string }[]>`
      INSERT INTO cuentas (empresa_id, codigo, nombre, tipo, padre_id, nivel, de_detalle)
      VALUES (${empresaId}, ${codigo}, ${nombre}, ${TIPO_POR_CLASE[codigo[0]]}, ${padreId}, ${nivelDeCodigo(codigo)}, true) RETURNING id`;
    porCodigo.set(codigo, id);
    nombres.add(normal(nombre));
    nuevas++;
  }
  return nuevas;
}
