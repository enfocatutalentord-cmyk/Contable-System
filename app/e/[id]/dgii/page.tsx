import Link from "next/link";
import { VolverAImpuestos } from "./volver";
import { Descargar } from "@/app/descargar";
import { Chip, Cifra, Cifras, Pagina, Panel } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { Formulario } from "@/app/formulario";
import { accesoEmpresa } from "@/lib/acceso";
import { CODIGOS_606, TIPOS_INGRESO } from "@/lib/fiscal";
import { FORMAS_PAGO, TIPOS_GASTO } from "@/lib/compras";
import { conEmpresa } from "@/lib/db";
import {
  armarFormato, FORMATOS, periodoAnterior, periodoDe, type Armado, type Detalle606, type Detalle607, type Detalle608, type Formato,
} from "@/lib/formatos-dgii";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";
import { puede, puedeOPide } from "@/lib/permisos";
import { MOTIVOS_608 } from "@/lib/ventas";
import { cargarAcuse, marcarEnviado, quitarEnvio } from "../dgii-acciones";

type Envio = { formato: Formato; en_cero: boolean; referencia: string | null; huella: string; registros: number; enviado_en: Date; quien: string | null; constancia_id: string | null; acuse: boolean };

const fechaHora = (d: Date) => d.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "short", timeStyle: "short" });
const dgiiAFecha = (f: string) => (f ? `${f.slice(6, 8)}/${f.slice(4, 6)}/${f.slice(0, 4)}` : "");
const m = (c: bigint) => verMonto((Number(c) / 100).toFixed(2));
const suma = <T,>(xs: T[], f: (x: T) => bigint) => xs.reduce((s, x) => s + f(x), 0n);

