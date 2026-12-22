import { db, type Tx } from "./db.ts";

// Eliminar un cliente (pendiente del plan «Rediseño por menú»): solo si no tiene facturas, documentos ni ningún otro registro de trabajo.
// Si los tiene, se inactiva. Eliminar es para siempre: se borra su ficha y su configuración, y queda anotado quién lo hizo.

export class ErrorEliminar extends Error {
  code = "P0001"; // mensajeError lo muestra tal cual
}

// Lo que es parte de la ficha o de la configuración se borra junto con el cliente. Cualquier otra tabla con registros suyos lo impide: así una
// tabla nueva queda protegida sin tener que acordarse de anotarla aquí.
const DE_LA_FICHA = new Set([
  "auditoria", "bitacora", "miembros", "cuentas", "cuentas_empresa", "impuestos", "retenciones", "obligaciones_empresa", "secuencias_ncf",
  "plantillas_tarea", "mensaje_clientes", "mensajes_programados", "unidades_negocio", "socios_empresa", "contactos_empresa", "empleados_empresa", "empleados_eventos", "sociedad_ir2", "vencimientos_empresa",
]);

// De estas solo cuenta lo que ya es trabajo: el logo es parte de la ficha, y las tareas del cronograma sin hacer y los pasos de constitución sin
// tocar los crea el sistema solo.
const SOLO_TRABAJO: Record<string, string> = {
  documentos: "entidad <> 'empresa'",
  tareas: "estado = 'hecha' OR tipo <> 'cronograma'",
  pasos_constitucion: "estado <> 'pendiente' OR documento_id IS NOT NULL",
};

// Cómo se le dice a cada cosa, en el orden en que se muestra.
const NOMBRES: Record<string, [string, string]> = {
  facturas: ["factura", "facturas"], compras: ["compra", "compras"], cobros: ["cobro", "cobros"], pagos: ["pago", "pagos"],
  documentos: ["documento", "documentos"], facturas_subidas: ["factura subida", "facturas subidas"],
  recepciones: ["documento recibido", "documentos recibidos"], declaraciones: ["declaración", "declaraciones"],
  envios_dgii: ["declaración presentada", "declaraciones presentadas"], notificaciones_pago: ["notificación de pago", "notificaciones de pago"],
  tramites: ["trámite", "trámites"], solicitudes: ["solicitud de servicio", "solicitudes de servicio"], formularios: ["formulario", "formularios"],
  citas: ["cita", "citas"], tareas: ["tarea hecha o asignada", "tareas hechas o asignadas"], gestiones: ["gestión en la bitácora", "gestiones en la bitácora"],
  mensajes_enviados: ["mensaje enviado", "mensajes enviados"], correos_enviados: ["correo enviado", "correos enviados"],
  chat_mensajes: ["mensaje en el chat", "mensajes en el chat"], chat_cliente: ["mensaje en su chat", "mensajes en su chat"],
  pasos_constitucion: ["paso de constitución avanzado", "pasos de constitución avanzados"],
  vendario_clientes: ["conexión con Vendario", "conexiones con Vendario"], asientos: ["asiento", "asientos"],
  proveedores: ["proveedor", "proveedores"], clientes: ["cliente de su facturación", "clientes de su facturación"],
  certificados_ecf: ["certificado de firma", "certificados de firma"], ecf_envios: ["comprobante electrónico", "comprobantes electrónicos"],
  saldos_registro: ["corte de saldos del balance", "cortes de saldos del balance"],
};

// Son el detalle de otra cosa de la lista (las líneas de una factura, a qué se aplicó un cobro): impiden eliminar pero no se nombran aparte.
const DETALLE = new Set([
  "lineas_asiento", "lineas_factura", "impuestos_linea_factura", "lineas_compra", "impuestos_linea_compra", "aplicaciones_cobro",
  "aplicaciones_pago", "retenciones_cobro", "retenciones_pago", "pendientes_tramite", "notas_tramite", "requisitos_tramite", "chat_cliente_lecturas",
]);

