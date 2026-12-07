import { exigirUsuario } from "@/lib/auth";
import { contactoPlataforma } from "@/lib/plataforma";
import { salir } from "../acciones-cuenta";
import { Portada, Tarjeta } from "../ui/portada";

export const metadata = { title: "Firma suspendida · Empire Tax & Legal" };

// Aviso para quien entra a una firma suspendida desde la Consola de la plataforma.
export default async function Suspendida() {
  await exigirUsuario();
  const correo = await contactoPlataforma();
  return (
    <Portada ancho={520}>
      <Tarjeta titulo="Firma suspendida">
        <p>El acceso a esta firma está suspendido por ahora. Sus datos se conservan y no se ha borrado nada.</p>
        {correo && <p>Para más información escribe a <a href={`mailto:${correo}`}>{correo}</a>.</p>}
        <form action={salir}><button className="ui-boton">Salir</button></form>
      </Tarjeta>
    </Portada>
  );
}
