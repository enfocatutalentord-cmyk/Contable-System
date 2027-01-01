import { db, type Tx } from "./db.ts";
import { LISTA_P01 } from "./lista-p01.ts";

// Fase 2, entrega 13c: la guía para dejar lista una firma nueva, y las plantillas de arranque. Nada se guarda aparte: cada paso se da por
// hecho mirando lo que ya está cargado.

export type Conteos = {
  rnc: boolean; marca: boolean; clientes: number; sinTipo: number; servicios: number; sinPrecio: number; fijos: number; fijosSinIguala: number;
  tiposSolicitud: number; tiposTramite: number; equipo: number;
};
export type Paso = { clave: string; titulo: string; hecho: boolean; opcional: boolean; detalle: string; enlace: string; boton: string };

const n = (c: number, uno: string, varios: string) => `${c} ${c === 1 ? uno : varios}`;

export function armarPasos(c: Conteos, firmaId: string, propia: string | null): Paso[] {
  const f = `/firma/${firmaId}`, e = propia ? `/e/${propia}` : null;
  const sinEmpresa = `${f}/clientes/configuracion#datos-firma`;
  const paso = (clave: string, titulo: string, hecho: boolean, detalle: string, enlace: string, boton: string, opcional = false): Paso =>
    ({ clave, titulo, hecho, opcional, detalle, enlace, boton });
  return [
    paso("datos", "Datos de la firma", c.rnc && !!propia, c.rnc ? "Nombre y RNC puestos." : "Falta el RNC: sin él no se puede facturar.", sinEmpresa, "Completar los datos"),
    paso("marca", "Logo y colores", c.marca, c.marca ? "La firma ya usa su propia marca." : "Se ve la marca de Empire hasta que pongas la tuya.", `${f}/clientes/configuracion#marca`, "Poner logo y colores", true),
    paso("clientes", "Clientes", c.clientes > 0, c.clientes ? `${n(c.clientes, "cliente cargado", "clientes cargados")}.` : "Súbelos todos juntos desde un Excel.", `${f}/clientes/importar`, "Importar desde Excel"),
    paso("tipo", "Tipo de cada cliente", c.clientes > 0 && c.sinTipo === 0, c.sinTipo ? `A ${n(c.sinTipo, "cliente le falta", "clientes les falta")} el tipo.` : c.clientes ? "Todos tienen su tipo." : "Primero carga los clientes.", `${f}/clientes?tipo=sin_tipo`, "Marcar el tipo"),
    paso("servicios", "Servicios y precios", c.servicios > 0 && c.sinPrecio === 0, !c.servicios ? "El catálogo está vacío." : c.sinPrecio ? `${n(c.sinPrecio, "servicio no tiene", "servicios no tienen")} precio.` : "Todos los servicios tienen precio.", e ? `${e}/servicios` : sinEmpresa, "Abrir el catálogo"),
    paso("igualas", "Igualas y lo que incluye cada una", c.clientes > 0 && c.sinTipo === 0 && c.fijosSinIguala === 0, c.fijosSinIguala ? `${n(c.fijosSinIguala, "cliente fijo no tiene", "clientes fijos no tienen")} su iguala.` : c.fijos ? "Cada cliente fijo tiene la suya." : c.clientes && !c.sinTipo ? "No hay clientes fijos." : "Primero marca el tipo de cada cliente.", e ? `${e}/igualas` : sinEmpresa, "Abrir las igualas"),
    paso("solicitudes", "Tipos de solicitud y de trámite", c.tiposSolicitud > 0 && c.tiposTramite > 0, `${n(c.tiposSolicitud, "tipo de solicitud", "tipos de solicitud")} y ${n(c.tiposTramite, "de trámite", "de trámite")}. Ahí se escribe lo que se le pide al cliente.`, `${f}/tipos-solicitud`, "Revisar los tipos"),
    paso("equipo", "Tu equipo", c.equipo > 1, c.equipo > 1 ? `${c.equipo} personas en el equipo.` : "Solo estás tú.", `${f}/equipo`, "Agregar personas", true),
  ];
}

