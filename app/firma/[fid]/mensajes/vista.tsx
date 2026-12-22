import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, ListaEstado, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";
import { esDeCobro } from "@/lib/mensajes";
import { enlacesDeFirma } from "@/lib/mensajes-db";
import { clientesDelMensaje, cuandoSale, programacionesDe } from "@/lib/mensajes-programados";
import { retirarEnlace } from "../../mensajes-acciones";

// Mensajes predeterminados: la lista (activo o pausado, manual o automático, cuándo sale y a cuántos clientes va) y los enlaces compartidos.
// Los de cobro se ven en Contabilidad › Mensajes de cobro; los demás, en la Firma.
export async function VistaMensajes({ fid, cobro }: { fid: string; cobro: boolean }) {
  const { firma } = await accesoFirma(fid, false);
  const [todas, enlaces] = await Promise.all([programacionesDe(fid), cobro ? Promise.resolve([]) : enlacesDeFirma(fid)]);
  const plantillas = todas.filter((p) => esDeCobro(p.clave) === cobro);
  const cuantos = new Map(await Promise.all(plantillas.filter((p) => p.cuando !== "ninguno" || p.grupo !== "ninguno")
    .map(async (p) => [p.id, (await clientesDelMensaje(p)).filter((c) => c.enGrupo).length] as const)));
  const activos = enlaces.filter((e) => e.activo).length;
  const titulo = cobro ? "Mensajes de cobro" : "Mensajes predeterminados";

  return (
    <Pagina
      migas={[{ texto: cobro ? "Contabilidad" : "Firma" }, { texto: titulo }]}
      titulo={titulo}
      descripcion={cobro
        ? "Los textos de cobro de Empire: iguala, factura, pago atrasado, pago recibido, cuenta bancaria y el correo de las facturas."
        : "Los textos que se le mandan a los clientes. Los de cobro están en Contabilidad › Mensajes de cobro."}
      aLaVista
      acciones={firma.administrador && !cobro ? <Link className="ui-boton primario" href={`/firma/${fid}/mensajes/nuevo`}>Crear mensaje</Link> : undefined}
    >
      <div className="ui-pila">
        <ListaEstado>
          {plantillas.map((p) => (
            <li key={p.id} className={p.activo ? "t-ok" : "t-neutro"}>
              <Link className="ui-linea" href={`/firma/${fid}/mensajes/${p.id}`}>
                <span className="nombre">{p.nombre}</span>
                <span className="que">{p.texto.length > 90 ? `${p.texto.slice(0, 90)}…` : p.texto}</span>
                {!p.activo && <Chip>Pausado</Chip>}
                <Chip tono={p.modo === "automatico" ? "info" : "neutro"}>{p.modo === "automatico" ? "Automático" : "Manual"}</Chip>
                <span className="fin">{cuandoSale(p)}{cuantos.has(p.id) && ` · ${cuantos.get(p.id)} cliente${cuantos.get(p.id) === 1 ? "" : "s"}`}</span>
              </Link>
            </li>
          ))}
        </ListaEstado>

        {!cobro && (
          <Panel titulo="Enlaces compartidos" acciones={<Chip tono={activos ? "info" : "neutro"}>{activos ? `${activos} activo${activos > 1 ? "s" : ""}` : "Sin enlaces activos"}</Chip>}>
            <p className="sub">
              Cada documento enviado con enlace se descarga sin entrar al sistema. Vence a los 30 días; si se mandó por error, retíralo y deja de funcionar.
            </p>
            {enlaces.length === 0 ? (
              <Vacio icono="documento" titulo="Todavía no se ha compartido ningún documento" />
            ) : (
              <div className="ui-tabla">
                <table>
                  <thead><tr><th>Cliente</th><th>Documento</th><th>Compartido</th><th>Vence</th><th className="num">Descargas</th><th>Estado</th><th /></tr></thead>
                  <tbody>
                    {enlaces.map((e) => (
                      <tr key={e.id} style={e.activo ? undefined : { opacity: 0.6 }}>
                        <td>{e.cliente}</td>
                        <td>{e.titulo}</td>
                        <td>{e.creado}{e.creado_por && <div className="sub" style={{ margin: 0 }}>{e.creado_por}</div>}</td>
                        <td>{e.vence}</td>
                        <td className="num">{e.descargas}{e.ultima && <div className="sub" style={{ margin: 0 }}>última {e.ultima}</div>}</td>
                        <td><Chip tono={e.activo ? "ok" : "neutro"}>{e.estado}</Chip></td>
                        <td>{e.activo && <Formulario accion={retirarEnlace.bind(null, fid, e.empresa_id, e.id)} boton="Retirar" className="fila boton-chico"><span /></Formulario>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        )}
      </div>
    </Pagina>
  );
}
