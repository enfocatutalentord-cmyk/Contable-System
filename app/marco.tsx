import Link from "next/link";
import type { Usuario } from "@/lib/auth";
import { salir } from "./acciones-cuenta";
import { Menu } from "./e/[id]/menu";
import { MarcaMenu } from "./marca";
import { MenuMovil } from "./menu-movil";
import { SelectorCliente } from "./selector-cliente";
import { EnPanel } from "./panel-formulario";
import { nombreCorto } from "@/lib/nombre-corto";

// Marco único de la aplicación: el mismo menú en toda la firma y, arriba, el chat del equipo (rediseño por menú, entrega C). Ya no hay
// selector de cliente arriba para el equipo: cada pantalla de cliente lo elige dentro de la pestaña. Los usuarios de los clientes con más
// de una empresa sí la cambian arriba.
export function Marco({ firma, clientes, actual, usuario, perfil, admin, crearClientes = false, auditoria, pestanas = null, pestanasPropia = false, soloCliente = false, chatSinLeer = 0, franja, children }: {
  firma: { id: string; nombre: string };
  clientes: { id: string; nombre: string; propia?: boolean; empire?: boolean }[];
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
  franja?: React.ReactNode; // aviso fijo arriba (supervisión de la plataforma)
  children: React.ReactNode;
}) {
  // Las empresas de la dueña van en «Contabilidad» (Prioridad 1.1), sin «SRL» al final para que el menú quede corto.
  const propias = soloCliente ? [] : clientes.filter((c) => c.propia).map((p) => ({ id: p.id, nombre: nombreCorto(p.nombre), empire: !!p.empire }));
  const chat = (clase: string) => soloCliente ? null : (
    <Link href={`/firma/${firma.id}/chat`} className={`chat-boton ${clase}`}>
      <span aria-hidden="true">💬</span><span>Chat<span className="chat-resto"> del equipo</span></span>
      {chatSinLeer > 0 && <span className="contador" aria-label={`${chatSinLeer} mensajes sin leer`}>{chatSinLeer}</span>}
    </Link>
  );
  return (
    <div className="app">
      <EnPanel />
      <nav className="menu" aria-label="Menú principal">
        <MenuMovil marca={<MarcaMenu />} acciones={chat("chat-movil")}>
          <Menu firmaId={firma.id} empresaId={actual} admin={admin} crearClientes={crearClientes} auditoria={auditoria} pestanas={pestanas}
            soloCliente={soloCliente} propias={propias} pestanasPropia={pestanasPropia} />
          <div className="pie">
            <Link href="/cuenta">{usuario.nombre}</Link> · {perfil}
            <form action={salir}><button style={{ marginTop: 8 }}>Salir</button></form>
          </div>
        </MenuMovil>
      </nav>
      <div className="principal">
        {franja}
        <header className="barra-cliente">
          {soloCliente && <SelectorCliente firmaId={firma.id} clientes={clientes} actual={actual} etiqueta="Empresa" />}
          <span className="firma-nombre">{firma.nombre}</span>
          {chat("chat-escritorio")}
        </header>
        <main className="contenido">{children}</main>
      </div>
    </div>
  );
}