// Lo que Empire (la empresa que factura) tiene a nombre de este cliente. Su iguala o factura recurrente, sin nada emitido, se va con él.
const EN_EMPIRE: [string, [string, string]][] = [
  ["facturas", ["factura de Empire a su nombre", "facturas de Empire a su nombre"]], ["cobros", ["cobro de Empire", "cobros de Empire"]],
  ["anticipos", ["anticipo recibido", "anticipos recibidos"]], ["cargos_cliente", ["impuesto adelantado por Empire", "impuestos adelantados por Empire"]],
  ["propuestas", ["propuesta o cotización", "propuestas o cotizaciones"]], ["notas_cobro", ["nota de cobro", "notas de cobro"]],
];

const decir = (n: number, [uno, varios]: [string, string]) => `${n} ${n === 1 ? uno : varios}`;
const enEmpresa = (tx: Tx, id: string) => tx`SELECT set_config('app.empresa_id', ${id}, true)`;

type Empresa = { id: string; nombre: string; rnc: string | null; propia: boolean };

async function revisar(tx: Tx, firmaId: string, empresaId: string, bloquear: boolean): Promise<{ empresa: Empresa; motivos: string[]; enFacturacion: { id: string; empresa_id: string }[] }> {
  const [empresa] = await tx<Empresa[]>`
    SELECT e.id, e.nombre, e.rnc, (e.contabilidad_propia OR f.empresa_propia_id IS NOT DISTINCT FROM e.id) AS propia
      FROM empresas e JOIN firmas f ON f.id = e.firma_id WHERE e.id = ${empresaId} AND e.firma_id = ${firmaId} ${bloquear ? tx`FOR UPDATE OF e` : tx``}`;
  if (!empresa) throw new ErrorEliminar("Ese cliente no existe o ya se eliminó.");
  if (empresa.propia) return { empresa, motivos: ["Es una de tus empresas, no un cliente."], enFacturacion: [] };

  const motivos: string[] = [];
  const tablas = await tx<{ tabla: string }[]>`
    SELECT c.table_name AS tabla FROM information_schema.columns c JOIN information_schema.tables t USING (table_schema, table_name)
     WHERE c.table_schema = 'public' AND c.column_name = 'empresa_id' AND t.table_type = 'BASE TABLE' ORDER BY 1`;
  await enEmpresa(tx, empresaId);
  const hay = new Map<string, number>();
  for (const { tabla } of tablas) {
    if (DE_LA_FICHA.has(tabla)) continue;
    const condicion = SOLO_TRABAJO[tabla];
    const [{ n }] = await tx<{ n: number }[]>`
      SELECT count(*)::int AS n FROM ${tx(tabla)} WHERE empresa_id = ${empresaId} ${condicion ? tx.unsafe(`AND (${condicion})`) : tx``}`;
    if (n) hay.set(tabla, n);
  }
  for (const [tabla, nombre] of Object.entries(NOMBRES)) if (hay.has(tabla)) motivos.push(decir(hay.get(tabla)!, nombre));
  const otros = [...hay].filter(([tabla]) => !NOMBRES[tabla] && !DETALLE.has(tabla)).reduce((suma, [, n]) => suma + n, 0);
  if (otros) motivos.push(decir(otros, ["registro de otro trabajo", "registros de otros trabajos"]));
  if (hay.size && !motivos.length) motivos.push("registros de trabajo");

  const [{ usuarios }] = await tx<{ usuarios: number }[]>`
    SELECT count(*)::int AS usuarios FROM miembros m JOIN perfiles p ON p.id = m.perfil_id WHERE m.empresa_id = ${empresaId} AND p.para_clientes`;
  if (usuarios) motivos.push(`${decir(usuarios, ["usuario del cliente con acceso", "usuarios del cliente con acceso"])} (se quitan en Personas y accesos)`);

  // Cómo aparece en la facturación de Empire.
  const enFacturacion: { id: string; empresa_id: string }[] = [];
  const propias = await tx<{ id: string }[]>`SELECT id FROM empresas WHERE firma_id = ${firmaId} AND id <> ${empresaId}`;
  const cuenta = new Map<string, number>();
  for (const p of propias) {
    await enEmpresa(tx, p.id);
    const filas = await tx<{ id: string }[]>`SELECT id FROM clientes WHERE empresa_id = ${p.id} AND empresa_vinculada_id = ${empresaId}`;
    for (const fila of filas) {
      enFacturacion.push({ id: fila.id, empresa_id: p.id });
      for (const [tabla] of EN_EMPIRE) {
        const [{ n }] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM ${tx(tabla)} WHERE empresa_id = ${p.id} AND cliente_id = ${fila.id}`;
        cuenta.set(tabla, (cuenta.get(tabla) ?? 0) + n);
      }
    }
  }
  for (const [tabla, nombre] of EN_EMPIRE) if (cuenta.get(tabla)) motivos.push(decir(cuenta.get(tabla)!, nombre));
  return { empresa, motivos, enFacturacion };
}

// Qué impide eliminarlo (lista vacía: se puede).
export const revisarEliminacion = (firmaId: string, empresaId: string) =>
  db().begin(async (tx) => {
    const { empresa, motivos } = await revisar(tx, firmaId, empresaId, false);
    return { nombre: empresa.nombre, motivos };
  }) as Promise<{ nombre: string; motivos: string[] }>;

const igual = (a: string, b: string) => a.trim().replace(/\s+/g, " ").toLocaleLowerCase("es") === b.trim().replace(/\s+/g, " ").toLocaleLowerCase("es");

// `confirmacion`: el nombre del cliente escrito por quien lo elimina.
export const eliminarCliente = (firmaId: string, empresaId: string, usuarioId: string, confirmacion: string) =>
  db().begin(async (tx) => {
    await tx`SELECT set_config('app.usuario_id', ${usuarioId}, true)`;
    // Con la empresa bloqueada, nadie puede agregarle algo mientras se revisa y se borra.
    const { empresa, motivos, enFacturacion } = await revisar(tx, firmaId, empresaId, true);
    if (motivos.length) throw new ErrorEliminar(`No se puede eliminar: tiene ${motivos.join(", ")}. Inactívalo.`);
    if (!igual(confirmacion, empresa.nombre)) throw new ErrorEliminar("Escribe el nombre del cliente tal como aparece para confirmar.");
    for (const c of enFacturacion) {
      await enEmpresa(tx, c.empresa_id);
      await tx`DELETE FROM clientes WHERE id = ${c.id} AND empresa_id = ${c.empresa_id}`;
    }
    await enEmpresa(tx, empresaId);
    await tx`UPDATE miembros_firma SET clientes = array_remove(clientes, ${empresaId}::uuid) WHERE firma_id = ${firmaId} AND ${empresaId}::uuid = ANY (clientes)`;
    await tx`INSERT INTO clientes_eliminados (firma_id, empresa_id, nombre, rnc, eliminado_por) VALUES (${firmaId}, ${empresaId}, ${empresa.nombre}, ${empresa.rnc}, ${usuarioId})`;
    await tx`DELETE FROM empresas WHERE id = ${empresaId}`;
    return empresa.nombre;
  }) as Promise<string>;

export const clientesEliminados = (firmaId: string) => db()<{ nombre: string; rnc: string | null; por: string | null; en: Date }[]>`
  SELECT c.nombre, c.rnc, u.nombre AS por, c.eliminado_en AS en FROM clientes_eliminados c LEFT JOIN usuarios u ON u.id = c.eliminado_por
   WHERE c.firma_id = ${firmaId} ORDER BY c.eliminado_en DESC LIMIT 50`;
