"use server";

import { leerHoras } from "@/lib/rentabilidad";
import { leerUnidad } from "@/lib/empresa-propia";
import { CATEGORIAS_PRECIO, ErrorPrecio, GRUPOS_SERVICIO, guardarPrecios, leerPrecios, type PreciosEntrada } from "@/lib/precios";
import { conciliarDesdeBanco } from "@/lib/conciliar-documento";
import { TIPOS_INGRESO } from "@/lib/fiscal";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { esUuid, exigirPermiso, exigirPermisoRegistro, misFirmas, pideAprobacion } from "@/lib/acceso";
import { cerrarSiPendiente, solicitarAprobacion, tituloDe } from "@/lib/aprobaciones";
import { bitacora, ErrorContable } from "@/lib/asientos";
import { cargoDelCliente } from "@/lib/cargo-aplicacion";
import { conEmpresa, mensajeError } from "@/lib/db";
import { limpiarRnc } from "@/lib/empresas";
import { cargarListaP01 } from "@/lib/lista-p01";
import { afectadosPorPrecio } from "@/lib/condiciones-precio";
import { esQuienAutoriza } from "@/lib/suspensiones";
import { redondearDiv } from "@/lib/calculos";
import { clienteDeFormulario, ErrorClienteRapido } from "@/lib/cliente-rapido";
import { ajustarPrecios, autorizarDescuento, leerDescuento } from "@/lib/descuentos";
import { verificarSiEsIguala } from "@/lib/igualas-db";
import { aCentavos, hoyISO, leerMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { fechaValida } from "@/lib/reportes";
import {
  anularCobro, anularFactura, CLAVES_CUENTAS, descartarBorradorFactura, emitir, emitirNotaCredito, esTipoFactura, guardarBorradorFactura,
  leerCantidad, leerCodigoEcf, leerTasa, MOTIVOS_608, registrarCobro, registrarEcfEmitida, emisorEcf, rechazarDescuento, tocaEcf, type LineaEntrada,
} from "@/lib/ventas";
import { montoAbono } from "@/lib/cxc";
import type { Tx } from "@/lib/db";
import type { Estado } from "../../acciones-cuenta";
import { diferirSiPide } from "./diferir";

function texto(fd: FormData, campo: string): string {
  return String(fd.get(campo) ?? "").trim();
}

function monto(fd: FormData, campo: string): bigint | null {
  const m = leerMonto(texto(fd, campo));
  return m === null ? null : aCentavos(m);
}

// ───── Clientes ─────

export async function guardarCliente(empresaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "registrar", "/clientes");
  const id = texto(fd, "id");
  const nombre = texto(fd, "nombre");
  const tipoId = texto(fd, "tipo_identificacion");
  const ident = tipoId === "pasaporte" ? texto(fd, "rnc").toUpperCase() : limpiarRnc(texto(fd, "rnc"));
  const dias = Number(texto(fd, "dias_credito") || "0");
  const ncf = texto(fd, "ncf_predeterminado");
  const retenciones = fd.getAll("retenciones").map(String).filter(esUuid);
  if (!nombre) return { error: "Escribe el nombre o razón social." };
  if (ident && tipoId === "rnc" && !/^\d{9}$/.test(ident)) return { error: "El RNC debe tener 9 dígitos." };
  if (ident && tipoId === "cedula" && !/^\d{11}$/.test(ident)) return { error: "La cédula debe tener 11 dígitos." };
  if (ident && tipoId === "pasaporte" && !/^[A-Z0-9]{5,20}$/.test(ident)) return { error: "El pasaporte no es válido." };
  if (ident && !["rnc", "cedula", "pasaporte"].includes(tipoId)) return { error: "Elige el tipo de identificación." };
  if (ncf && !esTipoFactura(ncf)) return { error: "El comprobante habitual no es válido." };
  if (!Number.isInteger(dias) || dias < 0 || dias > 365) return { error: "Los días de crédito van de 0 a 365." };
  const tipoIngreso = texto(fd, "tipo_ingreso") || "01";
  if (!(tipoIngreso in TIPOS_INGRESO)) return { error: "Elige el tipo de ingreso." };
  const categoria = texto(fd, "categoria") || null;
  if (categoria && !(CATEGORIAS_PRECIO as readonly string[]).includes(categoria)) return { error: "Elige una categoría de la lista." };
  const datos: Record<string, unknown> = {
    nombre, rnc: ident || null, tipo_identificacion: ident ? tipoId : null, email: texto(fd, "email") || null,
    telefono: texto(fd, "telefono") || null, direccion: texto(fd, "direccion") || null, dias_credito: dias,
    ncf_predeterminado: ncf || null, tipo_ingreso: tipoIngreso, retenciones, activo: id ? fd.get("activo") === "on" : true, categoria,
  };
  try {
    await conEmpresa(empresaId, async (tx) => {
      if (retenciones.length) {
        const [{ n }] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM retenciones WHERE id = ANY(${retenciones}::uuid[])`;
        if (n !== retenciones.length) throw new ErrorContable("Una de las retenciones no existe");
      }
      if (id) {
        if (!esUuid(id)) throw new ErrorContable("Cliente no válido");
        // La categoría de un cliente enlazado sale de la ficha de su empresa.
        const [v] = await tx<{ enlazado: boolean }[]>`SELECT empresa_vinculada_id IS NOT NULL AS enlazado FROM clientes WHERE id = ${id}`;
        if (v?.enlazado) delete datos.categoria;
        const r = await tx`UPDATE clientes SET ${tx(datos)} WHERE id = ${id}`;
        if (r.count === 0) throw new ErrorContable("El cliente no existe");
      } else {
        await tx`INSERT INTO clientes ${tx({ ...datos, empresa_id: empresaId })}`;
      }
      await bitacora(tx, empresaId, usuario.id, id ? "cliente_editado" : "cliente_creado", { nombre });
    });
  } catch (e) {
    const err = e as { code?: string };
    return { error: err.code === "23505" ? "Ya hay un cliente con esa identificación." : mensajeError(e) };
  }
  revalidatePath(`/e/${empresaId}/clientes`);
  if (id) redirect(`/e/${empresaId}/clientes`);
  return { ok: `Cliente ${nombre} guardado.` };
}

// ───── Productos y servicios ─────

export async function guardarServicio(empresaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario, empresa, empire, autorizaDescuentos } = await exigirPermiso(empresaId, "registrar", "/servicios");
  // Los precios del catálogo de la firma solo los cambia la administradora (rediseño, entrega 10).
  if (empire && !autorizaDescuentos) return { error: "Los servicios y precios los cambia la administradora." };
  const id = texto(fd, "id");
  const nombre = texto(fd, "nombre");
  const precio = leerMonto(texto(fd, "precio"));
  const impuesto = texto(fd, "impuesto");
  const adicional = texto(fd, "impuesto_adicional") || null;
  const cuenta = texto(fd, "cuenta_ingreso") || null;
  const codigo = texto(fd, "codigo") || null;
  const grupo = texto(fd, "grupo") || null;
  const unidad = leerUnidad(fd.get("unidad"));
  let precios: PreciosEntrada;
  try {
    precios = leerPrecios(fd, hoyISO());
  } catch (e) {
    if (e instanceof ErrorPrecio) return { error: e.message };
    throw e;
  }
  // Tiempo estándar (Rentabilidad): el formulario solo lo trae en la empresa que factura.
  const tiempo = fd.has("tiempo_estandar") ? leerHoras(texto(fd, "tiempo_estandar")) : null;
  if (!nombre) return { error: "Escribe el nombre." };
  if (tiempo === undefined) return { error: "El tiempo estándar se escribe en horas: 2, 1.5 o 1:30." };
  if (codigo && codigo.length > 20) return { error: "El código va hasta 20 caracteres." };
  if (grupo && !(grupo in GRUPOS_SERVICIO)) return { error: "Elige un grupo de la lista." };
  if (unidad === undefined) return { error: "La unidad de negocio no es válida." };
  if (precio === null) return { error: "El precio no es válido." };
  if (!esUuid(impuesto)) return { error: "Elige el ITBIS (o exento)." };
  if ((adicional && !esUuid(adicional)) || (cuenta && !esUuid(cuenta))) return { error: "Datos no válidos." };
  let preguntar = "";
  try {
    await conEmpresa(empresaId, async (tx) => {
      const [p] = await tx<{ tipo: string }[]>`SELECT tipo FROM impuestos WHERE id = ${impuesto}`;
      if (!p || !["itbis", "exento"].includes(p.tipo)) throw new ErrorContable("El impuesto principal debe ser ITBIS o exento");
      if (adicional) {
        const [a] = await tx<{ tipo: string }[]>`SELECT tipo FROM impuestos WHERE id = ${adicional}`;
        if (!a || ["itbis", "exento"].includes(a.tipo)) throw new ErrorContable("El cargo adicional no puede ser otro ITBIS");
      }
      if (cuenta) {
        const [c] = await tx<{ tipo: string; de_detalle: boolean }[]>`SELECT tipo, de_detalle FROM cuentas WHERE id = ${cuenta}`;
        if (!c || c.tipo !== "ingreso" || !c.de_detalle) throw new ErrorContable("La cuenta de ingreso debe ser una cuenta de detalle de ingresos");
      }
      const datos = { nombre, precio, impuesto_id: impuesto, impuesto_adicional_id: adicional, cuenta_ingreso_id: cuenta, codigo, grupo, unidad_id: unidad, ...(fd.has("tiempo_estandar") ? { minutos_estandar: tiempo } : {}) };
      let servicioId = id;
      if (id) {
        if (!esUuid(id)) throw new ErrorContable("Dato no válido");
        const r = await tx`UPDATE servicios SET ${tx({ ...datos, activo: fd.get("activo") === "on" })} WHERE id = ${id}`;
        if (r.count === 0) throw new ErrorContable("El servicio no existe");
      } else {
        [{ id: servicioId }] = await tx<{ id: string }[]>`INSERT INTO servicios ${tx({ ...datos, empresa_id: empresaId })} RETURNING id`;
      }
      const cambiados = await guardarPrecios(tx, empresaId, servicioId, precios);
      // Ajustes del 11-dic: si cambió un precio de la lista y hay igualas de ese servicio, se pregunta si se aplica.
      if (id && cambiados && (await afectadosPorPrecio(tx, servicioId, hoyISO())).some((a) => a.actual !== a.nuevo)) preguntar = servicioId;
      await bitacora(tx, empresaId, usuario.id, id ? "servicio_editado" : "servicio_creado", { nombre });
    });
  } catch (e) {
    return { error: (e as { code?: string }).code === "23505" ? "Ya hay un servicio con ese código." : mensajeError(e) };
  }
  revalidatePath(`/e/${empresaId}/servicios`);
  if (preguntar && (await esQuienAutoriza(empresa.firma_id, usuario.id))) redirect(`/e/${empresaId}/igualas/cambio-precios?servicio=${preguntar}`);
  if (id) redirect(`/e/${empresaId}/servicios`);
  return { ok: `${nombre} guardado.` };
}

// Entrega 6b.1: carga la Lista de Precios EMP-P01 en la empresa propia. Los precios los decide Patricia: pide el permiso «empresa».
export async function cargarLista(empresaId: string): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "empresa", "/servicios");
  if (!(await misFirmas(usuario.id)).some((f) => f.empresa_propia_id === empresaId)) return { error: "La lista de precios de Empire se carga en Contabilidad Empire." };
  try {
    const r = await conEmpresa(empresaId, async (tx) => {
      const res = await cargarListaP01(tx, empresaId, hoyISO());
      await bitacora(tx, empresaId, usuario.id, "lista_precios_cargada", res);
      return res;
    });
    revalidatePath(`/e/${empresaId}/servicios`);
    return { ok: `Lista EMP-P01: ${r.creados} servicios nuevos, ${r.actualizados} con precios puestos al día y ${r.sinCambios} que ya estaban iguales.` };
  } catch (e) {
    return { error: mensajeError(e) };
  }
}

// ───── Facturas ─────

type LineaForm = { servicioId: string; descripcion: string; cantidad: string; precio: string; impuesto: string; adicional: string; unidad?: string; descuento?: string };

function leerLineas(fd: FormData): LineaEntrada[] | string {
  let crudas: LineaForm[];
  try {
    crudas = JSON.parse(String(fd.get("lineas") ?? "[]"));
  } catch {
    return "No se pudieron leer las líneas.";
  }
  const lineas: LineaEntrada[] = [];
  for (const [i, l] of crudas.entries()) {
    if (!l.descripcion.trim() && !l.precio) continue;
    const cantidad = leerCantidad(l.cantidad || "1");
    const precio = leerMonto(l.precio);
    if (!l.descripcion.trim()) return `Línea ${i + 1}: escribe la descripción.`;
    if (cantidad === null) return `Línea ${i + 1}: la cantidad no es válida.`;
    if (precio === null) return `Línea ${i + 1}: el precio no es válido.`;
    if (!esUuid(l.impuesto) || (l.adicional && !esUuid(l.adicional)) || (l.servicioId && !esUuid(l.servicioId))) {
      return `Línea ${i + 1}: elige el impuesto.`;
    }
    const unidadId = leerUnidad(l.unidad);
    if (unidadId === undefined) return `Línea ${i + 1}: la unidad de negocio no es válida.`;
    const descuento = leerDescuento(String(l.descuento ?? ""), redondearDiv(cantidad * aCentavos(precio), 10000n));
    if (descuento === null) return `Línea ${i + 1}: el descuento es un monto o un porcentaje (10%) y no puede pasar del importe.`;
    lineas.push({
      servicioId: l.servicioId || null, descripcion: l.descripcion.trim(), cantidad, precio: aCentavos(precio),
      impuestoIds: [l.impuesto, ...(l.adicional ? [l.adicional] : [])], unidadId, descuento,
    });
  }
  return lineas;
}

// Guarda la factura como borrador o, con accion=emitir, la guarda y la emite (toma NCF y registra el asiento).
export async function guardarFactura(empresaId: string, facturaId: string | null, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario, permisos, empire, autorizaDescuentos } = await exigirPermiso(empresaId, "registrar", "/facturas");
  const conPago = texto(fd, "accion") === "emitir_pago"; // emitir y seguir a registrar el pago
  const emitirAhora = conPago || texto(fd, "accion") === "emitir";
  if (emitirAhora && !puede(permisos, "contabilizar")) return { error: "Tu perfil no permite emitir; guárdala como borrador." };
  const clienteId = texto(fd, "cliente");
  const tipo = texto(fd, "tipo");
  const fecha = texto(fd, "fecha");
  let vence = texto(fd, "vence");
  const moneda = texto(fd, "moneda") === "USD" ? "USD" : "DOP";
  const tasa = moneda === "DOP" ? 10000n : leerTasa(texto(fd, "tasa"));
  if (!esUuid(clienteId)) return { error: "Elige el cliente." };
  if (!esTipoFactura(tipo)) return { error: "Elige el tipo de comprobante." };
  if (!fechaValida(fecha)) return { error: "La fecha no es válida." };
  if (!fechaValida(vence)) vence = fecha;
  if (tasa === null) return { error: "Escribe la tasa del dólar." };
  const leidas = leerLineas(fd);
  if (typeof leidas === "string") return { error: leidas };
  if (!empire && leidas.some((l) => (l.descuento ?? 0n) > 0n)) return { error: "Los descuentos son de la facturación de Empire." };
  let lineas = leidas;
  let id: string;
  let ncf: string | null = null;
  try {
    ({ id, ncf } = await conEmpresa(empresaId, async (tx) => {
      // Empire (3c): el precio es el del catálogo; se revisa antes de reemplazar las líneas del borrador.
      let aumento = false;
      if (empire) {
        const r = await ajustarPrecios(tx, { clienteId, moneda, hoy: hoyISO(), autoriza: !!autorizaDescuentos, facturaId, lineas });
        lineas = r.lineas;
        aumento = r.aumento;
        if (aumento && !autorizaDescuentos && !texto(fd, "motivo_aumento").trim()) throw new ErrorContable("Escribe por qué cobras más que el precio de lista.");
      }
      const id = await guardarBorradorFactura(tx, {
        facturaId, empresaId, usuarioId: usuario.id, clienteId, tipo, fecha, vence, moneda, tasa, notas: texto(fd, "notas") || null, lineas,
        autorizaDescuento: autorizaDescuentos, motivoDescuento: texto(fd, "motivo_descuento"),
        tipoIngreso: texto(fd, "tipo_ingreso") || "01", cargoAppPct: await cargoDelCliente(tx, clienteId), // el formulario ya mostró los precios con el cargo
      });
      // El porqué de un precio más alto que el de lista: solo lo lee la dueña (no sale en la factura ni en lo que ve el cliente).
      if (empire) await tx`UPDATE facturas SET precio_motivo = ${aumento ? texto(fd, "motivo_aumento").trim().slice(0, 300) || null : null} WHERE id = ${id}`;
      // Si ya se emite factura electrónica, «emitir» deja el borrador: en la factura está dónde emitirla y cómo registrarla.
      // Con un descuento sin autorizar también queda en borrador, esperando.
      const [{ descuento_estado }] = await tx<{ descuento_estado: string | null }[]>`SELECT descuento_estado FROM facturas WHERE id = ${id}`;
      const emite = emitirAhora && descuento_estado !== "pedido" && !tocaEcf(await emisorEcf(tx, empresaId), fecha, tipo);
      return { id, ncf: emite ? (await emitir(tx, { empresaId, usuarioId: usuario.id, facturaId: id })).ncf : null };
    }));
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/e/${empresaId}`, "layout");
  if (ncf && conPago && moneda === "DOP") redirect(`/e/${empresaId}/cxc/pagar?cliente=${clienteId}&factura=${id}`);
  redirect(`/e/${empresaId}/facturas/${id}?${ncf ? "emitida" : "guardada"}=1`);
}

// Abono o adelanto al facturar (Prioridad 1.2 del prompt de Patricia): con la factura emitida, se aplica de una vez un pago por el porcentaje o
// el monto indicado y sale su recibo. El resto queda en cuentas por cobrar. Sin abono escrito no hace nada.
const FORMAS_ABONO = ["transferencia", "efectivo", "cheque", "tarjeta", "otro"];
async function abonoAlFacturar(tx: Tx, d: { empresaId: string; usuarioId: string; facturaId: string }, fd: FormData): Promise<number | null> {
  const valorTxt = texto(fd, "abono");
  if (!valorTxt) return null;
  const valor = leerMonto(valorTxt);
  if (valor === null) throw new ErrorContable("El abono no es un número válido.");
  const tipo = texto(fd, "abono_tipo") === "porcentaje" ? "porcentaje" : "monto";
  if (tipo === "porcentaje" && aCentavos(valor) > 10000n) throw new ErrorContable("El abono no puede pasar del 100 %.");
  const [f] = await tx<{ total: string; cliente_id: string; fecha: string; moneda: string }[]>`
    SELECT total::text, cliente_id, to_char(fecha, 'YYYY-MM-DD') AS fecha, moneda FROM facturas WHERE id = ${d.facturaId}`;
  if (f.moneda !== "DOP") throw new ErrorContable("El abono al facturar es para facturas en pesos; en dólares aplícalo en Cobros.");
  const monto = montoAbono(aCentavos(f.total), tipo, aCentavos(valor));
  if (monto <= 0n) return null;
  const forma = FORMAS_ABONO.includes(texto(fd, "abono_forma")) ? texto(fd, "abono_forma") : "transferencia";
  const cuenta = texto(fd, "abono_cuenta");
  if (cuenta && !esUuid(cuenta)) throw new ErrorContable("Elige la cuenta donde entró el abono.");
  return registrarCobro(tx, {
    empresaId: d.empresaId, usuarioId: d.usuarioId, clienteId: f.cliente_id, fecha: f.fecha, moneda: "DOP", tasa: 10000n, cuentaDestinoId: cuenta || null,
    formaPago: forma, referencia: texto(fd, "abono_referencia").slice(0, 60) || null, notas: "Abono al facturar",
    recibido: monto, retenciones: [], aplicaciones: [{ facturaId: d.facturaId, monto }],
  });
}

export async function emitirBorrador(empresaId: string, facturaId: string, _: Estado = {}, fd: FormData = new FormData()): Promise<Estado> {
  const acceso = await exigirPermisoRegistro(empresaId, "contabilizar", "/facturas", true);
  const { usuario } = acceso;
  // Con el permiso «con aprobación» no se emite: se pide la aprobación y el borrador espera (Prioridad 2.1).
  if (pideAprobacion(acceso, "contabilizar")) {
    if (texto(fd, "abono")) return { error: "Con aprobación no se puede abonar al emitir: pide la aprobación y registra el cobro después." };
    try {
      await conEmpresa(empresaId, async (tx) => {
        const t = await tituloDe(tx, "factura", facturaId);
        await solicitarAprobacion(tx, { empresaId, usuarioId: usuario.id, tipo: "factura", referenciaId: facturaId, ...t });
        await bitacora(tx, empresaId, usuario.id, "aprobacion_solicitada", { tipo: "factura", id: facturaId });
      });
    } catch (e) {
      return { error: mensajeError(e) };
    }
    revalidatePath(`/e/${empresaId}`, "layout");
    redirect(`/e/${empresaId}/facturas/${facturaId}?aprobacion=1`);
  }
  let recibo: number | null = null;
  try {
    recibo = await conEmpresa(empresaId, async (tx) => {
      await emitir(tx, { empresaId, usuarioId: usuario.id, facturaId });
      await cerrarSiPendiente(tx, { empresaId, usuarioId: usuario.id, tipo: "factura", referenciaId: facturaId });
      return abonoAlFacturar(tx, { empresaId, usuarioId: usuario.id, facturaId }, fd);
    });
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/e/${empresaId}`, "layout");
  redirect(`/e/${empresaId}/facturas/${facturaId}?emitida=1${recibo ? `&cobrado=${recibo}` : ""}`);
}

// Fecha y hora de firma de la e-CF (opcional): «AAAA-MM-DDTHH:MM» del navegador.
function firmaEcf(fd: FormData): string | null | false {
  const v = texto(fd, "ecf_firmada");
  if (!v) return null;
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(v) && fechaValida(v.slice(0, 10)) ? v.replace("T", " ") : false;
}

// Entrega E1: el borrador se emitió fuera como e-CF (Facturador Gratuito o proveedor): se registra con su e-NCF.
export async function registrarEcf(empresaId: string, facturaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await exigirPermisoRegistro(empresaId, "contabilizar", "/facturas");
  const codigo = leerCodigoEcf(texto(fd, "ecf_codigo"));
  const firmada = firmaEcf(fd);
  if (codigo === false) return { error: "El código de seguridad lleva solo letras y números, como sale en la factura." };
  if (firmada === false) return { error: "La fecha de firma no es válida." };
  let recibo: number | null = null;
  try {
    recibo = await conEmpresa(empresaId, async (tx) => {
      await registrarEcfEmitida(tx, { empresaId, usuarioId: usuario.id, facturaId, encf: texto(fd, "encf"), codigo, firmada });
      if (await verificarSiEsIguala(tx, { empresaId, usuarioId: usuario.id, facturaId })) {
        await bitacora(tx, empresaId, usuario.id, "iguala_verificada", { facturaId });
      }
      return abonoAlFacturar(tx, { empresaId, usuarioId: usuario.id, facturaId }, fd);
    });
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/e/${empresaId}`, "layout");
  redirect(`/e/${empresaId}/facturas/${facturaId}?emitida=1${recibo ? `&cobrado=${recibo}` : ""}`);
}

// Solo la dueña autoriza o rechaza un descuento pedido (3c).
export async function resolverDescuento(empresaId: string, facturaId: string, autorizar: boolean): Promise<Estado> {
  const { usuario, autorizaDescuentos } = await exigirPermiso(empresaId, "registrar", "/facturas");
  if (!autorizaDescuentos) return { error: "Los descuentos los autoriza la dueña." };
  if (!esUuid(facturaId)) return { error: "La factura no existe." };
  try {
    await conEmpresa(empresaId, async (tx) => {
      if (autorizar) await autorizarDescuento(tx, { usuarioId: usuario.id, facturaId });
      else await rechazarDescuento(tx, { empresaId, usuarioId: usuario.id, facturaId });
      await bitacora(tx, empresaId, usuario.id, autorizar ? "descuento_autorizado" : "descuento_rechazado", { id: facturaId });
    });
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/e/${empresaId}`, "layout");
  return { ok: autorizar ? "Descuento autorizado: ya se puede emitir." : "Descuento rechazado: la factura quedó al precio completo." };
}

// Un cliente que no existe todavía, desde la factura (3c): queda en Empresas Empire como cliente por trabajo y se le factura de una vez.
export async function crearClienteParaFacturar(empresaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { empresa, empire } = await exigirPermiso(empresaId, "registrar", "/facturas");
  if (!empire) return { error: "Aquí los clientes se crean en Clientes." };
  let cliente: string;
  try {
    fd.set("empresa", "nuevo");
    const { id: nueva } = await clienteDeFormulario(empresa.firma_id, fd);
    await conEmpresa(nueva, (tx) => tx`UPDATE empresas SET tipo_cliente = 'por_trabajo' WHERE id = ${nueva}`);
    const [c] = await conEmpresa(empresaId, (tx) => tx<{ id: string }[]>`SELECT id FROM clientes WHERE empresa_vinculada_id = ${nueva}`);
    if (!c) return { error: "El cliente se creó, pero no apareció en la facturación: búscalo en Clientes." };
    cliente = c.id;
  } catch (e) {
    return { error: e instanceof ErrorClienteRapido ? e.message : mensajeError(e) };
  }
  revalidatePath(`/e/${empresaId}`, "layout");
  redirect(`/e/${empresaId}/facturas/nueva?cliente=${cliente}`);
}

export async function descartarFactura(empresaId: string, facturaId: string): Promise<Estado> {
  const { usuario } = await exigirPermisoRegistro(empresaId, "registrar", "/facturas");
  try {
    await conEmpresa(empresaId, async (tx) => {
      await descartarBorradorFactura(tx, facturaId);
      await bitacora(tx, empresaId, usuario.id, "factura_borrador_descartada", { id: facturaId });
    });
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/e/${empresaId}`, "layout");
  redirect(`/e/${empresaId}/facturas?descartada=1`);
}

export async function crearNotaCredito(empresaId: string, facturaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const acceso = await exigirPermisoRegistro(empresaId, "revertir", "/facturas", true);
  const { usuario } = acceso;
  {
    const dif = await diferirSiPide(acceso, "revertir", { empresaId, accion: "notaCredito", args: [facturaId], fd: fd, titulo: "Crear una nota de crédito" });
    if (dif) return dif;
  }
  const fecha = texto(fd, "fecha");
  const subtotal = monto(fd, "subtotal");
  const impuestoId = texto(fd, "impuesto");
  const motivo = texto(fd, "motivo");
  if (!fechaValida(fecha)) return { error: "La fecha no es válida." };
  if (subtotal === null || subtotal <= 0n) return { error: "Escribe el monto sin impuestos." };
  if (!esUuid(impuestoId)) return { error: "Elige el impuesto." };
  if (!motivo) return { error: "Escribe el motivo." };
  // Nota emitida fuera como e-CF (E34): su e-NCF, código y fecha de firma.
  const encf = texto(fd, "encf") || null;
  const ecfCodigo = leerCodigoEcf(texto(fd, "ecf_codigo"));
  const ecfFirmada = firmaEcf(fd);
  const devolverDesde = texto(fd, "devolver_desde") || null;
  if (devolverDesde && !esUuid(devolverDesde)) return { error: "Elige la cuenta de la devolución." };
  if (ecfCodigo === false) return { error: "El código de seguridad lleva solo letras y números, como sale en la nota." };
  if (ecfFirmada === false) return { error: "La fecha de firma no es válida." };
  let id: string;
  try {
    id = await conEmpresa(empresaId, (tx) => emitirNotaCredito(tx, {
      empresaId, usuarioId: usuario.id, facturaId, fecha, subtotal, impuestoId, motivo, encf, ecfCodigo, ecfFirmada, devolverDesde,
    }));
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/e/${empresaId}`, "layout");
  redirect(`/e/${empresaId}/facturas/${id}?emitida=1`);
}

export async function anularComprobante(empresaId: string, facturaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const acceso = await exigirPermisoRegistro(empresaId, "revertir", "/facturas", true);
  const { usuario, paraClientes } = acceso;
  {
    const dif = await diferirSiPide(acceso, "revertir", { empresaId, accion: "anularComprobante", args: [facturaId], fd: fd, titulo: "Anular un comprobante" });
    if (dif) return dif;
  }
  // E3a: los usuarios del cliente hacen notas de crédito, pero anular lo hace Empire.
  if (paraClientes) return { error: "Anular un comprobante lo hace Empire: pídelo en Mis solicitudes." };
  const motivo = texto(fd, "motivo");
  if (!MOTIVOS_608[motivo]) return { error: "Elige el motivo de anulación." };
  try {
    await conEmpresa(empresaId, (tx) => anularFactura(tx, { empresaId, usuarioId: usuario.id, facturaId, motivo }));
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/e/${empresaId}`, "layout");
  redirect(`/e/${empresaId}/facturas/${facturaId}?anulada=1`);
}

// ───── Cobros ─────

export async function crearCobro(empresaId: string, _: Estado, fd: FormData): Promise<Estado> {
  // El cobro se contabiliza al guardarse (como compras y pagos): lo hace quien puede contabilizar.
  const { usuario } = await exigirPermiso(empresaId, "contabilizar", "/cobros");
  const clienteId = texto(fd, "cliente");
  const fecha = texto(fd, "fecha");
  const moneda = texto(fd, "moneda") === "USD" ? "USD" : "DOP";
  const tasa = moneda === "DOP" ? 10000n : leerTasa(texto(fd, "tasa"));
  const recibido = monto(fd, "recibido");
  const formaPago = texto(fd, "forma_pago");
  if (!esUuid(clienteId)) return { error: "Elige el cliente." };
  if (!fechaValida(fecha)) return { error: "La fecha no es válida." };
  if (tasa === null) return { error: "Escribe la tasa del dólar del día del cobro." };
  if (recibido === null) return { error: "Revisa los montos." };
  if (!["efectivo", "transferencia", "cheque", "tarjeta", "permuta", "otro"].includes(formaPago)) return { error: "Elige la forma de pago." };
  let aplicaciones: { facturaId: string; monto: bigint }[];
  let retenciones: { retencionId: string; monto: bigint }[];
  try {
    const leer = (campo: string, clave: string) => (JSON.parse(String(fd.get(campo) ?? "[]")) as Record<string, string>[]).map((a) => {
      const m = leerMonto(a.monto);
      if (m === null || !esUuid(a[clave])) throw new Error("monto");
      return { id: a[clave], monto: aCentavos(m) };
    });
    aplicaciones = leer("aplicaciones", "facturaId").map((a) => ({ facturaId: a.id, monto: a.monto }));
    retenciones = leer("retenciones", "retencionId").map((r) => ({ retencionId: r.id, monto: r.monto }));
  } catch {
    return { error: "Uno de los montos no es válido." };
  }
  let numero: number;
  try {
    numero = await conEmpresa(empresaId, (tx) => registrarCobro(tx, {
      empresaId, usuarioId: usuario.id, clienteId, fecha, moneda, tasa, cuentaDestinoId: texto(fd, "cuenta_destino"),
      formaPago, referencia: texto(fd, "referencia") || null, notas: texto(fd, "notas") || null, recibido, retenciones, aplicaciones,
    }));
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/e/${empresaId}`, "layout");
  const banco = await conciliarDesdeBanco(empresaId, texto(fd, "movimiento"), "cobros", numero, usuario.id);
  redirect(banco ?? `/e/${empresaId}/cobros/${numero}?nuevo=1`);
}

export async function anularRecibo(empresaId: string, numero: number, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "revertir", "/cobros");
  const motivo = texto(fd, "motivo");
  if (!motivo) return { error: "Escribe el motivo." };
  try {
    await conEmpresa(empresaId, (tx) => anularCobro(tx, { empresaId, usuarioId: usuario.id, numero, motivo }));
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/e/${empresaId}`, "layout");
  redirect(`/e/${empresaId}/cobros/${numero}?anulado=1`);
}

// ───── Configuración de ventas ─────

// Punto 11 del 12-dic: Empire enciende o apaga las retenciones de sus pantallas de cobro.
export async function guardarUsoRetenciones(empresaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario, empire } = await exigirPermiso(empresaId, "catalogo", "/configuracion");
  if (!empire) return { error: "Esta opción es de la empresa que factura" };
  const usar = fd.get("usar") === "on";
  await conEmpresa(empresaId, async (tx) => {
    await tx`UPDATE empresas SET usa_retenciones = ${usar} WHERE id = ${empresaId}`;
    await bitacora(tx, empresaId, usuario.id, "uso_retenciones", { usar });
  });
  revalidatePath(`/e/${empresaId}`, "layout");
  return { ok: usar ? "Las pantallas de cobro vuelven a pedir retenciones" : "Las pantallas de cobro ya no piden retenciones" };
}

export async function guardarCuentasEmpresa(empresaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "catalogo", "/configuracion");
  try {
    await conEmpresa(empresaId, async (tx) => {
      for (const clave of CLAVES_CUENTAS) {
        const cuentaId = texto(fd, clave);
        if (!esUuid(cuentaId)) throw new ErrorContable("Elige todas las cuentas");
        const [c] = await tx<{ de_detalle: boolean }[]>`SELECT de_detalle FROM cuentas WHERE id = ${cuentaId}`;
        if (!c?.de_detalle) throw new ErrorContable("Todas deben ser cuentas de detalle");
        await tx`INSERT INTO cuentas_empresa (empresa_id, clave, cuenta_id) VALUES (${empresaId}, ${clave}, ${cuentaId})
                 ON CONFLICT (empresa_id, clave) DO UPDATE SET cuenta_id = EXCLUDED.cuenta_id`;
      }
      await bitacora(tx, empresaId, usuario.id, "configuracion_cuentas", {});
    });
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/e/${empresaId}/configuracion`);
  return { ok: "Configuración guardada." };
}
