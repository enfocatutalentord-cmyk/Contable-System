"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { esUuid, exigirPermiso } from "@/lib/acceso";
import { CAMPOS, MENSAJE_XLS, tipoEstadoCuenta, type Formato, type TipoArchivo } from "@/lib/archivos-banco";
import { ajustarSaldo } from "@/lib/ajuste-saldo";
import { bitacora, ErrorContable } from "@/lib/asientos";
import { confirmarImportacion, deshacerImportacion } from "@/lib/bancos";
import { unirSolo } from "@/lib/conciliar";
import { conciliar, desconciliar, excluir, REGLAS_SUGERIDAS, registrarDesdeMovimiento, reincluir } from "@/lib/conciliacion";
import { autorizaPresupuesto, conEmpresa, db, mensajeError, type Tx } from "@/lib/db";
import { huella, nombreSeguro, TAMANO_DIRECTO } from "@/lib/documentos";
import { aCentavos, leerMonto, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { esUsoBanco } from "@/lib/uso-banco";
import { cerrarConciliacion, reabrirConciliacion } from "@/lib/reporte-conciliacion";
import type { Estado } from "../../acciones-cuenta";

const texto = (fd: FormData, c: string) => String(fd.get(c) ?? "").trim();
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

// Alta o cambio de una cuenta bancaria (permiso «catálogo», como la configuración de cuentas).
export async function guardarCuentaBancaria(empresaId: string, cuentaBancariaId: string | null, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "catalogo", "/bancos");
  const banco = texto(fd, "banco").slice(0, 80);
  const nombre = texto(fd, "nombre").slice(0, 80);
  const numero = texto(fd, "numero") || null;
  const moneda = texto(fd, "moneda");
  const cuentaId = texto(fd, "cuenta_id");
  const fechaInicial = texto(fd, "fecha_inicial");
  const saldo = leerMonto(texto(fd, "saldo_inicial").replace(/^-/, ""));
  const negativo = texto(fd, "saldo_inicial").startsWith("-");
  const uso = texto(fd, "uso") || null;
  const usoNota = texto(fd, "uso_nota").slice(0, 200) || null;
  if (uso && !esUsoBanco(uso)) return { error: "Elige para qué es la cuenta." };
  if (!banco || !nombre) return { error: "Escribe el banco y un nombre para la cuenta." };
  if (numero && !/^\d{4}$/.test(numero)) return { error: "Del número de cuenta, escribe solo los últimos 4 dígitos." };
  if (!["DOP", "USD"].includes(moneda)) return { error: "Elige la moneda." };
  if (!cuentaBancariaId && !esUuid(cuentaId)) return { error: "Elige la cuenta del catálogo." };
  if (!FECHA.test(fechaInicial)) return { error: "Escribe la fecha desde la que vas a conciliar." };
  if (saldo === null) return { error: "El saldo inicial no es un monto válido." };
  const saldoInicial = negativo && saldo !== "0.00" ? `-${saldo}` : saldo;
  try {
    await conEmpresa(empresaId, async (tx) => {
      if (cuentaBancariaId) {
        if (!esUuid(cuentaBancariaId)) throw new ErrorContable("Cuenta no encontrada");
        // Con movimientos importados, la fecha inicial no puede quedar después del primero.
        const [{ primero }] = await tx<{ primero: string | null }[]>`
          SELECT to_char(min(fecha), 'YYYY-MM-DD') AS primero FROM movimientos_banco WHERE cuenta_bancaria_id = ${cuentaBancariaId}`;
        if (primero && fechaInicial > primero) throw new ErrorContable("Ya hay movimientos importados antes de esa fecha.");
        const r = await tx`UPDATE cuentas_bancarias SET banco = ${banco}, nombre = ${nombre}, numero = ${numero}, saldo_inicial = ${saldoInicial},
                                  fecha_inicial = ${fechaInicial}, activa = ${fd.get("activa") === "on"}, uso = ${uso}, uso_nota = ${usoNota}
                            WHERE id = ${cuentaBancariaId}`;
        if (r.count === 0) throw new ErrorContable("Cuenta no encontrada");
      } else {
        await tx`INSERT INTO cuentas_bancarias (empresa_id, cuenta_id, banco, nombre, numero, moneda, saldo_inicial, fecha_inicial, creado_por, uso, uso_nota)
                 VALUES (${empresaId}, ${cuentaId}, ${banco}, ${nombre}, ${numero}, ${moneda}, ${saldoInicial}, ${fechaInicial}, ${usuario.id}, ${uso}, ${usoNota})`;
      }
    });
  } catch (e) {
    const err = e as { code?: string; constraint_name?: string };
    if (err.constraint_name === "cuentas_bancarias_de_la_aplicacion") return { error: "Ya hay otra cuenta marcada como la de la aplicación. Cámbiale primero para qué es." };
    return { error: err.code === "23505" ? "Esa cuenta del catálogo ya está asignada a otra cuenta bancaria." : mensajeError(e) };
  }
  revalidatePath(`/e/${empresaId}/bancos`, "layout");
  return { ok: cuentaBancariaId ? "Cuenta guardada." : "Cuenta bancaria agregada." };
}

