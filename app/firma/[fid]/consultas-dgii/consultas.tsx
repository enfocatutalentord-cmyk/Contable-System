"use client";

import { useState, useTransition } from "react";
import { Chip, Panel } from "@/app/ui/componentes";
import { consultarNcfDgii, consultarQrDgii, consultarRncDgii, type RespNcf, type RespQr, type RespRnc, type RespTimbre } from "@/app/firma/consultas-dgii-acciones";
import { verFecha } from "@/lib/montos";
import { leerQr } from "@/lib/validar-fiscal";

const TEXTO_ESTADO = { aceptada: "La DGII la tiene aceptada", rechazada: "La DGII la tiene rechazada", no_encontrada: "La DGII no la encontró", indeterminada: "La DGII respondió, pero el sistema no pudo interpretarlo" } as const;
const TONO_ESTADO = { aceptada: "ok", rechazada: "peligro", no_encontrada: "peligro", indeterminada: "aviso" } as const;

function Timbre({ t }: { t: RespTimbre }) {
  if (!t.ok) return <p className="aviso-texto">{t.motivo} No se pudo consultar el estado del e-CF en la DGII.</p>;
  return (
    <div>
      <Chip tono={TONO_ESTADO[t.estado]}>{TEXTO_ESTADO[t.estado]}</Chip>
      {t.texto && <p className="sub" style={{ margin: "6px 0 0" }}>Lo que dijo la DGII: «{t.texto.replace(/\n/g, " ").slice(0, 300)}»</p>}
    </div>
  );
}

function Rnc({ r }: { r: RespRnc | null }) {
  if (!r) return null;
  if (r.tipo === "invalido") return <p className="error" role="alert">{r.texto}</p>;
  if (r.tipo === "sin_padron") return <p className="aviso-texto">El padrón de la DGII todavía no está cargado en la plataforma: no se puede comprobar el RNC. Lo carga la dueña en Consola › Padrón de la DGII.</p>;
  const digito = r.digito ? null : <p className="aviso-texto">El número {r.rnc} no pasa el dígito verificador: revísalo.</p>;
  if (r.tipo === "no_esta") return <div>{digito}<p className="aviso-texto">El número {r.rnc} no aparece en el padrón cargado (al {verFecha(r.al)}). Puede ser nuevo o estar mal escrito.</p></div>;
  return (
    <div>
      {digito}
      <p style={{ margin: "0 0 4px" }}><strong>{r.nombre}</strong> {" "}
        <Chip tono={r.situacion === "activo" ? "ok" : r.situacion === "inactivo" ? "peligro" : "aviso"}>{r.estado ?? "Sin estado"}</Chip></p>
      <p className="sub" style={{ margin: 0 }}>
        {r.rnc}{r.comercial ? ` · ${r.comercial}` : ""}{r.actividad ? ` · ${r.actividad}` : ""}{r.regimen ? ` · ${r.regimen}` : ""}{r.inicio ? ` · desde ${verFecha(r.inicio)}` : ""}
      </p>
      <p className="sub" style={{ margin: "4px 0 0" }}>Según el padrón de la DGII cargado el {verFecha(r.al)}.</p>
    </div>
  );
}

