import Link from "next/link";
import { verMonto } from "@/lib/montos";

// Gráficas del sistema (entrega 9a): hechas con HTML y CSS, sin librerías, con los colores de la marca en claro y oscuro. Cada una va
// acompañada de su tabla de números; al pasar el cursor o llegar con el teclado se ve el valor exacto.

const rd = (c: bigint) => `RD$${verMonto(c)}`;

// 1,250,000.00 → «1.3 M»; 45,000.00 → «45 K». Solo para el eje.
function corto(pesos: number): string {
  const n = (v: number) => String(Math.round(v * 10) / 10);
  if (pesos >= 1_000_000) return `${n(pesos / 1_000_000)} M`;
  if (pesos >= 10_000) return `${n(pesos / 1_000)} K`;
  return Math.round(pesos).toLocaleString("en-US");
}

// El tope del eje: un número redondo igual o mayor que lo más alto.
function topeRedondo(pesos: number): number {
  if (pesos <= 0) return 1000;
  const escala = 10 ** Math.floor(Math.log10(pesos));
  const veces = pesos / escala;
  return (veces <= 1 ? 1 : veces <= 2 ? 2 : veces <= 4 ? 4 : veces <= 5 ? 5 : veces <= 8 ? 8 : 10) * escala;
}

export type PuntoMes = {
  clave: string; corto: string; largo: string; ingresos: bigint; gastos: bigint;
  marcado: boolean; // está dentro del período que se está viendo
  href: string;
};

// Dos montos mes por mes, dos columnas sobre un mismo eje. Sin «nombres», son ingresos y gastos (y su diferencia, la utilidad).
export function ColumnasPorMes({ puntos, nombres = ["Ingresos", "Gastos", "Utilidad"] }: { puntos: PuntoMes[]; nombres?: [string, string, string] }) {
  const [uno, dos, resto] = nombres;
  const mayor = Math.max(0, ...puntos.flatMap((p) => [Number(p.ingresos), Number(p.gastos)])) / 100;
  const tope = topeRedondo(mayor);
  const alto = (c: bigint) => `${Math.max(0, (Number(c) / 100 / tope) * 100)}%`;
  return (
    <figure className="gf">
      <figcaption className="gf-leyenda">
        <span><i className="gf-s1" aria-hidden="true" />{uno}</span>
        <span><i className="gf-s2" aria-hidden="true" />{dos}</span>
      </figcaption>
      <div className="gf-area">
        <div className="gf-eje" aria-hidden="true">{[1, 0.75, 0.5, 0.25, 0].map((f) => <span key={f} style={{ bottom: `${f * 100}%` }}>{corto(tope * f)}</span>)}</div>
        <div className="gf-lienzo">
          {[1, 0.75, 0.5, 0.25].map((f) => <i key={f} className="gf-guia" style={{ bottom: `${f * 100}%` }} aria-hidden="true" />)}
          <div className="gf-columnas">
            {puntos.map((p) => (
              <Link key={p.clave} href={p.href} className={`gf-grupo${p.marcado ? " marcado" : ""}`}
                aria-label={`${p.largo}: ${uno.toLowerCase()} ${rd(p.ingresos)}, ${dos.toLowerCase()} ${rd(p.gastos)}, ${resto.toLowerCase()} ${rd(p.ingresos - p.gastos)}`}>
                <span className="gf-barras" aria-hidden="true">
                  <span className="gf-columna gf-s1" style={{ height: alto(p.ingresos) }} />
                  <span className="gf-columna gf-s2" style={{ height: alto(p.gastos) }} />
                </span>
                <span className="gf-globo" aria-hidden="true">
                  <strong>{p.largo}</strong>
                  <span><i className="gf-s1" />{uno} <b>{rd(p.ingresos)}</b></span>
                  <span><i className="gf-s2" />{dos} <b>{rd(p.gastos)}</b></span>
                  <span>{resto} <b>{rd(p.ingresos - p.gastos)}</b></span>
                </span>
              </Link>
            ))}
          </div>
        </div>
        <div className="gf-meses" aria-hidden="true">{puntos.map((p) => <span key={p.clave} className={p.marcado ? "marcado" : undefined}>{p.corto}</span>)}</div>
      </div>
    </figure>
  );
}

export type Barra = { clave: string; nombre: string; monto: bigint; href?: string };

// Cuánto de cada uno, de mayor a menor: una barra por renglón con su monto al lado.
// Con «cuenta», el número es una cantidad (clientes), no dinero.
export function Barras({ barras, vacio = "No hay nada en este período.", cuenta = false }: { barras: Barra[]; vacio?: string; cuenta?: boolean }) {
  const ver = (v: bigint) => (cuenta ? String(v) : rd(v));
  if (!barras.length) return <p className="sub" style={{ margin: 0 }}>{vacio}</p>;
  const mayor = barras.reduce((m, b) => (b.monto > m ? b.monto : m), 0n);
  const total = barras.reduce((s, b) => s + b.monto, 0n);
  return (
    <ul className="gf-lista">
      {barras.map((b) => {
        const ancho = mayor > 0n && b.monto > 0n ? Math.max(0.5, Number((b.monto * 1000n) / mayor) / 10) : 0;
        const parte = total > 0n && b.monto > 0n ? `${Number((b.monto * 1000n) / total) / 10} % del total` : "";
        return (
          <li key={b.clave} title={[b.nombre, ver(b.monto), parte].filter(Boolean).join(" · ")}>
            <span className="gf-nombre">{b.href ? <Link href={b.href}>{b.nombre}</Link> : b.nombre}</span>
            <span className="gf-pista" aria-hidden="true"><span className="gf-barra" style={{ width: `${ancho}%` }} /></span>
            <span className="gf-valor">{ver(b.monto)}</span>
          </li>
        );
      })}
    </ul>
  );
}

// Lo gastado contra lo presupuestado de una categoría. La raya marca el presupuesto; si se pasó, la barra se pone en rojo (y la tabla lo dice).
export function Medidor({ real, presupuesto }: { real: bigint; presupuesto: bigint }) {
  const mayor = real > presupuesto ? real : presupuesto;
  const pct = (v: bigint) => (mayor > 0n && v > 0n ? Number((v * 1000n) / mayor) / 10 : 0);
  const pasado = presupuesto > 0n && real > presupuesto;
  return (
    <span className="gf-medidor" role="img" aria-label={presupuesto > 0n ? `Gastado ${rd(real)} de ${rd(presupuesto)}` : `Gastado ${rd(real)}, sin presupuesto`}>
      <span className={`gf-barra${pasado ? " pasado" : presupuesto > 0n ? "" : " sin"}`} style={{ width: `${pct(real)}%` }} />
      {presupuesto > 0n && <i style={{ left: `${pct(presupuesto)}%` }} />}
    </span>
  );
}