async function leerArchivo(fd: FormData): Promise<{ nombre: string; tipo: TipoArchivo; bytes: Uint8Array } | string> {
  const a = fd.get("archivo");
  if (!(a instanceof File) || a.size === 0) return "Elige el archivo del estado de cuenta.";
  if (a.size > TAMANO_DIRECTO) return "El archivo pasa de 4 MB. Descarga un período más corto.";
  const bytes = new Uint8Array(await a.arrayBuffer());
  const tipo = tipoEstadoCuenta(bytes);
  if (tipo === "xls") return MENSAJE_XLS;
  if (!tipo) return "El archivo no es Excel (.xlsx), CSV ni OFX. Si el banco solo da PDF, pide en la banca en línea la descarga en Excel o CSV.";
  return { nombre: nombreSeguro(a.name), tipo, bytes };
}

async function crearBorrador(empresaId: string, cuentaBancariaId: string, usuarioId: string, a: { nombre: string; tipo: TipoArchivo; bytes: Uint8Array }, recepcionId: string | null) {
  return conEmpresa(empresaId, async (tx) => {
    const [i] = await tx<{ id: string }[]>`
      INSERT INTO importaciones_banco (empresa_id, cuenta_bancaria_id, nombre, tipo, tamano, sha256, contenido, recepcion_id, creado_por)
      VALUES (${empresaId}, ${cuentaBancariaId}, ${a.nombre}, ${a.tipo}, ${a.bytes.length}, ${huella(a.bytes)}, ${Buffer.from(a.bytes)}, ${recepcionId}, ${usuarioId})
      RETURNING id`;
    return i.id;
  });
}

// Sube el estado de cuenta y abre la vista previa (todavía no importa nada).
export async function subirEstadoCuenta(empresaId: string, cuentaBancariaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "registrar", "/bancos");
  if (!esUuid(cuentaBancariaId)) return { error: "Cuenta no encontrada." };
  const a = await leerArchivo(fd);
  if (typeof a === "string") return { error: a };
  let id: string;
  try {
    id = await crearBorrador(empresaId, cuentaBancariaId, usuario.id, a, null);
  } catch (e) {
    return { error: mensajeError(e) };
  }
  redirect(`/e/${empresaId}/bancos/${cuentaBancariaId}/importar/${id}`);
}

const MIME_A_TIPO: Record<string, TipoArchivo> = {
  "text/csv": "csv", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx", "application/x-ofx": "ofx",
};

// Importa un estado de cuenta que el cliente subió en «Mis documentos».
export async function importarDesdeRecepcion(empresaId: string, recepcionId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "registrar", "/bancos");
  const cuentaBancariaId = texto(fd, "cuenta_bancaria_id");
  if (!esUuid(recepcionId) || !esUuid(cuentaBancariaId)) return { error: "Elige la cuenta bancaria." };
  let id: string;
  try {
    const r = await conEmpresa(empresaId, async (tx) => {
      const [r] = await tx<{ nombre: string; tipo: string; contenido: Buffer; categoria: string }[]>`
        SELECT nombre, tipo, contenido, categoria FROM recepciones WHERE id = ${recepcionId}`;
      return r;
    });
    const tipo = r && MIME_A_TIPO[r.tipo];
    if (!r || r.categoria !== "estado_bancario" || !tipo) return { error: "Ese documento no es un estado de cuenta en Excel, CSV u OFX." };
    id = await crearBorrador(empresaId, cuentaBancariaId, usuario.id, { nombre: r.nombre, tipo, bytes: new Uint8Array(r.contenido) }, recepcionId);
  } catch (e) {
    return { error: mensajeError(e) };
  }
  redirect(`/e/${empresaId}/bancos/${cuentaBancariaId}/importar/${id}`);
}

