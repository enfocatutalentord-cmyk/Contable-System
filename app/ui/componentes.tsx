import Link from "next/link";
import { Icono, type NombreIcono } from "./icono";

// Piezas del sistema de diseño que no necesitan estado (se usan desde páginas del servidor).

export type Tono = "neutro" | "ok" | "aviso" | "peligro" | "info" | "dorado";
export type Miga = { texto: string; href?: string };

// Encabezado de toda pantalla: migas de pan, título, descripción y acciones.
export function Pagina({ migas, titulo, descripcion, acciones, children }: {
  migas: Miga[]; titulo: string; descripcion?: React.ReactNode; acciones?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <>
      <nav className="ui-migas" aria-label="Ruta">
        {migas.map((m, i) => {
          const ultima = i === migas.length - 1;
          return (
            <span key={i} style={{ display: "contents" }}>
              {i > 0 && <span className="sep" aria-hidden="true">/</span>}
              {m.href && !ultima ? <Link href={m.href}>{m.texto}</Link> : <span aria-current={ultima ? "page" : undefined}>{m.texto}</span>}
            </span>
          );
        })}
      </nav>
      <div className="ui-cabecera">
        <div>
          <h1>{titulo}</h1>
          {descripcion && <p>{descripcion}</p>}
        </div>
        {acciones && <div className="ui-acciones">{acciones}</div>}
      </div>
      {children}
    </>
  );
}

export function Cifras({ children }: { children: React.ReactNode }) {
  return <div className="ui-cifras">{children}</div>;
}

export function Cifra({ etiqueta, valor, nota, href, tono = "neutro", activa }: {
  etiqueta: string; valor: React.ReactNode; nota?: string; href?: string; tono?: Tono; activa?: boolean;
}) {
  const clase = `ui-cifra${tono !== "neutro" ? ` t-${tono}` : ""}${activa ? " activa" : ""}`;
  const cuerpo = (
    <>
      <span className="et">{etiqueta}</span>
      <span className="val">{valor}</span>
      {nota && <span className="nota">{nota}</span>}
    </>
  );
  return href ? <Link className={clase} href={href} aria-current={activa ? "true" : undefined}>{cuerpo}</Link> : <div className={clase}>{cuerpo}</div>;
}

// Etiqueta de estado: el color nunca va solo, siempre lleva texto.
export function Chip({ tono = "neutro", children, titulo }: { tono?: Tono; children: React.ReactNode; titulo?: string }) {
  return <span className={`ui-chip${tono !== "neutro" ? ` t-${tono}` : ""}`} title={titulo}>{children}</span>;
}

// Con `total`, el grupo es un cuadro cerrado que muestra su total; al tocarlo se ve el detalle (`abierto` para cuando hay un filtro puesto).
export function Panel({ titulo, acciones, children, id, total, abierto }: { titulo?: string; acciones?: React.ReactNode; children: React.ReactNode; id?: string; total?: React.ReactNode; abierto?: boolean }) {
  if (total !== undefined) return (
    <details className="ui-panel ui-caja ancla" id={id} open={abierto || undefined}>
      <summary><h2>{titulo}</h2><span className="total">{total}</span></summary>
      <div className="cuerpo">{acciones && <div className="ui-acciones">{acciones}</div>}{children}</div>
    </details>
  );
  return (
    <section className="ui-panel ancla" id={id}>
      {(titulo || acciones) && <header>{titulo && <h2>{titulo}</h2>}{acciones && <div className="ui-acciones">{acciones}</div>}</header>}
      <div className="cuerpo">{children}</div>
    </section>
  );
}

// Una lista larga repartida en cuadros: uno por grupo, con su total; al tocarlo se ve su parte de la lista.
export function Cajas<T>({ filas, grupo, total, abierto, children }: {
  filas: readonly T[]; grupo: (f: T) => string; total?: (parte: T[]) => React.ReactNode; abierto?: boolean | ((parte: T[]) => boolean); children: (parte: T[]) => React.ReactNode;
}) {
  const grupos = new Map<string, T[]>();
  for (const f of filas) grupos.set(grupo(f), [...(grupos.get(grupo(f)) ?? []), f]);
  return (
    <div className="ui-pila">
      {[...grupos].map(([nombre, parte]) => (
        <Panel key={nombre} titulo={total ? `${nombre} (${parte.length})` : nombre} total={total ? total(parte) : parte.length} abierto={typeof abierto === "function" ? abierto(parte) : abierto}>{children(parte)}</Panel>
      ))}
    </div>
  );
}

// Lo que se ve cuando no hay nada: dice qué pasó y qué se puede hacer.
export function Vacio({ icono = "info", titulo, texto, accion }: { icono?: NombreIcono; titulo: string; texto?: string; accion?: React.ReactNode }) {
  return (
    <div className="ui-vacio" role="status">
      <Icono nombre={icono} className="" />
      <strong>{titulo}</strong>
      {texto && <p>{texto}</p>}
      {accion}
    </div>
  );
}

// Lista a la izquierda y detalle a la derecha; en el celular se ve una sola a la vez.
export function ListaDetalle({ hayDetalle, lista, detalle, volver }: { hayDetalle: boolean; lista: React.ReactNode; detalle: React.ReactNode; volver: { href: string; texto: string } }) {
  return (
    <div className="ui-ld" data-detalle={hayDetalle ? "si" : "no"}>
      <div className="ui-ld-lista">{lista}</div>
      <div className="ui-ld-detalle">
        <Link className="ui-boton chico ui-ld-volver" href={volver.href}><Icono nombre="atras" />{volver.texto}</Link>
        {detalle}
      </div>
    </div>
  );
}

export function Esqueleto({ alto = 16, ancho = "100%" }: { alto?: number; ancho?: number | string }) {
  return <span className="ui-esqueleto" style={{ height: alto, width: ancho }} aria-hidden="true" />;
}
