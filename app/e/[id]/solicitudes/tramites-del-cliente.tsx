import Link from "next/link";
import { Chip, Panel } from "@/app/ui/componentes";
import { conEmpresa } from "@/lib/db";
import { verFecha } from "@/lib/montos";

// Los trámites del cliente, abiertos y terminados, junto a sus solicitudes (rediseño, entrega 9).
export async function TramitesDelCliente({ firmaId, id }: { firmaId: string; id: string }) {
  const tramites = await conEmpresa(id, (tx) => tx<{ id: string; tipo: string; estado: string; plazo: string | null }[]>`
    SELECT id, tipo, estado, to_char(plazo, 'YYYY-MM-DD') AS plazo FROM tramites ORDER BY (estado = 'abierto') DESC, creado DESC LIMIT 100`);
  return (
    <div style={{ marginTop: 16 }}>
      <Panel titulo="Trámites" acciones={<Link className="ui-boton chico" href={`/firma/${firmaId}/tramites/nuevo?cliente=${id}`}>+ Trámite</Link>}>
        {tramites.length === 0 ? <p className="sub" style={{ margin: 0 }}>Todavía no tiene trámites.</p> : (
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Trámite</th><th>Entrega</th><th>Estado</th></tr></thead>
              <tbody>
                {tramites.map((t) => (
                  <tr key={t.id}>
                    <td><Link href={`/firma/${firmaId}/tramites/${id}/${t.id}`}>{t.tipo}</Link></td>
                    <td>{t.plazo ? verFecha(t.plazo) : "—"}</td>
                    <td><Chip tono={t.estado === "abierto" ? "info" : "neutro"}>{t.estado === "abierto" ? "Abierto" : "Terminado"}</Chip></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