// Cambia qué columna es cada dato (y la fila del encabezado) en una importación en borrador.
export async function guardarFormato(empresaId: string, importacionId: string, _: Estado, fd: FormData): Promise<Estado> {
  await exigirPermiso(empresaId, "registrar", "/bancos");
  if (!esUuid(importacionId)) return { error: "Importación no encontrada." };
  const col = (c: string) => texto(fd, c) || null;
  const encabezado = Number(texto(fd, "encabezado"));
  const orden = texto(fd, "orden");
  if (!Number.isInteger(encabezado) || encabezado < 0 || encabezado > 1000) return { error: "Fila del encabezado no válida." };
  if (!["dma", "mda", "amd"].includes(orden)) return { error: "Elige cómo vienen las fechas." };
  const formato: Formato = {
    encabezado, fecha: col("fecha") ?? "", descripcion: col("descripcion") ?? "", referencia: col("referencia"), debito: col("debito"),
    credito: col("credito"), monto: col("monto"), saldo: col("saldo"), orden: orden as Formato["orden"], invertir: fd.get("invertir") === "on",
  };
  if (formato.monto) formato.debito = formato.credito = null;
  for (const [c] of CAMPOS) if (typeof formato[c] === "string" && (formato[c] as string).length > 200) return { error: "Nombre de columna muy largo." };
  try {
    await conEmpresa(empresaId, async (tx) => {
      const r = await tx`UPDATE importaciones_banco SET formato = ${tx.json(formato)} WHERE id = ${importacionId} AND estado = 'borrador'`;
      if (r.count === 0) throw new ErrorContable("Esta importación ya no está en borrador");
    });
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/e/${empresaId}/bancos`, "layout");
  return { ok: "Formato aplicado. Revisa la vista previa." };
}

export async function importarMovimientos(empresaId: string, importacionId: string, _: Estado, _fd: FormData): Promise<Estado> {
  const { usuario, permisos } = await exigirPermiso(empresaId, "registrar", "/bancos");
  if (!esUuid(importacionId)) return { error: "Importación no encontrada." };
  let destino: string;
  try {
    const r = await conEmpresa(empresaId, async (tx) => {
      const v = await confirmarImportacion(tx, importacionId, usuario.id);
      const [{ cuenta }] = await tx<{ cuenta: string }[]>`SELECT cuenta_bancaria_id AS cuenta FROM importaciones_banco WHERE id = ${importacionId}`;
      return { v, cuenta };
    });
    const conciliarEn = await pantallaConciliar(empresaId, r.cuenta);
    if (conciliarEn) {
      // «El sistema une solo cada línea del banco con lo registrado». Si no se puede, lo importado queda igual.
      const unidos = puede(permisos, "contabilizar") ? await conEmpresa(empresaId, (tx) => unirSolo(tx, r.cuenta, usuario.id)).catch(() => 0) : 0;
      destino = `${conciliarEn}?importados=${r.v.nuevos}&unidos=${unidos}`;
    } else destino = `/e/${empresaId}/bancos/${r.cuenta}?importados=${r.v.nuevos}&repetidos=${r.v.repetidos}`;
  } catch (e) {
    const err = e as { code?: string };
    return { error: err.code === "23505" ? "Este mismo archivo ya se importó en esta cuenta." : mensajeError(e) };
  }
  revalidatePath(`/e/${empresaId}`, "layout");
  redirect(destino);
}

export async function descartarImportacion(empresaId: string, importacionId: string, _: Estado, _fd: FormData): Promise<Estado> {
  await exigirPermiso(empresaId, "registrar", "/bancos");
  if (!esUuid(importacionId)) return { error: "Importación no encontrada." };
  let cuenta: string;
  try {
    cuenta = await conEmpresa(empresaId, async (tx) => {
      const [r] = await tx<{ cuenta: string }[]>`UPDATE importaciones_banco SET estado = 'descartada' WHERE id = ${importacionId} AND estado = 'borrador'
                                                  RETURNING cuenta_bancaria_id AS cuenta`;
      if (!r) throw new ErrorContable("Esta importación ya no está en borrador");
      return r.cuenta;
    });
  } catch (e) {
    return { error: mensajeError(e) };
  }
  redirect(`/e/${empresaId}/bancos/${cuenta}`);
}

export async function deshacer(empresaId: string, importacionId: string, _: Estado, _fd: FormData): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "registrar", "/bancos");
  if (!esUuid(importacionId)) return { error: "Importación no encontrada." };
  let cuenta: string;
  try {
    cuenta = await conEmpresa(empresaId, async (tx) => {
      await deshacerImportacion(tx, importacionId, usuario.id);
      return (await tx<{ c: string }[]>`SELECT cuenta_bancaria_id AS c FROM importaciones_banco WHERE id = ${importacionId}`)[0].c;
    });
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/e/${empresaId}`, "layout");
  redirect(`/e/${empresaId}/bancos/${cuenta}?deshecha=1`);
}

