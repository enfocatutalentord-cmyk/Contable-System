import { notFound } from "next/navigation";
import Link from "next/link";
import { Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoFirma, esUuid, soloCliente } from "@/lib/acceso";
import { clientesDeFirma } from "@/lib/firma";
import { asegurarFormatos } from "@/lib/formatos-de-inicio";
import { plantillasDeFirma } from "@/lib/plantillas-documento";
import { DocumentoHecho } from "./documento-hecho";
import { FormularioDocumento } from "./formulario-documento";

export const metadata = { title: "Generar documento · Empire Tax & Legal" };

// El único generador de documentos (fase 2, entrega 12): se elige el cliente y la plantilla, los datos salen de su ficha, se escribe lo que
// falte y el documento queda en su expediente, en Word o en PDF. Las plantillas se manejan en su propia pantalla.
export default async function GenerarDocumento({ params, searchParams }: {
  params: Promise<{ fid: string }>; searchParams: Promise<{ empresa?: string; plantilla?: string; empleado?: string; hecho?: string; e?: string; ref?: string; f?: string }>;
}) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound(); // solo el equipo de la firma
  await asegurarFormatos(fid, usuario.id);
  const plantillas = await plantillasDeFirma(fid);
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => c.estado_cliente !== "retirado");
  const cliente = esUuid(sp.empresa ?? "") ? clientes.find((c) => c.id === sp.empresa) : undefined;
  const elegida = plantillas.find((p) => p.id === sp.plantilla);
  const grupos = [...new Set(plantillas.map((p) => p.tipo ?? "Otros"))].sort((a, b) => a.localeCompare(b, "es"));

  return (
    <Pagina
      migas={[{ texto: "Documentos" }, { texto: "Generar documento" }]}
      titulo="Generar documento"
      descripcion="Elige el cliente y la plantilla. Los datos salen de su ficha; solo escribes lo que falte. El documento queda guardado en su expediente."
      acciones={firma.administrador ? <Link className="ui-boton" href={`/firma/${fid}/plantillas/configuracion`}>Plantillas</Link> : undefined}
    >
      <DocumentoHecho firmaId={fid} hecho={sp.hecho} empresa={sp.e} referencia={sp.ref} formato={sp.f} />

      <Panel titulo="Nuevo documento">
        {plantillas.length === 0 ? (
          <Vacio icono="documento" titulo="Todavía no hay plantillas" texto={firma.administrador ? "Súbela en Plantillas." : "Pídele a una administradora que las suba."} />
        ) : (
          <form key={`${sp.empresa ?? ""}:${sp.plantilla ?? ""}`} method="get" className="ui-filtros" style={{ margin: 0 }}>
            <label style={{ flex: "2 1 260px" }}>Cliente
              <select name="empresa" required defaultValue={cliente?.id ?? ""}>
                <option value="" disabled>Elige el cliente</option>
                {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            </label>
            <label style={{ flex: "2 1 260px" }}>Plantilla
              <select name="plantilla" required defaultValue={elegida?.id ?? ""}>
                <option value="" disabled>Elige la plantilla</option>
                {grupos.map((g) => (
                  <optgroup key={g} label={g}>
                    {plantillas.filter((p) => (p.tipo ?? "Otros") === g).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
            <button className="ui-boton primario" type="submit">Continuar<Icono nombre="flecha" /></button>
          </form>
        )}
      </Panel>

      {cliente && elegida && (
        <section style={{ marginBottom: 24 }}>
          <FormularioDocumento firma={firma} usuario={usuario} empresaId={cliente.id} plantillaId={elegida.id} empleadoId={sp.empleado} volver="plantillas" />
        </section>
      )}
      <p className="sub"><Link href={`/firma/${fid}/formatos`}>Formatos de respaldo guardados</Link></p>
    </Pagina>
  );
}
