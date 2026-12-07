import { Esqueleto } from "@/app/ui/componentes";

// Mientras llegan los datos se ve la forma de la pantalla, no un vacío.
export default function Cargando() {
  return (
    <div aria-busy="true" aria-label="Cargando clientes" style={{ display: "grid", gap: 14 }}>
      <Esqueleto alto={14} ancho={160} />
      <Esqueleto alto={32} ancho={260} />
      <div className="ui-cifras">{[0, 1, 2, 3].map((i) => <Esqueleto key={i} alto={78} />)}</div>
      <Esqueleto alto={40} />
      <div className="ui-ld"><Esqueleto alto={360} /><Esqueleto alto={360} /></div>
    </div>
  );
}
