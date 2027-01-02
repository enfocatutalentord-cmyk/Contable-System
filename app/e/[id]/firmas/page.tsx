import { redirect } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoEmpresa } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { verFecha } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { firmados, porFirmar } from "@/lib/portal-cliente";
import { firmarDesdeApp } from "../portal-acciones";

export const metadata = { title: "Firmar documentos · Empire Tax & Legal" };

// Fase 3, entrega 18b: lo que la firma le mandó a firmar, sin tener que buscar el mensaje de WhatsApp.
export default async function Firmas({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { permisos, paraClientes, supervision } = await accesoEmpresa(id);
  if (!paraClientes || supervision) redirect(`/e/${id}`);
  const completo = puede(permisos, "exportar");
  const d = completo ? await conEmpresa(id, async (tx) => ({ pendientes: await porFirmar(tx), hechos: await firmados(tx) })) : null;

  return (
    <Pagina migas={[{ texto: "Firmar documentos" }]} titulo="Firmar documentos">
      <div className="ui-pila" style={{ maxWidth: 640 }}>
        {!d ? <p className="ui-nota aviso">Tu acceso no incluye firmar documentos.</p> : (
          <>
            <Panel titulo="Por firmar">
              {d.pendientes.length === 0 ? <Vacio icono="check" titulo="No tienes documentos por firmar" /> : d.pendientes.map((s) => (
                <div key={s.id} className="taller-web">
                  <p><strong>{s.titulo}</strong><br /><span className="sub">Se puede firmar hasta el {verFecha(s.vence)}</span></p>
                  <Formulario accion={firmarDesdeApp.bind(null, id, s.id)} boton="Leer y firmar" className="fila"><span /></Formulario>
                </div>
              ))}
            </Panel>
            {d.hechos.length > 0 && (
              <Panel titulo="Ya firmados">
                {d.hechos.map((s) => (
                  <p key={s.id}><a href={`/e/${id}/firmas/firmado?id=${s.id}`} target="_blank" rel="noopener">{s.titulo}</a><br />
                    <span className="sub">{verFecha(s.fecha)}{s.firmante ? ` · ${s.firmante}` : ""}</span></p>
                ))}
              </Panel>
            )}
          </>
        )}
      </div>
    </Pagina>
  );
}
