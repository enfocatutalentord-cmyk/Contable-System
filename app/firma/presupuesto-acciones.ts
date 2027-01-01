"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma, esUuid } from "@/lib/acceso";
import { bitacora, ErrorContable } from "@/lib/asientos";
import { conEmpresa, db, mensajeError } from "@/lib/db";
import { aCentavos, hoyISO, leerMonto } from "@/lib/montos";
import {
  agregarCategoria, cambiarCategoria, CLASES, copiarAnio, datosDeComprobante, eliminarCategoria, guardarMonto, MESES, quitarCategoria, realDelAnio, reanudarCategoria,
} from "@/lib/presupuesto";
import { aprobarPlan, ErrorPresupuesto, guardarDeuda, guardarMeta, quitarDeuda, quitarMeta } from "@/lib/presupuesto-metas";
import { anotarIngreso, crearCuentasQueFaltan, crearPartida, type TipoPartida } from "@/lib/presupuesto-partidas";
import { registrarSalida } from "@/lib/salidas";
import { asentarDeuda } from "@/lib/deuda-asiento";
import { subirPresupuesto } from "@/lib/regla-presupuesto";
import { fechaValida } from "@/lib/reportes";
import type { Estado } from "../acciones-cuenta";

// Prioridad 1.6 del prompt de Patricia (20-nov-2026): el presupuesto de Empire. Solo administradores.

const texto = (fd: FormData, c: string) => String(fd.get(c) ?? "").trim();

async function propia(firmaId: string) {
  const { usuario, firma } = await accesoFirma(firmaId, true, true);
  if (!firma.empresa_propia_id) throw new Error("Primero elige la empresa que factura en Contabilidad.");
  return { usuario, empresaId: firma.empresa_propia_id };
}

// 4a: enciende o apaga «nada se paga fuera del presupuesto». Vale desde el mes en que se enciende, y pide que ese mes ya tenga montos.
export async function reglaPresupuestoAccion(firmaId: string, encender: boolean, _: Estado): Promise<Estado> {
  try {
    const { usuario, empresaId } = await propia(firmaId);
    const hoy = hoyISO();
    const anio = Number(hoy.slice(0, 4)), mes = Number(hoy.slice(5, 7));
    if (encender) {
      const [{ n }] = await conEmpresa(empresaId, (tx) => tx<{ n: number }[]>`
        SELECT count(*)::int AS n FROM presupuesto_montos WHERE anio = ${anio} AND mes = ${mes} AND lista = 'oficina'`);
      if (!n) return { error: `Primero escribe los montos de ${MESES[mes - 1].toLowerCase()}: sin ellos se detendrían todos los pagos.` };
    }
    await db()`UPDATE firmas SET regla_presupuesto_desde = ${encender ? `${hoy.slice(0, 7)}-01` : null} WHERE id = ${firmaId}`;
    await conEmpresa(empresaId, (tx) => bitacora(tx, empresaId, usuario.id, encender ? "regla_presupuesto_encendida" : "regla_presupuesto_apagada", {}));
    revalidatePath(`/firma/${firmaId}/empire/presupuesto`, "layout");
    revalidatePath(`/e/${empresaId}`, "layout");
    return { ok: encender ? "Regla encendida." : "Regla apagada: se puede pagar aunque no esté en el presupuesto." };
  } catch (e) {
    return { error: e instanceof Error && !("code" in e) ? e.message : mensajeError(e) };
  }
}

// 4a: lo que el banco cobró solo por encima del presupuesto: sube el monto de ese mes hasta lo gastado.
export async function subirALoGastadoAccion(firmaId: string, anio: number, mes: number, categoria: string, _: Estado): Promise<Estado> {
  try {
    const { empresaId } = await propia(firmaId);
    if (!Number.isInteger(anio) || !Number.isInteger(mes) || mes < 1 || mes > 12) return { error: "El mes no es válido." };
    await conEmpresa(empresaId, async (tx) => {
      const gastado = [...(await realDelAnio(tx, anio))[mes - 1].oficina]
        .reduce((s, [k, v]) => (k.trim().toUpperCase() === categoria.trim().toUpperCase() ? s + v : s), 0n);
      await subirPresupuesto(tx, empresaId, anio, mes, "oficina", categoria, gastado);
    });
    revalidatePath(`/firma/${firmaId}/empire/presupuesto`, "layout");
    return { ok: "Presupuesto subido." };
  } catch (e) {
    return { error: e instanceof Error && !("code" in e) ? e.message : mensajeError(e) };
  }
}

