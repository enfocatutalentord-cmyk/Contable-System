import { LogoCompleto } from "../marca";

// Pantallas sin menú (entrar, registro, enlaces que abre el cliente): el logo arriba y el contenido centrado.
export function Portada({ ancho = 420, larga, children }: { ancho?: number; larga?: boolean; children: React.ReactNode }) {
  return (
    <main className={`ui-portada${larga ? " larga" : ""}`}>
      <div className="ui-portada-caja" style={{ maxWidth: ancho }}>
        <LogoCompleto />
        {children}
      </div>
    </main>
  );
}

export function Tarjeta({ titulo, descripcion, pie, children }: { titulo: string; descripcion?: React.ReactNode; pie?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <section className="ui-portada-tarjeta">
      <h1>{titulo}</h1>
      {descripcion && <p className="sub">{descripcion}</p>}
      {children}
      {pie && <div className="ui-portada-pie">{pie}</div>}
    </section>
  );
}