export default async function ReportesDgii({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ mes?: string; desde?: string }>;
}) {
  const { id } = await params;
  const { mes, desde } = await searchParams;
  const { permisos, conAprobacion } = await accesoEmpresa(id);
  const hoy = hoyISO();
  const p = periodoDe((mes ?? "").replace("-", "")) ?? periodoDe(periodoAnterior(hoy))!;
  const { armados, envios, sinRevisar } = await conEmpresa(id, async (tx) => ({
    armados: [await armarFormato(tx, "606", p), await armarFormato(tx, "607", p), await armarFormato(tx, "608", p)],
    sinRevisar: (await tx<{ n: number }[]>`
      SELECT count(*)::int AS n FROM compras c LEFT JOIN revisiones_compra r ON r.compra_id = c.id
       WHERE c.estado = 'registrada' AND NOT c.anulada AND c.fecha BETWEEN ${p.inicio} AND ${p.fin} AND r.estado IS DISTINCT FROM 'revisada'`)[0].n,
    envios: await tx<Envio[]>`
      SELECT e.formato, e.en_cero, e.referencia, e.huella, e.registros, e.enviado_en, u.nombre AS quien, e.constancia_id,
             EXISTS (SELECT 1 FROM documentos x WHERE NOT x.eliminado
                       AND (x.id = e.constancia_id OR (x.entidad = 'notificacion' AND x.entidad_id = e.notificacion_id))) AS acuse
        FROM envios_dgii e LEFT JOIN usuarios u ON u.id = e.enviado_por WHERE e.periodo = ${p.periodo}`,
  }));
  const vencido = hoy > p.vence;
  const puedeMarcar = puedeOPide(permisos, conAprobacion, "impuestos");
  const mesTexto = new Date(`${p.inicio}T12:00:00Z`).toLocaleDateString("es-DO", { month: "long", year: "numeric", timeZone: "UTC" });

  const mesCorto = `${p.periodo.slice(0, 4)}-${p.periodo.slice(4)}`;
  const estadoDe = (f: Formato) => {
    const ar = armados.find((x) => x.formato === f)!;
    const env = envios.find((e) => e.formato === f);
    return env ? (env.huella !== ar.huella ? "cambio" : "enviado") : ar.avisos.some((x) => x.nivel === "error") ? "errores" : "listo";
  };
  const enviados = (["606", "607", "608"] as Formato[]).filter((f) => estadoDe(f) === "enviado").length;
  const conErrores = (["606", "607", "608"] as Formato[]).filter((f) => estadoDe(f) === "errores").length;

  return (
    <Pagina
      migas={[{ texto: "Impuestos" }, { texto: "Reportes DGII" }]}
      titulo="Reportes DGII"
      descripcion="Formatos de envío de datos 606, 607 y 608 (Norma General 07-2018), armados con lo registrado. Se envían por la Oficina Virtual a más tardar el día 15 del mes siguiente, aunque no haya operaciones («Declaraciones en cero»)."
      acciones={<VolverAImpuestos id={id} desde={desde} mes={mes} />}
    >
      <Cifras>
        <Cifra etiqueta="Enviados" valor={`${enviados} de 3`} tono={enviados === 3 ? "ok" : "neutro"} />
        <Cifra etiqueta="Con errores por corregir" valor={conErrores} tono={conErrores ? "peligro" : "neutro"} />
        <Cifra etiqueta="Compras sin revisar" valor={sinRevisar} tono={sinRevisar ? "aviso" : "neutro"} href={`/e/${id}/compras?mes=${mesCorto}`} />
        <Cifra etiqueta="Vence el" valor={verFecha(p.vence)} tono={vencido && envios.length < 3 ? "peligro" : "neutro"} nota={`Período ${p.periodo}`} />
      </Cifras>
      <form className="ui-filtros">
        <label>Mes que se reporta<input type="month" name="mes" defaultValue={mesCorto} /></label>
        <button className="ui-boton"><Icono nombre="buscar" />Ver</button>
        <span className="sub" style={{ textTransform: "capitalize" }}>{mesTexto}</span>
      </form>
      {sinRevisar > 0 && (
        <p className="ui-nota aviso" style={{ marginBottom: 14 }}>
          {sinRevisar === 1 ? "Hay 1 compra del mes sin revisar" : `Hay ${sinRevisar} compras del mes sin revisar`} (tipo de gasto, bien o servicio, ITBIS y retenciones).{" "}
          <Link href={`/e/${id}/compras?mes=${mesCorto}`}>Ver las compras</Link>
        </p>
      )}

      {armados.map((a) => (
        <Seccion key={a.formato} id={id} a={a} periodo={p.periodo} envio={envios.find((e) => e.formato === a.formato)} puedeMarcar={puedeMarcar} puedeAdjuntar={puede(permisos, "adjuntar")} />
      ))}

      <div className="ui-cifras" style={{ marginTop: 14 }}>
        <Otro titulo="IT-1 · Declaración del ITBIS" texto="Se presenta después del 606 y el 607, a más tardar el día 20 del mes siguiente. El borrador toma sus cifras de lo registrado." href={`/e/${id}/dgii/it1?mes=${mesCorto}`} boton={`Abrir el IT-1 de ${p.periodo}`} />
        <Otro titulo="IR-17 · Otras retenciones" texto="Retenciones de ISR hechas en los pagos del mes, con su anexo IR-6. Se presenta a más tardar el día 10 del mes siguiente." href={`/e/${id}/dgii/ir17?mes=${mesCorto}`} boton={`Abrir el IR-17 de ${p.periodo}`} />
        <Otro titulo="IR-2 · ISR anual de sociedades" texto="Anexos A-1 (balance), B-1 (estado de resultados) y J (comprobantes) del ejercicio." href={`/e/${id}/dgii/ir2`} boton="Abrir el IR-2" />
        <Otro titulo="Proyección de cierre fiscal" texto="Lo acumulado del ejercicio, el resultado proyectado al cierre, el ISR estimado y alertas antes del cierre." href={`/e/${id}/dgii/proyeccion?mes=${mesCorto}`} boton="Ver la proyección" secundario />
      </div>

      <div style={{ marginTop: 14 }}>
        <Panel titulo="Cómo enviarlos">
          <ol className="pasos" style={{ margin: 0 }}>
            <li>Revisa que ningún formato tenga errores (en rojo). Cada error lleva al documento que hay que corregir.</li>
            <li>Descarga el «Archivo TXT»: es el mismo archivo que genera la herramienta de la DGII con «Generar Archivo». El Excel y el PDF son para revisarlo.</li>
            <li>Si quieres, prevalídalo con la «Herramienta de Pre-validación de Envío de Datos» de la DGII.</li>
            <li>Envíalo en la Oficina Virtual › Formatos de Envíos › Enviar Archivos, con el período {p.periodo}. En el 607 completa también el «Resumen General de Facturas de Consumo» con las cifras de arriba.</li>
            <li>Vuelve aquí y marca el formato como enviado con la referencia que te da la Oficina Virtual.</li>
          </ol>
        </Panel>
      </div>
    </Pagina>
  );
}

