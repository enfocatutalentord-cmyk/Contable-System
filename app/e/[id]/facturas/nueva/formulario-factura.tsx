"use client";

import { alEnviar } from "@/app/enviar";
import Link from "next/link";
import { useActionState, useState } from "react";
import type { Estado } from "@/app/acciones-cuenta";
import { TIPOS_INGRESO } from "@/lib/fiscal";
import { verFecha, verMonto } from "@/lib/montos";
import { SelectorUnidad, type UnidadOpcion } from "@/app/unidad";
import { Panel } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";

export type ClienteFactura = { id: string; nombre: string; rnc: string | null; dias_credito: number; ncf_predeterminado: string | null; tipo_ingreso: string; categoria: string | null; tipo_cliente?: string | null;
  cargo_pct?: string | null; /* P3b: el cliente usa la aplicación y sus precios llevan este cargo (en %) */ };
export type ServicioFactura = {
  id: string; nombre: string; precio: string; impuesto_id: string | null; impuesto_adicional_id: string | null;
  unidad_id: string | null; precios: Record<string, string>; // precio por categoría de cliente (lista de precios)
};
const NOMBRE_CATEGORIA: Record<string, string> = { pequena: "Pequeña", mediana: "Mediana", grande: "Grande", emprendedor: "Emprendedor" };
// El precio de la categoría del cliente o, si no hay, el general.
// Si el cliente usa la aplicación, el precio ya lleva el cargo (P3b); la factura no lo separa.
const precioDe = (s: ServicioFactura, categoria: string | null | undefined, cargoPct?: string | null) => {
  const base = (categoria && s.precios[categoria]) || s.precio;
  if (!cargoPct) return base;
  const centavos = Math.round(Number(base.replace(/,/g, "")) * 100), p = Math.round(Number(cargoPct) * 100);
  return (Math.round((centavos * (10000 + p)) / 10000) / 100).toFixed(2);
};
export type ImpuestoFactura = { id: string; nombre: string; tipo: string; tasa: string; vigente_desde: string; vigente_hasta: string | null };
export type Linea = { servicioId: string; descripcion: string; cantidad: string; precio: string; impuesto: string; adicional: string; unidad?: string; descuento?: string };
export type InicialFactura = {
  cliente: string; tipo: string; fecha: string; vence: string; moneda: string; tasa: string; notas: string; lineas: Linea[]; tipoIngreso: string;
  motivoDescuento?: string; motivoAumento?: string;
};

const TIPOS: [string, string][] = [
  ["SC", "Sin comprobante fiscal"], ["B01", "B01 · Crédito fiscal"], ["B02", "B02 · Consumo"], ["B14", "B14 · Régimen especial"],
  ["B15", "B15 · Gubernamental"], ["B16", "B16 · Exportaciones"],
];
const CON_RNC = ["B01", "B14", "B15"];

