import { arranqueDeEmpresa } from "./arranque.ts";
import { conEmpresa, db } from "./db.ts";
import { periodoDe, sumarMeses } from "./igualas.ts";
import { prepararIgualas, type Preparacion } from "./igualas-db.ts";
import { revisarSuspensiones } from "./suspensiones.ts";

// Reconstrucción 3a: las igualas se preparan solas, sin que nadie abra una pantalla. Corre cada madrugada (tarea programada de Vercel) y,
// por si esa tarea no corre, la primera vez del día que alguien del equipo usa el sistema. Prepararlas dos veces no repite facturas.

// Prepara lo que toca hoy en la empresa que factura. Si el día de facturación de alguien pasó sin que corriera (por ejemplo, el 30 se cayó),
// lo recupera. Devuelve null si ya se había hecho hoy y no se pidió repetir.
export async function generarDelDia(propiaId: string, usuarioId: string, hoy: string, repetir = false): Promise<Preparacion | null> {
  return conEmpresa(propiaId, async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${`igualas:${propiaId}`}))`;
    if (!repetir && (await tx`SELECT 1 FROM generaciones_igualas WHERE fecha = ${hoy}`).length) return null;
    const arranque = await arranqueDeEmpresa(tx);
    const [{ ultima }] = await tx<{ ultima: string | null }[]>`
      SELECT to_char(max(fecha), 'YYYY-MM-DD') AS ultima FROM generaciones_igualas WHERE fecha < ${hoy}`;
    const datos = { empresaId: propiaId, usuarioId, hoy, soloHastaHoy: true };
    const periodo = periodoDe(hoy);
    // 3b: antes de preparar, quién queda suspendido hoy (no se le factura) y quién ya pagó.
    const suspensiones = await revisarSuspensiones(tx, { empresaId: propiaId, usuarioId, hoy });
    // El mes pasado solo recupera lo que ya existía entonces y que ninguna preparación alcanzó a cubrir.
    const atrasadas = await prepararIgualas(tx, {
      ...datos, periodo: sumarMeses(periodo, -1),
      soloSi: (fecha, creado) => creado <= fecha && (!arranque || fecha >= arranque) && (!ultima || ultima < fecha),
    });
    const delMes = await prepararIgualas(tx, { ...datos, periodo });
    const r: Preparacion = { ...delMes, creadas: atrasadas.creadas + delMes.creadas, errores: [...suspensiones.errores, ...atrasadas.errores, ...delMes.errores] };
    await tx`
      INSERT INTO generaciones_igualas (empresa_id, fecha, creadas, errores) VALUES (${propiaId}, ${hoy}, ${r.creadas}, ${tx.json(r.errores)})
      ON CONFLICT (empresa_id, fecha) DO UPDATE
        SET creadas = generaciones_igualas.creadas + EXCLUDED.creadas, errores = EXCLUDED.errores, ejecutada = now()`;
    return r;
  });
}

// La empresa que factura de la firma y la administradora a cuyo nombre quedan los borradores (las facturas necesitan un autor).
async function quienFactura(firmaId?: string) {
  return db()<{ propia: string; usuario: string }[]>`
    SELECT f.empresa_propia_id AS propia, a.usuario_id AS usuario
      FROM firmas f
      JOIN LATERAL (SELECT m.usuario_id FROM miembros_firma m WHERE m.firma_id = f.id AND m.administrador
                     ORDER BY m.sin_negocio, m.creado LIMIT 1) a ON true
     WHERE f.empresa_propia_id IS NOT NULL AND f.suspendida_en IS NULL ${firmaId ? db()`AND f.id = ${firmaId}` : db()``}`;
}

export async function generarDeFirma(firmaId: string, hoy: string): Promise<void> {
  const [f] = await quienFactura(firmaId);
  if (f) await generarDelDia(f.propia, f.usuario, hoy);
}

// La tarea programada: todas las firmas. Una que falle no detiene a las demás.
export async function generarTodas(hoy: string): Promise<{ firmas: number; creadas: number; errores: number }> {
  const total = { firmas: 0, creadas: 0, errores: 0 };
  for (const f of await quienFactura()) {
    total.firmas++;
    try {
      const r = await generarDelDia(f.propia, f.usuario, hoy, true);
      total.creadas += r?.creadas ?? 0;
      total.errores += r?.errores.length ?? 0;
    } catch (e) {
      console.error("No se prepararon las igualas de", f.propia, e);
      total.errores++;
    }
  }
  return total;
}