export async function conteosDe(firmaId: string, propia: string | null): Promise<Conteos> {
  const [c] = await db()<Conteos[]>`
    WITH cli AS (SELECT id, tipo_cliente FROM empresas WHERE firma_id = ${firmaId} AND NOT contabilidad_propia AND estado_cliente = 'activo')
    SELECT (f.rnc IS NOT NULL) AS rnc, (f.marca_logo IS NOT NULL OR f.marca_color IS NOT NULL) AS marca,
           (SELECT count(*) FROM cli)::int AS clientes,
           (SELECT count(*) FROM cli WHERE tipo_cliente IS NULL)::int AS "sinTipo",
           (SELECT count(*) FROM servicios s WHERE s.empresa_id = ${propia} AND s.activo)::int AS servicios,
           (SELECT count(*) FROM servicios s WHERE s.empresa_id = ${propia} AND s.activo AND COALESCE(s.precio, 0) = 0
               AND NOT EXISTS (SELECT 1 FROM precios_servicio p WHERE p.servicio_id = s.id))::int AS "sinPrecio",
           (SELECT count(*) FROM cli WHERE tipo_cliente = 'iguala')::int AS fijos,
           (SELECT count(*) FROM cli WHERE tipo_cliente = 'iguala' AND NOT EXISTS (
               SELECT 1 FROM acuerdos_cliente a JOIN clientes k ON k.id = a.cliente_id
                WHERE a.empresa_id = ${propia} AND a.activo AND k.empresa_vinculada_id = cli.id))::int AS "fijosSinIguala",
           (SELECT count(*) FROM tipos_solicitud t WHERE t.firma_id = f.id AND t.activo)::int AS "tiposSolicitud",
           (SELECT count(*) FROM plantillas_tramite t WHERE t.firma_id = f.id AND t.activo)::int AS "tiposTramite",
           (SELECT count(*) FROM miembros_firma m WHERE m.firma_id = f.id AND (m.administrador OR NOT EXISTS (
               SELECT 1 FROM miembros mi JOIN perfiles p ON p.id = mi.perfil_id WHERE mi.usuario_id = m.usuario_id AND p.para_clientes)))::int AS equipo
      FROM firmas f WHERE f.id = ${firmaId}`;
  return c;
}

// Los nombres de los servicios más comunes de una firma contable, sin precios: cada firma pone los suyos. Solo para un catálogo vacío.
export async function cargarServiciosDeArranque(tx: Tx, empresaId: string, hoy: string): Promise<number> {
  const [hay] = await tx`SELECT 1 FROM servicios WHERE empresa_id = ${empresaId} LIMIT 1`;
  if (hay) return 0;
  const [itbis] = await tx<{ id: string }[]>`
    SELECT id FROM impuestos WHERE tipo = 'itbis' AND tasa = 18 AND activo AND vigente_desde <= ${hoy} AND (vigente_hasta IS NULL OR vigente_hasta >= ${hoy})
     ORDER BY vigente_desde DESC LIMIT 1`;
  let creados = 0;
  for (const [grupo, filas] of Object.entries(LISTA_P01)) {
    for (const [nombre] of filas) {
      await tx`INSERT INTO servicios (empresa_id, nombre, precio, impuesto_id, grupo) VALUES (${empresaId}, ${nombre}, 0, ${itbis?.id ?? null}, ${grupo})`;
      creados++;
    }
  }
  return creados;
}

// Tipos de solicitud para empezar: solo el nombre. Lo que se le pide al cliente lo escribe cada firma. Solo si nunca se creó ninguno.
export const TIPOS_DE_ARRANQUE = [
  "Activación de RNC", "Declaración anual IR-2", "Declaración anual IR-1", "Cálculo de prestaciones laborales", "Preparación de nómina",
  "Inscripción en la TSS", "Constitución de empresa", "Levantamiento contable", "Acuerdo de pago con la DGII", "Registro de nombre comercial",
];

export async function cargarTiposDeArranque(firmaId: string, usuarioId: string): Promise<number> {
  return db().begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${"arranque:" + firmaId}))`;
    const [hay] = await tx`SELECT 1 FROM tipos_solicitud WHERE firma_id = ${firmaId} LIMIT 1`;
    if (hay) return 0;
    for (const nombre of TIPOS_DE_ARRANQUE) {
      await tx`INSERT INTO tipos_solicitud (firma_id, nombre, requisitos, creado_por) VALUES (${firmaId}, ${nombre}, ${tx.json([])}, ${usuarioId})`;
    }
    return TIPOS_DE_ARRANQUE.length;
  }) as Promise<number>;
}
