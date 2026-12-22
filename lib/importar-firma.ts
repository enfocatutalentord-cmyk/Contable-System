// Importar clientes de la firma: cada fila pasa por la misma alta que «Nuevo cliente» (sin condiciones ni precios).
import { normal } from "./archivos-banco.ts";
import { crearClienteCompleto } from "./cliente-nuevo.ts";
import { db } from "./db.ts";
import { leerFicha } from "./empresas.ts";
import { COMO_LLEGO, leerLlegada, TIPOS_CLIENTE, type Llegada } from "./ficha.ts";
import { identificacion, repetidos, soloDigitos, type Revisada, type Valores } from "./importar.ts";
import { contar, type Resultado } from "./importar-db.ts";

// «Fijo», «Fijo (con iguala)» o «iguala» son lo mismo.
function opcionDe(v: string, opciones: Record<string, string>, otros: Record<string, string> = {}): string {
  if (!v) return "";
  const n = normal(v);
  return otros[n] ?? Object.entries(opciones).find(([k, t]) => normal(k) === n || normal(t) === n)?.[0] ?? v;
}

function leerFila(d: Valores): { ficha: Exclude<ReturnType<typeof leerFicha>, string>; llegada: Llegada } | string {
  const id = identificacion(d.rnc);
  if (id.error) return id.error;
  const fd = new FormData();
  for (const k of ["nombre", "nombre_comercial", "telefono", "correo", "direccion"]) fd.set(k, d[k]);
  fd.set("tipo_identificacion", id.tipo ?? "rnc");
  fd.set("rnc", id.rnc ?? "");
  fd.set("llegada_tipo", opcionDe(d.tipo_cliente, TIPOS_CLIENTE, { fijo: "iguala", "por trabajo": "por_trabajo", "esporadico": "por_trabajo" }));
  fd.set("llegada_como", opcionDe(d.como_llego, COMO_LLEGO));
  fd.set("llegada_referido", d.referido_por);
  const ficha = leerFicha(fd);
  if (typeof ficha === "string") return ficha;
  const llegada = leerLlegada(fd);
  return typeof llegada === "string" ? llegada : { ficha, llegada };
}

export async function revisarClientesFirma(firmaId: string, filas: { fila: number; datos: Valores }[]): Promise<Revisada[]> {
  const hay = await db()<{ nombre: string; rnc: string | null }[]>`SELECT nombre, rnc FROM empresas WHERE firma_id = ${firmaId}`;
  const salida = filas.map((f): Revisada => {
    const r: Revisada = { fila: f.fila, datos: f.datos, errores: [], aviso: null, accion: "crear" };
    const leida = leerFila(f.datos);
    if (typeof leida === "string") r.errores.push(leida);
    const rnc = identificacion(f.datos.rnc).rnc;
    const ya = hay.find((x) => (rnc && x.rnc ? soloDigitos(x.rnc) === rnc : normal(x.nombre) === normal(f.datos.nombre)));
    if (ya) { r.accion = "omitir"; r.aviso = `Ya está registrado como «${ya.nombre}»: se deja como está.`; }
    return r;
  });
  repetidos(salida, (f) => soloDigitos(f.datos.rnc) || null, "RNC o cédula");
  repetidos(salida, (f) => normal(f.datos.nombre) || null, "Nombre");
  return salida;
}

export async function importarClientesFirma(d: { firmaId: string; usuarioId: string; administrador: boolean; propiaId: string | null; filas: { fila: number; datos: Valores }[] }): Promise<Resultado> {
  const revisadas = await revisarClientesFirma(d.firmaId, d.filas);
  if (revisadas.some((f) => f.errores.length)) throw new Error("Hay filas con errores: revisa el archivo de nuevo.");
  for (const f of revisadas.filter((x) => x.accion === "crear")) {
    const leida = leerFila(f.datos) as Exclude<ReturnType<typeof leerFila>, string>;
    await crearClienteCompleto({ firmaId: d.firmaId, usuarioId: d.usuarioId, administrador: d.administrador, propiaId: d.propiaId, ficha: leida.ficha, llegada: leida.llegada, condiciones: null });
  }
  return contar(revisadas);
}

export async function datosClientesFirma(empresas: string[]): Promise<Valores[]> {
  const filas = await db()<Valores[]>`
    SELECT nombre, nombre_comercial, rnc, telefono, correo, direccion, tipo_cliente, como_llego, referido_por FROM empresas WHERE id = ANY (${empresas}::uuid[]) ORDER BY nombre`;
  return filas.map((f) => ({ ...f, tipo_cliente: TIPOS_CLIENTE[f.tipo_cliente] ?? "", como_llego: COMO_LLEGO[f.como_llego] ?? "" }));
}
