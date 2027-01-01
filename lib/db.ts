import postgres from "postgres";

export type Tx = postgres.TransactionSql;

const global = globalThis as unknown as { _sql?: postgres.Sql };

// La base guarda en UTC. Toda la aplicación le pide la hora dominicana: así «hoy» (current_date) y el día de una marca de tiempo son los de RD
// también después de las 8 p. m.; antes, lo hecho de noche quedaba con la fecha del día siguiente (y el último día, en el mes siguiente).
const ZONA = "America/Santo_Domingo";

// Conexión con el usuario dueño de la base. Solo para lo que no pertenece a una empresa
// (registro, sesiones, «mis empresas»). Todo lo contable va por conEmpresa().
export function db(): postgres.Sql {
  if (!global._sql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("Falta DATABASE_URL");
    // prepare: false para funcionar detrás del pooler de Neon (modo transacción).
    global._sql = postgres(url, { max: 5, prepare: false, onnotice: () => {}, connection: { TimeZone: ZONA } });
  }
  return global._sql;
}

// Usuario de la sesión, para que el historial de cambios sepa quién hizo cada cosa.
async function usuarioEnCurso(): Promise<string> {
  try {
    const { usuarioActual } = await import("./auth");
    return (await usuarioActual())?.id ?? "";
  } catch {
    return ""; // fuera de una solicitud web (pruebas, scripts)
  }
}

// Corre fn dentro de una transacción atada a una empresa: la base solo deja ver y escribir sus datos.
export async function conEmpresa<T>(empresaId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const usuarioId = await usuarioEnCurso();
  return db().begin(async (tx) => {
    await tx`SELECT set_config('app.empresa_id', ${empresaId}, true), set_config('app.usuario_id', ${usuarioId}, true), set_config('TimeZone', ${ZONA}, true)`;
    await tx`SET LOCAL ROLE contable_app`;
    return fn(tx);
  }) as Promise<T>;
}

// Una sola transacción que toca dos empresas a la vez (por ejemplo, el pago de un impuesto del cliente que Empire adelanta y su cargo en la empresa
// propia). Corre con el rol de la aplicación y `en(empresaId)` cambia la empresa activa: cada consulta ve solo los datos de la empresa en turno.
export async function conEmpresas<T>(fn: (tx: Tx, en: (empresaId: string) => Promise<void>) => Promise<T>): Promise<T> {
  const usuarioId = await usuarioEnCurso();
  return db().begin(async (tx) => {
    await tx`SELECT set_config('app.usuario_id', ${usuarioId}, true), set_config('TimeZone', ${ZONA}, true)`;
    await tx`SET LOCAL ROLE contable_app`;
    return fn(tx, async (empresaId) => { await tx`SELECT set_config('app.empresa_id', ${empresaId}, true)`; });
  }) as Promise<T>;
}

// Transacción con el usuario de conexión (para firma, equipo y accesos), registrando quién hace el cambio.
export async function conUsuario<T>(usuarioId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db().begin(async (tx) => {
    await tx`SELECT set_config('app.usuario_id', ${usuarioId}, true), set_config('TimeZone', ${ZONA}, true)`;
    return fn(tx);
  }) as Promise<T>;
}

// Mensaje legible para errores que vienen de las reglas de la base.
// Reconstrucción 4a: quien autoriza el presupuesto ve el detalle de lo que no alcanza y, si lo pide, lo sube al registrar (solo en esta
// transacción). Los demás solo ven que le pidan a Patricia agregarlo.
export const autorizaPresupuesto = async (tx: Tx, autoriza: boolean, fd?: FormData | null) => {
  if (autoriza) await tx`SELECT set_config('app.presupuesto', ${fd?.get("subir_presupuesto") ? "subir" : "ver"}, true)`;
};

// Reconstrucción 3b: deja pasar, solo en esta transacción, una solicitud o un trámite de un cliente suspendido (la base no deja los demás).
export const permitirSuspendido = (tx: Tx) => tx`SELECT set_config('app.suspendido_autorizado', '1', true)`;

export function mensajeError(e: unknown): string {
  if (e && typeof e === "object" && "code" in e) {
    const err = e as { code?: string; message?: string; constraint_name?: string };
    if (err.code === "23514" || err.code === "P0001") return err.message ?? "Operación no válida";
    if (err.code === "23505") return "Ya existe un registro con ese código";
  }
  console.error(e);
  return "No se pudo completar la operación. Intenta de nuevo.";
}
