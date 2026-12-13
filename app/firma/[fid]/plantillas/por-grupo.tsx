import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Pagina, Panel } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoFirma, soloCliente } from "@/lib/acceso";
import { asegurarFormatos } from "@/lib/formatos-de-inicio";
import { clientesDeFirma } from "@/lib/firma";
import { CODIGO, formatosDe, type Grupo } from "@/lib/formatos-empresa";
import { plantillasDeFirma } from "@/lib/plantillas-documento";
import { agregarFormatosEmpresaAccion } from "../../plantillas-acciones";
import { DocumentoHecho } from "./documento-hecho";
import { FormularioDocumento } from "./formulario-documento";

export type Busqueda = { empresa?: string; plantilla?: string; hecho?: string; e?: string; ref?: string };

const TEXTOS: Record<Grupo, { ruta: "documentos-empresa" | "cartas-empresa" | "documentos-empire"; seccion?: string; titulo: string; uno: string; descripcion: string }> = {
  documentos: { ruta: "documentos-empresa", titulo: "Documentos de empresa", uno: "Documento", descripcion: "Constitución de la empresa y cesión de cuotas. Eliges el cliente y el documento, se llenan sus datos, escribes los de los socios y sale en Word, con su logo si lo marcas, guardado en su expediente." },
  empire: { ruta: "documentos-empire", titulo: "Documentos de Empire", uno: "Documento", descripcion: "Contrato de servicios, hoja de acuerdo, cartas de ajuste de iguala y levantamiento con sus anexos. Se llenan con los datos del cliente; los montos y lo demás se escriben antes de generar." },
  cartas: { ruta: "cartas-empresa", titulo: "Cartas", uno: "Carta", descripcion: "Cartas a la TSS, los bancos, ONAPI y la Cámara de Comercio. Sale en Word con el logo del cliente y queda en su expediente." },
};

// Los documentos de empresa y las cartas, cada grupo en su pantalla: elegir cliente y formato, llenar y generar.
export async function FormatosPorGrupo({ fid, grupo, sp }: { fid: string; grupo: Grupo; sp: Busqueda }) {
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  await asegurarFormatos(fid, usuario.id);
  const t = TEXTOS[grupo];
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => c.estado_cliente !== "retirado" && c.estado_cliente !== "prospecto");
  const formatos = (await plantillasDeFirma(fid)).filter((p) => p.codigo === CODIGO[grupo]);
  const faltan = formatosDe(grupo).filter((f) => !formatos.some((p) => p.nombre.toLowerCase() === f.nombre.toLowerCase())).length;
  const cliente = clientes.find((c) => c.id === sp.empresa);
  const elegido = formatos.find((p) => p.id === sp.plantilla);

  return (
    <Pagina migas={[{ texto: "Documentos" }, { texto: t.titulo }]} titulo={t.titulo} descripcion={t.descripcion}>
      <DocumentoHecho hecho={sp.hecho} empresa={sp.e} referencia={sp.ref} />
      <Panel titulo={`Hacer ${grupo === "cartas" ? "una carta" : "un documento"}`}>
        <form key={`${sp.empresa ?? ""}:${sp.plantilla ?? ""}`} method="get" className="ui-filtros" style={{ margin: 0 }}>
          <label style={{ flex: "2 1 260px" }}>Cliente
            <select name="empresa" required defaultValue={cliente?.id ?? ""}>
              <option value="" disabled>Elige el cliente</option>
              {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </label>
          <label style={{ flex: "2 1 260px" }}>{t.uno}
            <select name="plantilla" required defaultValue={elegido?.id ?? ""} disabled={!formatos.length}>
              <option value="" disabled>{formatos.length ? "Elige cuál" : "Todavía no están cargados"}</option>
              {formatos.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
          </label>
          <button className="ui-boton primario" type="submit" disabled={!formatos.length}>Continuar<Icono nombre="flecha" /></button>
        </form>
      </Panel>

      {cliente && elegido && (
        <section style={{ marginBottom: 24 }}>
          <FormularioDocumento firma={firma} usuario={usuario} empresaId={cliente.id} plantillaId={elegido.id} volver={t.ruta} />
        </section>
      )}

      {faltan > 0 && (
        <Panel titulo="Formatos de la firma">
          <p className="sub" style={{ marginTop: 0 }}>
            {faltan} {faltan === 1 ? "formato" : "formatos"} sin cargar. Después se pueden bajar, ajustar en Word y volver a subir en Documentos y plantillas.
            {!firma.administrador && " Pídele a una administradora que los cargue."}
          </p>
          {firma.administrador && <Formulario accion={agregarFormatosEmpresaAccion.bind(null, fid, grupo)} boton="Cargar los formatos" className="fila"><span /></Formulario>}
        </Panel>
      )}
    </Pagina>
  );
}
