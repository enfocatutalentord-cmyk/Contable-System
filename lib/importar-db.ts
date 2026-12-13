// Revisar contra lo que ya hay y guardar. Cada lista usa las mismas reglas que su formulario.
import { bitacora } from "./asientos.ts";
import type { Tx } from "./db.ts";
import { agregarEmpleado, leerDatosEmpleado, MAX_EMPLEADOS } from "./empleados-gestion.ts";
import { correoMalo, fechaDeHoja, identificacion, repetidos, soloDigitos, type Revisada, type TipoLista, type Valores } from "./importar.ts";
import { aCentavos, deCentavos, hoyISO, leerMonto, verFecha } from "./montos.ts";
import { CATEGORIAS_PRECIO, GRUPOS_SERVICIO, guardarPrecios, preciosVigentes, type CategoriaPrecio } from "./precios.ts";
import { normal } from "./archivos-banco.ts";

type Fila = { fila: number; datos: Valores };
const nueva = (f: Fila): Revisada => ({ fila: f.fila, datos: f.datos, errores: [], aviso: null, accion: "crear" });
const nombreMalo = (v: string) => (v.length < 2 ? "Falta el nombre." : v.length > 200 ? "El nombre es demasiado largo." : null);

// Clientes de facturación y proveedores: el que ya está (por identificación o, sin ella, por nombre) no se duplica.
async function revisarContactos(tx: Tx, tabla: "clientes" | "proveedores", filas: Fila[]): Promise<Revisada[]> {
  const hay = tabla === "clientes"
    ? await tx<{ nombre: string; rnc: string | null }[]>`SELECT nombre, rnc FROM clientes`
    : await tx<{ nombre: string; rnc: string | null }[]>`SELECT nombre, rnc FROM proveedores`;
  const salida = filas.map((f) => {
    const r = nueva(f), id = identificacion(f.datos.rnc);
    const dias = f.datos.dias_credito || "0";
    for (const e of [nombreMalo(f.datos.nombre), id.error, correoMalo(f.datos.correo),
      !/^\d{1,3}$/.test(dias) || Number(dias) > 365 ? "Los días de crédito van de 0 a 365." : null]) if (e) r.errores.push(e);
    const ya = hay.find((x) => (id.rnc && x.rnc ? soloDigitos(x.rnc) === id.rnc : normal(x.nombre) === normal(f.datos.nombre)));
    if (ya) { r.accion = "omitir"; r.aviso = `Ya está registrado como «${ya.nombre}»: se deja como está.`; }
    return r;
  });
  repetidos(salida, (f) => soloDigitos(f.datos.rnc) || null, "RNC o cédula");
  repetidos(salida, (f) => (f.datos.rnc ? null : normal(f.datos.nombre) || null), "Nombre");
  return salida;
}

async function guardarContactos(tx: Tx, tabla: "clientes" | "proveedores", empresaId: string, filas: Revisada[]) {
  for (const f of filas) {
    const d = f.datos, id = identificacion(d.rnc);
    const datos = {
      empresa_id: empresaId, nombre: d.nombre, rnc: id.rnc, tipo_identificacion: id.tipo, email: d.correo || null, telefono: d.telefono || null,
      direccion: d.direccion || null, dias_credito: Number(d.dias_credito || 0),
    };
    if (tabla === "clientes") await tx`INSERT INTO clientes ${tx(datos)}`;
    else await tx`INSERT INTO proveedores ${tx(datos)}`;
  }
}

// ───── Productos y servicios ─────

const COLUMNAS_PRECIO: [string, CategoriaPrecio][] = CATEGORIAS_PRECIO.map((k) => [normal(k).replace(/[^a-z]/g, ""), k]);

function precioDeHoja(v: string): string | null {
  const m = leerMonto(v.replace(/^RD\$\s*/i, ""));
  return m === null || aCentavos(m) < 0n ? null : m;
}
const grupoDe = (v: string) => Object.entries(GRUPOS_SERVICIO).find(([k, n]) => normal(k) === normal(v) || normal(n) === normal(v))?.[0] ?? null;

async function impuestoDe(tx: Tx) {
  const lista = await tx<{ id: string; tipo: string; tasa: string }[]>`SELECT id, tipo, tasa::text FROM impuestos WHERE activo AND tipo IN ('itbis', 'exento') AND (vigente_hasta IS NULL OR vigente_hasta >= current_date) ORDER BY vigente_desde DESC`;
  return (v: string) => (normal(v).startsWith("exent") || v === "0" ? lista.find((i) => i.tipo === "exento") : lista.find((i) => i.tipo === "itbis" && Number(i.tasa) === Number(v.replace("%", ""))))?.id ?? null;
}

