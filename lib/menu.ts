import { MODULOS, type Modulo, type Modulos } from "./modulos.ts";
import { VISTAS_PRESUPUESTO } from "./vistas-presupuesto.ts";
import { FUERA_DEL_MENU, GRUPO_PRIVADO, PESTANAS_CLIENTE, PESTANAS_CONTABLES, PESTANAS_SOLO_PROPIA, puedeVer } from "./pestanas.ts";

// El menú del equipo (rediseño por menú, entrega C; documento «Sistema Empire · Rediseño por menú», 30-nov-2026): cada nombre es un menú
// aparte que despliega solo lo suyo. Ya no hay selector de cliente arriba: las pantallas de un cliente piden elegirlo dentro de la pestaña
// (o siguen con el cliente que está abierto). Una misma pantalla puede tener dos accesos, pero nunca hay dos registros.
// Reconstrucción, entrega 1 (documento «Sistema Empire · Recopilación general», 3-dic-2026): 16 menús, cada uno un desplegable aparte. Las alertas ya no
// están en el menú: van en los dos íconos de la barra de arriba. Lo que el documento nombra y todavía no existe (Laboratorio de Imperios) llega en su
// entrega y por ahora no se ofrece.

export type Propia = { id: string; nombre: string; empire: boolean; retenciones?: boolean }; // retenciones: se usan en sus cobros (migración 131)

export type DatosMenu = {
  firmaId: string;
  empresaId: string | null;          // la empresa abierta, si la pantalla es de una
  admin: boolean;
  crearClientes: boolean;
  auditoria: boolean;                // ve el historial de cambios de la empresa abierta
  pestanas: string[] | null;         // lo que ve la persona en la empresa abierta (null = todas)
  propias: Propia[];                 // las empresas de la dueña que la persona puede abrir
  pestanasPropia: string[] | null | false; // lo que ve en Empire (false = sin acceso)
  sinNegocio?: boolean;              // marca de la persona (migración 092): sin Contabilidad Empire, presupuesto ni reportes del negocio
  modulos?: Modulos | null;          // módulos marcados a la persona (fase 2, entrega 11); sin marcar, como antes
};

// base y ruta: para los enlaces a una pestaña de una empresa, con ellos se sabe cuál está abierta.
export type Enlace = { href: string; nombre: string; base?: string; ruta?: string };
export type Grupo = { titulo?: string; enlaces: Enlace[]; plegable?: boolean }; // plegable: se abre y se cierra dentro del menú
export type SeccionMenu = { clave: string; titulo: string; grupos: Grupo[]; nota?: string };

// Pantallas dentro de una pestaña que tienen su propio acceso en el menú.
const SUBRUTAS = ["/cxc/pagar", "/cxc/lista", "/facturas/nueva", "/facturas/electronica", "/facturas/reportes", "/facturas/configuracion", "/expediente/legales", "/dgii/fuera-606", "/igualas/precios", "/tramites/calendario", "/tramites/nuevo", "/tramites/reportes"];
const RUTAS = [...PESTANAS_CLIENTE.flatMap((s) => s.enlaces.map(([r]) => r)), ...SUBRUTAS];
const NOMBRES = new Map(PESTANAS_CLIENTE.flatMap((s) => s.enlaces));

// Las pantallas que son pestañas de la ficha del cliente.
const DE_LA_FICHA = ["", "/empresa", "/expediente", "/bitacora"];

// A la vista, sin abrir ningún menú: lo que la secretaria usa todo el día.
export const accesosDirectos = (firmaId: string): Enlace[] => [
  { href: `/firma/${firmaId}/mi-agenda`, nombre: "Mi agenda" },
  { href: `/firma/${firmaId}/envios`, nombre: "Bandeja de envíos" },
];