// ───────────── Conciliación (parte 2) ─────────────
// En la empresa que factura se vuelve a la pantalla «Conciliar» de la firma (la firma sale de la base, no del formulario).
async function pantallaConciliar(empresaId: string, cuentaBancariaId: string): Promise<string | null> {
  // Con la conexión dueña: el rol de la aplicación no lee las firmas.
  const [f] = await db()<{ id: string }[]>`SELECT id FROM firmas WHERE empresa_propia_id = ${empresaId}`;
  return f ? `/firma/${f.id}/empire/conciliar/${cuentaBancariaId}` : null;
}

// Conciliar crea o enlaza asientos contabilizados: lo hace quien puede contabilizar. Desconciliar, quien puede revertir.

async function cuentaDe(tx: Tx, movimientoId: string) {
  const [r] = await tx<{ c: string }[]>`SELECT cuenta_bancaria_id AS c FROM movimientos_banco WHERE id = ${movimientoId}`;
  if (!r) throw new ErrorContable("Movimiento no encontrado");
  return r.c;
}

async function enMovimiento(empresaId: string, movimientoId: string, aviso: string, fn: (tx: Tx) => Promise<unknown>, fd?: FormData): Promise<Estado> {
  if (!esUuid(movimientoId)) return { error: "Movimiento no encontrado." };
  let cuenta: string;
  try {
    cuenta = await conEmpresa(empresaId, async (tx) => {
      const c = await cuentaDe(tx, movimientoId);
      await fn(tx);
      return c;
    });
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/e/${empresaId}`, "layout");
  const volver = fd?.get("volver") === "conciliar" ? await pantallaConciliar(empresaId, cuenta) : null;
  if (volver) revalidatePath(volver);
  redirect(`${volver ?? `/e/${empresaId}/bancos/${cuenta}`}?aviso=${aviso}`);
}

const idsDe = (fd: FormData) => fd.getAll("linea").map(String).filter(esUuid);

export async function conciliarMovimiento(empresaId: string, movimientoId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "contabilizar", "/bancos");
  const lineaIds = idsDe(fd);
  if (lineaIds.length === 0) return { error: "Marca los registros que explican este movimiento." };
  return enMovimiento(empresaId, movimientoId, "conciliado", (tx) => conciliar(tx, { movimientoId, lineaIds, usuarioId: usuario.id }), fd);
}

export async function registrarDesdeBanco(empresaId: string, movimientoId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario, autorizaDescuentos } = await exigirPermiso(empresaId, "contabilizar", "/bancos");
  const cuentaId = texto(fd, "cuenta_id");
  const concepto = texto(fd, "concepto").slice(0, 200);
  if (!esUuid(cuentaId)) return { error: "Elige la cuenta." };
  if (!concepto) return { error: "Escribe el concepto." };
  return enMovimiento(empresaId, movimientoId, "registrado", async (tx) => {
    await autorizaPresupuesto(tx, !!autorizaDescuentos, fd);
    await registrarDesdeMovimiento(tx, { empresaId, movimientoId, cuentaId, concepto, tasa: texto(fd, "tasa") || null, usuarioId: usuario.id });
  }, fd);
}

export async function desconciliarMovimiento(empresaId: string, movimientoId: string, _: Estado, _fd: FormData): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "revertir", "/bancos");
  return enMovimiento(empresaId, movimientoId, "desconciliado", (tx) => desconciliar(tx, { movimientoId, usuarioId: usuario.id }));
}

export async function excluirMovimiento(empresaId: string, movimientoId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "contabilizar", "/bancos");
  const motivo = texto(fd, "motivo").slice(0, 300);
  if (!motivo) return { error: "Escribe por qué se excluye (por ejemplo, «línea repetida del banco»)." };
  return enMovimiento(empresaId, movimientoId, "excluido", (tx) => excluir(tx, { movimientoId, motivo, usuarioId: usuario.id }));
}

export async function reincluirMovimiento(empresaId: string, movimientoId: string, _: Estado, _fd: FormData): Promise<Estado> {
  await exigirPermiso(empresaId, "contabilizar", "/bancos");
  return enMovimiento(empresaId, movimientoId, "reincluido", (tx) => reincluir(tx, movimientoId));
}

// ───────────── Reglas ─────────────

export async function guardarRegla(empresaId: string, reglaId: string | null, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "catalogo", "/bancos");
  const nombre = texto(fd, "nombre").slice(0, 100);
  const textos = texto(fd, "textos").slice(0, 500);
  const direccion = texto(fd, "direccion");
  const cuentaId = texto(fd, "cuenta_id");
  const concepto = texto(fd, "concepto").slice(0, 200) || nombre;
  const banco = texto(fd, "cuenta_bancaria_id") || null;
  const desde = texto(fd, "monto_desde") ? leerMonto(texto(fd, "monto_desde")) : null;
  const hasta = texto(fd, "monto_hasta") ? leerMonto(texto(fd, "monto_hasta")) : null;
  if (!nombre || !textos.split(",").some((t) => t.trim())) return { error: "Escribe el nombre y al menos un texto que debe contener la descripción." };
  if (!["entra", "sale", "ambas"].includes(direccion)) return { error: "Elige si el dinero entra o sale." };
  if (!esUuid(cuentaId)) return { error: "Elige la cuenta donde se registra." };
  if (banco && !esUuid(banco)) return { error: "Cuenta bancaria no válida." };
  if ((texto(fd, "monto_desde") && desde === null) || (texto(fd, "monto_hasta") && hasta === null)) return { error: "Revisa los montos." };
  const activa = reglaId ? fd.get("activa") === "on" : true;
  try {
    await conEmpresa(empresaId, async (tx) => {
      const [c] = await tx<{ ok: boolean }[]>`SELECT de_detalle AND activa AS ok FROM cuentas WHERE id = ${cuentaId}`;
      if (!c?.ok) throw new ErrorContable("La cuenta de la regla debe ser de detalle y estar activa");
      const datos = { nombre, textos, direccion, cuenta_id: cuentaId, concepto, cuenta_bancaria_id: banco, monto_desde: desde, monto_hasta: hasta, activa };
      if (reglaId) {
        if (!esUuid(reglaId)) throw new ErrorContable("Regla no encontrada");
        const r = await tx`UPDATE reglas_banco SET ${tx(datos)} WHERE id = ${reglaId}`;
        if (r.count === 0) throw new ErrorContable("Regla no encontrada");
      } else {
        await tx`INSERT INTO reglas_banco ${tx({ ...datos, empresa_id: empresaId, creado_por: usuario.id })}`;
      }
    });
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/e/${empresaId}/bancos`, "layout");
  return { ok: reglaId ? "Regla guardada." : "Regla agregada." };
}

