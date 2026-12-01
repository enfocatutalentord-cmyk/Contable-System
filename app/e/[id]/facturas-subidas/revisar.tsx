import { Formulario } from "@/app/formulario";
import { TIPOS_GASTO } from "@/lib/compras";
import type { Subida } from "@/lib/facturas-subidas";
import { TIPOS_NCF } from "@/lib/validar-fiscal";
import { aprobarSubidaAccion, rechazarSubidaAccion } from "../facturas-subidas-acciones";
import { leerSubidaConIa } from "../lectura-ia-acciones";

// Cuál ITBIS lleva la factura: por defecto lo decide el monto; si la factura trae una parte exenta, el sistema la separa.
export function CampoItbis() {
  return (
    <label style={{ flex: "1 1 190px" }}>Tasa del ITBIS
      <select name="tasa_itbis" defaultValue="auto">
        <option value="auto">Según el monto</option><option value="18">18 %</option><option value="16">16 %</option>
      </select>
    </label>
  );
}

// Revisar una factura recibida: completar los datos, aprobarla (606 o 607), rechazarla o desestimarla. La usan la pantalla del cliente y
// «Facturas y documentos» de la firma; `deLaFirma` hace que al terminar se vuelva a esta última.
export function RevisarSubida({ empresaId, f, registra, ia, deLaFirma }: {
  empresaId: string; f: Subida; registra: boolean; ia: boolean; deLaFirma?: { filtroCliente: string };
}) {
  // Amarillo: un dato que la IA marcó como dudoso o distinto de lo que había (8c).
  const dudoso = (campo: string) =>
    (f.marcas as { origen?: string; campo?: string }[]).some((m) => m.origen === "ia" && m.campo === campo) ? { background: "#FFF3C4" } : undefined;
  const origen = deLaFirma && (<><input type="hidden" name="volver" value="firma" /><input type="hidden" name="filtro_cliente" value={deLaFirma.filtroCliente} /></>);
  return (
    <>
      {ia && f.documento && <div style={{ marginBottom: 8 }}><Formulario accion={leerSubidaConIa.bind(null, empresaId, f.id)} boton="Leer con IA" className="fila"><span /></Formulario></div>}
      <Formulario key={[f.rnc_contraparte, f.nombre_contraparte, f.ncf, f.fecha, f.subtotal, f.itbis].join("|")} accion={aprobarSubidaAccion.bind(null, empresaId, f.id)} boton={registra ? "Aprobar y registrar" : "Aprobar"}>
        {origen}
        <div className="fila">
          <label style={{ flex: "1 1 150px" }}>{f.tipo === "gasto" ? "RNC del proveedor" : "RNC del cliente"}<input name="rnc" defaultValue={f.rnc_contraparte ?? ""} inputMode="numeric" style={dudoso("rnc")} /></label>
          <label style={{ flex: "2 1 200px" }}>Nombre<input name="nombre" defaultValue={f.nombre_contraparte ?? ""} maxLength={200} style={dudoso("nombre")} /></label>
          <label style={{ flex: "1 1 160px" }}>NCF<input name="ncf" defaultValue={f.ncf ?? ""} required style={dudoso("ncf")} /></label>
          <label>Fecha<input type="date" name="fecha" defaultValue={f.fecha ?? ""} required style={dudoso("fecha")} /></label>
        </div>
        <div className="fila">
          <label style={{ width: 140 }}>Subtotal<input name="subtotal" inputMode="decimal" defaultValue={f.subtotal ?? ""} required style={dudoso("subtotal")} /></label>
          <label style={{ width: 140 }}>ITBIS<input name="itbis" inputMode="decimal" defaultValue={f.itbis ?? "0.00"} style={dudoso("itbis")} /></label>
          <CampoItbis />
          {f.tipo === "gasto" && <>
            <label style={{ flex: "2 1 240px" }}>Tipo de gasto del 606
              <select name="tipo_gasto" defaultValue="02">{Object.entries(TIPOS_GASTO).map(([k, t]) => <option key={k} value={k}>{k} · {t}</option>)}</select>
            </label>
            <label>Es
              <select name="clase" defaultValue="servicio"><option value="servicio">Servicio</option><option value="bien">Bien</option></select>
            </label>
          </>}
        </div>
        <p className="sub" style={{ margin: 0 }}>
          {registra ? (f.tipo === "gasto" ? "Queda registrada en el 606 con el proveedor, el NCF y el archivo. El pago y las retenciones se anotan después en el registro."
            : "Queda registrada en el 607 con este NCF (no toma número del rango). El cobro y las retenciones se anotan después en el registro.")
            : deLaFirma ? "Queda registrada si tienes el permiso «Contabilizar»; si no, pendiente de registrar."
            : (f.tipo === "gasto" ? "Queda pendiente de registrar: la registra quien tiene el permiso «Contabilizar»."
            : "Queda pendiente de registrar con este NCF: la registra quien tiene el permiso «Contabilizar».")}
          {f.ncf && TIPOS_NCF[f.ncf.slice(0, 3)] && <> Comprobante {f.ncf.slice(0, 3)}: {TIPOS_NCF[f.ncf.slice(0, 3)].toLowerCase()}.</>}
        </p>
      </Formulario>
      <div className="fila" style={{ marginTop: 8 }}>
        <details style={{ flex: "1 1 260px" }}>
          <summary>Rechazar (que la suba de nuevo)</summary>
          <Formulario accion={rechazarSubidaAccion.bind(null, empresaId, f.id, "rechazada")} boton="Rechazar" className="fila">
            {origen}
            <label style={{ flex: "1 1 220px" }}>Motivo (lo ve el cliente)<input name="motivo" required minLength={3} maxLength={500} placeholder="Ej.: la foto está borrosa" /></label>
          </Formulario>
        </details>
        <details style={{ flex: "1 1 260px" }}>
          <summary>Desestimar (no sirve)</summary>
          <Formulario accion={rechazarSubidaAccion.bind(null, empresaId, f.id, "desestimada")} boton="Desestimar" className="fila">
            {origen}
            <label style={{ flex: "1 1 220px" }}>Motivo (lo ve el cliente)<input name="motivo" required minLength={3} maxLength={500} placeholder="Ej.: es una cotización, no una factura" /></label>
          </Formulario>
        </details>
      </div>
    </>
  );
}