const entero = (v: string, min: number, max: number) => (/^\d{1,4}$/.test(v) && Number(v) >= min && Number(v) <= max ? Number(v) : null);

// Guarda lo presupuestado de un mes: campos «m|<lista>|<categoría>» con el monto; con «todos» lo repite en los 12 meses del año.
export async function guardarPresupuestoAccion(firmaId: string, anio: number, mes: number, _: Estado, fd: FormData): Promise<Estado> {
  try {
    const { empresaId } = await propia(firmaId);
    const meses = fd.get("todos") ? Array.from({ length: 12 }, (_, i) => i + 1) : [mes];
    const campos: { lista: string; categoria: string; monto: bigint }[] = [];
    for (const [k, v] of fd.entries()) {
      if (!k.startsWith("m|")) continue;
      const [, lista, ...resto] = k.split("|");
      const categoria = resto.join("|");
      const bruto = String(v).trim();
      const monto = bruto === "" ? 0n : (() => { const m = leerMonto(bruto); return m === null ? null : aCentavos(m); })();
      if (monto === null) return { error: `El monto de «${categoria}» no es válido.` };
      campos.push({ lista, categoria, monto });
    }
    await conEmpresa(empresaId, async (tx) => {
      for (const m of meses) for (const c of campos) await guardarMonto(tx, empresaId, anio, m, c.lista, c.categoria, c.monto);
    });
    revalidatePath(`/firma/${firmaId}/empire/presupuesto`, "layout");
    return { ok: fd.get("todos") ? "Presupuesto guardado en los 12 meses." : "Presupuesto del mes guardado." };
  } catch (e) {
    return { error: e instanceof Error && !("code" in e) ? e.message : mensajeError(e) };
  }
}

export async function copiarAnioAccion(firmaId: string, anio: number, _: Estado, fd: FormData): Promise<Estado> {
  try {
    const { empresaId } = await propia(firmaId);
    const desde = entero(texto(fd, "desde"), 2000, 2100);
    if (!desde || desde === anio) return { error: "Elige otro año del que copiar." };
    const n = await conEmpresa(empresaId, (tx) => copiarAnio(tx, empresaId, desde, anio));
    revalidatePath(`/firma/${firmaId}/empire/presupuesto`, "layout");
    return { ok: n ? `Se copiaron ${n} montos de ${desde}. Lo que ya tenías escrito en ${anio} no se tocó.` : `No había montos nuevos que copiar de ${desde}.` };
  } catch (e) {
    return { error: e instanceof Error && !("code" in e) ? e.message : mensajeError(e) };
  }
}

const opcional = (v: string) => (v && esUuid(v) ? v : null);

// Lo que la firma crea en «Configuración»: gastos de la oficina (lo personal no es de Empire) e ingresos, cada uno con su cuenta del
// catálogo. Si no se elige cuenta, se le crea una con su nombre.
export async function agregarCategoriaAccion(firmaId: string, tipo: TipoPartida, _: Estado, fd: FormData): Promise<Estado> {
  try {
    const { empresaId } = await propia(firmaId);
    if (tipo !== "oficina" && tipo !== "ingreso") return { error: "La lista no es válida." };
    const nombre = texto(fd, "nombre");
    await conEmpresa(empresaId, async (tx) => {
      await crearPartida(tx, empresaId, tipo, nombre, opcional(texto(fd, "cuenta")));
      const [c] = await tx<{ id: string }[]>`SELECT id FROM presupuesto_categorias WHERE lista = ${tipo} AND lower(btrim(nombre)) = lower(${nombre.trim()})`;
      if (tipo === "oficina" && c && texto(fd, "clase")) await tx`UPDATE presupuesto_categorias SET clase = ${Object.hasOwn(CLASES, texto(fd, "clase")) ? texto(fd, "clase") : "variable"} WHERE id = ${c.id}`;
      if (tipo === "oficina" && c && texto(fd, "comprobante")) await datosDeComprobante(tx, c.id, texto(fd, "comprobante"), !!fd.get("va606"), proveedoresDe(fd));
    });
    revalidatePath(`/firma/${firmaId}/empire/presupuesto`, "layout");
    return { ok: `«${nombre}» agregado.` };
  } catch (e) {
    return { error: e instanceof ErrorContable ? e.message : e instanceof Error && !("code" in e) ? e.message : mensajeError(e) };
  }
}

