import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Pagina, Panel } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";
import { db } from "@/lib/db";
import { clientesEliminados } from "@/lib/eliminar-cliente";
import { clientesDeFirma } from "@/lib/firma";
import { urlApp } from "@/lib/enlaces";
import { guardarFirma } from "../../../acciones";
import { PestanasClientes } from "../comun";

export const metadata = { title: "Configuración de clientes · Empire Tax & Legal" };

// Lo que se ajusta de los clientes, aparte de las pantallas de trabajo (rediseño, entrega 9). Solo administradoras.
export default async function ConfiguracionClientes({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const { firma, usuario } = await accesoFirma(fid);
  const origen = await urlApp();
  const [todos, [{ arranque }], eliminados] = await Promise.all([
    clientesDeFirma(fid, usuario.id, true, true),
    db()<{ arranque: string | null }[]>`SELECT to_char(fecha_arranque, 'YYYY-MM-DD') AS arranque FROM firmas WHERE id = ${fid}`,
    clientesEliminados(fid),
  ]);
  const propias = todos.filter((c) => c.propia);

  return (
    <Pagina migas={[{ texto: "Clientes", href: `/firma/${fid}/clientes` }, { texto: "Configuración" }]} titulo="Configuración de clientes">
      <PestanasClientes fid={fid} actual="config" admin />
      <div style={{ maxWidth: 720, marginBottom: 14 }}>
        <Panel titulo="Bienvenida y documentos que se piden">
          <p className="sub">La lista de documentos que se le pide a cada cliente, los gastos por tipo de negocio y el manual de la bienvenida.</p>
          <Link className="ui-boton" href={`/firma/${fid}/bienvenida`}>Abrir la bienvenida del cliente</Link>
        </Panel>
      </div>
      <div style={{ display: "grid", gap: 14, maxWidth: 720 }}>
        <Panel titulo="Tus empresas" id="empresa-propia">
          <p className="sub" style={{ marginBottom: 12 }}>
            Tus empresas no son clientes: llevan contabilidad completa y se trabajan en «Contabilidad»
            {propias.length ? `: ${propias.map((p) => p.nombre).join(", ")}.` : "."} Ahí se agregan, se pasan desde esta lista o se elige cuál factura a los clientes.
          </p>
          <Link className="ui-boton" href={`/firma/${fid}/contabilidad`}>Ir a Contabilidad</Link>
        </Panel>

        <Panel titulo="Datos de la firma" id="datos-firma">
          <p className="sub">El nombre sale arriba en todas las pantallas y en los correos de acceso.</p>
          {!firma.rnc && <p className="aviso">Falta el RNC de la firma. Para Empire: 133-09734-6.</p>}
          <Formulario accion={guardarFirma.bind(null, fid)} boton="Guardar datos de la firma" className="fila">
            <label style={{ flex: "2 1 260px" }}>Nombre<input name="nombre" defaultValue={firma.nombre} required /></label>
            <label style={{ flex: "1 1 160px" }}>RNC<input name="rnc" defaultValue={firma.rnc ?? ""} inputMode="numeric" /></label>
            <label style={{ flex: "1 1 160px" }}>Trabajar desde<input type="date" name="fecha_arranque" defaultValue={arranque ?? ""} /></label>
            <p className="sub" style={{ flex: "1 1 100%", margin: 0 }}>
              Las declaraciones, tareas y reportes que vencían antes de «Trabajar desde» no se avisan. Lo que sigue pendiente hoy (documentos
              vencidos, pagos, trámites) sí. Vacío: no se corta nada.
            </p>
            <p className="sub" style={{ flex: "1 1 100%", margin: 0 }}>La verificación en dos pasos es obligatoria para todo el equipo: quien no la tenga, la activa al entrar.</p>
            <label style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: "1 1 100%" }}>
              <input type="checkbox" name="alta_clientes" defaultChecked={firma.alta_clientes} style={{ minHeight: 0 }} />
              Abrir la página «Crear mi cuenta» de la aplicación: quien se registre queda como prospecto
            </label>
            {firma.alta_clientes && <p className="sub" style={{ flex: "1 1 100%", margin: 0 }}>Dirección para compartir (web, redes, WhatsApp): <code>{`${origen}/unirse/${fid}`}</code></p>}
          </Formulario>
        </Panel>
      </div>
      {eliminados.length > 0 && (
        <details className="ui-panel" style={{ marginTop: 14, maxWidth: 720 }}>
          <summary style={{ padding: "12px 16px", cursor: "pointer" }}><strong>Clientes eliminados</strong> · {eliminados.length}</summary>
          <ul style={{ margin: 0, padding: "0 16px 14px 34px" }}>
            {eliminados.map((e, i) => (
              <li key={i}>{e.nombre}{e.rnc && ` (${e.rnc})`} · {e.en.toLocaleDateString("es-DO", { timeZone: "America/Santo_Domingo" })}{e.por && ` · ${e.por}`}</li>
            ))}
          </ul>
        </details>
      )}

    </Pagina>
  );
}