async function revisarServicios(tx: Tx, filas: Fila[]): Promise<Revisada[]> {
  const hay = await tx<{ id: string; codigo: string | null; nombre: string }[]>`SELECT id, codigo, nombre FROM servicios`;
  const itbis = await impuestoDe(tx);
  const salida = filas.map((f) => {
    const r = nueva(f), d = f.datos;
    const ya = (d.codigo && hay.find((x) => x.codigo && normal(x.codigo) === normal(d.codigo))) || hay.find((x) => normal(x.nombre) === normal(d.nombre));
    if (ya) { r.accion = "actualizar"; r.id = ya.id; r.aviso = `Ya existe «${ya.nombre}»: se actualizan sus precios.`; }
    const e = nombreMalo(d.nombre);
    if (e) r.errores.push(e);
    if (d.codigo.length > 20) r.errores.push("El código va hasta 20 caracteres.");
    if (d.grupo && !grupoDe(d.grupo)) r.errores.push(`El grupo «${d.grupo}» no está en la lista.`);
    if (!ya && !d.precio) r.errores.push("Falta el precio general.");
    for (const [clave, titulo] of [["precio", "Precio general"], ...COLUMNAS_PRECIO]) {
      if (d[clave] && precioDeHoja(d[clave]) === null) r.errores.push(`${titulo}: «${d[clave]}» no es un monto.`);
    }
    if ((d.itbis || !ya) && !itbis(d.itbis || "18")) r.errores.push(`ITBIS: «${d.itbis || "18"}» no está entre tus impuestos (18, 16 o Exento).`);
    return r;
  });
  repetidos(salida, (f) => normal(f.datos.codigo) || null, "Código");
  repetidos(salida, (f) => normal(f.datos.nombre) || null, "Nombre");
  return salida;
}

async function guardarServicios(tx: Tx, empresaId: string, filas: Revisada[]) {
  const itbis = await impuestoDe(tx);
  const hoy = hoyISO();
  for (const f of filas) {
    const d = f.datos;
    let id = f.id;
    const general = d.precio ? precioDeHoja(d.precio) : null;
    if (f.accion === "crear") {
      [{ id }] = await tx<{ id: string }[]>`
        INSERT INTO servicios (empresa_id, codigo, nombre, grupo, precio, impuesto_id)
        VALUES (${empresaId}, ${d.codigo || null}, ${d.nombre}, ${d.grupo ? grupoDe(d.grupo) : null}, ${general}, ${itbis(d.itbis || "18")}) RETURNING id`;
    } else {
      await tx`UPDATE servicios SET precio = COALESCE(${general}, precio), codigo = COALESCE(${d.codigo || null}, codigo),
                      grupo = COALESCE(${d.grupo ? grupoDe(d.grupo) : null}, grupo), impuesto_id = COALESCE(${d.itbis ? itbis(d.itbis) : null}, impuesto_id)
                WHERE id = ${id!}`;
    }
    const precios: Partial<Record<CategoriaPrecio, string>> = {};
    for (const [clave, categoria] of COLUMNAS_PRECIO) if (d[clave]) precios[categoria] = precioDeHoja(d[clave])!;
    // Solo lo que cambia: un precio igual al vigente no abre una fecha nueva.
    if (Object.keys(precios).length) await guardarPrecios(tx, empresaId, id!, { desde: hoy, precios });
  }
}

// ───── Empleados ─────

function formDeEmpleado(d: Valores): FormData {
  const fd = new FormData();
  fd.set("nombre", d.nombre);
  fd.set("cedula", d.cedula);
  fd.set("cargo", d.cargo);
  fd.set("sueldo", d.sueldo.replace(/^RD\$\s*/i, ""));
  fd.set("fecha_ingreso", d.fecha_ingreso ? (fechaDeHoja(d.fecha_ingreso) ?? "no") : "");
  return fd;
}

