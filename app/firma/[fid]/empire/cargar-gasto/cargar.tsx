"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import type { Estado } from "@/app/acciones-cuenta";
import { SubirPresupuesto } from "@/app/subir-presupuesto";
import { aCentavos, leerMonto, verMonto } from "@/lib/montos";
import type { Leido } from "../../../cargar-gasto-acciones";

// «Cargar gasto»: la foto a un lado, los datos al otro y, antes de guardar, cuánto queda del presupuesto y de la cuenta.

type Props = {
  leer: (fd: FormData) => Promise<Leido>; guardar: (fd: FormData) => Promise<Estado>; hayIa: boolean; hoy: string; subir: boolean;
  tipos: string[]; tipos606: [string, string][]; personales: string[];
  cuentas: { valor: string; nombre: string; personal: boolean; saldo: string }[];
  disponible: Record<string, string[]>;
};

const QUE = [["factura", "Factura"], ["pago", "Comprobante de pago"], ["recibo", "Recibo sin factura"]] as const;

// Una foto de celular pesa varios MB: se reduce antes de enviarla, sin que deje de leerse.
async function reducir(archivo: File): Promise<File> {
  if (!archivo.type.startsWith("image/")) return archivo;
  let imagen: ImageBitmap;
  try { imagen = await createImageBitmap(archivo); } catch { return archivo; }
  if (Math.max(imagen.width, imagen.height) <= 2200 && archivo.size <= 1.5 * 1024 * 1024) return archivo;
  const k = Math.min(1, 2200 / Math.max(imagen.width, imagen.height));
  const lienzo = document.createElement("canvas");
  lienzo.width = Math.round(imagen.width * k);
  lienzo.height = Math.round(imagen.height * k);
  lienzo.getContext("2d")!.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
  const blob = await new Promise<Blob | null>((listo) => lienzo.toBlob(listo, "image/jpeg", 0.85));
  return blob ? new File([blob], archivo.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : archivo;
}

const vacio = (hoy: string) => ({ proveedor: "", rnc: "", ncf: "", fecha: hoy, monto: "", itbis: "", tipo: "", concepto: "", referencia: "", tipo_personal: "", tipo_gasto: "02" });

export function Cargar(p: Props) {
  const [cola, setCola] = useState<File[]>([]);
  const [n, setN] = useState(0);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [vista, setVista] = useState("");
  const [que, setQue] = useState<string>("factura");
  const [v, setV] = useState(() => vacio(p.hoy));
  const [cuenta, setCuenta] = useState(() => (p.cuentas.find((c) => /banco|popular|banreservas|bhd/i.test(c.nombre) && !/ahorro/i.test(c.nombre)) ?? p.cuentas[0])?.valor ?? "");
  const [leyendo, setLeyendo] = useState(false);
  const [nota, setNota] = useState("");
  const [estado, setEstado] = useState<Estado>({});
  const [guardando, transicion] = useTransition();
  const turno = useRef(0);
  const pon = (k: keyof ReturnType<typeof vacio>) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));

  useEffect(() => {
    if (!archivo) return setVista("");
    const url = URL.createObjectURL(archivo);
    setVista(url);
    return () => URL.revokeObjectURL(url);
  }, [archivo]);

  async function abrir(lista: File[], i: number) {
    const este = ++turno.current;
    setN(i);
    setV(vacio(p.hoy));
    setNota("");
    setArchivo(null);
    const f = lista[i];
    if (!f) { setCola([]); return; }
    const listo = await reducir(f);
    if (este !== turno.current) return;
    if (listo.size > 4 * 1024 * 1024) { setEstado({ error: `«${f.name}» pesa más de 4 MB.` }); setArchivo(null); return; }
    setArchivo(listo);
    if (!p.hayIa) return;
    setLeyendo(true);
    const fd = new FormData();
    fd.set("foto", listo);
    const r = await p.leer(fd).catch((): Leido => ({ error: "No se pudo leer. Escribe los datos a mano." }));
    if (este !== turno.current) return;
    setLeyendo(false);
    if (r.error) return setNota(r.error);
    // Solo se llena lo que todavía esté como al empezar: lo que la persona ya escribió se respeta.
    const inicial = vacio(p.hoy);
    setV((x) => {
      const y = { ...x };
      for (const k of ["proveedor", "rnc", "ncf", "fecha", "monto", "itbis", "tipo"] as const) if (r[k] && x[k] === inicial[k]) y[k] = r[k]!;
      return y;
    });
    setNota(r.dudoso ? "Se leyó la foto, pero algún dato no se ve claro: compáralo." : "Se leyó la foto. Revisa y corrige si hace falta.");
  }

  function elegir(e: React.ChangeEvent<HTMLInputElement>) {
    const lista = [...(e.target.files ?? [])];
    e.target.value = "";
    if (!lista.length) return;
    setEstado({});
    setCola(lista);
    void abrir(lista, 0);
  }

  const personal = p.cuentas.find((c) => c.valor === cuenta)?.personal ?? false;
  const banco = p.cuentas.find((c) => c.valor === cuenta);
  const leido = leerMonto(v.monto);
  const monto = leido === null ? 0n : aCentavos(leido);
  const conNcf = !personal && que === "factura" && v.ncf.trim() !== "";
  const clave = `${v.tipo.trim().toUpperCase().slice(0, 80)}|${v.fecha.slice(0, 7)}`;
  const [presupuestado, gastado] = (p.disponible[clave] ?? ["0", "0"]).map((x) => BigInt(x));
  const queda = presupuestado - gastado - monto;
  const avance = presupuestado > 0n ? Math.min(100, Number(((gastado + monto) * 100n) / presupuestado)) : 100;

  function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!archivo) return setEstado({ error: "Falta la foto o el PDF." });
    const fd = new FormData(e.currentTarget);
    fd.set("foto", archivo);
    transicion(async () => {
      const r = await p.guardar(fd).catch((): Estado => ({ error: "No se pudo guardar. Revisa la conexión y los movimientos antes de repetirlo." }));
      setEstado(r);
      if (r.ok) void abrir(cola, n + 1);
    });
  }

  return (
    <>
      <div className="fila" style={{ gap: 8, marginBottom: 12 }}>
        <label className="ui-boton primario">Tomar foto<input type="file" accept="image/jpeg,image/png" capture="environment" onChange={elegir} hidden /></label>
        <label className="ui-boton">Subir una o varias<input type="file" accept="image/jpeg,image/png,application/pdf" multiple onChange={elegir} hidden /></label>
      </div>
      {estado.ok && <p className="ui-nota ok" role="status">{estado.ok}</p>}
      {estado.error && <p className="ui-nota error" role="alert">{estado.error}</p>}
      {!archivo ? (
        <section className="ui-panel"><div className="cuerpo">
          <p className="sub" style={{ margin: 0 }}>Empieza por la foto: de la factura, del comprobante de la transferencia o del recibo.</p>
        </div></section>
      ) : (
        <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(min(320px, 100%), 1fr))", alignItems: "start" }}>
          <section className="ui-panel">
            <header><h2>{cola.length > 1 ? `Foto ${n + 1} de ${cola.length}` : "La foto"}</h2>
              {cola.length > 1 && <button type="button" className="ui-boton chico" onClick={() => { setEstado({}); void abrir(cola, n + 1); }}>Saltar esta</button>}
            </header>
            <div className="cuerpo">
              {archivo.type === "application/pdf"
                ? <p><a href={vista} target="_blank" rel="noreferrer">Abrir «{archivo.name}»</a></p>
                // eslint-disable-next-line @next/next/no-img-element
                : vista && <img src={vista} alt="Foto del gasto" style={{ maxWidth: "100%", maxHeight: 520, borderRadius: 6 }} />}
              <p className="sub" role="status" style={{ marginBottom: 0 }}>{leyendo ? "Leyendo la foto…" : nota || (p.hayIa ? "" : "Escribe los datos mirando la foto.")}</p>
            </div>
          </section>
          <section className="ui-panel"><div className="cuerpo">
            <form onSubmit={enviar} className="fila">
              <div className="fila" role="group" aria-label="¿Qué estás subiendo?" style={{ flex: "1 1 100%", gap: 8 }}>
                {QUE.map(([k, t]) => <button key={k} type="button" className={`ui-boton chico${que === k ? " primario" : ""}`} aria-pressed={que === k} onClick={() => setQue(k)}>{t}</button>)}
              </div>
              <input type="hidden" name="que" value={que} />
              <label style={{ flex: "1 1 100%" }}>Concepto<input name="concepto" required maxLength={200} value={v.concepto} onChange={pon("concepto")} placeholder="Ej.: Compra de material de oficina" /></label>
              <label style={{ flex: "1 1 220px" }}>Proveedor o a quién se pagó<input name="proveedor" maxLength={120} required={conNcf} value={v.proveedor} onChange={pon("proveedor")} /></label>
              <label style={{ width: 150 }}>Fecha<input type="date" name="fecha" required value={v.fecha} onChange={pon("fecha")} /></label>
              <label style={{ width: 150 }}>Monto (RD$)<input name="monto" inputMode="decimal" required value={v.monto} onChange={pon("monto")} /></label>
              <label style={{ flex: "1 1 240px" }}>Pagado desde
                <select name="cuenta" required value={cuenta} onChange={(e) => setCuenta(e.target.value)}>
                  {p.cuentas.map((c) => <option key={c.valor} value={c.valor}>{c.nombre}{c.personal ? " · personal" : ""}</option>)}
                </select>
              </label>
              {personal ? (
                <label style={{ flex: "1 1 220px" }}>Tipo de gasto personal
                  <input name="tipo_personal" maxLength={60} list="tipos-personales" value={v.tipo_personal} onChange={pon("tipo_personal")} />
                  <datalist id="tipos-personales">{p.personales.map((x) => <option key={x} value={x} />)}</datalist>
                </label>
              ) : (
                <label style={{ flex: "1 1 220px" }}>Tipo de gasto
                  <select name="tipo" required value={v.tipo} onChange={pon("tipo")}>
                    <option value="" disabled>Elige…</option>
                    {p.tipos.map((x) => <option key={x} value={x}>{x}</option>)}
                  </select>
                </label>
              )}
              {!personal && que === "factura" && (
                <>
                  <label style={{ width: 170 }}>NCF (si tiene)<input name="ncf" maxLength={15} value={v.ncf} onChange={pon("ncf")} placeholder="B0100000001" /></label>
                  {conNcf && (
                    <>
                      <label style={{ width: 150 }}>RNC o cédula<input name="rnc" inputMode="numeric" maxLength={13} required value={v.rnc} onChange={pon("rnc")} /></label>
                      <label style={{ width: 130 }}>ITBIS<input name="itbis" inputMode="decimal" value={v.itbis} onChange={pon("itbis")} placeholder="0.00" /></label>
                      <label style={{ flex: "1 1 240px" }}>Tipo de gasto del 606
                        <select name="tipo_gasto" value={v.tipo_gasto} onChange={pon("tipo_gasto")}>{p.tipos606.map(([k, t]) => <option key={k} value={k}>{k} · {t}</option>)}</select>
                      </label>
                    </>
                  )}
                </>
              )}
              <label style={{ width: 180 }}>Referencia<input name="referencia" maxLength={60} value={v.referencia} onChange={pon("referencia")} placeholder="Transferencia, cheque…" /></label>

              <div style={{ flex: "1 1 100%", border: "1px solid var(--borde)", borderRadius: 8, padding: 12 }} aria-live="polite">
                <strong>Antes de guardar</strong>
                {!personal && v.tipo ? (
                  <>
                    <p className="sub" style={{ margin: "4px 0" }}>«{v.tipo}» en el mes de la fecha</p>
                    <dl style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "2px 12px", margin: 0 }}>
                      <dt>Presupuestado</dt><dd style={{ margin: 0, textAlign: "right" }}>RD${verMonto(presupuestado)}</dd>
                      <dt>Gastado hasta hoy</dt><dd style={{ margin: 0, textAlign: "right" }}>RD${verMonto(gastado)}</dd>
                      <dt>{queda < 0n ? "Con este gasto te pasas por" : "Con este gasto quedan"}</dt>
                      <dd style={{ margin: 0, textAlign: "right", fontWeight: 700, color: queda < 0n ? "var(--peligro, #b3372f)" : undefined }}>RD${verMonto(queda < 0n ? -queda : queda)}</dd>
                    </dl>
                    <progress max={100} value={avance} style={{ width: "100%" }} aria-label="Avance del presupuesto" />
                    {queda < 0n && <p className="ui-nota aviso" style={{ margin: "6px 0" }}>{presupuestado === 0n ? "Este tipo de gasto no tiene monto presupuestado ese mes." : "Este gasto se pasa de lo presupuestado."}</p>}
                  </>
                ) : (
                  <p className="sub" style={{ margin: "4px 0" }}>{personal ? "Es personal: no entra a la contabilidad ni al presupuesto." : "Elige el tipo de gasto para ver lo que queda."}</p>
                )}
                {banco && <p style={{ margin: "6px 0 0" }}>Saldo de {banco.nombre} después del pago: <strong style={{ color: BigInt(banco.saldo) < monto ? "var(--peligro, #b3372f)" : undefined }}>RD${verMonto(BigInt(banco.saldo) - monto)}</strong></p>}
              </div>
              {p.subir && !personal && <SubirPresupuesto />}
              <button type="submit" className="ui-boton primario" disabled={guardando}>{guardando ? "Guardando…" : "Guardar gasto"}</button>
              <button type="button" className="ui-boton" onClick={() => { turno.current++; setCola([]); setArchivo(null); setEstado({}); }}>Cancelar</button>
            </form>
          </div></section>
        </div>
      )}
    </>
  );
}
