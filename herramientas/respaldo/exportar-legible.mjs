// Respaldo LEGIBLE: un Excel con los datos importantes (empresas, socios, contactos, empleados, usuarios, facturas y la lista de documentos)
// y una carpeta por cliente con todos sus documentos subidos, tal como se ven en el expediente. No depende de cómo esté hecho el sistema:
// sirve para consultar o reconstruir aunque cambie el código.
//
// Uso (PowerShell, en la carpeta del proyecto; la dirección es la DIRECTA de Neon, con el usuario dueño de la base):
//   $env:DATABASE_URL = "postgresql://..."
//   node herramientas/respaldo/exportar-legible.mjs "D:\Respaldos-Empire"
//   Remove-Item Env:\DATABASE_URL
// Solo LEE la base: no cambia nada.
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import postgres from "postgres";

// La dirección puede venir sola, entre comillas o dentro de "psql '...'": se busca y se limpia.
const url = (process.env.DATABASE_URL ?? "").match(/postgres(?:ql)?:\/\/[^\s'"`]+/)?.[0];
if (!url) {
  console.error("Falta DATABASE_URL, o no contiene una dirección de PostgreSQL (la dirección de conexión directa de Neon, que empieza con postgresql://).");
  process.exit(1);
}
if (url.includes("-pooler")) {
  console.error("Esa es la conexión con 'pooler'. Hace falta la DIRECTA: en Neon, quita la casilla 'Connection pooling' y copia otra vez.");
  process.exit(1);
}
const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {} });

const ahora = new Date();
const pad = (n) => String(n).padStart(2, "0");
const marca = `${ahora.getFullYear()}${pad(ahora.getMonth() + 1)}${pad(ahora.getDate())}-${pad(ahora.getHours())}${pad(ahora.getMinutes())}`;
const raiz = path.join(path.resolve(process.argv[2] ?? "respaldos"), `respaldo-legible-${marca}`);
mkdirSync(raiz, { recursive: true });

