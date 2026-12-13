import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoEmpresa, esUuid } from "@/lib/acceso";
import { FORMAS_ANTICIPO, listarAnticipos } from "@/lib/anticipos";
import { listarCuentas } from "@/lib/cuentas";
import { conEmpresa } from "@/lib/db";
import { hoyISO, leerMonto, verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { anularAnticipoAccion, registrarAnticipoAccion } from "../propuestas-acciones";

export const metadata = { title: "Anticipos de clientes · Empire Tax & Legal" };

// Anticipos de clientes (bloque 2c): se cobran antes de facturar y quedan en «Anticipos de clientes» (210501) hasta aplicarlos a la
// factura (desde la factura: «Aplicar anticipo»). Con trueque, lo recibido va a la cuenta que se elija.
export default async function Anticipos({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ propuesta?: string; cliente?: string; monto?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { permisos } = await accesoEmpresa(id);
  const hoy = hoyISO();
  const { anticipos, clientes, bancos, permuta, propuestas } = await conEmpresa(id, async (tx) => {
    const cuentas = (await listarCuentas(tx)).filter((c) => c.de_detalle && c.activa);
    return {
      anticipos: await listarAnticipos(tx),
      clientes: await tx<{ id: string; nombre: string }[]>`SELECT id, nombre FROM clientes WHERE activo ORDER BY nombre`,
      bancos: cuentas.filter((c) => c.codigo.startsWith("1101")),
      permuta: cuentas.filter((c) => ["gasto", "costo", "activo"].includes(c.tipo) && !c.codigo.startsWith("1101") && !c.codigo.startsWith("1102")),
      propuestas: await tx<{ id: string; numero: number; cliente: string }[]>`
        SELECT p.id, p.numero, c.nombre AS cliente FROM propuestas p JOIN clientes c ON c.id = p.cliente_id
         WHERE p.estado IN ('borrador', 'enviada', 'aceptada') ORDER BY p.numero DESC LIMIT 100`,
    };
  });
  const cobra = puede(permisos, "contabilizar");
  const monto = sp.monto && leerMonto(sp.monto) ? sp.monto : "";
  const saldoTotal = anticipos.filter((a) => !a.anulado).reduce((s, a) => s + Number(a.saldo), 0);
  const conSaldo = anticipos.filter((a) => !a.anulado && Number(a.saldo) > 0).length;

  return (
    <Pagina
      migas={[{ texto: "Facturación" }, { texto: "Anticipos de clientes" }]}
      titulo="Anticipos de clientes"
      descripcion="Lo que un cliente paga antes de la factura (por ejemplo el 60 % de una propuesta). Entra al banco contra «Anticipos de clientes» y se aplica a la factura cuando se emite, desde la factura misma."
    >
      <Cifras>
        <Cifra etiqueta="Saldo por aplicar" valor={`RD$ ${verMonto(saldoTotal)}`} />
        <Cifra etiqueta="Anticipos con saldo" valor={conSaldo} />
      </Cifras>
      <div className="ui-pila">
        {cobra && (
          <Panel titulo="Registrar anticipo">
            <Formulario accion={registrarAnticipoAccion.bind(null, id)} boton="Registrar anticipo" className="ui-form-grilla">
            <label>Cliente
              <select name="cliente" defaultValue={sp.cliente && esUuid(sp.cliente) ? sp.cliente : ""} required>
                <option value="" disabled>Elige el cliente…</option>
                {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            </label>
            <label>Fecha<input type="date" name="fecha" defaultValue={hoy} required /></label>
            <label>Monto<input name="monto" inputMode="decimal" defaultValue={monto} required /></label>
            <label>Forma de pago
              <select name="forma_pago" defaultValue="transferencia">
                {Object.entries(FORMAS_ANTICIPO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label>Entró a (o, con trueque, lo recibido va a)
              <select name="cuenta_destino" defaultValue={bancos.find((c) => c.codigo === "110103")?.id ?? ""} required>
                <optgroup label="Banco o caja">
                  {bancos.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}
                </optgroup>
                <optgroup label="Trueque: gasto o activo recibido">
                  {permuta.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}
                </optgroup>
              </select>
            </label>
            <label>Referencia<input name="referencia" placeholder="N.º de transferencia o cheque" /></label>
            <label>Propuesta
              <select name="propuesta" defaultValue={sp.propuesta && esUuid(sp.propuesta) ? sp.propuesta : ""}>
                <option value="">Sin propuesta</option>
                {propuestas.map((p) => <option key={p.id} value={p.id}>N.º {p.numero} · {p.cliente}</option>)}
              </select>
            </label>
            <label className="completo">Notas<input name="notas" /></label>
            </Formulario>
          </Panel>
        )}
        <Panel titulo="Anticipos registrados" total={anticipos.length}>
          {anticipos.length === 0 ? (
            <Vacio icono="factura" titulo="Todavía no hay anticipos" texto="Desde una propuesta se registra con el monto ya calculado."
              accion={<Link className="ui-boton" href={`/e/${id}/propuestas`}>Ver propuestas</Link>} />
          ) : (
            <div className="ui-tabla">
              <table>
                <thead><tr><th>N.º</th><th>Cliente</th><th>Fecha</th><th>Forma</th><th className="num">Monto</th><th className="num">Aplicado</th><th className="num">Saldo</th><th /></tr></thead>
                <tbody>
                  {anticipos.map((a) => (
                    <tr key={a.id} className={a.anulado ? "anulado" : undefined}>
                      <td>{a.numero}{a.anulado && <> <Chip>Anulado</Chip></>}</td>
                      <td>{a.cliente}{a.propuesta && <div className="sub" style={{ margin: 0 }}>Propuesta n.º {a.propuesta}</div>}</td>
                      <td>{verFecha(a.fecha)}</td>
                      <td>{FORMAS_ANTICIPO[a.forma_pago]}{a.referencia && <div className="sub" style={{ margin: 0 }}>{a.referencia}</div>}</td>
                      <td className="num">{verMonto(a.monto)}</td>
                      <td className="num">{verMonto(a.aplicado, true) || "—"}</td>
                      <td className="num">{a.anulado ? "—" : verMonto(a.saldo)}</td>
                      <td className="num">
                        {puede(permisos, "exportar") && <a className="ui-boton chico" href={`/e/${id}/exportar/recibo-anticipo?id=${a.id}&formato=pdf`}>Recibo PDF</a>}
                        {!a.anulado && Number(a.aplicado) === 0 && puede(permisos, "revertir") && (
                          <details style={{ marginTop: 6 }}>
                            <summary>Anular</summary>
                            <Formulario accion={anularAnticipoAccion.bind(null, id, a.id)} boton="Anular anticipo" className="fila">
                              <input name="motivo" placeholder="Motivo" required aria-label="Motivo" />
                            </Formulario>
                          </details>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </Pagina>
  );
}
