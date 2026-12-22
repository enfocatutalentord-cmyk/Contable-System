"use client";

import { useState } from "react";
import { CamposCobro, type DatosParaCobrar } from "@/app/campos-cobro";
import { Formulario } from "@/app/formulario";
import { SelectorClienteRapido } from "@/app/selector-cliente-rapido";
import type { Estado } from "@/app/acciones-cuenta";

export type ClienteNuevaSolicitud = { id: string; nombre: string; contacto: string; telefono: string; precios: Record<string, string> };
export type TipoNuevaSolicitud = { nombre: string; servicioId: string | null; responsableId: string | null; requisitos: { texto: string; obligatorio: boolean }[] };
export type Inicial = { cliente: string; servicio: string; detalle: string; contacto: string; telefono: string; fecha: string; origen: string; tarea: string };

// «Crear solicitud» por bloques (rediseño, entrega 4). Al elegir el cliente se llenan su contacto y sus precios; al escribir un servicio ya
// conocido salen sus requisitos y a quién le toca.
export function FormularioSolicitud({ accion, clientes, tipos, equipo, yo, crearClientes, cobrar, origenes, inicial }: {
  accion: (estado: Estado, fd: FormData) => Promise<Estado>; clientes: ClienteNuevaSolicitud[]; tipos: TipoNuevaSolicitud[];
  equipo: { id: string; nombre: string }[]; yo: string; crearClientes: boolean; cobrar: DatosParaCobrar | null; origenes: [string, string][]; inicial: Inicial;
}) {
  const [cliente, setCliente] = useState(inicial.cliente);
  const [servicio, setServicio] = useState(inicial.servicio);
  const [contacto, setContacto] = useState<string | null>(inicial.contacto || null);
  const [telefono, setTelefono] = useState<string | null>(inicial.telefono || null);
  const [responsable, setResponsable] = useState<string | null>(null);
  const c = clientes.find((x) => x.id === cliente);
  const tipo = tipos.find((t) => t.nombre.toLowerCase() === servicio.trim().replace(/\s+/g, " ").toLowerCase());

  return (
    <div onChange={(e) => { const t = e.target as unknown as HTMLSelectElement; if (t.name === "empresa") { setCliente(t.value); setContacto(null); setTelefono(null); } }}>
      <Formulario accion={accion} boton="Guardar solicitud" className="formulario ui-guardar-fijo">
        {inicial.tarea && <input type="hidden" name="tarea" value={inicial.tarea} />}
        <fieldset className="ui-bloque">
          <legend>Cliente y contacto</legend>
          <div className="fila">
            <SelectorClienteRapido clientes={clientes} crearClientes={crearClientes} inicial={inicial.cliente} />
            <label>Persona que solicita<input name="contacto" maxLength={120} value={contacto ?? c?.contacto ?? ""} onChange={(e) => setContacto(e.target.value)} /></label>
            <label>Número de contacto<input name="telefono" type="tel" maxLength={40} value={telefono ?? c?.telefono ?? ""} onChange={(e) => setTelefono(e.target.value)} /></label>
            <label>Cómo llegó<select name="origen" defaultValue={inicial.origen}>{origenes.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          </div>
        </fieldset>
        <fieldset className="ui-bloque">
          <legend>Qué pide</legend>
          <label>Servicio (elige uno de la lista o escríbelo)
            <input name="servicio" list="tipos-de-solicitud" maxLength={120} value={servicio} onChange={(e) => setServicio(e.target.value)} autoComplete="off" />
          </label>
          <datalist id="tipos-de-solicitud">{tipos.map((t) => <option key={t.nombre} value={t.nombre} />)}</datalist>
          {servicio.trim().length >= 3 && !tipo && <p className="sub" style={{ margin: 0 }}>Es nuevo: al guardar queda en la lista para la próxima vez.</p>}
          <label>Detalle (qué pide y para qué)<textarea name="descripcion" rows={3} maxLength={2000} defaultValue={inicial.detalle} /></label>
          <label>Archivos o fotos que mandó (hasta 5)<input type="file" data-grande name="adjunto" multiple /></label>
        </fieldset>
        <fieldset className="ui-bloque">
          <legend>Datos que hay que pedirle al cliente</legend>
          {tipo?.requisitos.length
            ? <><ul style={{ margin: 0, paddingLeft: 18 }}>{tipo.requisitos.map((r) => <li key={r.texto}>{r.texto}{!r.obligatorio && <span className="sub"> (opcional)</span>}</li>)}</ul>
              <p className="sub" style={{ margin: 0 }}>Al guardar quedan en la ficha, con el botón para pedírselos.</p></>
            : <p className="sub" style={{ margin: 0 }}>{tipo ? "Este servicio no tiene requisitos configurados." : "Salen al elegir un servicio que ya los tenga. También se agregan después en la ficha."}</p>}
        </fieldset>
        <fieldset className="ui-bloque">
          <legend>Responsable y fecha</legend>
          <div className="fila">
            <label>Responsable
              <select name="responsable" required value={responsable ?? tipo?.responsableId ?? yo} onChange={(e) => setResponsable(e.target.value)}>
                {equipo.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </select>
            </label>
            <label>Para cuándo<input type="date" name="fecha_requerida" defaultValue={inicial.fecha} /></label>
            <label>Prioridad<select name="prioridad" defaultValue="media"><option value="alta">Alta</option><option value="media">Media</option><option value="baja">Baja</option></select></label>
          </div>
        </fieldset>
        {cobrar && <CamposCobro key={tipo?.nombre ?? ""} {...cobrar} inicial={tipo?.servicioId ?? ""} precios={c?.precios} fuera />}
        <fieldset className="ui-bloque">
          <legend>Notas internas</legend>
          <label>El cliente no las ve<textarea name="notas" rows={2} maxLength={2000} /></label>
        </fieldset>
      </Formulario>
    </div>
  );
}
