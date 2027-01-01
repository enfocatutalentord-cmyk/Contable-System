import { CON_APROBACION, guardarNivel, type Permiso } from "./permisos.ts";
import { PESTANAS_FACTURACION_EMPIRE, TODAS_LAS_PESTANAS } from "./pestanas.ts";

// Fase 2, entrega 11: a cada persona del equipo se le marcan los módulos del menú que trabaja, con «Acceso» o «Solo ver». Dentro de un
// módulo marcado ve todos los clientes. Contabilidad y Administración no se marcan: son de las administradoras.
export type Modulo = "firma" | "clientes" | "tramites" | "facturacion" | "facturas" | "impuestos" | "reportes" | "documentos" | "laboral" | "auditoria" | "inventario" | "vendario";
export type NivelModulo = "acceso" | "ver";
export type Modulos = Partial<Record<Modulo, NivelModulo>>;

// Cada módulo con las pestañas de un cliente que necesita y las pantallas de la firma que son suyas.
export const MODULOS: { clave: Modulo; nombre: string; pestanas: string[]; firma: string[] }[] = [
  { clave: "firma", nombre: "Firma (por aprobar, tareas y reportes del mes, bitácora, mensajes)", pestanas: [], firma: ["aprobaciones", "tareas", "reportes", "bitacora", "mensajes", "rentabilidad"] },
  { clave: "clientes", nombre: "Clientes", pestanas: ["/empresa", "/expediente", "/bitacora", "/historial"], firma: ["clientes", "bienvenida"] },
  { clave: "tramites", nombre: "Trámites y solicitudes", pestanas: ["/solicitudes", "/expediente"], firma: ["tramites", "solicitudes", "documentos-tramites", "tipos-tramite", "tipos-solicitud"] },
  { clave: "facturacion", nombre: "Facturación", pestanas: ["/facturas", "/igualas", "/recurrentes", "/propuestas", "/cobros", "/anticipos", "/cxc", "/cxc/estado", "/clientes", "/servicios"], firma: [] },
  { clave: "facturas", nombre: "Facturas y documentos", pestanas: ["/facturas-subidas", "/recepcion", "/compras", "/pagos", "/cxp", "/cxp/estado", "/proveedores"], firma: ["facturas-subidas", "documentos"] },
  { clave: "impuestos", nombre: "Impuestos", pestanas: ["/dgii", "/comprobantes", "/fiscal", "/certificado", "/fiscal/impuestos", "/fiscal/retenciones", "/notificaciones"], firma: ["impuestos", "calendario", "consultas-dgii", "firmantes"] },
  { clave: "reportes", nombre: "Reportes y análisis", pestanas: ["/estados", "/diario", "/mayor", "/balanza", "/asientos", "/plantillas", "/bancos", "/cierres", "/catalogo", "/configuracion"], firma: ["informe", "estados-manuales", "analisis"] },
  { clave: "documentos", nombre: "Documentos", pestanas: ["/expediente"], firma: ["documentos-cliente", "plantillas", "documentos-empresa", "cartas-empresa", "documentos-empire", "formatos", "firmas"] },
  { clave: "laboral", nombre: "Laboral", pestanas: ["/expediente"], firma: ["empleados", "laboral", "navidad", "vacaciones", "nomina", "cartas"] },
  { clave: "auditoria", nombre: "Auditoría", pestanas: ["/expediente"], firma: ["auditoria"] },
  { clave: "inventario", nombre: "Inventario", pestanas: ["/expediente"], firma: ["inventario"] },
  { clave: "vendario", nombre: "Vendario", pestanas: [], firma: ["vendario"] },
];

// Casillas de inicio (antes, los roles): marcan los módulos y después se ajustan.
const todos = (n: NivelModulo) => Object.fromEntries(MODULOS.map((m) => [m.clave, n])) as Modulos;
export const INICIOS: { nombre: string; modulos: Modulos }[] = [
  { nombre: "Coordinadora", modulos: { firma: "acceso", clientes: "acceso", tramites: "acceso", facturacion: "acceso", facturas: "acceso", documentos: "acceso", impuestos: "ver" } },
  { nombre: "Auxiliar", modulos: { clientes: "acceso", tramites: "acceso", facturas: "acceso", documentos: "acceso", impuestos: "ver" } },
  { nombre: "Facturación", modulos: { facturacion: "acceso", clientes: "ver" } },
  { nombre: "Contadora", modulos: todos("acceso") },
  { nombre: "Solo ver todo", modulos: todos("ver") },
];

const mayor = (niveles: (NivelModulo | undefined)[]): NivelModulo | null => (niveles.includes("acceso") ? "acceso" : niveles.includes("ver") ? "ver" : null);

// Nivel de la persona en una pestaña de un cliente (el Resumen es de todos los módulos). null = no la tiene.
export const nivelDePestana = (m: Modulos, pestana: string): NivelModulo | null =>
  mayor(MODULOS.filter((x) => pestana === "" || x.pestanas.includes(pestana)).map((x) => m[x.clave]));

// El módulo de una pantalla de la firma (/firma/<id>/<pantalla>/…). null = es de todos (inicio, mi agenda, chat, manual…).
export const moduloDeFirma = (ruta: string): Modulo | null => {
  const parte = ruta.split("?")[0].split("/")[3] ?? "";
  return MODULOS.find((x) => x.firma.includes(parte))?.clave ?? null;
};

export type Opciones = { aprobar: boolean; conAprobacion: boolean };

// Lo que se guarda para los clientes y para Empire a partir de los módulos marcados.
export function accesosDe(m: Modulos, o: Opciones) {
  const conNivel = (claves: Modulo[]) => claves.filter((c) => m[c] === "acceso");
  const permisos = (claves: Modulo[]) => {
    const p = new Set<Permiso>(["ver", "exportar"]);
    if (conNivel(claves).length) for (const x of ["registrar", "contabilizar", "revertir", "adjuntar", "cerrar"] as Permiso[]) p.add(x);
    if (conNivel(claves).some((c) => c === "clientes" || c === "laboral")) p.add("empresa");
    if (conNivel(claves).includes("clientes")) p.add("auditoria");
    if (conNivel(claves).includes("impuestos")) p.add("impuestos");
    if (o.aprobar) p.add("aprobar");
    return [...p].map((x) => guardarNivel(x, o.conAprobacion && CON_APROBACION.includes(x) ? "aprob" : "si")!);
  };
  const marcados = MODULOS.filter((x) => m[x.clave]);
  return {
    permisosClientes: permisos(marcados.map((x) => x.clave)),
    pestanasClientes: TODAS_LAS_PESTANAS.filter((r) => r === "" || marcados.some((x) => x.pestanas.includes(r))),
    // En Empire una persona sin administración solo factura y cobra.
    permisosEmpire: m.facturacion ? permisos(["facturacion"]) : null,
    pestanasEmpire: m.facturacion ? PESTANAS_FACTURACION_EMPIRE : null,
  };
}

// Lee las casillas de la pantalla: cada módulo trae «acceso», «ver» o nada.
export function leerModulos(fd: FormData): Modulos {
  const m: Modulos = {};
  for (const { clave } of MODULOS) {
    const v = String(fd.get(`modulo|${clave}`) ?? "");
    if (v === "acceso" || v === "ver") m[clave] = v;
  }
  return m;
}
