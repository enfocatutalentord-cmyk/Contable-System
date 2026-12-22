import Link from "next/link";
import { notFound } from "next/navigation";
import { BotonesLista } from "@/app/botones-lista";
import { Chip, Pagina, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoFirma, pestanasDePropia, soloCliente } from "@/lib/acceso";
import { CATEGORIAS } from "@/lib/ficha";
import { clientesDeFirma, impuestosDeFirma, resumenCliente, textoRnc, type ClienteFirma } from "@/lib/firma";
import { periodoDe } from "@/lib/igualas";
import { cobrosPorCliente, enEstado, ESTADOS_LISTA, GRUPOS_CLIENTE, grupoDe, trabajoDeCliente, type EstadoLista, type Grupo } from "@/lib/lista-clientes";
import { aCentavos, hoyISO, verFecha, verMonto } from "@/lib/montos";
import { puedeVer } from "@/lib/pestanas";
import { empresasSuspendidas } from "@/lib/suspensiones";
import { PestanasClientes } from "./comun";

export const metadata = { title: "Clientes · Empire Tax & Legal" };

const sinAcentos = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const mesAnterior = (periodo: string) => {
  const t = Number(periodo.slice(0, 4)) * 12 + Number(periodo.slice(4)) - 2;
  return `${Math.floor(t / 12)}${String((t % 12) + 1).padStart(2, "0")}`;
};