export function armarMenus(d: DatosMenu): SeccionMenu[] {
  const firma = `/firma/${d.firmaId}`;
  const propia = d.propias.find((p) => p.id === d.empresaId) ?? null;
  const cliente = d.empresaId && !propia ? `/e/${d.empresaId}` : null; // el cliente abierto
  const empire = d.propias.find((p) => p.empire) ?? null;
  const si = (condicion: unknown, ...enlaces: (Enlace | null)[]) => (condicion ? enlaces : []);
  const limpios = (enlaces: (Enlace | null)[]) => enlaces.filter((e): e is Enlace => !!e);

  // Pantalla de la firma.
  const f = (ruta: string, nombre: string): Enlace => ({ href: firma + ruta, nombre });

  // Pestaña de un cliente: la del cliente abierto o, sin ninguno, la pantalla para elegirlo. Sin cliente abierto no se sabe si lleva
  // contabilidad: casi ninguno la lleva, así que esas pestañas no se ofrecen.
  const veEnCliente = (r: string) => !PESTANAS_SOLO_PROPIA.includes(r) && !FUERA_DEL_MENU.includes(r)
    && (cliente ? puedeVer(d.pestanas, r) && (r !== "/historial" || d.auditoria) : !PESTANAS_CONTABLES.includes(r));
  // «permiso» es la pestaña que cuida la pantalla, si no es ella misma.
  const c = (ruta: string, nombre = NOMBRES.get(ruta) ?? ruta, permiso = ruta): Enlace | null => !veEnCliente(permiso) ? null
    : cliente ? { href: cliente + ruta, nombre, base: cliente, ruta }
      : { href: `${firma}/elegir?a=${encodeURIComponent(ruta || "/")}`, nombre };

  // Pestaña de Empire (la empresa que le factura a los clientes). «permiso» es la pestaña que la cuida, si no es ella misma.
  const e = (ruta: string, nombre: string, permiso = ruta): Enlace | null =>
    empire && d.pestanasPropia !== false && puedeVer(d.pestanasPropia, permiso) ? { href: `/e/${empire.id}${ruta}`, nombre, base: `/e/${empire.id}`, ruta } : null;

  const seccion = (clave: string, titulo: string, enlaces: (Enlace | null)[], nota?: string): SeccionMenu =>
    ({ clave, titulo, grupos: limpios(enlaces).length ? [{ enlaces: limpios(enlaces) }] : [], nota });

  const secciones: SeccionMenu[] = [
    seccion("firma", "Firma", [
      f("", "Inicio de la firma"), f("/aprobaciones", "Por aprobar"),
      f("/tareas", "Tareas del mes"), f("/reportes", "Reportes del mes"), f("/bitacora", "Bitácora de la firma"), f("/mensajes", "Mensajes predeterminados"),
      ...si(d.admin && !d.sinNegocio, f("/rentabilidad", "Rentabilidad por cliente")),
    ]),
    // Lo de un cliente está en su ficha (rediseño, entrega 9): aquí solo se llega a ella.
    seccion("clientes", "Clientes", [
      f("/clientes", "Lista de clientes"), ...si(d.crearClientes, f("/clientes/nuevo", "Nuevo cliente")), f("/clientes/reportes", "Reportes de clientes"),
      ...si(d.admin, f("/clientes/configuracion", "Configuración de clientes")),
    ]),
    // Trámites y solicitudes es menú propio, entre los tres primeros (ajustes del 11-dic-2026).
    seccion("tramites", "Trámites y solicitudes", [f("/tramites", "Trámites abiertos"), f("/solicitudes", "Solicitudes"), f("/tramites/calendario", "Calendario de trabajo"), f("/documentos-tramites", "Documentos de los trámites"), c("/solicitudes", "Formularios"), ...si(d.admin, f("/tipos-tramite", "Configuración de trámites"), f("/tipos-solicitud", "Tipos de solicitud"))]),
    // Lo que Empire le factura a sus clientes (no su contabilidad): el catálogo de servicios, facturar, las facturas emitidas, las igualas y los abonos.
    // Rediseño, entrega 10: pantallas de trabajo, Reportes y Configuración (catálogo, precios, igualas, recurrentes y comprobantes).
    seccion("facturacion", "Facturación", [
      e("/facturas/nueva", "Nueva factura", "/facturas"), e("/facturas", "Facturas emitidas"), e("/propuestas", "Propuestas"), e("/cobros", "Abonos y pagos"),
      // Quien cobra sin ver los pagos recibidos entra directo a «Por cobrar».
      d.pestanasPropia !== false && !puedeVer(d.pestanasPropia, "/cobros") ? e("/cxc/lista", "Por cobrar", "/cxc") : null,
      e("/facturas/reportes", "Reportes de facturación", "/facturas"), e("/facturas/configuracion", "Configuración de facturación", "/facturas"),
      // Lo del cobro de cada mes (antes estaba en Contabilidad; rediseño, entrega 12).
      ...si(d.admin && !d.sinNegocio && !!empire, f("/empire/tareas", "Tareas de cobro"), f("/empire/mensajes", "Mensajes de cobro"), f("/empire/cargo-aplicacion", "Cargo por la aplicación")),
    ]),
    seccion("facturas", "Facturas y documentos", [f("/facturas-subidas", "Facturas y documentos")]),
    seccion("impuestos", "Impuestos", [
      f("/impuestos", "Impuestos del mes"), f("/impuestos/comparar", "Calculado contra presentado"), f("/calendario", "Calendario fiscal"), c("/dgii"), c("/dgii/fuera-606", "Facturas fuera del 606", "/dgii"), f("/consultas-dgii", "Consultas DGII"),
      c("/notificaciones", "Notificaciones y pago de impuestos"), c("/comprobantes"),
      c("/fiscal"), f("/firmantes", "Firmantes de e-CF"), c("/fiscal/impuestos", "Tasas"), c("/fiscal/retenciones"),
    ]),
    seccion("reportes", "Reportes y análisis", [c("/estados"), f("/informe", "Dictamen y estados"), f("/estados-manuales", "Estados financieros a mano"), f("/analisis", "Análisis financiero")]),
    seccion("documentos", "Documentos", [f("/plantillas", "Generar documento"), ...si(d.admin, f("/plantillas/configuracion", "Plantillas")), f("/firmas", "Firma digital")]),
    seccion("laboral", "Laboral", [f("/empleados", "Empleados por cliente"), f("/laboral", "Prestaciones laborales"), f("/navidad", "Salario de Navidad"), f("/vacaciones", "Vacaciones"), f("/nomina", "Nómina y archivo TSS"), f("/cartas", "Cartas de trabajo")]),
    seccion("auditoria", "Auditoría", [f("/auditoria", "Auditorías")]),
    seccion("inventario", "Inventario", [f("/inventario", "Conteos de inventario")]),
    seccion("vendario", "Vendario", [f("/vendario", "Solicitudes y clientes"), f("/vendario/salud", "Salud de la integración")]),
    d.sinNegocio || d.modulos ? seccion("contabilidad", "Contabilidad", []) : contabilidad(d, firma, empire, e),
    seccion("administracion", "Administración", [
      ...si(d.admin, f("/equipo", "Personas y accesos"), f("/normas", "Normas y tasas")),
      ...si(d.admin && !d.sinNegocio, f("/respaldo", "Respaldo y descarga")),
      ...si(d.admin, f("/arranque", "Asistente de arranque")), f("/manual", "Manual de uso"), f("/actividad", "Historial de cambios"), { href: "/cuenta", nombre: "Mi cuenta" },
    ]),
    // Laboratorio de Imperios va al final, con los talleres dentro (fase 2, 30-dic-2026). Lo ven las administradoras que ven el negocio; lo demás llega por entregas.
    seccion("laboratorio", "Laboratorio de Imperios", d.admin && !d.sinNegocio ? [f("/talleres/resumen", "Resumen"), f("/talleres/calendario", "Calendario de talleres"), f("/talleres", "Talleres"), f("/talleres/interesados", "Interesados"), f("/talleres/inscripciones", "Inscripciones y pagos"), f("/talleres/estudiantes", "Estudiantes y empresas"), f("/talleres/asistencia", "Asistencia, tareas y certificados"), f("/talleres/cierre", "Cierre y reparto"), f("/talleres/reportes", "Reportes"), f("/talleres/configuracion", "Configuración de talleres")] : []),
  ];

  // Una pestaña de cliente que todavía no tenga su lugar (una nueva, o la contabilidad de un cliente marcado) no se pierde.
  if (cliente) {
    const ubicadas = new Set(secciones.flatMap((s) => s.grupos.flatMap((g) => g.enlaces.filter((x) => x.base === cliente).map((x) => x.ruta))));
    const otros = limpios(PESTANAS_CLIENTE.flatMap((s) => s.enlaces.map(([r]) => r))
      // Lo que el cliente sube se atiende en «Facturas y documentos», no desde su menú.
      // Las pantallas de la ficha del cliente tampoco: se llega por sus pestañas.
      .filter((r) => r !== "/facturas-subidas" && r !== "/recepcion" && r !== "/usuarios" && r !== "/historial" && !DE_LA_FICHA.includes(r) && !ubicadas.has(r)).map((r) => c(r)));
    if (otros.length) secciones.find((s) => s.clave === "clientes")!.grupos.push({ titulo: "Otros", enlaces: otros });
  }
  // Con módulos marcados, cada quien ve solo los suyos; el Inicio, Contabilidad y Administración tienen su propia regla.
  const marcado = (s: SeccionMenu): SeccionMenu => {
    if (!d.modulos || !MODULOS.some((m) => m.clave === s.clave) || d.modulos[s.clave as Modulo]) return s;
    const inicio = s.clave === "firma" ? s.grupos.flatMap((g) => g.enlaces.filter((x) => x.href === firma)) : [];
    return { ...s, grupos: inicio.length ? [{ enlaces: inicio }] : [] };
  };
  return secciones.map(marcado).filter((s) => s.grupos.length || s.nota);
}

