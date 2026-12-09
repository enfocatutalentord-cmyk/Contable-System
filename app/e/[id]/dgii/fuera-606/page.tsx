import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { EnviarWhatsApp } from "@/app/whatsapp";
import { Chip, Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoEmpresa, soloCliente } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { GESTIONES, listarFuera, RESULTADOS, type FacturaFuera } from "@/lib/verificacion-606";
import { aceptarFactura, descartarFacturaMarcada, guardarReporteFuera, pedirFacturaAlSuplidor, verificarDeNuevo } from "../../verificacion-acciones";
import { BotonAccion } from "./botones";

export const metadata = { title: "Facturas fuera del 606 · Empire Tax & Legal" };

const hora = (d: Date | null) => (d ? d.toLocaleDateString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "medium" }) : "");

// Facturas fuera del 606 (entrega 7): las facturas de gasto que no pasaron la verificación. No entran al 606 ni al ITBIS del IT-1 hasta que se
// resuelven: se pide la correcta al suplidor, se vuelve a verificar, se acepta con un motivo o se descarta. El reporte sale para el cliente.
export default async function FueraDel606({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ver?: string }> }) {
  const { id } = await params;
  const { ver } = await searchParams;
  const { empresa, permisos, usuario } = await accesoEmpresa(id);
  const resueltas = ver === "resueltas";
  const equipo = !(await soloCliente(empresa.firma_id, usuario.id));
  const { filas, pendientes, resueltasN, reportes } = await conEmpresa(id, async (tx) => ({
    filas: await listarFuera(tx, resueltas),
    pendientes: (await tx<{ n: number; solicitadas: number }[]>`
      SELECT count(*)::int AS n, count(*) FILTER (WHERE gestion = 'solicitada')::int AS solicitadas FROM verificaciones_compra WHERE gestion IN ('pendiente', 'solicitada')`)[0],
    resueltasN: (await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM verificaciones_compra WHERE gestion IN ('corregida', 'aceptada', 'descartada')`)[0].n,
    reportes: await tx<{ id: string; descripcion: string; subido_en: Date }[]>`
      SELECT id, descripcion, subido_en FROM documentos WHERE entidad = 'expediente' AND descripcion LIKE 'Facturas fuera del 606%' AND NOT eliminado ORDER BY subido_en DESC LIMIT 5`,
  }));
  const gestiona = puede(permisos, "impuestos");
  const guarda = puede(permisos, "adjuntar");
  const manda = equipo && puede(permisos, "exportar");

  const fila = (f: FacturaFuera) => {
    const errores = f.motivos.filter((m) => m.nivel === "error"), avisos = f.motivos.filter((m) => m.nivel === "aviso");
    return (
      <li key={f.id} className="ui-fila-gestion">
        <div className="fila" style={{ alignItems: "baseline", justifyContent: "space-between" }}>
          <div>
            <strong>{f.proveedor}</strong> <span className="sub">{f.rnc ?? "Sin RNC"}</span>
            <div className="sub" style={{ margin: 0 }}>
              <Link href={`/e/${id}/compras/${f.compra_id}`}>{f.ncf}</Link> · {verFecha(f.fecha)} · {f.moneda === "DOP" ? "RD$" : f.moneda + " "}{verMonto(f.total)} · ITBIS {verMonto(f.itbis)}
            </div>
          </div>
          <div style={{ whiteSpace: "nowrap" }}>
            <Chip tono={f.fuera ? "peligro" : f.gestion === "aceptada" ? "aviso" : "ok"}>{f.fuera && f.gestion !== "descartada" ? "Fuera del 606" : f.gestion === "descartada" ? "Descartada, fuera del 606" : "Pasa al 606"}</Chip>{" "}
            <Chip tono="neutro">{GESTIONES[f.gestion]}</Chip>
          </div>
        </div>
        <ul className="avisos-dgii">
          {errores.map((m, i) => <li key={`e${i}`} className="error">{m.texto}</li>)}
          {avisos.map((m, i) => <li key={`a${i}`} className="aviso-texto">{m.texto}</li>)}
        </ul>
        {(f.gestion_nota || f.solicitada_en) && (
          <p className="sub" style={{ margin: 0 }}>
            {f.solicitada_en && `Pedida al suplidor el ${hora(f.solicitada_en)}. `}{f.gestion_nota}{f.gestionada_por && ` — ${f.gestionada_por}${f.gestion_en ? `, ${hora(f.gestion_en)}` : ""}`}
          </p>
        )}
        {!resueltas && gestiona && (
          <details>
            <summary>Qué hacer con esta factura</summary>
            <div className="fila" style={{ alignItems: "flex-start", marginTop: 8 }}>
              <BotonAccion accion={verificarDeNuevo.bind(null, id, f.compra_id)} texto="Verificar de nuevo" ocupado="Verificando…" />
              {f.gestion === "pendiente" && (
                <Formulario accion={pedirFacturaAlSuplidor.bind(null, id, f.compra_id)} boton="Ya la pedí al suplidor" className="fila">
                  <label>Nota (opcional)<input name="nota" maxLength={500} placeholder="A quién se le pidió" /></label>
                </Formulario>
              )}
              <Formulario accion={aceptarFactura.bind(null, id, f.compra_id)} boton="Dejarla pasar al 606" className="fila">
                <label>Por qué se acepta<input name="motivo" required minLength={5} maxLength={500} placeholder="Ej.: el padrón está desactualizado" /></label>
              </Formulario>
              <Formulario accion={descartarFacturaMarcada.bind(null, id, f.compra_id)} boton="Descartarla" className="fila">
                <label>Por qué se descarta<input name="motivo" required minLength={5} maxLength={500} placeholder="Ej.: el suplidor no la va a corregir" /></label>
              </Formulario>
            </div>
          </details>
        )}
      </li>
    );
  };

  return (
    <Pagina
      migas={[{ texto: "Impuestos" }, { texto: "Reportes DGII", href: `/e/${id}/dgii` }, { texto: "Facturas fuera del 606" }]}
      titulo="Facturas fuera del 606"
      descripcion="Las facturas de gasto que no pasaron la verificación no entran al 606 ni al ITBIS del IT-1 hasta que se resuelven. Cuando llega la corregida se verifica de nuevo y entra al 606 del mes que le corresponde."
    >
      <Cifras>
        <Cifra etiqueta="Fuera del 606" valor={pendientes.n} tono={pendientes.n ? "peligro" : "ok"} href={`/e/${id}/dgii/fuera-606`} activa={!resueltas} />
        <Cifra etiqueta="Ya pedidas al suplidor" valor={pendientes.solicitadas} />
        <Cifra etiqueta="Resueltas" valor={resueltasN} href={`/e/${id}/dgii/fuera-606?ver=resueltas`} activa={resueltas} />
      </Cifras>

      <Panel titulo={resueltas ? "Resueltas" : "Pendientes de resolver"}>
        {filas.length === 0 ? (
          <Vacio icono="info" titulo={resueltas ? "Todavía no hay facturas resueltas" : "No hay facturas fuera del 606"}
            texto={resueltas ? undefined : "Cada factura de gasto que se registra se verifica sola. Si alguna no es válida, aparece aquí."} />
        ) : <ul className="lista-gestion">{filas.map(fila)}</ul>}
      </Panel>

      {!resueltas && equipo && (
        <Panel titulo="Reporte para el cliente">
          <p className="sub">El PDF lista, por factura, el suplidor, el NCF, la fecha, el monto, el ITBIS y el motivo. Se guarda en el expediente del cliente (carpeta 05 · Reportes) y se envía por WhatsApp para que pida a cada suplidor la factura correcta.</p>
          {guarda && pendientes.n > 0 && <BotonAccion accion={guardarReporteFuera.bind(null, id)} texto="Guardar el reporte en el expediente" ocupado="Preparando el PDF…" primario />}
          {reportes.length > 0 && (
            <ul style={{ marginTop: 10 }}>
              {reportes.map((r) => (
                <li key={r.id} className="fila" style={{ alignItems: "center" }}>
                  <a href={`/e/${id}/documentos/${r.id}`} target="_blank" rel="noreferrer">{r.descripcion}</a>
                  <span className="sub">{hora(r.subido_en)}</span>
                  {manda && <EnviarWhatsApp empresaId={id} clave="fuera_606" docRef={{ tipo: "expediente", id: r.id }} etiqueta="Enviar por WhatsApp" />}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}
    </Pagina>
  );
}