// Lista de clientes (rediseño, entrega 9): separada por tipo y nunca mezclada, con las columnas que importan en cada uno. Al tocar un
// cliente se abre su ficha, donde está todo lo demás (incluido activarlo o inactivarlo).
export default async function Clientes({ params, searchParams }: {
  params: Promise<{ fid: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const hoy = hoyISO();
  const todos = (await clientesDeFirma(fid, usuario.id, firma.administrador, true)).filter((c) => !c.propia);
  const propia = firma.empresa_propia_id;
  // Los montos (iguala y saldos) son de la facturación de Empire: los ve quien ve las cuentas por cobrar.
  const vePestanas = propia ? await pestanasDePropia(propia, usuario.id, firma.administrador) : false;
  const veMontos = !!propia && vePestanas !== false && puedeVer(vePestanas, "/cxc");

  const grupo = (GRUPOS_CLIENTE.find(([g]) => g === sp.tipo)?.[0] ?? "fijos") as Grupo;
  const estado = (ESTADOS_LISTA.find(([e]) => e === sp.estado)?.[0] ?? "activos") as EstadoLista;
  const buscar = (sp.buscar ?? "").trim().slice(0, 80);
  const sinFormalizar = sp.formalizar === "1";
  const coincide = (c: ClienteFirma) => !buscar || sinAcentos(c.nombre).includes(sinAcentos(buscar)) || (!!buscar.replace(/\D/g, "") && (c.rnc ?? "").replace(/\D/g, "").includes(buscar.replace(/\D/g, "")));
  const deEstado = todos.filter((c) => enEstado(c, estado));
  const base = deEstado.filter((c) => coincide(c) && (!sinFormalizar || !c.formalizado));
  const lista = base.filter((c) => grupoDe(c) === grupo);
  const cuantos = (g: Grupo) => base.filter((c) => grupoDe(c) === g).length;

  const [cobros, suspendidos, impuestos, resumenes, trabajos] = await Promise.all([
    veMontos ? cobrosPorCliente(propia!, hoy) : Promise.resolve(null),
    empresasSuspendidas(fid),
    grupo === "fijos" ? impuestosDeFirma(lista, mesAnterior(periodoDe(hoy)), hoy) : Promise.resolve([]),
    grupo === "fijos" ? Promise.all(lista.map((c) => resumenCliente(c.id))) : Promise.resolve([]),
    grupo === "facturacion" ? Promise.all(lista.map((c) => trabajoDeCliente(c.id))) : Promise.resolve([]),
  ]);

  const ruta = `/firma/${fid}/clientes`;
  const enlace = (cambios: Record<string, string | null>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (v && k !== "eliminado") q.set(k, v);
    for (const [k, v] of Object.entries(cambios)) { if (v) q.set(k, v); else q.delete(k); }
    const s = q.toString();
    return s ? `${ruta}?${s}` : ruta;
  };
  const nombre = (c: ClienteFirma) => (
    <td>
      <Link href={`/e/${c.id}`}><strong>{c.nombre}</strong></Link>
      <div className="sub" style={{ margin: 0 }}>{textoRnc(c)}</div>
      {(suspendidos.has(c.id) || !c.formalizado || !c.activa) && (
        <div className="ui-fila" style={{ gap: 4 }}>
          {!c.activa && <Chip>Inactivo</Chip>}
          {suspendidos.has(c.id) && <Chip tono="peligro">Suspendido</Chip>}
          {!c.formalizado && <Chip tono="aviso">Sin formalizar</Chip>}
        </div>
      )}
    </td>
  );
  const saldo = (c: ClienteFirma) => {
    const x = cobros?.get(c.id);
    return x && aCentavos(x.saldo) > 0n ? <Chip tono="aviso">Debe RD${verMonto(x.saldo)}</Chip> : null;
  };

  return (
    <Pagina
      migas={[{ texto: "Firma", href: `/firma/${fid}` }, { texto: "Clientes" }]}
      titulo="Clientes"
      descripcion="Los clientes separados por tipo. Toca uno para abrir su ficha, con todo adentro."
      acciones={<>
        {firma.administrador && <BotonesLista tipo="clientes-firma" destino={fid} importar={firma.crear_clientes ? `${ruta}/importar` : null} />}
        {firma.crear_clientes && <Link className="ui-boton primario" href={`${ruta}/nuevo`}><Icono nombre="mas" />Nuevo cliente</Link>}
      </>}
    >
      <PestanasClientes fid={fid} actual="lista" admin={firma.administrador} />
      {sp.eliminado && <p className="exito" role="status">«{sp.eliminado.slice(0, 200)}» se eliminó.</p>}

      <nav className="ui-pastillas" aria-label="Tipo de cliente" style={{ marginBottom: 12 }}>
        {GRUPOS_CLIENTE.filter(([g]) => g !== "sin_tipo" || cuantos(g) > 0 || grupo === g).map(([g, t]) => (
          <Link key={g} className="ui-pastilla" href={enlace({ tipo: g })} aria-current={grupo === g ? "true" : undefined}>{t} ({cuantos(g)})</Link>
        ))}
      </nav>

      <form className="ui-filtros" aria-label="Buscar clientes">
        <input type="hidden" name="tipo" value={grupo} />
        <input type="search" name="buscar" defaultValue={buscar} placeholder="Buscar por nombre o RNC" aria-label="Buscar por nombre o RNC" />
        <select name="estado" defaultValue={estado} aria-label="Estado">{ESTADOS_LISTA.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
        <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <input type="checkbox" name="formalizar" value="1" defaultChecked={sinFormalizar} style={{ minHeight: 0 }} /> Solo sin formalizar
        </label>
        <button className="ui-boton"><Icono nombre="buscar" />Buscar</button>
        {(buscar || sinFormalizar || estado !== "activos") && <Link href={`${ruta}?tipo=${grupo}`}>Quitar filtros</Link>}
      </form>

      {grupo === "sin_tipo" && lista.length > 0 && <p className="ui-nota aviso">A estos les falta el tipo. Ábrelos y elígelo en Datos › Relación con Empire.</p>}

      {lista.length === 0 ? (
        <div className="ui-panel"><Vacio icono="usuarios" titulo="No hay clientes aquí" texto="Prueba otra pestaña o quita los filtros." /></div>
      ) : (
        <div className="ui-tabla">
          <table>
            <thead>
              {grupo === "fijos" ? (
                <tr><th>Cliente</th>{veMontos && <><th className="num">Iguala</th><th>¿Pagó?</th></>}<th>Impuestos del mes</th><th className="num">Pendientes</th><th>Responsable</th></tr>
              ) : grupo === "facturacion" ? (
                <tr><th>Cliente</th><th>Categoría</th><th>Último servicio</th><th className="num">Solicitudes abiertas</th>{veMontos && <th>Saldo pendiente</th>}</tr>
              ) : (
                <tr><th>Cliente</th><th>Categoría</th><th>Desde</th><th>Responsable</th></tr>
              )}
            </thead>
            <tbody>
              {lista.map((c, i) => {
                if (grupo === "fijos") {
                  const x = cobros?.get(c.id);
                  const decl = impuestos[i]?.declaraciones ?? [];
                  const hechas = decl.filter((d) => d.estado === "presentada" || d.estado === "en_cero").length;
                  const r = resumenes[i];
                  const pendientes = r.documentosPorProcesar + r.facturasPorRevisar + r.tramitesPorVencer + r.solicitudesAbiertas + r.gestionesVencidas;
                  return (
                    <tr key={c.id}>
                      {nombre(c)}
                      {veMontos && <>
                        <td className="num">{x?.iguala ? `RD$${verMonto(x.iguala)}` : <span className="sub">Sin iguala</span>}</td>
                        <td>{saldo(c) ?? (x?.facturadoMes ? <Chip tono="ok">Al día</Chip> : <span className="sub">Sin facturar este mes</span>)}</td>
                      </>}
                      <td>{decl.length ? <Chip tono={hechas === decl.length ? "ok" : "aviso"}>{hechas} de {decl.length}</Chip> : <span className="sub">Sin declaraciones</span>}</td>
                      <td className="num">{pendientes || "—"}</td>
                      <td>{c.responsable ?? <span className="sub">Sin responsable</span>}</td>
                    </tr>
                  );
                }
                if (grupo === "facturacion") {
                  const t = trabajos[i];
                  return (
                    <tr key={c.id}>
                      {nombre(c)}
                      <td>{c.categoria ? CATEGORIAS[c.categoria] : <span className="sub">Sin categoría</span>}</td>
                      <td>{t.ultimoServicio ? <>{t.ultimoServicio}<div className="sub" style={{ margin: 0 }}>{verFecha(t.ultimaFecha!)}</div></> : <span className="sub">—</span>}</td>
                      <td className="num">{t.solicitudesAbiertas || "—"}</td>
                      {veMontos && <td>{saldo(c) ?? <span className="sub">No debe</span>}</td>}
                    </tr>
                  );
                }
                return (
                  <tr key={c.id}>
                    {nombre(c)}
                    <td>{c.categoria ? CATEGORIAS[c.categoria] : <span className="sub">Sin categoría</span>}</td>
                    <td>{verFecha(c.creada)}</td>
                    <td>{c.responsable ?? <span className="sub">Sin responsable</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Pagina>
  );
}