const EN_OTRO_LUGAR = ["/facturas", "/igualas", "/recurrentes", "/propuestas", "/cobros", "/anticipos", "/cxc", "/clientes", "/servicios", "/compras", "/pagos", "/cxp", "/salidas", "/usuarios", "/proveedores"];

// Menú «Contabilidad»: la de Empire, con su presupuesto y todas sus herramientas; las demás empresas de la dueña, si quedan.
function contabilidad(d: DatosMenu, firma: string, empire: Propia | null, e: (ruta: string, nombre: string, permiso?: string) => Enlace | null): SeccionMenu {
  const grupos: Grupo[] = [];
  const agregar = (titulo: string | undefined, enlaces: (Enlace | null)[]) => {
    const l = enlaces.filter((x): x is Enlace => !!x);
    if (l.length) grupos.push({ titulo, enlaces: l });
  };
  // Las pestañas de una empresa de la dueña que la persona ve. Lo del día a día de un cliente (documentos, expediente, solicitudes,
  // bitácora) no es de una empresa propia.
  const pestanas = (empresa: Propia, ve: string[] | null) => PESTANAS_CLIENTE.filter((s) => s.grupo !== "Cliente elegido").flatMap((s) =>
    s.enlaces.filter(([r]) => r !== "" && !FUERA_DEL_MENU.includes(r) && puedeVer(ve, r)
      && (empresa.empire || !PESTANAS_SOLO_PROPIA.includes(r)) && (r !== "/historial" || d.empresaId !== empresa.id || d.auditoria)
      && (r !== "/fiscal/retenciones" || !empresa.empire || empresa.retenciones))
      .map(([r, n]) => ({ grupo: s.grupo, enlace: { href: `/e/${empresa.id}${r}`, nombre: n, base: `/e/${empresa.id}`, ruta: r } })));
  // Los reportes del negocio son de Empire, así que van aquí (esta sección no sale a quien no ve el negocio).
  const negocio = d.admin ? { href: `${firma}/negocio`, nombre: "Reportes" } : null;
  if (!(empire && d.pestanasPropia !== false && d.admin)) agregar(undefined, [negocio]);
  // Solo quien administra ve la contabilidad y el presupuesto; la facturación tiene su propio menú (11-dic-2026). Va por grupos que se
  // abren y se cierran, con el presupuesto primero (correcciones del 12-dic).
  if (empire && d.pestanasPropia !== false && d.admin) {
    agregar(undefined, [{ href: `${firma}/empire/cargar-gasto`, nombre: "Cargar gasto" }, e("", "Resumen")]);
    const propias = pestanas(empire, d.pestanasPropia);
    const de = (...rutas: string[]) => rutas.map((r) => propias.find((p) => p.enlace.ruta === r)?.enlace ?? null);
    const firmaEnlace = (ruta: string, nombre: string) => ({ href: firma + ruta, nombre });
    const grupos_: [string, (Enlace | null)[]][] = [
      ["Presupuesto", [
        ...VISTAS_PRESUPUESTO.map(([k, n]) => firmaEnlace(`/empire/presupuesto?ver=${k}`, n)),
        firmaEnlace("/empire/presupuesto/configuracion", "Configuración del presupuesto"),
      ]],
      ["Bancos", [...de("/bancos").map((x) => x && { ...x, nombre: "Mis cuentas" }), firmaEnlace("/empire/transferir", "Transferir"), firmaEnlace("/empire/conciliar", "Conciliar")]],
      ["Asientos y libros", de("/asientos", "/plantillas", "/cierres", "/diario", "/mayor", "/balanza")],
      ["Estados financieros", de("/estados")],
      ["Impuestos", de("/dgii", "/comprobantes", "/fiscal", "/certificado", "/fiscal/impuestos", "/fiscal/retenciones")],
      ["Laboral", [["/empleados", "Empleados"], ["/nomina", "Nómina y TSS"], ["/navidad", "Salario de Navidad"], ["/vacaciones", "Vacaciones"], ["/laboral", "Prestaciones"], ["/cartas", "Cartas de trabajo"]]
        .map(([r, n]) => firmaEnlace(`${r}?empresa=${empire.id}`, n))],
      ["", [firmaEnlace("/empire/reportes", "Reportes")]],
      ["Configuración", de("/empresa", "/catalogo", "/configuracion", "/historial")],
    ];
    // Facturar y cobrar está en el menú Facturación; comprar y pagar, dentro del Presupuesto (rediseño, entrega 12).
    const puestas = new Set([...grupos_.flatMap(([, l]) => l), ...de(...EN_OTRO_LUGAR)].map((x) => x?.href));
    grupos_[grupos_.length - 1][1].push(...propias.filter((p) => !puestas.has(p.enlace.href)).map((p) => p.enlace)); // una pestaña nueva no se pierde
    for (const [titulo, enlaces] of grupos_) {
      const l = enlaces.filter((x): x is Enlace => !!x);
      if (l.length) grupos.push(titulo ? { titulo, enlaces: l, plegable: true } : { enlaces: l }); // sin título: una opción suelta
    }
  }
  const otras = d.propias.filter((p) => !p.empire);
  agregar("Otras empresas", otras.map((p) => ({ href: `/e/${p.id}`, nombre: p.nombre })));
  const abierta = otras.find((p) => p.id === d.empresaId);
  if (abierta) for (const s of PESTANAS_CLIENTE) {
    agregar(s.grupo === "Configuración del cliente" ? "Configuración" : s.grupo === GRUPO_PRIVADO ? "Salidas de dinero" : s.grupo,
      pestanas(abierta, d.pestanas).filter((p) => p.grupo === s.grupo).map((p) => p.enlace));
  }
  const nota = !empire ? (d.admin ? "Falta el RNC de la firma para preparar la contabilidad de Empire. Se escribe en Clientes › Configuración de clientes." : "La contabilidad la ven quienes tienen acceso a ella.") : undefined;
  return { clave: "contabilidad", titulo: "Contabilidad", grupos, nota };
}