function Otro({ titulo, texto, href, boton, secundario }: { titulo: string; texto: string; href: string; boton: string; secundario?: boolean }) {
  return (
    <div className="ui-panel" style={{ padding: 14, display: "grid", gap: 8, alignContent: "start" }}>
      <strong>{titulo}</strong>
      <span className="sub" style={{ margin: 0 }}>{texto}</span>
      <Link className={`ui-boton chico${secundario ? "" : " primario"}`} href={href} style={{ justifySelf: "start" }}>{boton}</Link>
    </div>
  );
}

function Seccion({ id, a, periodo, envio, puedeMarcar, puedeAdjuntar }: { id: string; a: Armado; periodo: string; envio?: Envio; puedeMarcar: boolean; puedeAdjuntar: boolean }) {
  const errores = a.avisos.filter((x) => x.nivel === "error");
  const avisos = a.avisos.filter((x) => x.nivel === "aviso");
  const cambio = envio && envio.huella !== a.huella;
  const sinDatos = a.filas.length === 0 && !(a.consumo && a.consumo.cantidad > 0);
  return (
    <section className="ui-panel formato-dgii" id={`f${a.formato}`} style={{ marginBottom: 14 }}>
      <header>
        <h2>{a.formato} · {FORMATOS[a.formato]}</h2>
        <Chip tono={envio ? (cambio ? "aviso" : "ok") : errores.length ? "peligro" : "info"}>
          {envio ? (cambio ? "Cambió después del envío" : envio.en_cero ? "Enviado en cero" : "Enviado") : errores.length ? `${errores.length} por corregir` : sinDatos ? "Se envía en cero" : "Listo para enviar"}
        </Chip>
      </header>
      <div className="cuerpo">
      <Resumen a={a} />
      {errores.length > 0 && (
        <ul className="avisos-dgii">
          {errores.map((x, i) => <li key={i} className="error">{x.texto}{x.enlace && <> <Link href={`/e/${id}${x.enlace}`}>Corregir →</Link></>}</li>)}
        </ul>
      )}
      {avisos.length > 0 && (
        <ul className="avisos-dgii">
          {avisos.map((x, i) => <li key={i} className="aviso-texto">{x.texto}{x.enlace && <> <Link href={`/e/${id}${x.enlace}`}>Ver →</Link></>}</li>)}
        </ul>
      )}
      <div className="fila" style={{ alignItems: "center", marginTop: 8 }}>
        {!sinDatos && errores.length === 0 && a.filas.length > 0 && (
          <a className="boton primario" href={`/e/${id}/exportar/dgii-${a.formato}?periodo=${periodo}&formato=txt`}>Archivo TXT</a>
        )}
        {!sinDatos && <Descargar href={`/e/${id}/exportar/dgii-${a.formato}?periodo=${periodo}`} />}
        {sinDatos && <p className="sub" style={{ margin: 0 }}>Sin operaciones este mes: se envía en cero (Oficina Virtual › Declaraciones Juradas › Declaraciones en Cero).</p>}
      </div>
      {envio ? (
        <div style={{ marginTop: 10 }}>
          <p className="sub" style={{ margin: 0 }}>
            Marcado como enviado el {fechaHora(envio.enviado_en)} por {envio.quien ?? "—"} · {envio.registros} registros
            {envio.referencia && <> · referencia {envio.referencia}</>}
            {envio.constancia_id && envio.acuse && <> · <a href={`/e/${id}/documentos/${envio.constancia_id}`} target="_blank" rel="noreferrer">Ver el acuse</a></>}
          </p>
          {!envio.acuse && (
            <>
              <p className="ui-nota aviso">Falta el acuse de recibo: la alerta de este formato sigue hasta cargarlo.</p>
              {puedeAdjuntar && (
                <Formulario accion={cargarAcuse.bind(null, id, a.formato, periodo)} boton="Guardar el acuse" className="fila">
                  <label style={{ flex: "1 1 240px" }}>Acuse de recibo (PDF, JPG o PNG)<input type="file" data-grande name="constancia" required accept="application/pdf,image/jpeg,image/png" /></label>
                </Formulario>
              )}
            </>
          )}
          {cambio && <p className="error">Después del envío cambió algo de este mes. Si corresponde, corrige en la Oficina Virtual y reenvía; luego quita la marca y vuelve a marcarlo.</p>}
          {puedeMarcar && <Formulario accion={quitarEnvio.bind(null, id, a.formato, periodo)} boton="Quitar marca de enviado" className="fila"><span /></Formulario>}
        </div>
      ) : puedeMarcar && errores.length === 0 && (
        <Formulario accion={marcarEnviado.bind(null, id, a.formato, periodo)} boton={sinDatos ? "Marcar enviado en cero" : "Marcar como enviado"} className="fila">
          <label style={{ flex: "1 1 260px" }}>Referencia de la Oficina Virtual (opcional)<input name="referencia" maxLength={60} /></label>
          <label style={{ flex: "1 1 240px" }}>Acuse de recibo (opcional)<input type="file" data-grande name="constancia" accept="application/pdf,image/jpeg,image/png" /></label>
        </Formulario>
      )}
      {a.detalle.length > 0 && (
        <details style={{ marginTop: 10 }}>
          <summary>{a.detalle.length === 1 ? "Ver el registro" : `Ver los ${a.detalle.length} registros`}</summary>
          <Detalle id={id} a={a} />
        </details>
      )}
      </div>
    </section>
  );
}