function num(v: string): number {
  const n = Number(v.replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
}
const r2 = (n: number) => Math.round(n * 100) / 100;

function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

// Lo que se rebaja de una línea: «500» es un monto y «10%» un porcentaje del importe (el servidor lo revisa).
function rebaja(texto: string | undefined, importe: number): number {
  const t = (texto ?? "").trim();
  if (!t) return 0;
  const v = t.endsWith("%") ? r2((importe * num(t.slice(0, -1))) / 100) : num(t);
  return Math.min(Math.max(v, 0), importe);
}

export function FormularioFactura({ accion, clientes, servicios, impuestos, impuestoPorDefecto, hoy, disponibles, puedeEmitir, inicial, unidades = [], empire = false, autoriza = false, emisor, saldos = {}, empresaId, cobra = false }: {
  accion: (estado: Estado, fd: FormData) => Promise<Estado>;
  clientes: ClienteFactura[];
  servicios: ServicioFactura[];
  impuestos: ImpuestoFactura[];
  impuestoPorDefecto: string;
  hoy: string;
  disponibles: Record<string, number>;
  puedeEmitir: boolean;
  inicial?: InicialFactura;
  unidades?: UnidadOpcion[];
  empire?: boolean;   // factura de Empire: precio del catálogo, descuentos aparte y con o sin ITBIS (3c)
  autoriza?: boolean; // quien autoriza descuentos
  emisor?: { nombre: string; rnc: string | null; direccion: string | null }; // para la vista previa
  saldos?: Record<string, string>; // lo que debe cada cliente
  empresaId?: string;
  cobra?: boolean; // puede registrar el pago al emitir
}) {
  const vacia = (): Linea => ({ servicioId: "", descripcion: "", cantidad: "1", precio: "", impuesto: impuestoPorDefecto, adicional: "" });
  const [estado, enviar, enviando] = useActionState(accion, {});
  const [clienteId, setClienteId] = useState(inicial?.cliente ?? "");
  const [tipo, setTipo] = useState(inicial?.tipo ?? "B01");
  const [fecha, setFecha] = useState(inicial?.fecha ?? hoy);
  const [vence, setVence] = useState(inicial?.vence ?? hoy);
  const [moneda, setMoneda] = useState(inicial?.moneda ?? "DOP");
  const [tipoIngreso, setTipoIngreso] = useState(inicial?.tipoIngreso ?? "01");
  const [lineas, setLineas] = useState<Linea[]>(inicial?.lineas.length ? inicial.lineas : [vacia()]);
  const cliente = clientes.find((c) => c.id === clienteId);
  const [buscado, setBuscado] = useState("");
  const [notas, setNotas] = useState(inicial?.notas ?? "");
  const fiscal = tipo !== "SC";
  const llano = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const encontrados = clientes.filter((c) => c.id === clienteId || llano(`${c.nombre} ${c.rnc ?? ""}`).includes(llano(buscado.trim())));
  const conUnidad = unidades.length > 0 && !empire; // en la factura de la firma la unidad la pone el servicio
  // Solo los impuestos vigentes en la fecha de la factura.
  const vigentes = impuestos.filter((i) => i.vigente_desde <= fecha && (!i.vigente_hasta || i.vigente_hasta >= fecha));
  const principales = vigentes.filter((i) => i.tipo === "itbis" || i.tipo === "exento");
  const adicionales = vigentes.filter((i) => i.tipo !== "itbis" && i.tipo !== "exento");
  const porId = new Map(impuestos.map((i) => [i.id, i]));
  const exento = principales.find((i) => i.tipo === "exento")?.id;
  const sinItbis = empire && !!exento && lineas.every((l) => l.impuesto === exento);
  const conOSin = (sin: boolean) => setLineas((ls) => ls.map((l) => {
    const propio = servicios.find((x) => x.id === l.servicioId)?.impuesto_id ?? impuestoPorDefecto;
    return { ...l, impuesto: sin ? exento! : propio };
  }));
  // En Empire el precio de lista de un servicio se puede cambiar: más bajo pide la autorización de la dueña (con su motivo) y más alto pide
  // decir por qué (ese motivo solo lo lee la dueña). Devuelve el precio de lista de la línea, o 0 si no aplica.
  const lista = (l: Linea) => {
    if (!empire || moneda !== "DOP") return 0;
    const s = servicios.find((x) => x.id === l.servicioId);
    return s ? num(precioDe(s, cliente?.categoria, cliente?.cargo_pct)) : 0;
  };

  const elegirCliente = (id: string) => {
    setClienteId(id);
    const c = clientes.find((x) => x.id === id);
    if (c) {
      // Las líneas con producto toman el precio de la categoría del nuevo cliente.
      setLineas((ls) => ls.map((l) => {
        const s = servicios.find((x) => x.id === l.servicioId);
        return s ? { ...l, precio: precioDe(s, c.categoria, moneda === "DOP" ? c.cargo_pct : null) } : l;
      }));
      setVence(sumarDias(fecha, c.dias_credito));
      setTipo(c.ncf_predeterminado ?? "SC");
      setTipoIngreso(c.tipo_ingreso);
    }
  };
  const cambiar = (i: number, campo: keyof Linea, valor: string) =>
    setLineas((ls) => ls.map((l, j) => (j === i ? { ...l, [campo]: valor } : l)));
  const elegirServicio = (i: number, id: string) => {
    const s = servicios.find((x) => x.id === id);
    setLineas((ls) => ls.map((l, j) => j !== i ? l : s
      ? { ...l, servicioId: id, descripcion: s.nombre, precio: precioDe(s, cliente?.categoria, moneda === "DOP" ? cliente?.cargo_pct : null), impuesto: sinItbis ? exento! : s.impuesto_id ?? impuestoPorDefecto,
          adicional: s.impuesto_adicional_id ?? "", unidad: s.unidad_id ?? l.unidad ?? "" }
      : { ...l, servicioId: "" }));
  };

  // Vista previa; el servidor recalcula todo con centavos exactos y las tasas vigentes.
  const calc = lineas.map((l) => {
    const catalogo = lista(l);
    const bajaPrecio = catalogo > 0 && num(l.precio) < catalogo ? r2(num(l.cantidad) * (catalogo - num(l.precio))) : 0;
    const importe = r2(num(l.cantidad) * (bajaPrecio > 0 ? catalogo : num(l.precio)));
    const desc = empire ? Math.min(r2(bajaPrecio + rebaja(l.descuento, importe)), importe) : 0;
    const sub = r2(importe - desc);
    const imp = (id: string) => (porId.get(id) ? r2((sub * Number(porId.get(id)!.tasa)) / 100) : 0);
    const esItbis = (id: string) => porId.get(id)?.tipo === "itbis";
    return { sub, desc, itbis: (esItbis(l.impuesto) ? imp(l.impuesto) : 0), otros: (l.adicional ? imp(l.adicional) : 0) + (esItbis(l.impuesto) ? 0 : imp(l.impuesto)) };
  });
  const subtotal = calc.reduce((s, c) => s + c.sub, 0);
  const itbis = calc.reduce((s, c) => s + c.itbis, 0);
  const otros = calc.reduce((s, c) => s + c.otros, 0);
  const total = subtotal + itbis + otros;
  const descontado = calc.reduce((s, c) => s + c.desc, 0);
  const pideAutorizacion = descontado > 0 && !autoriza;
  const pideMotivoAumento = !autoriza && lineas.some((l) => { const c = lista(l); return c > 0 && num(l.precio) > c; });
  const sinRnc = cliente && !cliente.rnc && CON_RNC.includes(tipo);
  const lineaInvalida = lineas.some((l) => (l.descripcion || l.precio) && !principales.some((p) => p.id === l.impuesto));

  const simbolo = moneda === "USD" ? "US$" : "RD$";
  const invalido = !clienteId || total <= 0 || lineaInvalida;

  return (
    <form onSubmit={alEnviar(enviar)} className="ui-factura-nueva">
      <div className="ui-factura-contenido">
        <Panel titulo="Cliente y comprobante">
          <div className="ui-form-grilla">
            <label className="completo">Buscar el cliente<input type="search" value={buscado} onChange={(e) => setBuscado(e.target.value)} placeholder="Nombre o RNC" /></label>
            <label className="completo">Cliente
              <select name="cliente" value={clienteId} onChange={(e) => elegirCliente(e.target.value)} required>
                <option value="">Elige el cliente…</option>
                {encontrados.map((c) => <option key={c.id} value={c.id}>{c.nombre}{c.rnc ? ` · ${c.rnc}` : ""}</option>)}
              </select>
            </label>
            {cliente && (
              <p className="completo ui-nota" style={{ margin: 0 }}>
                <strong>{cliente.nombre}</strong> · {cliente.rnc ?? "Sin RNC ni cédula"}
                {cliente.tipo_cliente && <> · {cliente.tipo_cliente === "iguala" ? "Fijo con iguala" : "Por facturación"}</>}
                {cliente.categoria && <> · {NOMBRE_CATEGORIA[cliente.categoria]}</>}
                {" · "}{saldos[cliente.id] ? <>Debe <strong>RD$ {saldos[cliente.id]}</strong></> : "No debe nada"}
              </p>
            )}
            <label className="completo casilla">
              <input type="checkbox" checked={fiscal} onChange={(e) => setTipo(e.target.checked ? (cliente?.ncf_predeterminado && cliente.ncf_predeterminado !== "SC" ? cliente.ncf_predeterminado : cliente?.rnc ? "B01" : "B02") : "SC")} /> Con valor fiscal
            </label>
            {fiscal ? (
              <label className="completo">Comprobante
                <select name="tipo" value={tipo} onChange={(e) => setTipo(e.target.value)}>
                  {TIPOS.filter(([k]) => k !== "SC").map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
            ) : <input type="hidden" name="tipo" value="SC" />}
            <label>Fecha<input type="date" name="fecha" value={fecha} onChange={(e) => { setFecha(e.target.value); if (cliente) setVence(sumarDias(e.target.value, cliente.dias_credito)); }} required /></label>
            <label>Vence<input type="date" name="vence" value={vence} min={fecha} onChange={(e) => setVence(e.target.value)} required /></label>
          </div>
          {(cliente || (tipo !== "SC" && (disponibles[tipo] ?? 0) === 0) || sinRnc) && (
            <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
              {cliente && (
                <p className="ui-nota">
                  {cliente.tipo_cliente === "iguala" ? <><strong>Cliente fijo con iguala:</strong> su iguala del mes se prepara sola en Igualas. Esta factura es aparte, por un servicio extra.</>
                    : cliente.tipo_cliente === "por_trabajo" ? <><strong>Cliente por facturación:</strong> se le factura cada trabajo.</>
                    : <>Este cliente no tiene tipo (fijo con iguala o por facturación). Se pone en la ficha de su empresa.</>}
                </p>
              )}
              {tipo !== "SC" && (disponibles[tipo] ?? 0) === 0 && <p className="ui-nota aviso">No tienes comprobantes {tipo} disponibles. Puedes guardar el borrador; para emitir, agrega el rango. {empresaId && <Link href={`/e/${empresaId}/comprobantes`}>Agregar rango</Link>}</p>}
              {sinRnc && <p className="ui-nota aviso">Este cliente no tiene RNC ni cédula. Para {tipo} hace falta: usa B02 (consumo) o agrega su identificación.</p>}
            </div>
          )}
        </Panel>

        <Panel titulo="Servicios y productos" acciones={<button type="button" className="ui-boton chico" onClick={() => setLineas((ls) => [...ls, { ...vacia(), unidad: ls[ls.length - 1]?.unidad ?? "" }])}><Icono nombre="mas" />Agregar línea</button>}>
          <div style={{ display: "grid", gap: 8, marginBottom: 10 }}>
            {empire && (
              <p className="ui-nota">
                El precio es el de la lista y se puede cambiar. Si cobras menos, la diferencia queda como descuento
                {autoriza ? "." : " y la factura espera hasta que la dueña lo autorice (tienes que decir por qué)."}
                {!autoriza && " Si cobras más, solo escribe por qué: no necesita autorización."} También puedes poner un descuento aparte (un monto, o un porcentaje como 10%).
              </p>
            )}
            {cliente && servicios.some((s) => Object.keys(s.precios).length) && (
              <p className="ui-nota">
                {cliente.categoria
                  ? <>Precios de la lista para la categoría <strong>{NOMBRE_CATEGORIA[cliente.categoria]}</strong>{empire ? "." : "; puedes cambiarlos en cada línea."}</>
                  : <>Este cliente no tiene categoría: se usa el precio general. La categoría se pone en Clientes (o en la ficha de su empresa).</>}
              </p>
            )}
            {cliente?.cargo_pct && moneda === "DOP" && (
              <p className="ui-nota aviso">
                Este cliente usa la aplicación: el precio de sus servicios ya incluye el cargo de {Number(cliente.cargo_pct)} %. La factura no lo muestra separado.
              </p>
            )}
          </div>
          <input type="hidden" name="lineas" value={JSON.stringify(lineas)} />
          <div className="ui-tabla ui-lineas">
            <table>
              <thead>
                <tr>
                  <th style={{ minWidth: 170 }}>Producto o servicio</th><th style={{ minWidth: 200 }}>Descripción</th><th className="num">Cantidad</th>
                  <th className="num">Precio</th>{empire && <th className="num">Descuento</th>}<th>ITBIS</th>{adicionales.length > 0 && <th>Otro cargo</th>}{conUnidad && <th>Unidad</th>}<th className="num">Importe</th><th />
                </tr>
              </thead>
              <tbody>
                {lineas.map((l, i) => (
                  <tr key={i}>
                    <td>
                      <select aria-label={`Producto de la línea ${i + 1}`} value={l.servicioId} onChange={(e) => elegirServicio(i, e.target.value)} style={{ width: "100%" }}>
                        <option value="">{empire && !autoriza ? "Elige el servicio…" : "Libre…"}</option>
                        {servicios.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
                      </select>
                    </td>
                    <td><input aria-label={`Descripción de la línea ${i + 1}`} value={l.descripcion} onChange={(e) => cambiar(i, "descripcion", e.target.value)} style={{ width: "100%" }} /></td>
                    <td className="num"><input aria-label={`Cantidad de la línea ${i + 1}`} inputMode="decimal" value={l.cantidad} onChange={(e) => cambiar(i, "cantidad", e.target.value)} style={{ width: 80, textAlign: "right" }} /></td>
                    <td className="num"><input aria-label={`Precio de la línea ${i + 1}`} inputMode="decimal" value={l.precio} title={lista(l) > 0 ? `Precio de lista: ${verMonto(lista(l))}` : undefined} onChange={(e) => cambiar(i, "precio", e.target.value)} style={{ width: 120, textAlign: "right" }} /></td>
                    {empire && <td className="num"><input aria-label={`Descuento de la línea ${i + 1}`} value={l.descuento ?? ""} placeholder="0 o 10%" onChange={(e) => cambiar(i, "descuento", e.target.value)} style={{ width: 100, textAlign: "right" }} /></td>}
                    <td>
                      <select aria-label={`ITBIS de la línea ${i + 1}`} value={l.impuesto} onChange={(e) => cambiar(i, "impuesto", e.target.value)}>
                        {!principales.some((p) => p.id === l.impuesto) && <option value={l.impuesto}>Elige…</option>}
                        {principales.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                      </select>
                    </td>
                    {adicionales.length > 0 && (
                      <td>
                        <select aria-label={`Otro cargo de la línea ${i + 1}`} value={l.adicional} onChange={(e) => cambiar(i, "adicional", e.target.value)}>
                          <option value="">Ninguno</option>
                          {adicionales.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                        </select>
                      </td>
                    )}
                    {conUnidad && (
                      <td><SelectorUnidad unidades={unidades} valor={l.unidad ?? ""} cambiar={(v) => cambiar(i, "unidad", v)} etiqueta={`Unidad de la línea ${i + 1}`} /></td>
                    )}
                    <td className="num">{verMonto(calc[i].sub)}</td>
                    <td><button type="button" className="ui-boton chico" title="Quitar línea" aria-label={`Quitar la línea ${i + 1}`} onClick={() => setLineas((ls) => ls.length > 1 ? ls.filter((_, j) => j !== i) : ls)} disabled={lineas.length <= 1}><Icono nombre="papelera" /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        {pideAutorizacion && (
          <Panel titulo="Pedir el descuento">
            <label>Por qué se pide (lo lee la dueña)<input name="motivo_descuento" required maxLength={300} defaultValue={inicial?.motivoDescuento ?? ""} /></label>
          </Panel>
        )}
        {pideMotivoAumento && (
          <Panel titulo="Precio más alto que el de lista">
            <label>Por qué cobras más (solo lo lee la dueña; el cliente no lo ve)<input name="motivo_aumento" required maxLength={300} defaultValue={inicial?.motivoAumento ?? ""} /></label>
          </Panel>
        )}

        <Panel titulo="Notas">
          <label>Notas (salen en la factura)<textarea name="notas" rows={2} value={notas} onChange={(e) => setNotas(e.target.value)} /></label>
        </Panel>

        <details className="ui-panel" open={moneda === "USD" || undefined}>
          <summary style={{ padding: "12px 16px", cursor: "pointer" }}><strong>Opciones fiscales</strong> <span className="sub">moneda, tipo de ingreso, ITBIS y factura electrónica</span></summary>
          <div className="cuerpo">
            <div className="ui-form-grilla">
              <label>Moneda
                <select name="moneda" value={moneda} onChange={(e) => setMoneda(e.target.value)}>
                  <option value="DOP">Pesos (DOP)</option><option value="USD">Dólares (USD)</option>
                </select>
              </label>
              {moneda === "USD" && <label>Tasa del dólar<input name="tasa" inputMode="decimal" placeholder="60.50" defaultValue={inicial?.tasa} required /></label>}
              <label>Tipo de ingreso (607)
                <select name="tipo_ingreso" value={tipoIngreso} onChange={(e) => setTipoIngreso(e.target.value)}>
                  {Object.entries(TIPOS_INGRESO).map(([k, v]) => <option key={k} value={k}>{k} · {v}</option>)}
                </select>
              </label>
              {empire && exento && (
                <label className="completo casilla">
                  <input type="checkbox" checked={sinItbis} onChange={(e) => conOSin(e.target.checked)} /> Factura sin ITBIS (queda como venta exenta en el 607 y el IT-1)
                </label>
              )}
            </div>
            {empresaId && <p className="sub" style={{ marginBottom: 0 }}><Link href={`/e/${empresaId}/facturas/electronica`}>Factura electrónica: cómo va y cómo registrar una e-CF</Link></p>}
          </div>
        </details>
      </div>

      <section className="ui-panel ui-vista-factura" aria-label="Vista previa de la factura">
        <header><h2>Así va quedando</h2></header>
        <div className="cuerpo">
          {emisor && <p style={{ marginTop: 0 }}><strong>{emisor.nombre}</strong>{emisor.rnc && <><br />RNC {emisor.rnc}</>}{emisor.direccion && <><br />{emisor.direccion}</>}</p>}
          <p>
            <strong>{fiscal ? TIPOS.find(([k]) => k === tipo)?.[1] : "Factura sin comprobante fiscal"}</strong><br />
            Fecha {verFecha(fecha)} · vence {verFecha(vence)}<br />
            {cliente ? <>Cliente: {cliente.nombre}{cliente.rnc ? ` · ${cliente.rnc}` : ""}</> : <span className="sub">Elige el cliente</span>}
          </p>
          <table>
            <thead><tr><th>Descripción</th><th className="num">Cant.</th><th className="num">Importe</th></tr></thead>
            <tbody>
              {lineas.map((l, i) => (l.descripcion || l.precio) ? <tr key={i}><td>{l.descripcion || "—"}</td><td className="num">{l.cantidad}</td><td className="num">{verMonto(calc[i].sub)}</td></tr> : null)}
            </tbody>
          </table>
          <dl>
            {descontado > 0 && <><dt>Precio</dt><dd>{verMonto(r2(subtotal + descontado))}</dd><dt>Descuento</dt><dd>-{verMonto(descontado)}</dd></>}
            <dt>Subtotal</dt><dd>{verMonto(subtotal)}</dd>
            <dt>ITBIS</dt><dd>{verMonto(itbis)}</dd>
            {otros > 0 && <><dt>Otros cargos</dt><dd>{verMonto(otros)}</dd></>}
          </dl>
          <dl className="total"><dt>Total {simbolo}</dt><dd>{verMonto(total)}</dd></dl>
          {notas && <p style={{ whiteSpace: "pre-wrap" }}>{notas}</p>}
          <p className="sub" style={{ marginBottom: 0 }}>El borrador no tiene NCF ni asiento. Al emitir toma el número y después solo se corrige con nota de crédito o anulándola.</p>
        </div>
      </section>

      <div className="ui-barra-factura">
        <div className="montos">
          <span>Subtotal {verMonto(subtotal)}</span><span>ITBIS {verMonto(itbis)}</span><strong>Total {simbolo} {verMonto(total)}</strong>
        </div>
        <div className="botones">
          <button className={`ui-boton${pideAutorizacion ? " primario" : ""}`} name="accion" value="borrador" disabled={enviando || invalido}>{pideAutorizacion ? "Guardar y pedir el descuento" : "Guardar borrador"}</button>
          {puedeEmitir && !pideAutorizacion && (
            <>
              {cobra && moneda === "DOP" && <button className="ui-boton" name="accion" value="emitir_pago" disabled={enviando || invalido || !!sinRnc}>Emitir y registrar pago</button>}
              <button className="ui-boton primario" name="accion" value="emitir" disabled={enviando || invalido || !!sinRnc}>{enviando ? "Guardando…" : "Emitir factura"}</button>
            </>
          )}
        </div>
        {estado.error && <p className="ui-nota error" role="alert" style={{ flexBasis: "100%", margin: 0 }}>{estado.error}</p>}
      </div>
    </form>
  );
}
