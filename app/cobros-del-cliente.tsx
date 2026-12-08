import Link from "next/link";
import { Chip, Panel } from "@/app/ui/componentes";
import { historialDePago, listaDeCobros, SITUACIONES } from "@/lib/cobranza";
import { propiaConCobros } from "@/lib/cobranza-acceso";
import { conEmpresa } from "@/lib/db";
import { nombrePeriodo } from "@/lib/igualas";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";
import { listarSuspensiones, resumenSuspension } from "@/lib/suspensiones";

// La misma información de la lista de cobros, dentro del cliente (ficha y resumen). Solo la ve quien ve las cuentas por cobrar de Empire.
export async function CobrosDelCliente({ firmaId, empresaId, usuarioId, administrador }: { firmaId: string; empresaId: string; usuarioId: string; administrador: boolean }) {
  const propia = await propiaConCobros(firmaId, usuarioId, administrador);
  if (!propia || propia === empresaId) return null;
  const hoy = hoyISO();
  const d = await conEmpresa(propia, async (tx) => {
    const [c] = await tx<{ id: string }[]>`SELECT id FROM clientes WHERE empresa_vinculada_id = ${empresaId} AND empresa_id = ${propia}`;
    if (!c) return null;
    const [fila] = await listaDeCobros(tx, hoy, c.id);
    return { fila, h: await historialDePago(tx, c.id, hoy), suspensiones: await listarSuspensiones(tx, { clienteId: c.id }) };
  });
  if (!d) return null;
  const { fila, h, suspensiones } = d;
  return (
    <Panel titulo="Cobros" acciones={<Link className="ui-boton chico" href={`/e/${propia}/cxc/lista?cliente=${fila.clienteId}`}>Ver y anotar</Link>}>
      <p style={{ marginTop: 0 }}>
        <Chip tono={fila.situacion === "al_dia" ? "ok" : fila.situacion === "promesa" ? "info" : fila.situacion === "suspendido" ? "peligro" : "aviso"}>{SITUACIONES[fila.situacion]}</Chip>{" "}
        {fila.saldo > 0n ? <>Debe <strong>RD${verMonto(fila.saldo)}</strong> ({fila.meses.map((m) => nombrePeriodo(m.periodo)).join(", ")}).</> : "No debe nada."}
        {fila.seguimiento && <> Seguimiento el {verFecha(fila.seguimiento.seguimiento!)}.</>}
      </p>
      {suspensiones.map((s) => <p key={s.id} className={s.levantada ? "sub" : "ui-nota aviso"}>{resumenSuspension(s)}.</p>)}
      {fila.ultimaNota && <p style={{ whiteSpace: "pre-wrap" }}><strong>Última nota ({verFecha(fila.ultimaNota.fecha)}):</strong> {fila.ultimaNota.nota}</p>}
      <p className="sub" style={{ marginBottom: 0 }}>
        {h.promedio === null ? "Todavía no hay facturas pagadas para saber cuánto tarda." : `Tarda ${h.promedio} día${h.promedio === 1 ? "" : "s"} en pagar, en promedio.`}{" "}
        Promesas incumplidas: {h.promesas.incumplidas}. Uso interno.
      </p>
    </Panel>
  );
}
