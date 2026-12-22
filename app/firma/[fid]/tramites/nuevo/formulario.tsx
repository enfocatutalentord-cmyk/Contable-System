"use client";

import { useState, type ReactNode } from "react";
import type { Estado } from "@/app/acciones-cuenta";
import { CamposCobro, type DatosParaCobrar } from "@/app/campos-cobro";
import { Formulario } from "@/app/formulario";
import { SelectorClienteRapido } from "@/app/selector-cliente-rapido";
import type { PasoPlantilla } from "@/lib/tramites-pasos";
import { PasosDelTipo } from "../../tipos-tramite/pasos-del-tipo";

export type PlantillaNueva = {
  nombre: string; institucion: string; dias: number | null; pasos: PasoPlantilla[]; requisitos: string; // uno por línea
  entregaDocumento: boolean; creaEmpresa: boolean; servicioId: string | null;
};
export type ClienteNuevoTramite = { id: string; nombre: string; contacto: string; telefono: string; precios: Record<string, string> };

// «Crear trámite» por bloques (rediseño, entrega 5). Al elegir uno conocido salen solos sus pasos y lo que se pide, y todo se puede cambiar.
export function FormularioTramite({ accion, clientes, plantillas, equipo, yo, crearClientes, cobrar, instituciones, hoy, inicial, completo }: {
  accion: (estado: Estado, fd: FormData) => Promise<Estado>; clientes: ClienteNuevoTramite[]; plantillas: PlantillaNueva[];
  equipo: { id: string; nombre: string }[]; yo: string; crearClientes: boolean; cobrar: DatosParaCobrar | null; instituciones: Record<string, string>; hoy: string;
  inicial: { cliente: string; nombre: string; solicitud: string }; completo: ReactNode;
}) {
  const [cliente, setCliente] = useState(inicial.cliente);
  const [nombre, setNombre] = useState(inicial.nombre);
  const [contacto, setContacto] = useState<string | null>(null);
  const [telefono, setTelefono] = useState<string | null>(null);
  const c = clientes.find((x) => x.id === cliente);
  const p = plantillas.find((t) => t.nombre.toLowerCase() === nombre.trim().replace(/\s+/g, " ").toLowerCase());
  const clave = p?.nombre ?? "";

  return (
    <div onChange={(e) => { const t = e.target as unknown as HTMLSelectElement; if (t.name === "empresa") { setCliente(t.value); setContacto(null); setTelefono(null); } }}>
      <Formulario accion={accion} boton="Guardar trámite" className="formulario ui-guardar-fijo">
        {inicial.solicitud && <input type="hidden" name="solicitud" value={inicial.solicitud} />}
        <fieldset className="ui-bloque">
          <legend>Cliente y contacto</legend>
          <div className="fila">
            <SelectorClienteRapido clientes={clientes} crearClientes={crearClientes} inicial={inicial.cliente} completo={completo} />
            <label>Persona de contacto<input name="contacto" maxLength={120} value={contacto ?? c?.contacto ?? ""} onChange={(e) => setContacto(e.target.value)} /></label>
            <label>Número de contacto<input name="telefono" type="tel" maxLength={40} value={telefono ?? c?.telefono ?? ""} onChange={(e) => setTelefono(e.target.value)} /></label>
          </div>
          <p className="sub" style={{ margin: 0 }}>Para una compañía en constitución: «Cliente nuevo», marca «En constitución» y escribe el nombre provisional. Pasa a ser cliente sola al tener RNC y nombre definitivo.</p>
        </fieldset>
        <fieldset className="ui-bloque">
          <legend>Qué trámite es</legend>
          <div className="fila">
            <label style={{ flex: "2 1 280px" }}>Trámite (elige uno de la lista o escríbelo)
              <input name="nombre" list="plantillas-de-tramite" required maxLength={120} value={nombre} onChange={(e) => setNombre(e.target.value)} autoComplete="off" />
            </label>
            <label>Institución
              <select key={clave} name="institucion" defaultValue={p?.institucion ?? "otra"}>{Object.entries(instituciones).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            </label>
          </div>
          <datalist id="plantillas-de-tramite">{plantillas.map((t) => <option key={t.nombre} value={t.nombre} />)}</datalist>
          <input type="hidden" name="servicio" value={nombre} />
          {p?.creaEmpresa && <p className="sub" style={{ margin: 0 }}>Crea una empresa nueva: un cliente nuevo queda con nombre provisional.</p>}
          {nombre.trim().length >= 3 && !p && (
            <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><input type="checkbox" name="guardar_tipo" defaultChecked style={{ minHeight: 0 }} /> Guardar estos pasos para la próxima vez</label>
          )}
          <label>Detalle (qué se pide)<textarea name="descripcion" rows={2} maxLength={1000} /></label>
          <label>Archivos o fotos que mandó (hasta 5)<input type="file" data-grande name="adjunto" multiple /></label>
          <div className="fila">
            <label style={{ width: 200 }}>N.º de volante de recepción<input name="numero" maxLength={60} /></label>
            <label style={{ flex: "2 1 260px" }}>Volante (PDF o foto)<input type="file" data-grande name="volante" multiple accept="application/pdf,image/jpeg,image/png" /></label>
          </div>
        </fieldset>
        <fieldset className="ui-bloque">
          <legend>Pasos</legend>
          <PasosDelTipo key={clave} pasos={p?.pasos ?? []} formatos={[]} tiposDeFormato={[]} />
          <label key={`e${clave}`} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <input type="checkbox" name="sin_definitivo" defaultChecked={p ? !p.entregaDocumento : false} style={{ minHeight: 0 }} /> Al final no entrega documento
          </label>
        </fieldset>
        <fieldset className="ui-bloque">
          <legend>Datos que hay que pedirle al cliente</legend>
          <label>Uno por línea; agrega «(opcional)» al que no sea obligatorio
            <textarea key={clave} name="requisitos" rows={3} defaultValue={p?.requisitos ?? ""} placeholder={"Cédula del representante\nPoder (opcional)"} />
          </label>
        </fieldset>
        <fieldset className="ui-bloque">
          <legend>Responsable y tiempo</legend>
          <div className="fila">
            <label>Responsable<select name="responsable" required defaultValue={yo}>{equipo.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select></label>
            <label>Inicio<input type="date" name="fecha" defaultValue={hoy} /></label>
            <label style={{ width: 190 }}>Tiempo estimado (días laborables)<input key={clave} name="dias" type="number" min={1} max={365} required defaultValue={p?.dias ?? ""} /></label>
          </div>
        </fieldset>
        {cobrar && !inicial.solicitud && <CamposCobro key={clave} {...cobrar} inicial={p?.servicioId ?? ""} precios={c?.precios} fuera />}
        <fieldset className="ui-bloque">
          <legend>Notas internas</legend>
          <label>El cliente no las ve<textarea name="notas" rows={2} maxLength={2000} /></label>
        </fieldset>
      </Formulario>
    </div>
  );
}
