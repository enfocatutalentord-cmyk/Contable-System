import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { hoyISO, verMonto } from "@/lib/montos";
import { cuentasPersonales } from "@/lib/personal";
import { MESES, realDelAnio, sembrarCategorias, sumar } from "@/lib/presupuesto";
import { listarMetas } from "@/lib/presupuesto-metas";
import { metaDelMes, repartoDelMes } from "@/lib/reparto";
import { cuentasParaSalida } from "@/lib/salidas";
import { cuentaDeAhorro, cuentaParaPagar } from "@/lib/uso-banco";
import { deshacerRepartoAccion, repartirAccion } from "../../../../reparto-acciones";
import { Repartir } from "./formulario";

export const metadata = { title: "Distribución de la ganancia · Empire Tax & Legal" };

export default async function Reparto({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ anio?: string; mes?: string }> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma } = await accesoFirma(fid, true, true);
  const empresaId = firma.empresa_propia_id;
  const migas = [{ texto: "Contabilidad" }, { texto: "Presupuesto", href: `/firma/${fid}/empire/presupuesto` }, { texto: "Distribución de la ganancia" }];
  if (!empresaId) {
    return (
      <Pagina migas={migas} titulo="Distribución de la ganancia">
        <p className="ui-nota aviso">Primero elige la empresa que factura en <Link href={`/firma/${fid}/contabilidad`}>Contabilidad</Link>.</p>
      </Pagina>
    );
  }
  const hoy = hoyISO();
  // Sin mes pedido, el último que ya terminó.
  const previo = new Date(Date.UTC(Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7)) - 2, 1));
  const pedido = /^\d{4}$/.test(sp.anio ?? "") && /^\d{1,2}$/.test(sp.mes ?? "") && Number(sp.mes) >= 1 && Number(sp.mes) <= 12;
  const anio = pedido ? Number(sp.anio) : previo.getUTCFullYear();
  const mes = pedido ? Number(sp.mes) : previo.getUTCMonth() + 1;
  const d = await conEmpresa(empresaId, async (tx) => {
    await sembrarCategorias(tx, empresaId);
    const m = await metaDelMes(tx, anio, mes, hoy);
    const real = (await realDelAnio(tx, anio))[mes - 1];
    return {
      m, hecho: await repartoDelMes(tx, m.periodo), opciones: await cuentasParaSalida(tx), personal: await cuentasPersonales(tx),
      metas: (await listarMetas(tx, hoy)).filter((x) => x.activa),
      // Lo que de verdad quedó del mes después de lo pagado.
      quedo: m.producido - sumar(real.oficina) - real.deuda - real.ahorro,
    };
  });
  const { m, hecho } = d;
  const ruta = `/firma/${fid}/empire/presupuesto/reparto`;
  const otro = (delta: number) => { const f = new Date(Date.UTC(anio, mes - 1 + delta, 1)); return `${ruta}?anio=${f.getUTCFullYear()}&mes=${f.getUTCMonth() + 1}`; };
  const nombreMes = MESES[mes - 1].toLowerCase();
  const empresa = d.opciones.efectivo.map((c) => ({ valor: `e:${c.id}`, nombre: c.nombre }));
  const sugerida = (id: string | null) => (id ? `e:${id}` : "");
  return (
    <Pagina migas={migas} titulo="Distribución de la ganancia"
      descripcion="La meta es todo lo presupuestado del mes: gastos, sueldo, cuotas y ahorro. Lo cobrado por encima de la meta es la ganancia extra, y cuando el mes termina se reparte completa.">
      <nav className="ui-pastillas" aria-label="Mes" style={{ marginBottom: 14, alignItems: "center" }}>
        <Link className="ui-pastilla" href={otro(-1)} aria-label="Mes anterior">←</Link>
        <strong style={{ minWidth: 150, textAlign: "center" }}>{MESES[mes - 1]} {anio}</strong>
        <Link className="ui-pastilla" href={otro(1)} aria-label="Mes siguiente">→</Link>
      </nav>
      <div style={{ display: "grid", gap: 14 }}>
        <Cifras>
          <Cifra etiqueta="Meta del mes" valor={verMonto(hecho?.meta ?? m.meta)} nota={`${verMonto(m.porDia)} por día`} />
          <Cifra etiqueta="Producido (cobrado)" valor={verMonto(hecho?.producido ?? m.producido)} />
          <Cifra etiqueta="Ganancia extra" valor={verMonto(hecho?.ganancia ?? (m.ganancia > 0n ? m.ganancia : 0n))} tono={m.meta > 0n && m.ganancia > 0n ? "ok" : "neutro"} />
        </Cifras>
        {hecho ? (
          <Panel titulo={`Repartida la ganancia de ${nombreMes}`} total={`RD$ ${verMonto(hecho.ganancia)}`} abierto>
            {(m.meta !== hecho.meta || m.producido !== hecho.producido) && (
              <p className="ui-nota aviso">Después de repartir cambiaron las cifras del mes: ahora la meta es {verMonto(m.meta)} y lo cobrado {verMonto(m.producido)}.</p>
            )}
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Destino</th><th className="num">RD$</th><th>Cómo</th></tr></thead>
                <tbody>
                  {hecho.destinos.map((x, i) => (
                    <tr key={i}><td>{x.nombre}</td><td className="num">{verMonto(x.monto)}</td><td>{x.salida === null ? "Apartado, sin mover" : `Transferencia n.º ${x.salida}${x.anulada ? " (anulada)" : ""}`}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Formulario accion={deshacerRepartoAccion.bind(null, fid, hecho.id)} boton="Deshacer el reparto" className="fila"><span /></Formulario>
          </Panel>
        ) : m.meta === 0n ? (
          <div className="ui-panel"><Vacio icono="carpeta" titulo={`No hay presupuesto de ${nombreMes}`} texto="Sin montos presupuestados no hay meta. Escríbelos en Presupuesto." /></div>
        ) : !m.cerrado ? (
          <p className="ui-nota" role="status">La ganancia de {nombreMes} se reparte cuando termine el mes. Por ahora van {verMonto(m.producido)} de {verMonto(m.meta)}.</p>
        ) : m.ganancia <= 0n ? (
          <p className="ui-nota aviso">En {nombreMes} no se pasó de la meta: faltaron RD$ {verMonto(-m.ganancia)}.</p>
        ) : (
          <>
            {d.quedo < m.ganancia && (
              <p className="ui-nota aviso">Ojo: después de lo que de verdad se pagó en {nombreMes} quedaron RD$ {verMonto(d.quedo)}, menos que la ganancia sobre el presupuesto. Revisa el saldo del banco antes de transferir.</p>
            )}
            {d.opciones.socias.length === 0 && (
              <p className="ui-nota aviso">Para pasar dinero a una cuenta personal falta la cuenta corriente de la socia: registra a la socia en la <Link href={`/e/${empresaId}/empresa?seccion=socios`}>ficha de Empire</Link>.</p>
            )}
            <div className="ui-panel"><div className="cuerpo">
              <Repartir accion={repartirAccion.bind(null, fid, anio, mes)} ganancia={String(m.ganancia)} empresa={empresa}
                personal={d.personal.map((c) => ({ valor: `p:${c.id}`, nombre: c.nombre }))} metas={d.metas.map((x) => ({ id: x.id, nombre: x.nombre }))}
                socias={d.opciones.socias.map((s) => ({ id: s.id, nombre: s.nombre }))} hoy={hoy}
                ahorroSugerido={sugerida(cuentaDeAhorro(d.opciones.efectivo))} origenSugerido={sugerida(cuentaParaPagar(d.opciones.efectivo))} />
            </div></div>
          </>
        )}
      </div>
    </Pagina>
  );
}
