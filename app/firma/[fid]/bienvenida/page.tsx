import { Formulario } from "@/app/formulario";
import { Pagina, Panel } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";
import { DIAS_DE_BIENVENIDA, listasDe, manualDe, PARA, tiposNegocio, type Para } from "@/lib/bienvenida";
import { guardarBienvenida, guardarNegocio, subirManual } from "./acciones";

export const metadata = { title: "Bienvenida del cliente · Empire Tax & Legal" };

export default async function Bienvenida({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  await accesoFirma(fid); // solo administradoras
  const listas = await listasDe(fid);
  const negocios = await tiposNegocio(fid);
  const manual = await manualDe(fid);
  return (
    <Pagina
      migas={[{ texto: "Clientes" }, { texto: "Bienvenida del cliente" }]}
      titulo="Bienvenida del cliente"
      descripcion={`Los documentos que se le piden a un cliente nuevo. Los ve en el inicio de su aplicación mientras no haya firmado y durante sus primeros ${DIAS_DE_BIENVENIDA} días.`}
    >
      <div className="ui-pila">
      <Panel titulo="Gastos según el tipo de negocio">
        <p className="sub" style={{ marginTop: 0 }}>Un gasto o compra por línea. Al crear el cliente se elige su tipo y la bienvenida lleva esa lista.</p>
        {negocios.map((n) => (
          <details key={n.id}>
            <summary>{n.nombre}</summary>
            <Formulario accion={guardarNegocio.bind(null, fid, n.id)} boton="Guardar">
              <label>Nombre<input name="nombre" defaultValue={n.nombre} maxLength={80} required /></label>
              <label>Gastos y compras<textarea name="gastos" rows={6} maxLength={4000} defaultValue={n.gastos} /></label>
            </Formulario>
          </details>
        ))}
        <Formulario accion={guardarNegocio.bind(null, fid, null)} boton="Agregar tipo de negocio">
          <label>Nombre<input name="nombre" maxLength={80} required placeholder="Ej.: Salón de belleza" /></label>
          <label>Gastos y compras<textarea name="gastos" rows={4} maxLength={4000} placeholder="Combustible" /></label>
        </Formulario>
      </Panel>
      <Panel titulo="Manual de bienvenida">
        <p className="sub" style={{ marginTop: 0 }}>{manual ? `Cargado: ${manual.nombre}. Sube otro para reemplazarlo.` : "Sube en PDF cómo funciona el servicio y cómo trabaja Empire (hasta 4 MB)."}</p>
        <Formulario accion={subirManual.bind(null, fid)} boton="Guardar el manual">
          <label>Archivo PDF<input type="file" name="manual" accept="application/pdf" required /></label>
        </Formulario>
      </Panel>
      <Panel titulo="Qué documentos pedir">
        <p className="sub" style={{ marginTop: 0 }}>Escribe un documento por línea. Lo que dejes vacío no se muestra.</p>
        <Formulario accion={guardarBienvenida.bind(null, fid)} boton="Guardar">
          {(Object.keys(PARA) as Para[]).map((p) => (
            <label key={p}>{PARA[p]}<textarea name={p} rows={4} maxLength={3000} defaultValue={listas[p] ?? ""} placeholder={p === "todos" ? "Cédula del dueño o representante" : ""} /></label>
          ))}
        </Formulario>
      </Panel>
      </div>
    </Pagina>
  );
}
