import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Panel } from "@/app/ui/componentes";
import { misFirmas, soloCliente } from "@/lib/acceso";
import { usuarioActual } from "@/lib/auth";
import { equipoDe } from "@/lib/firma";
import { hoyISO } from "@/lib/montos";
import { auxiliarDe } from "@/lib/responsables";
import { anotarConFechaAccion, type OrigenNota } from "@/app/firma/auxiliar-acciones";

// Reconstrucción 5a: una nota con fecha desde una solicitud, un trámite o un cliente; cae en la agenda ese día. Solo la ve el equipo.
export async function NotaConFecha({ firmaId, empresaId, origen, origenId }: { firmaId: string; empresaId: string; origen: OrigenNota; origenId: string }) {
  const usuario = await usuarioActual();
  if (!usuario) return null;
  const firma = (await misFirmas(usuario.id)).find((f) => f.id === firmaId);
  if (!firma || (await soloCliente(firmaId, usuario.id))) return null;
  const [equipo, auxiliar] = firma.administrador ? await Promise.all([equipoDe(firmaId), auxiliarDe(firmaId)]) : [[], null];
  const hoy = hoyISO();
  return (
    <Panel titulo="Nota con fecha">
      <p className="sub" style={{ marginTop: 0 }}>Escribe qué hay que hacer o revisar y cuándo: ese día sale en la <Link href={`/firma/${firmaId}/mi-agenda`}>agenda</Link> con su alerta.</p>
      <Formulario accion={anotarConFechaAccion.bind(null, firmaId, empresaId, origen, origenId)} boton="Poner en la agenda" className="fila">
        <label style={{ flex: "3 1 220px" }}>Nota<input name="que" required maxLength={200} placeholder="Ej.: preguntar si ya firmó" /></label>
        <label>Fecha<input type="date" name="fecha" min={hoy} defaultValue={hoy} required /></label>
        {firma.administrador && (
          <label>Para quién
            <select name="persona" defaultValue={auxiliar?.id ?? usuario.id}>{equipo.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select>
          </label>
        )}
      </Formulario>
    </Panel>
  );
}
