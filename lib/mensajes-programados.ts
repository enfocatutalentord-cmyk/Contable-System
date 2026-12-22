import { conEmpresa, db, type Tx } from "./db.ts";
import { armarTexto, correoDe, datosDe, registrarEnvio } from "./mensajes-db.ts";
import type { Envio, Resultado } from "./correo.ts";

// Mensajes predeterminados con programación (rediseño, entrega 8): cada uno tiene su grupo de clientes, sale cada semana, cada mes, por
// cumpleaños o aniversario, y es manual (queda en «Pendientes de envío») o automático (sale solo por correo). WhatsApp no deja enviar solo.

export const MEDIOS: Record<string, string> = { whatsapp: "WhatsApp", correo: "Correo", pdf: "PDF" };
export const MODOS: Record<string, string> = { manual: "Manual (queda en pendientes de envío)", automatico: "Automático (sale solo por correo)" };
export const CUANDO: Record<string, string> = {
  ninguno: "Cuando se use", semanal: "Cada semana", mensual: "Cada mes", cumpleanos: "En el cumpleaños del contacto", aniversario: "En el aniversario con la firma",
  al_emitir: "Al emitir una factura",
};
export const GRUPOS: Record<string, string> = { ninguno: "Solo los que se agreguen", todos: "Todos los clientes activos", iguala: "Clientes de iguala", tss: "Clientes con TSS" };
export const DIAS = ["", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
// Lo pendiente de envío de un mensaje programado deja de mostrarse pasados estos días.
export const DIAS_PENDIENTE = 7;

export type Programacion = {
  id: string; firma_id: string; clave: string; nombre: string; texto: string; medio: string; modo: string; activo: boolean; cuando: string; dia: number | null; grupo: string; desde_fecha: string | null;
};

export const programacionesDe = (firmaId: string) => db()<Programacion[]>`
  SELECT id, firma_id, clave, nombre, texto, medio, modo, activo, cuando, dia, grupo, to_char(desde_fecha, 'YYYY-MM-DD') AS desde_fecha
    FROM plantillas_mensaje WHERE firma_id = ${firmaId} ORDER BY orden, nombre`;

export function cuandoSale(p: Pick<Programacion, "cuando" | "dia">): string {
  if (p.cuando === "semanal") return `Cada ${DIAS[p.dia ?? 1]}`;
  if (p.cuando === "mensual") return `Cada mes, el día ${p.dia ?? 1}`;
  return CUANDO[p.cuando];
}

// ¿Toca hoy? Cumpleaños y aniversario se miran por cliente.
export function tocaHoy(p: Pick<Programacion, "cuando" | "dia">, hoy: string): boolean {
  const [a, m, d] = hoy.split("-").map(Number);
  if (p.cuando === "semanal") return (new Date(Date.UTC(a, m - 1, d)).getUTCDay() || 7) === (p.dia ?? 1);
  if (p.cuando === "mensual") return d === Math.min(p.dia ?? 1, new Date(Date.UTC(a, m, 0)).getUTCDate());
  return p.cuando === "cumpleanos" || p.cuando === "aniversario";
}

export type Miembro = { id: string; nombre: string; inicio: string | null; enGrupo: boolean; aMano: boolean };

// Los clientes activos, con si están en el grupo del mensaje: los que cumplen la condición, más los agregados y menos los quitados a mano.
export async function clientesDelMensaje(p: Pick<Programacion, "id" | "firma_id" | "grupo">): Promise<Miembro[]> {
  return db()<Miembro[]>`
    SELECT e.id, e.nombre, to_char(e.fecha_inicio_contrato, 'YYYY-MM-DD') AS inicio,
           COALESCE(x.incluido, CASE ${p.grupo}::text WHEN 'todos' THEN true WHEN 'iguala' THEN e.tipo_cliente = 'iguala' WHEN 'tss' THEN e.tiene_tss ELSE false END, false) AS "enGrupo",
           x.incluido IS NOT NULL AS "aMano"
      FROM empresas e LEFT JOIN mensaje_clientes x ON x.empresa_id = e.id AND x.plantilla_id = ${p.id}
     WHERE e.firma_id = ${p.firma_id} AND e.activa AND NOT e.contabilidad_propia AND e.estado_cliente NOT IN ('retirado', 'prospecto')
     ORDER BY e.nombre`;
}

// Anota lo que toca hoy en una firma. Se puede llamar las veces que sea: no repite.
export async function programar(firmaId: string, hoy: string): Promise<number> {
  let n = 0;
  const lista = (await programacionesDe(firmaId)).filter((p) => p.activo && !["ninguno", "al_emitir"].includes(p.cuando) && (!p.desde_fecha || p.desde_fecha <= hoy) && tocaHoy(p, hoy));
  for (const p of lista) {
    const miembros = (await clientesDelMensaje(p)).filter((c) => c.enGrupo);
    if (!miembros.length) continue;
    const filas: { empresa: string; persona: string | null; anios: number | null }[] = [];
    if (p.cuando === "cumpleanos") {
      const cumplen = await db()<{ empresa: string; persona: string }[]>`
        SELECT empresa_id AS empresa, nombre AS persona FROM contactos_empresa
         WHERE empresa_id = ANY (${miembros.map((c) => c.id)}::uuid[]) AND to_char(nacimiento, 'MM-DD') = ${hoy.slice(5)}`;
      filas.push(...cumplen.map((c) => ({ ...c, anios: null })));
    } else if (p.cuando === "aniversario") {
      for (const c of miembros) {
        const anios = c.inicio ? Number(hoy.slice(0, 4)) - Number(c.inicio.slice(0, 4)) : 0;
        if (anios > 0 && c.inicio!.slice(5) === hoy.slice(5)) filas.push({ empresa: c.id, persona: null, anios });
      }
    } else filas.push(...miembros.map((c) => ({ empresa: c.id, persona: null, anios: null })));
    for (const f of filas) {
      const r = await db()`
        INSERT INTO mensajes_programados (firma_id, plantilla_id, empresa_id, fecha, persona, anios)
        VALUES (${firmaId}, ${p.id}, ${f.empresa}, ${hoy}, ${f.persona}, ${f.anios})
        ON CONFLICT (plantilla_id, empresa_id, fecha, COALESCE(persona, '')) DO NOTHING`;
      n += r.count;
    }
  }
  return n;
}

type Enviar = (d: Envio) => Promise<Resultado>;

const primeraAdministradora = async (firmaId: string) => (await db()<{ id: string }[]>`
  SELECT usuario_id AS id FROM miembros_firma WHERE firma_id = ${firmaId} AND administrador ORDER BY creado LIMIT 1`)[0]?.id;

// Los automáticos pendientes de hoy salen por correo. Lo que no sale queda «fallo» y avisa a las administradoras.
export async function enviarAutomaticos(firmaId: string, hoy: string, enviar: Enviar): Promise<{ enviados: number; fallos: number }> {
  const total = { enviados: 0, fallos: 0 };
  const usuarioId = await primeraAdministradora(firmaId);
  if (!usuarioId) return total;
  const pendientes = await db()<{ id: string; empresa_id: string; clave: string; nombre: string; texto: string }[]>`
    SELECT m.id, m.empresa_id, p.clave, p.nombre, p.texto FROM mensajes_programados m JOIN plantillas_mensaje p ON p.id = m.plantilla_id
     WHERE m.firma_id = ${firmaId} AND m.fecha = ${hoy} AND m.estado = 'pendiente' AND p.modo = 'automatico' AND p.activo AND p.medio = 'correo'`;
  for (const m of pendientes) {
    const ref = { tipo: "programado" as const, id: m.id };
    try {
      await conEmpresa(m.empresa_id, async (tx: Tx) => {
        const correo = await correoDe(tx, m.empresa_id, ref);
        if (!correo) throw new Error("El cliente no tiene correo en su ficha.");
        const texto = armarTexto(m.texto, await datosDe(tx, m.empresa_id, ref), null);
        await registrarEnvio(tx, { empresaId: m.empresa_id, usuarioId, clave: m.clave, nombre: m.nombre, texto, destino: "correo", telefono: null, correo, ref, enlace: null, token: null });
        // Dentro de la misma operación: si el correo no sale, no queda como enviado.
        const r = await enviar({ para: correo, asunto: `${m.nombre} · Empire Tax & Legal`, titulo: m.nombre, parrafos: texto.split(/\n+/), remitente: "Empire Tax & Legal" });
        if (!r.ok) throw new Error(r.error);
      });
      total.enviados++;
    } catch (e) {
      await db()`UPDATE mensajes_programados SET estado = 'fallo', error = ${(e as Error).message.slice(0, 300)} WHERE id = ${m.id}`;
      total.fallos++;
    }
  }
  return total;
}