async function revisarEmpleados(tx: Tx, filas: Fila[]): Promise<Revisada[]> {
  const hay = await tx<{ nombre: string; cedula: string | null; salio: string | null }[]>`SELECT nombre, cedula, to_char(salio, 'YYYY-MM-DD') AS salio FROM empleados_empresa`;
  const salida = filas.map((f) => {
    const r = nueva(f);
    try {
      leerDatosEmpleado(formDeEmpleado(f.datos));
    } catch (e) {
      r.errores.push((e as Error).message);
    }
    const ced = soloDigitos(f.datos.cedula);
    const ya = hay.find((x) => (ced && x.cedula ? soloDigitos(x.cedula) === ced : normal(x.nombre) === normal(f.datos.nombre)));
    if (ya) { r.accion = "omitir"; r.aviso = ya.salio ? `Ya está registrado y salió el ${verFecha(ya.salio)}: usa «Volver a ingresar».` : "Ya está registrado: se deja como está."; }
    return r;
  });
  repetidos(salida, (f) => soloDigitos(f.datos.cedula) || null, "Cédula");
  repetidos(salida, (f) => (f.datos.cedula ? null : normal(f.datos.nombre) || null), "Nombre");
  if (hay.length + salida.filter((f) => f.accion === "crear").length > MAX_EMPLEADOS && salida[0]) salida[0].errores.push(`Con estas filas se pasa del máximo de ${MAX_EMPLEADOS} empleados.`);
  return salida;
}

// ───── Todas ─────

export type ListaDeEmpresa = Exclude<TipoLista, "clientes-firma">;

export const revisarLista = (tx: Tx, tipo: ListaDeEmpresa, filas: Fila[]) =>
  tipo === "servicios" ? revisarServicios(tx, filas) : tipo === "empleados" ? revisarEmpleados(tx, filas) : revisarContactos(tx, tipo, filas);

export type Resultado = { creados: number; actualizados: number; omitidos: number };
export const contar = (filas: Revisada[]): Resultado => ({
  creados: filas.filter((f) => f.accion === "crear").length, actualizados: filas.filter((f) => f.accion === "actualizar").length,
  omitidos: filas.filter((f) => f.accion === "omitir").length,
});

// Guarda todo o nada: si queda un error, no se toca nada. El historial de cambios queda por los disparadores de la base.
export async function importarLista(tx: Tx, tipo: ListaDeEmpresa, empresaId: string, usuarioId: string, filas: Fila[]): Promise<Resultado> {
  const revisadas = await revisarLista(tx, tipo, filas);
  if (revisadas.some((f) => f.errores.length)) throw new Error("Hay filas con errores: revisa el archivo de nuevo.");
  const porGuardar = revisadas.filter((f) => f.accion !== "omitir");
  if (tipo === "servicios") await guardarServicios(tx, empresaId, porGuardar);
  else if (tipo === "empleados") for (const f of porGuardar) await agregarEmpleado(tx, empresaId, leerDatosEmpleado(formDeEmpleado(f.datos)));
  else await guardarContactos(tx, tipo, empresaId, porGuardar);
  const r = contar(revisadas);
  await bitacora(tx, empresaId, usuarioId, "lista_importada", { lista: tipo, ...r });
  return r;
}

// La lista actual, en las columnas de la plantilla.
export async function datosDeLista(tx: Tx, tipo: ListaDeEmpresa): Promise<Valores[]> {
  if (tipo === "clientes" || tipo === "proveedores") {
    const f = tipo === "clientes"
      ? await tx<Valores[]>`SELECT nombre, rnc, telefono, email AS correo, direccion, dias_credito::text FROM clientes WHERE activo ORDER BY nombre`
      : await tx<Valores[]>`SELECT nombre, rnc, telefono, email AS correo, direccion, dias_credito::text FROM proveedores WHERE activo ORDER BY nombre`;
    return [...f];
  }
  if (tipo === "empleados") {
    return [...await tx<Valores[]>`SELECT nombre, cedula, cargo, to_char(fecha_ingreso, 'DD/MM/YYYY') AS fecha_ingreso, sueldo::text FROM empleados_empresa WHERE salio IS NULL ORDER BY nombre`];
  }
  const precios = await preciosVigentes(tx, hoyISO());
  const servicios = await tx<(Valores & { id: string; tipo_itbis: string | null; tasa: string | null })[]>`
    SELECT s.id, s.codigo, s.nombre, s.grupo, s.precio::text, i.tipo AS tipo_itbis, i.tasa::text AS tasa
      FROM servicios s LEFT JOIN impuestos i ON i.id = s.impuesto_id WHERE s.activo ORDER BY s.grupo NULLS LAST, s.codigo NULLS LAST, s.nombre`;
  return servicios.map((s) => ({
    codigo: s.codigo ?? "", nombre: s.nombre, grupo: s.grupo ? (GRUPOS_SERVICIO as Record<string, string>)[s.grupo] ?? s.grupo : "", precio: deCentavos(aCentavos(s.precio)),
    itbis: s.tipo_itbis === "exento" ? "Exento" : s.tasa ? String(Number(s.tasa)) : "",
    ...Object.fromEntries(COLUMNAS_PRECIO.map(([clave, categoria]) => [clave, precios.get(s.id)?.[categoria] ?? ""])),
  }));
}
