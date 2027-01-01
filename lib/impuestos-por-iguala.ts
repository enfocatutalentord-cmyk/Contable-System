import { antesDelArranque } from "./arranque.ts";
import { fechaLimite, type DiaCalendario, type Prorroga } from "./calendario-fiscal.ts";
import { conEmpresa, db } from "./db.ts";
import { sumarLaborables } from "./dias-laborables.ts";

// Fase 2, entrega 13d: las tareas de impuestos de cada cliente fijo, según lo que incluye su iguala. Se crean en el mes en que vencen,
// una sola vez (índice único), y se marcan hechas solas cuando la declaración queda presentada o la TSS pagada.

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const DE_SERVICIO: Record<string, string[]> = { "606_607_608": ["606", "607", "608"], it1: ["IT-1"], ir17: ["IR-17"], ir3: ["IR-3"], tss: ["TSS"] };

const mesAnterior = (mes: string) => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);
const finDe = (mes: string) => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).toISOString().slice(0, 10);

export type Obligacion = { formato: string; periodo: string; vence: string; titulo: string };

// Lo que vence en el mes «mes» (AAAA-MM) para una iguala.
export function obligacionesDelMes(d: {
  mes: string; incluidos: string[]; juridica: boolean; mesCierre: number; calendario: DiaCalendario[]; prorrogas: Prorroga[]; feriados: Set<string>;
}): Obligacion[] {
  const anterior = mesAnterior(d.mes);
  const periodo = anterior.replace("-", "");
  const nombre = `${MESES[Number(anterior.slice(5)) - 1]} ${anterior.slice(0, 4)}`;
  const r: Obligacion[] = [];
  for (const formato of d.incluidos.flatMap((s) => DE_SERVICIO[s] ?? [])) {
    // El IR-3 vence el mismo día que el IR-17; la TSS, el tercer día laborable si el calendario de la firma no dice otro.
    let vence = fechaLimite(formato === "IR-3" ? "IR-17" : formato, periodo, d.calendario, d.prorrogas);
    if (!vence && formato === "TSS") vence = sumarLaborables(finDe(anterior), 3, d.feriados);
    if (!vence || vence.slice(0, 7) !== d.mes) continue;
    r.push({ formato, periodo: anterior, vence, titulo: formato === "TSS" ? `Pagar la TSS de ${nombre}` : `Presentar el ${formato} de ${nombre}` });
  }
  if (d.incluidos.includes("anual") && d.juridica) {
    for (const anio of [Number(d.mes.slice(0, 4)) - 1, Number(d.mes.slice(0, 4))]) {
      const cierre = `${anio}${String(d.mesCierre).padStart(2, "0")}`;
      const vence = fechaLimite("IR-2", cierre, d.calendario, d.prorrogas);
      if (vence?.slice(0, 7) === d.mes) r.push({ formato: "IR-2", periodo: `${anio}-${String(d.mesCierre).padStart(2, "0")}`, vence, titulo: `Presentar el IR-2 del ejercicio ${anio}` });
    }
  }
  return r;
}

export async function generarTareasDeImpuestos(firmaId: string, hoy: string): Promise<{ creadas: number; cerradas: number }> {
  const total = { creadas: 0, cerradas: 0 };
  const [f] = await db()<{ activo: boolean; propia: string | null; arranque: string | null }[]>`
    SELECT impuestos_por_iguala AS activo, empresa_propia_id AS propia, to_char(fecha_arranque, 'YYYY-MM-DD') AS arranque FROM firmas WHERE id = ${firmaId}`;
  if (!f?.activo || !f.propia) return total;
  const mes = hoy.slice(0, 7);
  const calendario = await db()<DiaCalendario[]>`SELECT formato, dia FROM calendario_fiscal WHERE firma_id = ${firmaId}`;
  const prorrogas = await db()<Prorroga[]>`SELECT formato, periodo, to_char(vence, 'YYYY-MM-DD') AS vence FROM prorrogas_fiscales WHERE firma_id = ${firmaId}`;
  const feriados = new Set((await db()<{ f: string }[]>`SELECT to_char(fecha, 'YYYY-MM-DD') AS f FROM feriados WHERE firma_id = ${firmaId}`).map((r) => r.f));
  const acuerdos = await conEmpresa(f.propia, (tx) => tx<{ empresa: string; incluidos: string[]; inicio: string }[]>`
    SELECT c.empresa_vinculada_id AS empresa, a.servicios_incluidos AS incluidos, to_char(a.inicio, 'YYYY-MM-DD') AS inicio
      FROM acuerdos_cliente a JOIN clientes c ON c.id = a.cliente_id WHERE a.activo AND c.empresa_vinculada_id IS NOT NULL`);
  for (const a of acuerdos) {
    const [e] = await db()<{ juridica: boolean; cierre: number; responsable: string | null }[]>`
      SELECT e.tipo_persona = 'juridica' AS juridica, e.mes_cierre AS cierre, m.usuario_id AS responsable
        FROM empresas e LEFT JOIN miembros_firma m ON m.firma_id = e.firma_id AND m.usuario_id = e.responsable_id
       WHERE e.id = ${a.empresa} AND e.firma_id = ${firmaId} AND e.activa AND e.tipo_cliente = 'iguala' AND e.estado_cliente NOT IN ('retirado', 'prospecto')`;
    if (!e) continue;
    for (const o of obligacionesDelMes({ mes, incluidos: a.incluidos, juridica: e.juridica, mesCierre: e.cierre, calendario, prorrogas, feriados })) {
      if (o.vence < a.inicio || antesDelArranque(o.vence, f.arranque)) continue;
      const r = await db()`
        INSERT INTO tareas (firma_id, empresa_id, titulo, desde, hasta, periodo, responsable_id, obligacion)
        VALUES (${firmaId}, ${a.empresa}, ${o.titulo}, ${`${mes}-01`}, ${o.vence}, ${o.periodo}, ${e.responsable}, ${o.formato})
        ON CONFLICT (empresa_id, obligacion, periodo) WHERE obligacion IS NOT NULL DO NOTHING`;
      total.creadas += r.count;
    }
  }
  total.cerradas = await cerrarPresentadas(firmaId);
  return total;
}

async function cerrarPresentadas(firmaId: string): Promise<number> {
  const abiertas = await db()<{ id: string; empresa: string; formato: string; periodo: string }[]>`
    SELECT id, empresa_id AS empresa, obligacion AS formato, periodo FROM tareas
     WHERE firma_id = ${firmaId} AND obligacion IS NOT NULL AND estado <> 'hecha' AND NOT cancelada`;
  let n = 0;
  for (const empresa of new Set(abiertas.map((t) => t.empresa))) {
    const listas = await conEmpresa(empresa, async (tx) => new Set([
      ...(await tx<{ k: string }[]>`SELECT formato || ':' || periodo AS k FROM envios_dgii`).map((r) => r.k),
      ...(await tx<{ k: string }[]>`SELECT 'TSS:' || periodo AS k FROM notificaciones_pago WHERE tipo = 'tss' AND estado = 'pagada'`).map((r) => r.k),
    ]));
    for (const t of abiertas.filter((x) => x.empresa === empresa && listas.has(`${x.formato}:${x.periodo.replace("-", "")}`))) {
      await db()`UPDATE tareas SET estado = 'hecha', hecha_en = now() WHERE id = ${t.id}`;
      n++;
    }
  }
  return n;
}
