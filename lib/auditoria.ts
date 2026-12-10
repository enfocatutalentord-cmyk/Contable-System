import type { Tx } from "./db";
import { verMonto } from "./montos.ts";

export type Cambio = {
  id: number; tabla: string; registro_id: string | null; padre_id: string | null; accion: "insert" | "update" | "delete";
  antes: Record<string, unknown> | null; despues: Record<string, unknown> | null; fecha: Date; usuario: string | null;
};

export const TABLAS: Record<string, string> = {
  asientos: "Asiento", lineas_asiento: "Línea de asiento", cuentas: "Cuenta", empresas: "Empresa", miembros: "Acceso",
  documentos: "Documento", cuentas_empresa: "Configuración de cuentas", clientes: "Cliente", servicios: "Servicio",
  secuencias_ncf: "Rango de NCF", facturas: "Comprobante", lineas_factura: "Línea de comprobante", cobros: "Cobro",
  aplicaciones_cobro: "Aplicación de cobro", impuestos: "Impuesto", retenciones: "Retención", obligaciones_empresa: "Obligación fiscal",
  impuestos_linea_factura: "Impuesto de línea", retenciones_cobro: "Retención del cobro", proveedores: "Proveedor", compras: "Compra",
  lineas_compra: "Línea de compra", impuestos_linea_compra: "Impuesto de línea de compra", pagos: "Pago", aplicaciones_pago: "Aplicación de pago",
  retenciones_pago: "Retención del pago", recepciones: "Documento recibido", envios_dgii: "Envío a la DGII",
  estados_manuales: "Estados financieros a mano", acuerdos_cliente: "Acuerdo de iguala", aumentos_iguala: "Aumento de iguala", cobros_ir2: "IR-2 cobrado", mensualidades_sistema: "Mensualidad del sistema", analisis_datos: "Datos del análisis financiero", analisis_observaciones: "Observaciones del análisis",
  anticipos: "Anticipo", aprobaciones: "Solicitud de aprobación", auditoria_hallazgos: "Hallazgo de auditoría", auditoria_pasos: "Paso de auditoría",
  auditorias: "Auditoría", cargos_cliente: "Cargo al cliente", contactos_empresa: "Contacto", conteos_inventario: "Conteo de inventario",
  correos_enviados: "Correo enviado", cuentas_bancarias: "Cuenta bancaria", declaraciones: "Declaración", deudas_presupuesto: "Deuda del presupuesto",
  documentos_generados: "Documento generado", empleados_empresa: "Empleado", enlaces_documento: "Enlace compartido", facturas_recurrentes: "Factura recurrente",
  facturas_subidas: "Factura subida", formularios: "Formulario en línea", gastos_pendientes: "Gasto pendiente", gestiones: "Gestión de la bitácora",
  importaciones_banco: "Importación del banco", lineas_propuesta: "Línea de propuesta", liquidaciones_socia: "Liquidación de la socia",
  mensajes_enviados: "Mensaje enviado", metas_ahorro: "Meta de ahorro", notas_cobro: "Nota de cobro", notas_tramite: "Nota de trámite", notificaciones_pago: "Notificación de pago",
  pasos_constitucion: "Paso de constitución", pendientes_tramite: "Paso de trámite", requisitos_tramite: "Requisito de trámite", plantillas_asiento: "Asiento frecuente", precios_servicio: "Precio del servicio",
  presupuesto_categorias: "Categoría del presupuesto", presupuesto_montos: "Monto del presupuesto", propuestas: "Propuesta", proyecciones_fiscales: "Proyección fiscal",
  reportes_mensuales: "Reporte mensual", requisitos_servicio: "Requisito del servicio", requisitos_solicitud: "Requisito del trabajo",
  revisiones_compra: "Revisión de compra", saldos_registro: "Saldos del balance", salidas: "Salida de dinero", sociedad_ir2: "Datos de la sociedad (IR-2)",
  socios_empresa: "Socio", solicitudes: "Solicitud", tramites: "Trámite", unidades_negocio: "Unidad de negocio", vencimientos_empresa: "Documento que vence",
  vendario_mapeo: "Cuentas de Vendario", verificaciones_iguala: "Verificación de iguala",
};

export const ACCIONES = { insert: "Creó", update: "Modificó", delete: "Eliminó" } as const;