function Resumen({ a }: { a: Armado }) {
  if (a.formato === "606") {
    const d = a.detalle as Detalle606[];
    return (
      <dl className="cifras-dgii">
        <div><dt>Registros</dt><dd>{d.length}</dd></div>
        <div><dt>Total facturado</dt><dd>{m(suma(d, (x) => x.totalFacturado))}</dd></div>
        <div><dt>ITBIS facturado</dt><dd>{m(suma(d, (x) => x.itbisFacturado))}</dd></div>
        <div><dt>ITBIS por adelantar</dt><dd>{m(suma(d, (x) => x.itbisAdelantar))}</dd></div>
        <div><dt>ITBIS retenido</dt><dd>{m(suma(d, (x) => x.itbisRetenido))}</dd></div>
        <div><dt>ISR retenido</dt><dd>{m(suma(d, (x) => x.retencionRenta))}</dd></div>
      </dl>
    );
  }
  if (a.formato === "607") {
    const d = a.detalle as Detalle607[];
    const c = a.consumo!;
    return (
      <>
        <dl className="cifras-dgii">
          <div><dt>Registros</dt><dd>{d.length}</dd></div>
          <div><dt>Monto facturado</dt><dd>{m(suma(d, (x) => x.montoFacturado))}</dd></div>
          <div><dt>ITBIS facturado</dt><dd>{m(suma(d, (x) => x.itbisFacturado))}</dd></div>
          <div><dt>ITBIS retenido por terceros</dt><dd>{m(suma(d, (x) => x.itbisRetenido))}</dd></div>
          <div><dt>ISR retenido por terceros</dt><dd>{m(suma(d, (x) => x.retencionRenta))}</dd></div>
        </dl>
        <p className="sub" style={{ margin: "6px 0 0" }}>
          <b>Resumen General de Facturas de Consumo</b> (B02 menores de RD$250,000, se escriben en la Oficina Virtual al enviar el 607):{" "}
          {c.cantidad} facturas · monto facturado {m(c.montoFacturado)} · ITBIS {m(c.itbis)} · total {m(c.total)}
          {c.cantidad > 0 && <> · efectivo {m(c.efectivo)} · cheque/transferencia {m(c.cheque)} · tarjeta {m(c.tarjeta)} · crédito {m(c.credito)}</>}
        </p>
      </>
    );
  }
  return <dl className="cifras-dgii"><div><dt>Comprobantes anulados</dt><dd>{a.detalle.length}</dd></div></dl>;
}

