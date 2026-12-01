import { accesoFirma, esUuid } from "./acceso";
import { crearClienteCompleto, leerClienteCompleto } from "./cliente-nuevo";
import { conEmpresa } from "./db";
import { leerFicha } from "./empresas";
import { hoyISO } from "./montos";

// Prioridad 2.2 (P2c.2): alta rápida de un cliente desde cualquier pantalla de trabajo (Trámites, Solicitudes, Levantamiento, Facturas del
// cliente…). El formulario trae «empresa» (el cliente elegido o «nuevo») y, si es nuevo, su nombre y su RNC o cédula si lo tiene; con
// «en constitución» queda con nombre provisional y sin RNC. Quien lo crea sin ser administradora queda como su responsable.

export class ErrorClienteRapido extends Error {
  code = "P0001"; // mensajeError lo muestra tal cual
}

const texto = (fd: FormData, c: string) => String(fd.get(c) ?? "").trim();

// `prospecto`: si el cliente es nuevo, queda como prospecto (todavía no firma): sin tareas ni impuestos del mes hasta que «Pase a cliente».
export async function clienteDeFormulario(firmaId: string, fd: FormData, opciones: { prospecto?: boolean } = {}): Promise<{ id: string; nuevo: boolean }> {
  const { usuario, firma } = await accesoFirma(firmaId, false);
  const elegido = texto(fd, "empresa");
  if (elegido && elegido !== "nuevo") {
    if (!esUuid(elegido)) throw new ErrorClienteRapido("Elige el cliente.");
    return { id: elegido, nuevo: false };
  }
  if (!firma.crear_clientes) throw new ErrorClienteRapido("Crear clientes no está entre tus permisos: elige uno de la lista.");
  const alta = { firmaId, usuarioId: usuario.id, administrador: firma.administrador, propiaId: firma.empresa_propia_id };
  // «Registrar todos sus datos ahora»: la ficha completa y, si es administradora, las condiciones.
  if (fd.get("cliente_completo") === "on") {
    const datos = leerClienteCompleto(fd, firma.administrador, hoyISO());
    if (typeof datos === "string") throw new ErrorClienteRapido(datos);
    return { id: await crearClienteCompleto({ ...alta, ...datos }), nuevo: true };
  }
  const enConstitucion = fd.get("cliente_constitucion") === "on";
  const datos = new FormData();
  datos.set("nombre", texto(fd, "cliente_nombre"));
  const rnc = texto(fd, "cliente_rnc").replace(/[-\s]/g, "");
  datos.set("tipo_identificacion", rnc.length === 11 ? "cedula" : "rnc");
  datos.set("rnc", rnc);
  if (enConstitucion) datos.set("en_constitucion", "on");
  const ficha = leerFicha(datos);
  if (typeof ficha === "string") throw new ErrorClienteRapido(ficha === "Escribe la razón social o el nombre de la empresa." ? "Elige el cliente o escribe el nombre del nuevo." : ficha);
  const id = await crearClienteCompleto({ ...alta, ficha, condiciones: null });
  if (opciones.prospecto) await conEmpresa(id, (tx) => tx`UPDATE empresas SET estado_cliente = 'prospecto' WHERE id = ${id}`);
  return { id, nuevo: true };
}