const CAMPOS: Record<string, string> = {
  seguimiento: "Fecha de seguimiento", promesa: "Prometió pagar", hecha_en: "Hecha el", tipo_cliente: "Tipo de cliente", como_llego: "Cómo llegó", referido_por: "Referido por", dia_pago: "Día de pago", dia_facturacion: "Día de facturación",
  cambios: "Cambios de monto programados", clase_legal: "Qué documento es",
  estado: "Estado", fecha: "Fecha", concepto: "Concepto", referencia: "Referencia", numero: "Número", debe: "Debe", haber: "Haber",
  descripcion: "Descripción", cuenta_id: "Cuenta", nombre: "Nombre", codigo: "Código", activa: "Activa", de_detalle: "De detalle",
  fecha_bloqueo: "Cerrado hasta", rnc: "RNC", regimen: "Régimen", actividad_economica: "Actividad", direccion: "Dirección",
  telefono: "Teléfono", correo: "Correo", mes_cierre: "Mes de cierre", requiere_aprobacion: "Requiere aprobación",
  nombre_comercial: "Nombre comercial", perfil_id: "Perfil", eliminado: "Eliminado", motivo_anulacion: "Motivo de anulación",
  tipo_identificacion: "Tipo de identificación", inicio_operaciones: "Inicio de operaciones", total: "Total", anulada: "Anulada",
  origen: "Origen", responsable_id: "Responsable", tipo_ingreso: "Tipo de ingreso", formato: "Formato", periodo: "Período", nombre_comercial_firma: "Firma", administrador: "Administrador",
  tasa: "Tasa", impuesto: "Impuesto", activo: "Activo", nota: "Nota", vigente_desde: "Vigente desde", vigente_hasta: "Vigente hasta",
  cuenta_ventas_id: "Cuenta en ventas", cuenta_compras_id: "Cuenta en compras", cuenta_por_terceros_id: "Cuenta cuando nos retienen",
  cuenta_a_terceros_id: "Cuenta cuando retenemos", codigo_606: "Tipo en el 606", clave: "Obligación", tipo_persona: "Tipo de contribuyente",
  tipo_comprobante: "Comprobante", tipo_gasto: "Tipo de gasto (606)", itbis_al_costo: "ITBIS al costo", clase: "Bien o servicio",
  pagado: "Pagado", forma_pago: "Forma de pago", registrada_en: "Registrada", del_exterior: "Del exterior", proveedor_id: "Proveedor", uso: "Para qué es", uso_nota: "Detalle del uso", registrada: "Ya estaba registrada",
  ncf: "NCF", ncf_vence: "NCF válido hasta", tipo_ncf: "Comprobante", subtotal: "Subtotal", itbis: "ITBIS", otros_impuestos: "Otros impuestos", otros: "Otros impuestos",
  cliente_id: "Cliente", vence: "Vence", moneda: "Moneda", cantidad: "Cantidad", precio: "Precio", monto: "Monto", recibido: "Recibido",
  emitida_en: "Emitida", ncf_predeterminado: "Comprobante habitual", dias_credito: "Días de crédito", impuesto_id: "Impuesto",
  contribuye_itbis: "Contribuyente de ITBIS", agente_retencion: "Agente de retención", emisor_ecf: "Emisor e-CF", ecf_desde: "e-CF desde", descuento: "Descuento", descuento_estado: "Estado del descuento", descuento_motivo: "Motivo del descuento",
  ecf_via: "Emite e-CF por", ecf_proveedor: "Proveedor de e-CF", ecf_codigo: "Código de seguridad", ecf_firmada: "Fecha de firma", ncf_externo: "NCF hecho fuera",
};

// Campos técnicos que no aportan al leer el historial.
const RUIDO = new Set(["id", "empresa_id", "creado", "creado_por", "modificado_por", "modificado_en", "aprobado_por", "aprobado_en",
  "anulado", "anulado_por", "anulado_en", "orden", "asiento_id", "sha256", "subido_por", "subido_en", "eliminado_por", "eliminado_en",
  "firma_id", "creada", "padre_id", "nivel", "tipo", "revierte_a", "usuario_id", "factura_id", "linea_id", "cobro_id",
  "emitida_por", "registrada_por", "compra_id", "pago_id", "compra_origen_id", "cuenta_ingreso_id", "servicio_id", "retencion_id", "cuenta_destino_id"]);

export type Nombres = Record<string, string>;

const MONTOS = new Set(["debe", "haber", "total", "subtotal", "itbis", "monto", "recibido", "precio"]);