export async function borrarRegla(empresaId: string, reglaId: string, _: Estado, _fd: FormData): Promise<Estado> {
  await exigirPermiso(empresaId, "catalogo", "/bancos");
  if (!esUuid(reglaId)) return { error: "Regla no encontrada." };
  try {
    await conEmpresa(empresaId, (tx) => tx`DELETE FROM reglas_banco WHERE id = ${reglaId}`);
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/e/${empresaId}/bancos`, "layout");
  redirect(`/e/${empresaId}/bancos/reglas`);
}

export async function agregarReglasSugeridas(empresaId: string, _: Estado, _fd: FormData): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "catalogo", "/bancos");
  let n = 0;
  const faltan: string[] = [];
  try {
    await conEmpresa(empresaId, async (tx) => {
      for (const r of REGLAS_SUGERIDAS) {
        const [c] = await tx<{ id: string }[]>`SELECT id FROM cuentas WHERE codigo = ${r.codigo} AND de_detalle AND activa`;
        if (!c) { faltan.push(r.codigo); continue; }
        const [ya] = await tx`SELECT 1 FROM reglas_banco WHERE nombre = ${r.nombre}`;
        if (ya) continue;
        await tx`INSERT INTO reglas_banco (empresa_id, nombre, textos, direccion, cuenta_id, concepto, creado_por)
                 VALUES (${empresaId}, ${r.nombre}, ${r.textos}, 'sale', ${c.id}, ${r.concepto}, ${usuario.id})`;
        n++;
      }
    });
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/e/${empresaId}/bancos`, "layout");
  const falta = faltan.length ? ` Falta en el catálogo la cuenta ${faltan.join(" y ")}.` : "";
  if (!n) return { error: `No se agregó ninguna regla nueva.${falta}` };
  redirect(`/e/${empresaId}/bancos/reglas?agregadas=${n}${faltan.length ? `&faltan=${faltan.join(",")}` : ""}`);
}