export async function crearCuentasAccion(firmaId: string, _: Estado): Promise<Estado> {
  try {
    const { empresaId } = await propia(firmaId);
    const hechas = await conEmpresa(empresaId, (tx) => crearCuentasQueFaltan(tx, empresaId));
    revalidatePath(`/firma/${firmaId}/empire/presupuesto`, "layout");
    return { ok: hechas.length ? `Listo: ${hechas.join(", ")} ya ${hechas.length === 1 ? "tiene" : "tienen"} su cuenta.` : "Todos tenían su cuenta." };
  } catch (e) {
    return { error: e instanceof ErrorContable ? e.message : mensajeError(e) };
  }
}

// El dinero que entra sin factura del sistema, anotado desde «El mes» con su asiento.
export async function anotarIngresoAccion(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  try {
    const { usuario, empresaId } = await propia(firmaId);
    const partida = texto(fd, "partida"), banco = texto(fd, "banco"), fecha = texto(fd, "fecha");
    const monto = montoDe(texto(fd, "monto"));
    if (!esUuid(partida)) return { error: "Elige de qué es el ingreso." };
    if (!esUuid(banco)) return { error: "Elige el banco o la caja donde entró." };
    if (monto === null || monto <= 0n) return { error: "Escribe cuánto entró." };
    if (!fechaValida(fecha)) return { error: "La fecha no es válida." };
    const a = await conEmpresa(empresaId, (tx) => anotarIngreso(tx, empresaId, usuario.id, {
      partidaId: partida, bancoId: banco, monto, fecha, descripcion: texto(fd, "descripcion").slice(0, 200), referencia: texto(fd, "referencia").slice(0, 80),
    }));
    revalidatePath(`/firma/${firmaId}/empire/presupuesto`, "layout");
    revalidatePath(`/e/${empresaId}`, "layout");
    return { ok: `Ingreso anotado: quedó el asiento n.º ${a.numero}.` };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function cambiarCategoriaAccion(firmaId: string, id: string, _: Estado, fd: FormData): Promise<Estado> {
  try {
    const { empresaId } = await propia(firmaId);
    if (!esUuid(id)) return { error: "La categoría no existe." };
    await conEmpresa(empresaId, async (tx) => {
      await cambiarCategoria(tx, id, texto(fd, "nombre"), opcional(texto(fd, "cuenta")), texto(fd, "clase"));
      if (texto(fd, "comprobante")) await datosDeComprobante(tx, id, texto(fd, "comprobante"), !!fd.get("va606"), proveedoresDe(fd));
    });
    revalidatePath(`/firma/${firmaId}/empire/presupuesto`, "layout");
    return { ok: "Guardado." };
  } catch (e) {
    return { error: e instanceof Error && !("code" in e) ? e.message : mensajeError(e) };
  }
}

export async function quitarCategoriaAccion(firmaId: string, id: string, _: Estado): Promise<Estado> {
  try {
    const { empresaId } = await propia(firmaId);
    if (!esUuid(id)) return { error: "La categoría no existe." };
    await conEmpresa(empresaId, (tx) => quitarCategoria(tx, id));
    revalidatePath(`/firma/${firmaId}/empire/presupuesto`, "layout");
    return { ok: "Pausado: deja de salir en las listas. Los años anteriores lo conservan." };
  } catch (e) {
    return { error: e instanceof Error && !("code" in e) ? e.message : mensajeError(e) };
  }
}

const proveedoresDe = (fd: FormData) => fd.getAll("proveedores").map(String).filter(esUuid).slice(0, 30);

// Pausar (quitarCategoriaAccion), reanudar y eliminar lo que nunca se usó.
export async function reanudarCategoriaAccion(firmaId: string, id: string, _: Estado): Promise<Estado> {
  try {
    const { empresaId } = await propia(firmaId);
    if (!esUuid(id)) return { error: "Eso no existe." };
    await conEmpresa(empresaId, (tx) => reanudarCategoria(tx, id));
    revalidatePath(`/firma/${firmaId}/empire/presupuesto`, "layout");
    return { ok: "Vuelve a salir en las listas." };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function eliminarCategoriaAccion(firmaId: string, id: string, _: Estado): Promise<Estado> {
  try {
    const { empresaId } = await propia(firmaId);
    if (!esUuid(id)) return { error: "Eso no existe." };
    await conEmpresa(empresaId, (tx) => eliminarCategoria(tx, id));
    revalidatePath(`/firma/${firmaId}/empire/presupuesto`, "layout");
    return { ok: "Eliminado." };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function agregarTipoMetaAccion(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  try {
    const { empresaId } = await propia(firmaId);
    const nombre = texto(fd, "nombre").slice(0, 40);
    await conEmpresa(empresaId, (tx) => agregarCategoria(tx, empresaId, "meta", nombre));
    revalidatePath(`/firma/${firmaId}/empire/presupuesto`, "layout");
    return { ok: `«${nombre}» agregado.` };
  } catch (e) {
    return { error: msg(e) };
  }
}

const msg = (e: unknown) => (e instanceof ErrorPresupuesto ? e.message : e instanceof Error && !("code" in e) ? e.message : mensajeError(e));
const montoDe = (v: string) => { const m = leerMonto(v); return m === null ? null : aCentavos(m); };

export async function guardarMetaAccion(firmaId: string, id: string | null, _: Estado, fd: FormData): Promise<Estado> {
  try {
    const { empresaId } = await propia(firmaId);
    const meta = montoDe(texto(fd, "meta"));
    if (meta === null) return { error: "El monto de la meta no es válido." };
    const objetivo = texto(fd, "objetivo") || null;
    if (objetivo && !fechaValida(objetivo)) return { error: "La fecha objetivo no es válida." };
    const aporte = montoDe(texto(fd, "aporte") || "0");
    if (aporte === null) return { error: "El aporte no es válido." };
    await conEmpresa(empresaId, (tx) => guardarMeta(tx, empresaId, {
      aporte, frecuencia: texto(fd, "frecuencia"),
      id: id ?? undefined, nombre: texto(fd, "nombre"), tipo: texto(fd, "tipo"), meta, objetivo, cuentaId: opcional(texto(fd, "cuenta")),
    }));
    revalidatePath(`/firma/${firmaId}/empire/presupuesto`, "layout");
    return { ok: id ? "Meta cambiada." : "Meta agregada." };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function quitarMetaAccion(firmaId: string, id: string, _: Estado): Promise<Estado> {
  try {
    const { empresaId } = await propia(firmaId);
    if (!esUuid(id)) return { error: "La meta no existe." };
    await conEmpresa(empresaId, (tx) => quitarMeta(tx, id));
    revalidatePath(`/firma/${firmaId}/empire/presupuesto`, "layout");
    return { ok: "Meta quitada. Lo ahorrado queda en la contabilidad." };
  } catch (e) {
    return { error: msg(e) };
  }
}

// 4c: el ahorro como lo que es, un traspaso a la cuenta de ahorro, con su asiento.
export async function anotarAhorroAccion(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  try {
    const { usuario, empresaId } = await propia(firmaId);
    const origen = texto(fd, "origen"), destino = texto(fd, "destino"), fecha = texto(fd, "fecha"), meta = texto(fd, "meta");
    const monto = montoDe(texto(fd, "monto"));
    if (monto === null || monto <= 0n) return { error: "Escribe cuánto se ahorró." };
    if (!esUuid(origen) || !esUuid(destino)) return { error: "Elige de qué banco sale y a cuál cuenta va." };
    if (!fechaValida(fecha)) return { error: "La fecha no es válida." };
    const s = await conEmpresa(empresaId, async (tx) => {
      const s = await registrarSalida(tx, empresaId, usuario.id, {
        tipo: "ahorro", fecha, origenId: origen, destinoId: destino, monto, metaId: opcional(meta), referencia: texto(fd, "referencia").slice(0, 80) || null,
      });
      await bitacora(tx, empresaId, usuario.id, "salida_registrada", { salida: s.id });
      return s;
    });
    revalidatePath(`/firma/${firmaId}/empire/presupuesto`, "layout");
    revalidatePath(`/e/${empresaId}`, "layout");
    return { ok: `Ahorro anotado (salida n.º ${s.numero}).` };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function guardarDeudaAccion(firmaId: string, id: string | null, _: Estado, fd: FormData): Promise<Estado> {
  try {
    const { usuario, empresaId } = await propia(firmaId);
    const inicial = montoDe(texto(fd, "inicial") || "0");
    let pagoMensual = montoDe(texto(fd, "pago") || "0");
    if (inicial === null || pagoMensual === null) return { error: "Los montos no son válidos." };
    // Con el número de cuotas y sin monto, se reparte lo que se debe (la última queda con el resto).
    const cuantas = texto(fd, "cuotas");
    if (cuantas && pagoMensual <= 0n) {
      const n = entero(cuantas, 1, 600);
      if (!n) return { error: "El número de cuotas no es válido." };
      pagoMensual = (inicial + BigInt(n) - 1n) / BigInt(n);
    }
    const proxima = texto(fd, "proxima");
    if (proxima && !fechaValida(proxima)) return { error: "La fecha de la próxima cuota no es válida." };
    const suplidor = texto(fd, "suplidor");
    if (suplidor && !esUuid(suplidor)) return { error: "Elige el suplidor de la lista." };
    // 4c: al cargarla se puede hacer de una vez su asiento (si se dice contra qué cuenta entra).
    const contra = opcional(texto(fd, "contra")), fechaAsiento = texto(fd, "fecha_asiento");
    if (contra && !fechaValida(fechaAsiento)) return { error: "La fecha del asiento no es válida." };
    await conEmpresa(empresaId, async (tx) => {
      const deudaId = await guardarDeuda(tx, empresaId, {
        id: id ?? undefined, acreedor: texto(fd, "acreedor"), proveedorId: suplidor || null, tipo: texto(fd, "tipo"), inicial, pagoMensual,
        cuentaPrestamoId: opcional(texto(fd, "prestamo")), cuentaInteresId: opcional(texto(fd, "interes")), proxima: proxima || null, frecuencia: texto(fd, "frecuencia"), porAprobar: !id,
      });
      if (!id && contra) await asentarDeuda(tx, empresaId, usuario.id, deudaId, { contraId: contra, fecha: fechaAsiento });
    });
    revalidatePath(`/firma/${firmaId}/empire/presupuesto`, "layout");
    return { ok: id ? "Deuda cambiada." : proxima ? "Deuda agregada. Revisa su plan de cuotas abajo y apruébalo." : "Deuda agregada." };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function aprobarPlanAccion(firmaId: string, id: string, _: Estado): Promise<Estado> {
  try {
    const { usuario, empresaId } = await propia(firmaId);
    if (!esUuid(id)) return { error: "La deuda no existe." };
    await conEmpresa(empresaId, async (tx) => {
      await aprobarPlan(tx, id);
      await bitacora(tx, empresaId, usuario.id, "plan_de_deuda_aprobado", { deuda: id });
    });
    revalidatePath(`/firma/${firmaId}/empire/presupuesto`, "layout");
    revalidatePath(`/e/${empresaId}`, "layout");
    return { ok: "Plan aprobado: cada cuota ya sale en su mes." };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function quitarDeudaAccion(firmaId: string, id: string, _: Estado): Promise<Estado> {
  try {
    const { empresaId } = await propia(firmaId);
    if (!esUuid(id)) return { error: "La deuda no existe." };
    await conEmpresa(empresaId, (tx) => quitarDeuda(tx, id));
    revalidatePath(`/firma/${firmaId}/empire/presupuesto`, "layout");
    return { ok: "Deuda quitada de la lista. Lo pagado queda en la contabilidad." };
  } catch (e) {
    return { error: msg(e) };
  }
}