function valor(v: unknown, nombres: Nombres = {}, campo = ""): string {
  if (v === null || v === undefined || v === "") return "—";
  if (MONTOS.has(campo) && (typeof v === "number" || typeof v === "string") && !Number.isNaN(Number(v))) return verMonto(String(v));
  if (typeof v === "string" && nombres[v]) return nombres[v];
  if (typeof v === "boolean") return v ? "sí" : "no";
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) return new Date(v).toLocaleString("es-DO", { timeZone: "America/Santo_Domingo" });
  if (typeof v === "object") return resumir(v, nombres);
  return String(v);
}

// Un dato guardado como lista o como grupo de campos: «campo: valor; campo: valor», sin los vacíos y sin alargarse.
function resumir(v: object, nombres: Nombres): string {
  const partes = Array.isArray(v)
    ? v.map((x) => valor(x, nombres)).filter((x) => x !== "—")
    : Object.entries(v).map(([k, x]) => [CAMPOS[k] ?? k.replace(/_/g, " "), valor(x, nombres, k)]).filter(([, x]) => x !== "—").map(([k, x]) => `${k}: ${x}`);
  const t = partes.join(Array.isArray(v) ? ", " : "; ");
  return !t ? "—" : t.length > 200 ? `${t.slice(0, 200)}…` : t;
}

// Lista legible de lo que cambió: «Concepto: antes → después».
export function describir(c: Cambio, nombres: Nombres = {}): string[] {
  const a = c.antes ?? {};
  const d = c.despues ?? {};
  if (c.accion === "update") {
    const cambios = Object.keys(d)
      .filter((k) => !RUIDO.has(k) && JSON.stringify(a[k]) !== JSON.stringify(d[k]))
      .map((k) => `${CAMPOS[k] ?? k}: ${valor(a[k], nombres, k)} → ${valor(d[k], nombres, k)}`);
    return cambios.length ? cambios : ["Guardado sin cambios de contenido"];
  }
  const fila = c.accion === "insert" ? d : a;
  return Object.keys(fila)
    .filter((k) => !RUIDO.has(k) && fila[k] !== null && fila[k] !== "" && fila[k] !== false && !(k.match(/^(debe|haber)$/) && Number(fila[k]) === 0))
    .slice(0, 6)
    .map((k) => `${CAMPOS[k] ?? k}: ${valor(fila[k], nombres, k)}`);
}

export type Filtros = { desde?: string; hasta?: string; usuario?: string; tabla?: string; accion?: string; registro?: string };

export async function historial(tx: Tx, f: Filtros, limite = 200): Promise<Cambio[]> {
  return tx<Cambio[]>`
    SELECT h.id, h.tabla, h.registro_id, h.padre_id, h.accion, h.antes, h.despues, h.fecha, u.nombre AS usuario
      FROM auditoria h LEFT JOIN usuarios u ON u.id = h.usuario_id
     WHERE (${f.desde ?? null}::date IS NULL OR h.fecha >= ${f.desde ?? null}::date)
       AND (${f.hasta ?? null}::date IS NULL OR h.fecha < ${f.hasta ?? null}::date + 1)
       AND (${f.usuario ?? null}::uuid IS NULL OR h.usuario_id = ${f.usuario ?? null}::uuid)
       AND (${f.tabla ?? null}::text IS NULL OR h.tabla = ${f.tabla ?? null})
       AND (${f.accion ?? null}::text IS NULL OR h.accion = ${f.accion ?? null})
       AND (${f.registro ?? null}::text IS NULL OR h.registro_id = ${f.registro ?? null} OR h.padre_id = ${f.registro ?? null})
     ORDER BY h.fecha DESC, h.id DESC
     LIMIT ${limite}`;
}

// Nombres legibles de cuentas y perfiles de la empresa, para el historial.
export async function nombresHistorial(tx: Tx): Promise<Nombres> {
  const filas = await tx<{ id: string; nombre: string }[]>`
    SELECT id::text, codigo || ' · ' || nombre AS nombre FROM cuentas
    UNION ALL SELECT id::text, nombre FROM perfiles
    UNION ALL SELECT id::text, nombre FROM clientes
    UNION ALL SELECT id::text, nombre FROM impuestos
    UNION ALL SELECT id::text, nombre FROM retenciones
    UNION ALL SELECT id::text, nombre FROM servicios
    UNION ALL SELECT id::text, nombre FROM proveedores`;
  return Object.fromEntries(filas.map((f) => [f.id, f.nombre]));
}