// ───────────── Cierre de la conciliación del mes ─────────────

const MES = /^\d{4}(0[1-9]|1[0-2])$/;

export async function cerrarMesBanco(empresaId: string, cuentaBancariaId: string, periodo: string, _: Estado, _fd: FormData): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "cerrar", "/bancos");
  if (!esUuid(cuentaBancariaId) || !MES.test(periodo)) return { error: "Datos no válidos." };
  try {
    await conEmpresa(empresaId, (tx) => cerrarConciliacion(tx, { cuentaBancariaId, periodo, usuarioId: usuario.id }));
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/e/${empresaId}`, "layout");
  redirect(`/e/${empresaId}/bancos/${cuentaBancariaId}/conciliacion?mes=${periodo}&cerrado=1`);
}

export async function reabrirMesBanco(empresaId: string, cuentaBancariaId: string, periodo: string, _: Estado, _fd: FormData): Promise<Estado> {
  await exigirPermiso(empresaId, "reabrir", "/bancos");
  if (!esUuid(cuentaBancariaId) || !MES.test(periodo)) return { error: "Datos no válidos." };
  try {
    await conEmpresa(empresaId, (tx) => reabrirConciliacion(tx, { cuentaBancariaId, periodo }));
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/e/${empresaId}`, "layout");
  redirect(`/e/${empresaId}/bancos/${cuentaBancariaId}/conciliacion?mes=${periodo}&reabierto=1`);
}

// «Ajustar saldo»: se escribe lo que dice el banco y queda el asiento por la diferencia.
export async function ajustarSaldoAccion(empresaId: string, cuentaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "contabilizar", "/bancos");
  const escrito = texto(fd, "saldo"), monto = leerMonto(escrito.replace(/^-/, ""));
  const contra = texto(fd, "contra"), fecha = texto(fd, "fecha");
  if (monto === null) return { error: "Escribe el saldo que dice el banco." };
  if (!esUuid(cuentaId) || !esUuid(contra)) return { error: "Elige contra qué cuenta va la diferencia." };
  if (!FECHA.test(fecha)) return { error: "La fecha no es válida." };
  try {
    const r = await conEmpresa(empresaId, async (tx) => {
      await autorizaPresupuesto(tx, true, fd);
      const r = await ajustarSaldo(tx, empresaId, usuario.id, { cuentaId, contraId: contra, fecha, saldoBanco: escrito.startsWith("-") ? -aCentavos(monto) : aCentavos(monto) });
      await bitacora(tx, empresaId, usuario.id, "saldo_ajustado", { cuenta: cuentaId, asiento: r.numero });
      return r;
    });
    revalidatePath(`/e/${empresaId}`, "layout");
    return { ok: `Ajustado: asiento n.º ${r.numero} por RD$${verMonto(r.diferencia < 0n ? -r.diferencia : r.diferencia)}.` };
  } catch (e) {
    return { error: mensajeError(e) };
  }
}
