import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Pagina, Vacio } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";
import { cuentasPorConciliar, FRECUENCIAS } from "@/lib/conciliar";
import { conEmpresa } from "@/lib/db";
import { hoyISO, verFecha } from "@/lib/montos";
import { cambiarFrecuencia } from "../../../conciliar-acciones";

export const metadata = { title: "Conciliar · Empire Tax & Legal" };

export default async function Conciliar({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const { firma } = await accesoFirma(fid, true, true);
  const empresaId = firma.empresa_propia_id;
  const migas = [{ texto: "Contabilidad" }, { texto: "Bancos" }, { texto: "Conciliar" }];
  const cuentas = empresaId ? await conEmpresa(empresaId, (tx) => cuentasPorConciliar(tx, hoyISO())) : [];
  return (
    <Pagina migas={migas} titulo="Conciliar" descripcion="Por cada cuenta se escoge cada cuánto se concilia; cuando toca, sale en tu agenda. Al subir el estado del banco, el sistema une solo lo que coincide y deja a la vista lo que no cuadra.">
      {cuentas.length === 0 ? (
        <div className="ui-panel">
          <Vacio icono="carpeta" titulo="Todavía no hay cuentas bancarias conectadas" texto="Agrégalas en Bancos › Mis cuentas › Configurar." />
        </div>
      ) : (
        <div className="tarjetas-banco">
          {cuentas.map((c) => (
            <section key={c.id} className="ui-panel">
              <div className="cuerpo">
                <p className="sub" style={{ margin: 0 }}>{c.banco}{c.numero ? ` · ****${c.numero}` : ""}</p>
                <h2 style={{ margin: "2px 0 6px", fontSize: "1.05rem" }}>{c.nombre}</h2>
                <p style={{ margin: "0 0 8px" }}>
                  {c.atrasada ? <Chip tono="peligro">Toca conciliar</Chip> : c.toca ? <Chip tono="ok">Próxima: {verFecha(c.toca)}</Chip> : <Chip>Sin frecuencia</Chip>}
                  {c.pendientes > 0 && <> <Chip tono="aviso">{c.pendientes} por explicar</Chip></>}
                </p>
                <p className="sub" style={{ margin: "0 0 10px" }}>{c.ultima ? `Conciliada hasta el ${verFecha(c.ultima)}` : "Nunca se ha conciliado"}</p>
                <Link className="ui-boton primario" href={`/firma/${fid}/empire/conciliar/${c.id}`}>Conciliar</Link>
                <Formulario accion={cambiarFrecuencia.bind(null, fid, c.id)} boton="Guardar" className="fila">
                  <label>Cada cuánto
                    <select name="frecuencia" defaultValue={c.frecuencia ?? ""}>
                      <option value="">Sin aviso</option>
                      {Object.entries(FRECUENCIAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </label>
                </Formulario>
              </div>
            </section>
          ))}
        </div>
      )}
    </Pagina>
  );
}
