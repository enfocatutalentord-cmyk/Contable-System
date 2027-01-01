import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, ListaEstado, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { conEmpresa } from "@/lib/db";
import { hoyISO, verFecha } from "@/lib/montos";
import { edicionesDe, MODALIDADES, talleresDe } from "@/lib/talleres";
import { estadoVisible } from "@/lib/talleres-calculo";
import { ESTADOS_INTERESADO, inscripcionesDe, TONO_INTERESADO, type EstadoInteresado } from "@/lib/talleres-inscripciones";
import { registrarInteresadoAccion } from "../../../talleres-acciones";
import { empireDe, SinEmpire } from "../comun";
import { CamposPersona } from "./campos-persona";

export const metadata = { title: "Interesados · Empire Tax & Legal" };

export default async function Interesados({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ estado?: string }> }) {
  const { fid } = await params;
  const { estado } = await searchParams;
  const empresaId = await empireDe(fid);
  const migas = [{ texto: "Laboratorio de Imperios" }, { texto: "Interesados" }];
  if (!empresaId) return <SinEmpire migas={migas} titulo="Interesados" />;
  const d = await conEmpresa(empresaId, async (tx) => ({ todas: await inscripcionesDe(tx), talleres: await talleresDe(tx), ediciones: await edicionesDe(tx) }));
  const base = `/firma/${fid}/talleres/interesados`;
  const filtro = estado && estado in ESTADOS_INTERESADO ? (estado as EstadoInteresado) : null;
  const lista = filtro ? d.todas.filter((i) => i.estado === filtro) : d.todas;
  const hoy = hoyISO();
  const abiertas = d.ediciones.filter((e) => ["abierto", "en_curso"].includes(estadoVisible(e.estado, e.fechas, hoy)));
  const activos = d.talleres.filter((t) => t.activo);
  const formulario = (inscribir: boolean) => (
    <Formulario accion={registrarInteresadoAccion.bind(null, fid)} boton={inscribir ? "Seguir al pago" : "Registrar"}>
      <CamposPersona />
      {inscribir ? (
        <label>Fecha del taller
          <select name="edicion" required defaultValue="">
            <option value="">Elige…</option>
            {abiertas.map((e) => <option key={e.id} value={e.id}>{e.taller} · {e.nombre}</option>)}
          </select>
        </label>
      ) : (
        <>
          <label>Taller
            <select name="taller" defaultValue="">
              <option value="">Uno que todavía no existe</option>
              {activos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
            </select>
          </label>
          <label>Si pide uno que no existe, ¿cuál?<input name="pide" maxLength={300} /></label>
          <label>Modalidad
            <select name="modalidad" defaultValue="">
              <option value="">Sin definir</option>
              {Object.entries(MODALIDADES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
        </>
      )}
      <label>Empresa que lo inscribe (si aplica)<input name="empresa_nombre" maxLength={120} /></label>
      <label>RNC de la empresa<input name="empresa_rnc" inputMode="numeric" maxLength={15} /></label>
    </Formulario>
  );
  return (
    <Pagina migas={migas} titulo="Interesados" descripcion="Quien pregunta por un taller. «Reservó» e «Inscrito» se marcan solos al registrar sus pagos."
      acciones={<Link className="ui-boton" href={`/firma/${fid}/talleres/inscripciones`}>Inscripciones y pagos</Link>}>
      <Cifras>
        {(Object.keys(ESTADOS_INTERESADO) as EstadoInteresado[]).map((k) => (
          <Cifra key={k} etiqueta={ESTADOS_INTERESADO[k]} valor={d.todas.filter((i) => i.estado === k).length} tono={TONO_INTERESADO[k]}
            activa={filtro === k} href={filtro === k ? base : `${base}?estado=${k}`} />
        ))}
      </Cifras>
      <div className="ui-pila">
        <Panel titulo="Registrar interesado" total="+">{formulario(false)}</Panel>
        <Panel titulo="Inscribir (llega directo a pagar)" total="+">
          {abiertas.length ? formulario(true) : <p className="sub">No hay ninguna fecha con inscripciones abiertas. Se abren desde la fecha del taller.</p>}
        </Panel>
        {lista.length === 0 ? (
          <div className="ui-panel"><Vacio titulo={filtro ? `Nadie en «${ESTADOS_INTERESADO[filtro]}»` : "Todavía no hay interesados"} /></div>
        ) : (
          <ListaEstado>
            {lista.map((i) => (
              <li key={i.id} className={`t-${TONO_INTERESADO[i.estado]}`}>
                <Link className="ui-linea" href={`${base}/${i.id}`}>
                  <span className="nombre">{i.nombre}</span>
                  <span className="que">{i.taller ?? i.pide ?? "Taller a la medida"}{i.edicion ? ` · ${i.edicion}` : ""}</span>
                  <Chip tono={TONO_INTERESADO[i.estado]}>{ESTADOS_INTERESADO[i.estado]}</Chip>
                  <span className="fin">{verFecha(i.creado)}</span>
                </Link>
              </li>
            ))}
          </ListaEstado>
        )}
      </div>
    </Pagina>
  );
}
