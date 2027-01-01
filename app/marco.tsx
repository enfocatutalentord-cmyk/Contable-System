import type { Modulos } from "@/lib/modulos";
import Link from "next/link";
import { Suspense } from "react";
import type { Usuario } from "@/lib/auth";
import { accesosDirectos, armarMenus } from "@/lib/menu";
import { salir } from "./acciones-cuenta";
import { AbrirCajas } from "./abrir-cajas";
import { AlertasBarra } from "./alertas-barra";
import { AvisoAgenda } from "./aviso-agenda";
import { BotonMenu } from "./boton-menu";
import { Buscador } from "./buscador";
import { Menu } from "./e/[id]/menu";
import { MenuUsuario } from "./menu-usuario";
import { SelectorCliente } from "./selector-cliente";
import { EnPanel } from "./panel-formulario";

import { nombreCorto } from "@/lib/nombre-corto";
import { estiloDeMarca, marcaDe } from "@/lib/marca-firma";
import { Icono } from "./ui/icono";

// Marco único de la aplicación (reconstrucción, entrega 1): barra de arriba con la marca, el buscador (Ctrl+K), el chat del equipo, los dos
// íconos de alertas y el menú de la persona; a la izquierda, un menú aparte por cada trabajo. El cliente se elige dentro de cada pestaña; los
// usuarios de los clientes con más de una empresa sí la cambian bajo la barra.
export async function Marco({ firma, clientes, actual, usuario, perfil, admin, crearClientes = false, auditoria, pestanas = null, pestanasPropia = false, soloCliente = false, chatSinLeer = 0, sinNegocio = false, modulos = null, franja, children }: {
  firma: { id: string; nombre: string };
  clientes: { id: string; nombre: string; propia?: boolean; empire?: boolean; usa_retenciones?: boolean }[];
  actual: string | null;
  usuario: Usuario;
  perfil: string;
  admin: boolean;
  crearClientes?: boolean;
  auditoria: boolean;
  pestanas?: string[] | null;
  pestanasPropia?: string[] | null | false; // lo que ve la persona en la empresa propia (false = sin acceso)
  soloCliente?: boolean;
  chatSinLeer?: number; // mensajes del chat del equipo sin leer
  sinNegocio?: boolean; // sin Contabilidad Empire, presupuesto ni reportes del negocio (migración 092)
  modulos?: Modulos | null; // módulos marcados a la persona (fase 2, entrega 11)
  franja?: React.ReactNode; // aviso fijo arriba (supervisión de la plataforma)
  children: React.ReactNode;
}) {
  // Las empresas de la dueña van en «Contabilidad» (Prioridad 1.1), sin «SRL» al final para que el menú quede corto.
  const propias = soloCliente ? [] : clientes.filter((c) => c.propia).map((p) => ({ id: p.id, nombre: nombreCorto(p.nombre), empire: !!p.empire, retenciones: !!p.usa_retenciones }));
  // Logo y colores de la firma (fase 2, entrega 13a); sin nada guardado, la marca de Empire.
  const marca = await marcaDe(firma.id);
  const estilo = estiloDeMarca(marca), propia = !!(marca.logo || estilo);
  const datosMenu = { firmaId: firma.id, empresaId: actual, admin, crearClientes, auditoria, pestanas, propias, pestanasPropia, sinNegocio, modulos };
  // Las pantallas del menú también se buscan desde el buscador de arriba.
  const pantallas = soloCliente ? [] : [...accesosDirectos(firma.id).map((x) => ({ ...x, seccion: "A la vista" })),
    ...armarMenus(datosMenu).flatMap((m) => m.grupos.flatMap((g) => g.enlaces.map((x) => ({ nombre: x.nombre, href: x.href, seccion: m.titulo }))))];
  return (
    <>
      <EnPanel /><Suspense><AbrirCajas /></Suspense>
      {estilo && <style>{estilo}</style>}
      <header className="barra-superior">
        <BotonMenu />
        <Link href="/empresas" className="marca-superior" aria-label={`${propia ? firma.nombre : "Empire Tax & Legal"} · Inicio`}>
          {marca.logo
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={marca.logo} alt="" style={{ height: 36, width: "auto", maxWidth: 90, objectFit: "contain", background: "#fff", borderRadius: 6, padding: 2 }} />
            // eslint-disable-next-line @next/next/no-img-element
            : !propia && <img src="/marca/simbolo-inverso.svg" alt="" width={39} height={36} />}
          <span className="titulo"><strong>{propia ? firma.nombre.toUpperCase() : "EMPIRE TAX & LEGAL"}</strong><span>Sistema contable</span></span>
        </Link>
        <span className="espacio" />
        {!soloCliente && <Buscador firmaId={firma.id} pantallas={pantallas} />}
        <span className="espacio" />
        <div className="acciones-superior">
          {!soloCliente && (
            <Link href={`/firma/${firma.id}/chat`} className="icono-barra" aria-label={chatSinLeer ? `Chat del equipo, ${chatSinLeer} sin leer` : "Chat del equipo"}>
              <Icono nombre="chat" /><span className="texto-icono">Chat</span>
              {chatSinLeer > 0 && <span className="contador-barra">{chatSinLeer}</span>}
            </Link>
          )}
          {!soloCliente && <AvisoAgenda firmaId={firma.id} usuarioId={usuario.id} />}
          {!soloCliente && <AlertasBarra firmaId={firma.id} />}
          <MenuUsuario nombre={usuario.nombre} perfil={perfil} firma={firma.nombre}
            salir={<form action={salir}><button className="opcion">Salir</button></form>} />
        </div>
      </header>
      <div className="app">
        <nav className="menu" id="menu-principal" aria-label="Menú principal">
          <Suspense><Menu {...datosMenu} soloCliente={soloCliente} /></Suspense>
        </nav>
        <div className="principal">
          {franja}
          {soloCliente && (
            <div className="barra-cliente"><SelectorCliente firmaId={firma.id} clientes={clientes} actual={actual} etiqueta="Empresa" /></div>
          )}
          <main className="contenido">{children}</main>
        </div>
      </div>
    </>
  );
}
