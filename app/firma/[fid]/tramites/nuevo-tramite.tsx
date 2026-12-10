"use client";

import { useState } from "react";
import type { Estado } from "@/app/acciones-cuenta";
import { CamposCondiciones } from "@/app/campos-condiciones";
import { CamposFicha } from "@/app/campos-ficha";
import { CamposLlegada } from "@/app/campos-llegada";
import { Formulario } from "@/app/formulario";
import { SelectorClienteRapido } from "@/app/selector-cliente-rapido";
import { pideDocumento } from "@/lib/tramites-pasos";

type Tipo = {
  id: string; nombre: string; institucion: string; dias_estimados: number | null;
  pasos: { texto: string; dia: number | null; documento?: boolean }[]; requisitos: { texto: string; obligatorio: boolean }[]; entrega_documento: boolean; crea_empresa?: boolean;
};

// «+ Nuevo trámite» (Prioridad 1.5 del prompt de Patricia): nombre, cliente (o alta rápida), tiempo en días laborables y estado. Al elegir su
// tipo (reconstrucción 6a) se llenan su institución y su tiempo, y salen sus pasos y lo que se le pide al cliente. Sin tipo, los pasos se escriben.
export function NuevoTramite({ accion, tipos, clientes, equipo, instituciones, etapas, crearClientes, hoy, inicial, condiciones, servicios }: {
  accion: (estado: Estado, fd: FormData) => Promise<Estado>;
  tipos: Tipo[]; clientes: { id: string; nombre: string }[]; equipo: { id: string; nombre: string }[];
  instituciones: Record<string, string>; etapas: Record<string, string>; crearClientes: boolean; hoy: string;
  inicial?: { cliente: string; nombre: string; solicitud: string }; // desde la agenda o desde una solicitud
  condiciones: { hayPropia: boolean; servicios: { id: string; nombre: string; precio: string }[] } | null; // solo la administración
  servicios: { id: string; nombre: string }[] | null; // el catálogo, para decir cómo se cobra; null si no hay empresa que facture
}) {
  const [tipo, setTipo] = useState<Tipo | null>(null);
  const [etapa, setEtapa] = useState("pendiente");
  const [cobro, setCobro] = useState("");
  return (
    <Formulario accion={accion} boton="Crear el trámite" className="rejilla-formulario">
      <div className="fila">
        <label style={{ flex: "2 1 260px" }}>Tipo de trámite
          <select name="tipo_tramite" value={tipo?.id ?? ""} onChange={(e) => setTipo(tipos.find((p) => p.id === e.target.value) ?? null)}>
            <option value="">Sin tipo (escribo sus pasos)</option>
            {tipos.map((p) => <option key={p.id} value={p.id}>{p.nombre}{p.dias_estimados ? ` · ${p.dias_estimados} días` : ""}{p.pasos.length ? ` · ${p.pasos.length} pasos` : ""}</option>)}
          </select>
        </label>
        <label style={{ flex: "2 1 260px" }}>Nombre del trámite
          <input key={`n${tipo?.id}`} name="nombre" defaultValue={tipo?.nombre ?? inicial?.nombre ?? ""} required={!tipo} maxLength={120} placeholder="Ej.: Cambio de correo en la DGII" />
        </label>
      </div>
      <div className="fila">
        <SelectorClienteRapido clientes={clientes} crearClientes={crearClientes} inicial={inicial?.cliente ?? ""}
          completo={<><CamposFicha prefijo="cli_" /><CamposLlegada />{condiciones && <CamposCondiciones {...condiciones} hoy={hoy} />}</>} />
        {inicial?.solicitud && <input type="hidden" name="solicitud" value={inicial.solicitud} />}
      </div>
      {servicios && !inicial?.solicitud && (
        <div className="fila" style={{ alignItems: "end" }}>
          <label>Cómo se cobra
            <select name="cobro" value={cobro} onChange={(e) => setCobro(e.target.value)}>
              <option value="">Decirlo después</option>
              <option value="aparte">Se cobra aparte</option>
              <option value="iguala">Va incluido en la iguala</option>
            </select>
          </label>
          {cobro && (
            <label style={{ flex: "2 1 260px" }}>Servicio del catálogo
              <select name="cobro_servicio" defaultValue="" required={cobro === "aparte"}>
                <option value="">{cobro === "aparte" ? "Elige el servicio" : "Sin elegir"}</option>
                {servicios.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
              </select>
            </label>
          )}
          {cobro === "aparte" && <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><input type="checkbox" name="generar" defaultChecked style={{ minHeight: 0 }} /> Generar la factura ahora</label>}
        </div>
      )}
      <div className="fila">
        <label>Institución
          <select key={`i${tipo?.id}`} name="institucion" defaultValue={tipo?.institucion ?? "otra"}>
            {Object.entries(instituciones).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label style={{ width: 170 }}>Tiempo estimado (días laborables)
          <input key={`d${tipo?.id}`} name="dias" type="number" min={1} max={365} defaultValue={tipo?.dias_estimados ?? ""} required />
        </label>
        <label>Inicio<input type="date" name="fecha" defaultValue={hoy} /></label>
        <label>Estado
          <select name="etapa" value={etapa} onChange={(e) => setEtapa(e.target.value)}>
            {Object.entries(etapas).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label>Responsable
          <select name="responsable" defaultValue="">
            <option value="">Sin asignar</option>
            {equipo.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
          </select>
        </label>
      </div>
      {etapa === "en_espera" && (
        <div className="fila">
          <label style={{ flex: "3 1 300px" }}>Motivo de la espera<input name="espera_motivo" required maxLength={300} placeholder="Ej.: esperando la clave de la Oficina Virtual" /></label>
          <label style={{ width: 160 }}>Días de espera (laborables)<input name="espera_dias" type="number" min={1} max={365} required /></label>
        </div>
      )}
      <details>
        <summary>Volante de recepción (si ya lo tienes)</summary>
        <div className="fila">
          <label style={{ width: 200 }}>N.º de volante<input name="numero" maxLength={60} /></label>
          <label style={{ flex: "2 1 260px" }}>Archivo (PDF o foto)<input type="file" data-grande name="volante" multiple accept="application/pdf,image/jpeg,image/png" /></label>
        </div>
      </details>
      {tipo ? (
        <div>
          <p className="sub" style={{ margin: "0 0 4px" }}>Pasos de este tipo (van en orden):</p>
          <ol style={{ margin: 0, paddingLeft: 22 }}>
            {tipo.pasos.map((p, i) => <li key={i}>{p.texto}{pideDocumento(p) && <span className="sub"> · pide documento</span>}</li>)}
          </ol>
          {tipo.requisitos.length > 0 && <p className="sub">Se le pide al cliente: {tipo.requisitos.map((r) => r.texto).join("; ")}.</p>}
          <p className="sub">{tipo.entrega_documento ? "Se completa al cargar su definitivo." : "No entrega documento al final."}</p>
          {tipo.crea_empresa && <p className="sub">Crea una empresa nueva: si el cliente es nuevo queda en constitución, con nombre provisional hasta que ONAPI apruebe el nombre.</p>}
        </div>
      ) : (
        <label>Pasos, uno por línea: «paso | día laborable desde el inicio | días de espera antes del siguiente» (los números son opcionales). Cada paso pide su documento; agrega «(sin documento)» al que no lo lleve
          <textarea name="pasos" rows={4} placeholder={"Pedir la clave al cliente | 1 (sin documento)\nDepositar la solicitud | 3 | 5\nRetirar la respuesta"} />
        </label>
      )}
      {!tipo && (
        <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><input type="checkbox" name="sin_definitivo" style={{ minHeight: 0 }} /> Al final no entrega documento</label>
      )}
    </Formulario>
  );
}