function Detalle({ id, a }: { id: string; a: Armado }) {
  if (a.formato === "606") {
    return (
      <div className="ui-tabla"><table>
        <thead><tr><th>NCF</th><th>Proveedor</th><th>Fecha</th><th>Tipo de gasto</th><th className="num">Facturado</th><th className="num">ITBIS</th><th className="num">ITBIS retenido</th><th className="num">ISR retenido</th><th>Forma de pago</th></tr></thead>
        <tbody>{(a.detalle as Detalle606[]).map((f) => (
          <tr key={`${f.id}${f.reenvio}`}>
            <td><Link href={`/e/${id}/compras/${f.id}`}>{f.ncf}</Link>{f.reenvio && " (reenvío)"}</td><td>{f.proveedor}</td><td>{dgiiAFecha(f.fechaComprobante)}</td>
            <td>{f.tipoBienes} · {TIPOS_GASTO[f.tipoBienes] ?? ""}</td><td className="num">{m(f.totalFacturado)}</td><td className="num">{m(f.itbisFacturado)}</td>
            <td className="num">{m(f.itbisRetenido)}</td><td className="num">{m(f.retencionRenta)}{f.tipoRetencionIsr && ` (${CODIGOS_606[Number(f.tipoRetencionIsr)] ?? f.tipoRetencionIsr})`}</td>
            <td>{FORMAS_PAGO[f.formaPago] ?? f.formaPago}</td>
          </tr>))}</tbody>
      </table></div>
    );
  }
  if (a.formato === "607") {
    return (
      <div className="ui-tabla"><table>
        <thead><tr><th>NCF</th><th>Cliente</th><th>Fecha</th><th>Tipo de ingreso</th><th className="num">Monto facturado</th><th className="num">ITBIS</th><th className="num">ITBIS retenido</th><th className="num">ISR retenido</th></tr></thead>
        <tbody>{(a.detalle as Detalle607[]).map((f) => (
          <tr key={`${f.id}${f.reenvio}`}>
            <td><Link href={`/e/${id}/facturas/${f.id}`}>{f.ncf}</Link>{f.reenvio && " (reenvío)"}</td><td>{f.cliente}</td><td>{dgiiAFecha(f.fechaComprobante)}</td>
            <td>{TIPOS_INGRESO[f.tipoIngreso] ?? f.tipoIngreso}</td><td className="num">{m(f.montoFacturado)}</td><td className="num">{m(f.itbisFacturado)}</td>
            <td className="num">{m(f.itbisRetenido)}</td><td className="num">{m(f.retencionRenta)}</td>
          </tr>))}</tbody>
      </table></div>
    );
  }
  return (
    <div className="ui-tabla"><table>
      <thead><tr><th>NCF</th><th>Cliente o proveedor</th><th>Fecha del comprobante</th><th>Tipo de anulación</th></tr></thead>
      <tbody>{(a.detalle as Detalle608[]).map((f) => (
        <tr key={f.id}>
          <td><Link href={`/e/${id}/${f.origen === "factura" ? "facturas" : "compras"}/${f.id}`}>{f.ncf}</Link></td><td>{f.detalle}</td>
          <td>{dgiiAFecha(f.fechaComprobante)}</td><td>{f.tipoAnulacion ? `${f.tipoAnulacion} · ${MOTIVOS_608[f.tipoAnulacion]}` : "—"}</td>
        </tr>))}</tbody>
    </table></div>
  );
}