export function Consultas({ fid }: { fid: string }) {
  const [pendiente, empezar] = useTransition();
  const [rnc, setRnc] = useState<RespRnc | null>(null);
  const [ncf, setNcf] = useState<RespNcf | null>(null);
  const [qr, setQr] = useState<RespQr | null>(null);
  const [avisoQr, setAvisoQr] = useState<string | null>(null);

  const leerFoto = async (archivo: File) => {
    setQr(null); setAvisoQr("Leyendo el código…");
    try {
      const { default: jsQR } = await import("jsqr");
      const img = await createImageBitmap(archivo);
      const escala = Math.min(1, 1600 / Math.max(img.width, img.height));
      const lienzo = document.createElement("canvas");
      lienzo.width = Math.round(img.width * escala); lienzo.height = Math.round(img.height * escala);
      const ctx = lienzo.getContext("2d")!;
      ctx.drawImage(img, 0, 0, lienzo.width, lienzo.height);
      const datos = ctx.getImageData(0, 0, lienzo.width, lienzo.height);
      const r = jsQR(datos.data, datos.width, datos.height);
      if (!r || !leerQr(r.data)) { setAvisoQr("No se encontró el código QR de una factura electrónica en la foto. Acércate más al código y que se vea completo."); return; }
      setAvisoQr("Código leído. Consultando a la DGII…");
      empezar(async () => { setQr(await consultarQrDgii(fid, r.data)); setAvisoQr(null); });
    } catch {
      setAvisoQr("No se pudo leer la foto. Prueba con otra.");
    }
  };

  return (
    <>
      <Panel titulo="RNC o cédula">
        <p className="sub">Se escribe el número y aparece el nombre, si está activo y la actividad, según el padrón de la DGII.</p>
        <form className="fila" onSubmit={(e) => { e.preventDefault(); const v = String(new FormData(e.currentTarget).get("rnc") ?? ""); empezar(async () => setRnc(await consultarRncDgii(fid, v))); }}>
          <label style={{ flex: "1 1 220px" }}>RNC (9 dígitos) o cédula (11)<input name="rnc" inputMode="numeric" autoComplete="off" required /></label>
          <div><button className="primario" disabled={pendiente}>{pendiente ? "Consultando…" : "Consultar"}</button></div>
        </form>
        <Rnc r={rnc} />
      </Panel>

      <Panel titulo="NCF o e-NCF">
        <p className="sub">Se escribe el número con el RNC del emisor. Si es un e-NCF, con el código de seguridad (y la fecha de emisión y el monto, si se tienen) se consulta si la DGII lo tiene aceptado.</p>
        <form onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); empezar(async () => setNcf(await consultarNcfDgii(fid, fd))); }}>
          <div className="fila">
            <label style={{ flex: "1 1 200px" }}>NCF o e-NCF<input name="ncf" autoComplete="off" required placeholder="B0100000001 o E310000000001" /></label>
            <label style={{ flex: "1 1 180px" }}>RNC del emisor<input name="rnc" inputMode="numeric" autoComplete="off" /></label>
          </div>
          <details>
            <summary>Datos del e-CF (opcionales)</summary>
            <div className="fila" style={{ marginTop: 8 }}>
              <label style={{ flex: "1 1 150px" }}>Código de seguridad<input name="codigo" autoComplete="off" maxLength={12} /></label>
              <label style={{ flex: "1 1 170px" }}>RNC del comprador<input name="comprador" inputMode="numeric" autoComplete="off" /></label>
              <label style={{ flex: "1 1 150px" }}>Fecha de emisión<input name="fecha" placeholder="dd-mm-aaaa" autoComplete="off" /></label>
              <label style={{ flex: "1 1 130px" }}>Monto total<input name="monto" inputMode="decimal" autoComplete="off" /></label>
            </div>
          </details>
          <div style={{ marginTop: 8 }}><button className="primario" disabled={pendiente}>{pendiente ? "Consultando…" : "Consultar"}</button></div>
        </form>
        {ncf && !ncf.ok && <p className="error" role="alert">{ncf.error}</p>}
        {ncf?.ok && (
          <div style={{ marginTop: 10 }}>
            <p style={{ margin: "0 0 4px" }}><strong>{ncf.ncf}</strong> <Chip tono="ok">{ncf.tipo} · {ncf.nombreTipo}</Chip>{" "}
              <Chip tono={ncf.credito ? "neutro" : "aviso"}>{ncf.credito ? "Da crédito fiscal" : "No da crédito fiscal"}</Chip></p>
            {ncf.emisor && <><p className="sub" style={{ margin: "8px 0 2px" }}>Emisor</p><Rnc r={ncf.emisor} /></>}
            {ncf.timbre && <div style={{ marginTop: 8 }}><Timbre t={ncf.timbre} /></div>}
            <p className="sub" style={{ margin: "8px 0 0" }}>{ncf.nota}</p>
          </div>
        )}
      </Panel>

      <Panel titulo="Código QR de una factura electrónica">
        <p className="sub">Toma una foto del código QR de la factura (desde el celular se abre la cámara). El sistema lo lee y muestra al instante si la DGII la tiene aceptada, rechazada o no encontrada.</p>
        <label>Foto del código QR
          <input type="file" accept="image/*" capture="environment" onChange={(e) => { const f = e.target.files?.[0]; if (f) void leerFoto(f); e.target.value = ""; }} />
        </label>
        {avisoQr && <p className="sub" role="status">{avisoQr}</p>}
        {qr && !qr.ok && <p className="error" role="alert">{qr.error}</p>}
        {qr?.ok && (
          <div style={{ marginTop: 10 }}>
            <p style={{ margin: "0 0 4px" }}><strong>{qr.datos.ncf}</strong>{qr.datos.total ? ` · RD$${qr.datos.total}` : ""}{qr.datos.fecha ? ` · ${verFecha(qr.datos.fecha)}` : ""}</p>
            <Timbre t={qr.timbre} />
            {qr.emisor && <><p className="sub" style={{ margin: "8px 0 2px" }}>Emisor {qr.datos.rncEmisor}</p><Rnc r={qr.emisor} /></>}
          </div>
        )}
      </Panel>
    </>
  );
}
