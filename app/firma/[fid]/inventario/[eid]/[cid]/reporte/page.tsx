import Link from "next/link";
import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoEmpresa, accesoFirma, esUuid, soloCliente } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { verCantidad } from "@/lib/inventario";
import { lineasResumen, ordenarDiferencias, reporteConteo, reportesGuardados } from "@/lib/inventario-reporte";
import { deCentavos, verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { guardarReporteAccion } from "../../../../../inventario-acciones";

export const metadata = { title: "Diferencias de inventario · Empire Tax & Legal" };

const EN_PANTALLA = 200;
const pesos = (c: bigint) => `${c < 0n ? "-" : ""}RD$${verMonto(deCentavos(c < 0n ? -c : c))}`;

// Reporte de diferencias de un conteo cerrado (Prioridad 3, P3m): por artículo lo que decía el listado del cliente, lo contado y la diferencia en cantidad y en pesos.
export default async function Reporte({ params }: { params: Promise<{ fid: string; eid: string; cid: string }> }) {
  const { fid, eid, cid } = await params;
  if (!esUuid(eid) || !esUuid(cid)) notFound();
  const { usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const { empresa, permisos } = await accesoEmpresa(eid);
  if (empresa.firma_id !== fid) notFound();
  const rep = await conEmpresa(eid, (tx) => reporteConteo(tx, cid));
  if (!rep) notFound();
  const guardados = "error" in rep ? [] : await conEmpresa(eid, (tx) => reportesGuardados(tx, eid, rep.numero));
  const migas = [{ texto: "Inventario" }, { texto: "Conteos de inventario", href: `/firma/${fid}/inventario` }, { texto: "Conteo", href: `/firma/${fid}/inventario/${eid}/${cid}` }, { texto: "Diferencias" }];
  if ("error" in rep) return <Pagina migas={migas} titulo="Diferencias de inventario"><p className="ui-nota aviso">{rep.error}</p></Pagina>;

  const r = rep.resumen;
  const filas = ordenarDiferencias(rep.filas.filter((f) => f.tipo !== "igual"));
  const base = `/firma/${fid}/inventario/${eid}/${cid}/reporte/archivo`;
  const descarga = puede(permisos, "exportar");
  const color = (t: string) => (t === "faltante" ? "var(--peligro)" : "var(--dorado-texto, #8a6424)");

  return (
    <Pagina
      migas={migas}
      titulo="Diferencias de inventario"
      aLaVista
      descripcion={`${empresa.nombre} · ${rep.nombre}${rep.ubicacion ? ` · ${rep.ubicacion}` : ""} · conteo n.º ${rep.numero} del ${verFecha(rep.fecha)}`}
      acciones={descarga ? (
        <>
          <a className="ui-boton" href={`${base}?formato=pdf`} target="_blank" rel="noreferrer">PDF</a>
          <a className="ui-boton" href={`${base}?formato=xlsx`}>Excel</a>
          <a className="ui-boton" href={`${base}?formato=xlsx&todos=1`}>Excel con todos los artículos</a>
        </>
      ) : undefined}
    >
      <Cifras>
        <Cifra etiqueta="Con diferencia" valor={`${r.faltantes + r.sobrantes} de ${r.articulos}`} nota={`${r.faltantes} faltantes · ${r.sobrantes} sobrantes`} />
        <Cifra etiqueta="Unidades" valor={`−${verCantidad(r.unidadesFaltantes)} / +${verCantidad(r.unidadesSobrantes)}`} />
        {r.conCosto && (
          <>
            <Cifra etiqueta="Faltante valorado" valor={pesos(-r.valorFaltante)} tono="peligro" />
            <Cifra etiqueta="Sobrante valorado" valor={pesos(r.valorSobrante)} nota={`Neto ${pesos(r.valorNeto)}`} />
          </>
        )}
      </Cifras>

      <ul style={{ margin: "0 0 12px", paddingLeft: 18 }}>{lineasResumen(r).map((l) => <li key={l}>{l}</li>)}</ul>
      {r.sinContar > 0 && <p className="ui-nota aviso">{r.sinContar} artículo{r.sinContar > 1 ? "s no se contaron" : " no se contó"} (quedan como faltante total). Confirma que no quedó mercancía sin contar.</p>}

      <div className="ui-tabla">
        <table>
          <thead>
            <tr>
              <th>Código</th><th>Artículo</th><th style={{ textAlign: "right" }}>Listado</th><th style={{ textAlign: "right" }}>Contado</th><th style={{ textAlign: "right" }}>Diferencia</th>
              {r.conCosto && <><th style={{ textAlign: "right" }}>Costo</th><th style={{ textAlign: "right" }}>Valor</th></>}
            </tr>
          </thead>
          <tbody>
            {filas.slice(0, EN_PANTALLA).map((f) => (
              <tr key={f.codigo}>
                <td><strong>{f.codigo}</strong></td>
                <td>{f.nombre || <span className="sub">—</span>}{f.unidad && <span className="sub"> · {f.unidad}</span>}</td>
                <td style={{ textAlign: "right" }}>{verCantidad(f.existencia)}</td>
                <td style={{ textAlign: "right" }}>{f.lecturas === 0 ? <span className="sub">sin contar</span> : verCantidad(f.contado)}</td>
                <td style={{ textAlign: "right", fontWeight: 600, color: color(f.tipo) }}>{f.diferencia > 0n ? "+" : ""}{verCantidad(f.diferencia)}</td>
                {r.conCosto && (
                  <>
                    <td style={{ textAlign: "right" }}>{f.costo === null ? <span className="sub">—</span> : verMonto(deCentavos(f.costo / 100n))}</td>
                    <td style={{ textAlign: "right", color: color(f.tipo) }}>{f.valor === null ? <span className="sub">sin costo</span> : pesos(f.valor)}</td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {filas.length === 0 && <div className="ui-panel"><Vacio icono="check" titulo="No hay diferencias" texto="Todo lo contado coincide con el listado." /></div>}
      {filas.length > EN_PANTALLA && <p className="sub">Se muestran las {EN_PANTALLA} de mayor valor de {filas.length}. El PDF y el Excel traen todas.</p>}

      <div style={{ height: 14 }} />
      <Panel titulo="Reporte en el expediente">
        <p className="sub" style={{ marginTop: 0 }}>
          El PDF del reporte (con el logo del cliente) se guarda en la carpeta <strong>05 · Reportes</strong> del expediente de {empresa.nombre}. Cada vez que se guarda queda una copia nueva;
          si reabres el conteo y lo vuelves a cerrar, guarda el reporte otra vez.
        </p>
        <ul style={{ margin: "0 0 10px", paddingLeft: 18 }}>
          {guardados.map((g) => <li key={g.id}><a href={`/e/${eid}/documentos/${g.id}`} target="_blank" rel="noreferrer">{g.nombre}</a><span className="sub"> · guardado por {g.quien}, {g.subido_en.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "short", timeStyle: "short" })}</span></li>)}
          {guardados.length === 0 && <li className="sub">Todavía no se ha guardado.</li>}
        </ul>
        {puede(permisos, "adjuntar") && <Formulario accion={guardarReporteAccion.bind(null, fid, eid, cid)} boton={guardados.length ? "Guardar una copia nueva en el expediente" : "Guardar el reporte en el expediente"} className="fila"><></></Formulario>}
        <p style={{ margin: "8px 0 0" }}><Link href={`/e/${eid}/expediente`}>Abrir el expediente del cliente</Link></p>
      </Panel>

      {rep.sinListado.length > 0 && (
        <Panel titulo="Códigos contados que no están en el listado">
          <p className="sub" style={{ marginTop: 0 }}>Se contaron pero el listado del cliente no los trae: mercancía que su sistema no tiene, o un código mal escaneado. No se valoran.</p>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {rep.sinListado.map((s) => <li key={s.codigo}><strong>{s.codigo}</strong> · {verCantidad(s.cantidad)} ({s.lecturas} lectura{s.lecturas > 1 ? "s" : ""})</li>)}
          </ul>
        </Panel>
      )}
    </Pagina>
  );
}