// El enlace de la pantalla abierta. En una empresa gana la pestaña más larga (/cxc/pagar antes que /cxc); en la firma, la dirección más larga.
export function enlaceActivo(secciones: SeccionMenu[], ruta: string): Set<string> {
  const todos = secciones.flatMap((s) => s.grupos.flatMap((g) => g.enlaces));
  const deEmpresa = (x: Enlace) => {
    if (x.ruta === "") return ruta === x.base;
    const href = x.base! + x.ruta;
    return ruta === href || (ruta.startsWith(href + "/") && !RUTAS.some((o) => o.length > x.ruta!.length && (ruta === x.base! + o || ruta.startsWith(x.base! + o + "/"))));
  };
  const deFirma = todos.filter((x) => !x.base).map((x) => x.href);
  const activos = todos.filter((x) => {
    if (x.base) return deEmpresa(x);
    if (ruta === x.href) return true;
    // El Inicio de la firma solo en su dirección exacta.
    if (/^\/firma\/[^/]+$/.test(x.href) || !ruta.startsWith(x.href + "/")) return false;
    return !deFirma.some((h) => h.length > x.href.length && (ruta === h || ruta.startsWith(h + "/")));
  });
  // En una pantalla de la ficha de un cliente, se marca la lista de clientes.
  if (!activos.length && /^\/e\/[^/]+(\/(empresa|expediente|bitacora)(\/.*)?)?$/.test(ruta)) {
    return new Set(todos.filter((x) => !x.base && x.href.endsWith("/clientes")).map((x) => x.href));
  }
  // Lo que se abre desde Configuración o Reportes de facturación marca esa entrada.
  const dentroDe = /^\/e\/[^/]+\/(servicios|igualas|recurrentes|comprobantes|clientes)(\/|$)/.test(ruta) ? "/facturas/configuracion"
    : /^\/e\/[^/]+\/(cxc\/(pagar|lista)|anticipos)(\/|$)/.test(ruta) ? "/cobros"
    : /^\/e\/[^/]+\/(facturas|cxc)(\/|$)/.test(ruta) ? "/facturas/reportes" : null;
  // Los reportes del negocio se abren desde «Reportes».
  if (!activos.length && /^\/firma\/[^/]+\/negocio(\/|$)/.test(ruta)) return new Set(todos.filter((x) => x.href.endsWith("/empire/reportes")).map((x) => x.href));
  if (!activos.length && dentroDe) return new Set(todos.filter((x) => x.ruta === dentroDe).map((x) => x.href));
  return new Set(activos.map((x) => x.href));
}

// El menú que se marca como el actual: el que tenga la pantalla abierta (si está en dos, gana Contabilidad cuando se está en una empresa de la
// dueña). Si ninguno la tiene (una pantalla interior), Contabilidad cuando se está en una de esas empresas.
export function seccionActual(secciones: SeccionMenu[], activos: Set<string>, enContabilidad: boolean): string | null {
  const con = secciones.filter((s) => s.grupos.some((g) => g.enlaces.some((x) => activos.has(x.href)))).map((s) => s.clave);
  if (enContabilidad && (!con.length || con.includes("contabilidad"))) return "contabilidad";
  return con[0] ?? null;
}
