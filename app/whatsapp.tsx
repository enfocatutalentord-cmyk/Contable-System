"use client";

import { useRef, useState } from "react";
import { deshacerMensaje, type Preparacion, prepararMensaje, registrarMensaje } from "./e/[id]/mensajes-acciones";
import { faltantes, urlWhatsApp, verTelefono } from "@/lib/mensajes";
import type { Ref } from "@/lib/mensajes-db";

// «Enviar por WhatsApp» (bloque 3c, Documento maestro, sección 10): arma el mensaje predeterminado con los datos del cliente. Si hay
// un documento, se envía el archivo en sí (compartir del teléfono o de la computadora, o descargarlo y adjuntarlo, o por correo);
// los formularios y las firmas van como página. La persona lo revisa y el envío queda en la bitácora, con un deshacer.
export function EnviarWhatsApp({ empresaId, clave, opciones, docRef = null, extra, etiqueta = "Enviar por WhatsApp", conCorreo = false }: {
  empresaId: string;
  clave?: string;
  opciones?: { clave: string; nombre: string }[]; // para elegir el mensaje (en la bitácora)
  docRef?: Ref | null;
  extra?: Record<string, string>;
  etiqueta?: string;
  conCorreo?: boolean; // en la bandeja de envíos también se puede mandar por correo
}) {
  const [elegida, setElegida] = useState(clave ?? opciones?.[0]?.clave ?? "");
  const [p, setP] = useState<Preparacion | null>(null);
  const [texto, setTexto] = useState("");
  const [cargando, setCargando] = useState(false);
  const [enviado, setEnviado] = useState<{ id: string; hora: string } | null>(null);
  const [error, setError] = useState("");
  const [mandando, setMandando] = useState(false);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [bajado, setBajado] = useState(false);
  const pedido = useRef(0);

  // El archivo se trae al abrir la ventana: compartirlo tiene que responder al toque, sin esperas.
  async function traerArchivo() {
    const n = ++pedido.current;
    setArchivo(null);
    if (!docRef) return;
    try {
      const r = await fetch(`/api/mensaje-pdf?empresa=${empresaId}&tipo=${docRef.tipo}&id=${docRef.id}`);
      if (!r.ok) throw new Error(await r.text());
      const datos = await r.blob();
      const nombre = decodeURIComponent(r.headers.get("x-nombre") ?? "documento.pdf");
      if (n === pedido.current) setArchivo(new File([datos], nombre, { type: datos.type }));
    } catch {
      if (n === pedido.current) setError("No se pudo traer el archivo. Cierra la ventana e inténtalo de nuevo.");
    }
  }

  async function preparar() {
    setCargando(true);
    setError("");
    const r = await prepararMensaje(empresaId, elegida, docRef, extra);
    setCargando(false);
    if (r.error) return setError(r.error);
    setP(r);
    setTexto(r.texto ?? "");
    setEnviado(null);
    setBajado(false);
    if (r.adjunto) traerArchivo();
  }

  // Abre el menú de compartir del equipo con el archivo adentro: ahí se elige WhatsApp y el chat.
  async function compartir() {
    if (!archivo) return;
    setError("");
    try {
      await navigator.share({ files: [archivo], text: texto });
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError("Este equipo no pudo compartir el archivo. Usa «Descargar y abrir el chat».");
      return;
    }
    await registrar("elegir");
  }

  function descargar() {
    if (!archivo) return;
    const url = URL.createObjectURL(archivo);
    const a = document.createElement("a");
    a.href = url;
    a.download = archivo.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    setBajado(true);
  }

  // Se llama al tocar el enlace de WhatsApp (el enlace abre WhatsApp de inmediato; esto corre al mismo tiempo).
  async function registrar(destino: "contacto" | "elegir" | "correo") {
    if (!p || enviado || mandando) return;
    setError("");
    setMandando(true);
    const r = await registrarMensaje(empresaId, { clave: p.clave!, texto, destino, ref: docRef, token: p.token ?? null });
    setMandando(false);
    if (r.error) return setError(destino === "correo" ? `No se envió el correo: ${r.error}` : `WhatsApp se abrió, pero no se pudo anotar el envío: ${r.error}`);
    setEnviado({ id: r.id!, hora: new Date().toLocaleTimeString("es-DO", { hour: "numeric", minute: "2-digit" }) });
  }

  async function deshacer() {
    if (!enviado) return;
    const r = await deshacerMensaje(empresaId, enviado.id);
    if (r.error) return setError(r.error);
    setEnviado(null);
    setP(null);
  }

  if (!p) {
    return (
      <div className="fila no-imprimir" style={{ alignItems: "center" }}>
        {opciones && (
          <select value={elegida} onChange={(e) => setElegida(e.target.value)} aria-label="Mensaje">
            {opciones.map((o) => <option key={o.clave} value={o.clave}>{o.nombre}</option>)}
          </select>
        )}
        <button type="button" className="boton-whatsapp" onClick={preparar} disabled={cargando || !elegida}>{cargando ? "Preparando…" : etiqueta}</button>
        {error && <p className="error" role="alert" style={{ margin: 0 }}>{error}</p>}
      </div>
    );
  }

  const falta = faltantes(texto);
  const llevaEnlace = !!p.token && texto.includes(p.token);
  const cerrar = () => { pedido.current++; setP(null); setEnviado(null); setError(""); setBajado(false); };
  const comparte = !!archivo && typeof navigator.canShare === "function" && navigator.canShare({ files: [archivo] });
  const esPdf = archivo?.type === "application/pdf";
  const que = archivo ? (esPdf ? "PDF" : "archivo") : "documento";
  // Se abre encima de la pantalla (también en el celular, donde el botón puede estar dentro de una tabla).
  return (
    <div className="velo-whatsapp no-imprimir" role="dialog" aria-modal="true" aria-label={p.nombre}>
      <div className="tarjeta">
        <button type="button" onClick={cerrar}>← Volver</button>
        <h3>{p.nombre}</h3>
        <p className="sub" style={{ margin: "0 0 8px" }}>
          {p.telefono ? <>Contacto: <strong>{p.contacto ?? "principal"}</strong> ({verTelefono(p.telefono)}).</> : "La ficha no tiene teléfono del contacto: elige el chat en WhatsApp."}
          {p.grupo && <> Grupo de contabilidad: <strong>{p.grupo}</strong>.</>}
          {p.enlace && !p.adjunto && <> Lleva un enlace a «{p.enlace}», que se abre sin entrar al sistema.</>}
          {p.adjunto && <> Se envía el {que} «{p.enlace}», no un enlace.</>}
        </p>
        <label>Mensaje (puedes cambiarlo antes de enviar)
          <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={7} maxLength={4000} disabled={!!enviado} />
        </label>
        {!p.enlace && falta.includes("enlace") && <p className="aviso">Este documento no tiene un PDF subido para compartir: súbelo primero o quita «[enlace]» del mensaje.</p>}
        {falta.filter((x) => p.enlace || x !== "enlace").length > 0 && <p className="aviso">Completa lo que está entre corchetes: {falta.filter((x) => p.enlace || x !== "enlace").join(", ")}.</p>}
        {!p.adjunto && p.enlace && !llevaEnlace && <p className="aviso">Quitaste el enlace del mensaje: el documento no se compartirá.</p>}
        {p.adjunto && !enviado && (
          <>
            {!archivo && !error && <p className="sub" role="status">Preparando el documento…</p>}
            {bajado && <p className="aviso" role="status">«{archivo?.name}» quedó en Descargas. En el chat que se abrió, adjúntalo con el clip y envíalo.</p>}
            {p.firmaId && docRef?.tipo === "expediente" && esPdf && (
              <p className="sub" style={{ margin: "0 0 8px" }}>¿Necesita la firma del cliente? <a href={`/firma/${p.firmaId}/firmas/nueva?empresa=${empresaId}`}>Pídela para firmar en línea</a>.</p>
            )}
          </>
        )}
        {enviado ? (
          <>
            <p className="exito" role="status">Quedó anotado en la bitácora ({enviado.hora}).</p>
            <div className="fila">
              <button type="button" className="primario" onClick={cerrar}>Listo</button>
              <button type="button" onClick={deshacer}>Deshacer el envío</button>
            </div>
          </>
        ) : (
          <div className="fila">
            {p.adjunto && comparte && <button type="button" className="boton-whatsapp" onClick={compartir} disabled={mandando}>Enviar el {que}</button>}
            {p.adjunto && archivo && (
              <a className={`boton${comparte ? "" : " boton-whatsapp"}`} href={urlWhatsApp(texto, p.telefono)} target="_blank" rel="noreferrer" onClick={() => { descargar(); registrar("contacto"); }}>
                Descargar y abrir el chat{p.contacto ? ` de ${p.contacto}` : ""}
              </a>
            )}
            {!p.adjunto && p.telefono && (
              <a className="boton boton-whatsapp" href={urlWhatsApp(texto, p.telefono)} target="_blank" rel="noreferrer" onClick={() => registrar("contacto")}>
                Abrir el chat de {p.contacto ?? "su contacto"}
              </a>
            )}
            {!p.adjunto && (
              <a className={`boton${p.telefono ? "" : " boton-whatsapp"}`} href={urlWhatsApp(texto)} target="_blank" rel="noreferrer" onClick={() => registrar("elegir")}>
                {p.grupo ? "Elegir el grupo u otro chat" : "Elegir el chat"}
              </a>
            )}
            {(conCorreo || p.adjunto) && p.correo && (
              <button type="button" onClick={() => registrar("correo")} disabled={mandando || falta.length > 0}>
                {mandando ? "Enviando…" : `Enviar por correo a ${p.correo}`}
              </button>
            )}
            <button type="button" onClick={cerrar}>Cancelar</button>
          </div>
        )}
        {(conCorreo || p.adjunto) && !p.correo && !enviado && <p className="sub" style={{ margin: "8px 0 0" }}>Para enviarlo por correo, anota el correo del cliente en su ficha.</p>}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
    </div>
  );
}