// ───── utilidades ─────
const limpiar = (texto, largo = 80) =>
  String(texto ?? "sin nombre").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "").slice(0, largo) || "sin nombre";
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const valor = (v) => (typeof v === "boolean" ? (v ? "Sí" : "No") : v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : v);
// Cada consulta dentro de la empresa, para que las reglas de aislamiento dejen ver sus filas. OJO: el usuario dueño de la base se salta esas reglas
// (ve las filas de todas las empresas), así que cada consulta además filtra por empresa_id; si no, cada empresa recibiría los datos de todas.
const enEmpresa = (id, fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${id}, true)`;
  return fn(tx);
});

const libro = new ExcelJS.Workbook();
libro.creator = "Respaldo del sistema contable";
function hoja(nombre, columnas, filas) {
  const h = libro.addWorksheet(nombre);
  h.columns = columnas.map(([titulo, clave]) => ({ header: titulo, key: clave, width: Math.min(48, Math.max(12, titulo.length + 2)) }));
  for (const f of filas) h.addRow(Object.fromEntries(columnas.map(([, clave]) => [clave, valor(f[clave])])));
  h.getRow(1).font = { bold: true };
  h.views = [{ state: "frozen", ySplit: 1 }];
  h.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columnas.length } };
  for (const col of h.columns) {
    let ancho = col.header.length;
    col.eachCell({ includeEmpty: false }, (c) => { ancho = Math.max(ancho, Math.min(60, String(c.value ?? "").length)); });
    col.width = Math.min(60, ancho + 2);
  }
}

const errores = [];
const aviso = (m) => { errores.push(m); console.warn("  AVISO:", m); };

try {
  // ───── firmas y empresas ─────
  const firmas = (await sql`SELECT to_jsonb(f) AS d FROM firmas f ORDER BY f.nombre`).map((r) => r.d);
  const nombreFirma = new Map(firmas.map((f) => [f.id, f.nombre]));
  const empresas = (await sql`SELECT to_jsonb(e) AS d, u.nombre AS responsable FROM empresas e LEFT JOIN usuarios u ON u.id = e.responsable_id ORDER BY e.nombre`)
    .map((r) => ({ ...r.d, responsable: r.responsable, firma: nombreFirma.get(r.d.firma_id) ?? "" }));
  console.log(`Firmas: ${firmas.length}. Empresas: ${empresas.length}.`);

  // ───── usuarios y accesos (sin contraseñas ni códigos de seguridad) ─────
  const usuarios = await sql`
    SELECT f.nombre AS firma, u.nombre, u.email AS correo, mf.administrador, u.correo_verificado, (u.dos_pasos_secreto IS NOT NULL) AS dos_pasos
      FROM miembros_firma mf JOIN usuarios u ON u.id = mf.usuario_id JOIN firmas f ON f.id = mf.firma_id ORDER BY f.nombre, u.nombre`;
  const accesos = await sql`
    SELECT e.nombre AS empresa, u.nombre AS persona, u.email AS correo, p.nombre AS rol, p.para_clientes
      FROM miembros m JOIN usuarios u ON u.id = m.usuario_id JOIN empresas e ON e.id = m.empresa_id LEFT JOIN perfiles p ON p.id = m.perfil_id
     ORDER BY e.nombre, u.nombre`;

  // ───── por empresa: socios, contactos, empleados, facturas y documentos ─────
  const socios = [], contactos = [], empleados = [], facturas = [], documentos = [];
  const filasDocumento = [];
  let escritos = 0, bytesEscritos = 0;
  for (const [i, e] of empresas.entries()) {
    const datos = await enEmpresa(e.id, async (tx) => ({
      socios: await tx`SELECT nombre, cedula, telefono, porcentaje::text AS porcentaje FROM socios_empresa WHERE empresa_id = ${e.id} ORDER BY orden`,
      contactos: await tx`SELECT rol, nombre, cedula, cargo, telefono, whatsapp, correo, to_char(nacimiento, 'YYYY-MM-DD') AS nacimiento FROM contactos_empresa WHERE empresa_id = ${e.id} ORDER BY rol, nombre`,
      empleados: await tx`SELECT nombre, cedula, cargo, to_char(fecha_ingreso, 'YYYY-MM-DD') AS ingreso, sueldo::text AS sueldo FROM empleados_empresa WHERE empresa_id = ${e.id} ORDER BY orden`,
      facturas: await tx`
        SELECT f.tipo_ncf, COALESCE(f.ncf, f.ncf_externo, '') AS ncf, to_char(f.fecha, 'YYYY-MM-DD') AS fecha, c.nombre AS cliente, c.rnc AS rnc_cliente, f.moneda,
               f.subtotal::text AS subtotal, f.itbis::text AS itbis, f.total::text AS total, f.estado, f.anulada
          FROM facturas f LEFT JOIN clientes c ON c.id = f.cliente_id WHERE f.empresa_id = ${e.id} ORDER BY f.fecha, f.ncf`,
      documentos: await tx`
        SELECT id, entidad, entidad_id, nombre, tipo, tamano, sha256, descripcion, carpeta, anio, to_char(subido_en, 'YYYY-MM-DD HH24:MI') AS subido, eliminado
          FROM documentos WHERE empresa_id = ${e.id} ORDER BY subido_en`,
    }));
    for (const s of datos.socios) socios.push({ empresa: e.nombre, ...s });
    for (const c of datos.contactos) contactos.push({ empresa: e.nombre, ...c });
    for (const m of datos.empleados) empleados.push({ empresa: e.nombre, ...m });
    for (const f of datos.facturas) facturas.push({ empresa: e.nombre, ...f });

    // Los documentos: una carpeta por empresa, y dentro su carpeta del expediente (o el tipo de documento).
    const dirEmpresa = limpiar(`${e.nombre}${e.rnc ? ` (${e.rnc})` : ""}`);
    for (const d of datos.documentos) {
      const dentro = limpiar(d.carpeta ? `Expediente ${d.carpeta}` : d.entidad, 40);
      const relativa = path.join("documentos", dirEmpresa, d.eliminado ? "retirados" : dentro, `${d.id.slice(0, 8)}-${limpiar(d.nombre, 90)}`);
      let huella = "", estado = "guardado";
      try {
        const [{ contenido }] = await enEmpresa(e.id, (tx) => tx`SELECT contenido FROM documentos WHERE id = ${d.id} AND empresa_id = ${e.id}`);
        mkdirSync(path.dirname(path.join(raiz, relativa)), { recursive: true });
        writeFileSync(path.join(raiz, relativa), contenido);
        huella = sha(contenido);
        escritos++;
        bytesEscritos += contenido.length;
        if (contenido.length !== Number(d.tamano)) aviso(`${e.nombre}: «${d.nombre}» pesa ${contenido.length} bytes y el sistema decía ${d.tamano}.`);
      } catch (err) {
        estado = "ERROR";
        aviso(`${e.nombre}: no se pudo guardar «${d.nombre}» (${d.id}): ${err.message}`);
      }
      filasDocumento.push({ empresa: e.nombre, carpeta: d.carpeta ?? "", entidad: d.entidad, nombre: d.nombre, tipo: d.tipo, tamano: d.tamano, anio: d.anio ?? "",
        descripcion: d.descripcion ?? "", subido: d.subido, retirado: d.eliminado, huella_real: huella, archivo: estado === "ERROR" ? "" : relativa, estado });
    }
    if ((i + 1) % 10 === 0 || i === empresas.length - 1) console.log(`  empresas ${i + 1}/${empresas.length}, documentos guardados: ${escritos}`);
  }

  // ───── archivos de la firma (plantillas y formatos) ─────
  let deLaFirma = 0;
  for (const f of firmas) {
    for (const p of await sql`SELECT id, nombre, archivo_nombre, archivo FROM plantillas_documento WHERE firma_id = ${f.id}`) {
      const rel = path.join("documentos-de-la-firma", limpiar(f.nombre), "plantillas", `${p.id.slice(0, 8)}-${limpiar(p.archivo_nombre)}`);
      mkdirSync(path.dirname(path.join(raiz, rel)), { recursive: true });
      writeFileSync(path.join(raiz, rel), p.archivo);
      deLaFirma++;
    }
    for (const p of await sql`SELECT id, categoria, archivo_nombre, archivo, activo FROM formatos_firma WHERE firma_id = ${f.id}`) {
      const rel = path.join("documentos-de-la-firma", limpiar(f.nombre), p.activo ? `formatos-${limpiar(p.categoria, 30)}` : "formatos-quitados", `${p.id.slice(0, 8)}-${limpiar(p.archivo_nombre)}`);
      mkdirSync(path.dirname(path.join(raiz, rel)), { recursive: true });
      writeFileSync(path.join(raiz, rel), p.archivo);
      deLaFirma++;
    }
  }

  // ───── el Excel ─────
  hoja("Empresas", [
    ["Firma", "firma"], ["Nombre", "nombre"], ["Nombre comercial", "nombre_comercial"], ["RNC o cédula", "rnc"], ["Tipo de identificación", "tipo_identificacion"],
    ["Actividad", "actividad_economica"], ["Régimen", "regimen"], ["Dirección", "direccion"], ["Teléfono", "telefono"], ["Correo", "correo"],
    ["Mes de cierre", "mes_cierre"], ["Inicio de operaciones", "inicio_operaciones"], ["Activa", "activa"], ["Estado del cliente", "estado_cliente"],
    ["Categoría", "categoria"], ["Tipo de cliente", "tipo_cliente"], ["Modalidad", "modalidad"], ["Responsable", "responsable"],
    ["Inicio del contrato", "fecha_inicio_contrato"], ["Día de facturación", "dia_facturacion"], ["Ficha firmada", "ficha_firmada"], ["Hoja de acuerdo firmada", "hoja_firmada"],
    ["Contrato firmado", "contrato_firmado"], ["Tipo de sociedad", "tipo_sociedad"], ["Fecha de constitución", "fecha_constitucion"], ["Municipio", "municipio"],
    ["Provincia", "provincia"], ["Capital social", "capital_social"], ["Grupo de WhatsApp", "grupo_whatsapp"], ["Ventas al mes", "ventas_mes"], ["Facturas al mes", "facturas_mes"],
    ["Empleados al mes", "empleados_mes"], ["Tiene TSS", "tiene_tss"], ["Emite e-CF", "emite_ecf"], ["Sistema que usa", "sistema_usa"],
    ["Vence registro mercantil", "vence_registro_mercantil"], ["Vence nombre comercial", "vence_nombre_comercial"], ["Fecha de asamblea", "fecha_asamblea"],
    ["Es empresa propia (contabilidad)", "contabilidad_propia"], ["Usa la aplicación", "usa_aplicacion"], ["Creada", "creada"], ["Identificador", "id"],
  ], empresas);
  hoja("Socios", [["Empresa", "empresa"], ["Nombre", "nombre"], ["Cédula", "cedula"], ["Teléfono", "telefono"], ["% de cuotas", "porcentaje"]], socios);
  hoja("Contactos", [["Empresa", "empresa"], ["Rol", "rol"], ["Nombre", "nombre"], ["Cédula", "cedula"], ["Cargo", "cargo"], ["Teléfono", "telefono"], ["WhatsApp", "whatsapp"], ["Correo", "correo"], ["Nacimiento", "nacimiento"]], contactos);
  hoja("Empleados", [["Empresa", "empresa"], ["Nombre", "nombre"], ["Cédula", "cedula"], ["Cargo", "cargo"], ["Fecha de ingreso", "ingreso"], ["Sueldo mensual", "sueldo"]], empleados);
  hoja("Usuarios de la firma", [["Firma", "firma"], ["Nombre", "nombre"], ["Correo", "correo"], ["Administrador", "administrador"], ["Correo verificado", "correo_verificado"], ["Verificación en dos pasos", "dos_pasos"]], usuarios);
  hoja("Accesos por empresa", [["Empresa", "empresa"], ["Persona", "persona"], ["Correo", "correo"], ["Rol", "rol"], ["Es usuario de cliente", "para_clientes"]], accesos);
  hoja("Facturas", [["Empresa", "empresa"], ["Tipo", "tipo_ncf"], ["NCF", "ncf"], ["Fecha", "fecha"], ["Cliente", "cliente"], ["RNC del cliente", "rnc_cliente"], ["Moneda", "moneda"],
    ["Subtotal", "subtotal"], ["ITBIS", "itbis"], ["Total", "total"], ["Estado", "estado"], ["Anulada", "anulada"]], facturas);
  hoja("Documentos", [["Empresa", "empresa"], ["Carpeta", "carpeta"], ["Tipo de documento", "entidad"], ["Nombre", "nombre"], ["Formato", "tipo"], ["Bytes", "tamano"], ["Año", "anio"],
    ["Descripción", "descripcion"], ["Subido", "subido"], ["Retirado", "retirado"], ["Huella SHA-256", "huella_real"], ["Archivo en esta carpeta", "archivo"], ["Estado", "estado"]], filasDocumento);
  await libro.xlsx.writeFile(path.join(raiz, "datos.xlsx"));

  // ───── resumen ─────
  const mb = (bytesEscritos / 1048576).toFixed(1);
  const resumen = [
    `Respaldo legible del sistema contable · ${ahora.toLocaleString("es-DO")}`,
    "",
    `Empresas: ${empresas.length} · Socios: ${socios.length} · Contactos: ${contactos.length} · Empleados: ${empleados.length}`,
    `Usuarios de la firma: ${usuarios.length} · Accesos por empresa: ${accesos.length} · Facturas: ${facturas.length}`,
    `Documentos guardados: ${escritos} de ${filasDocumento.length} (${mb} MB) · Archivos de la firma (plantillas y formatos): ${deLaFirma}`,
    errores.length ? `\nAVISOS (${errores.length}):\n${errores.map((e) => `- ${e}`).join("\n")}` : "\nSin avisos: todo se guardó.",
    "",
    "Qué hay aquí:",
    "- datos.xlsx: una hoja por tema (Empresas, Socios, Contactos, Empleados, Usuarios, Accesos, Facturas y Documentos).",
    "- documentos/<Empresa>/<carpeta del expediente>/: los archivos subidos. La hoja «Documentos» dice dónde quedó cada uno y su huella SHA-256.",
    "- documentos-de-la-firma/: plantillas de Word y formatos guardados por la firma.",
    "",
    "Esta carpeta trae cédulas, sueldos y documentos de clientes: guárdala en un lugar privado y no la subas a GitHub.",
    "No incluye contraseñas ni códigos de seguridad ni el certificado de firma electrónica: eso solo va en el respaldo completo de la base.",
  ].join("\n");
  writeFileSync(path.join(raiz, "LEEME.txt"), resumen, "utf8");
  console.log("\n" + resumen + `\n\nCarpeta: ${raiz}`);
  process.exitCode = errores.some((e) => e.includes("no se pudo guardar")) ? 2 : 0;
} finally {
  await sql.end();
}
