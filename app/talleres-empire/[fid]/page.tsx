import { Formulario } from "@/app/formulario";
import { esUuid } from "@/lib/acceso";
import { verFecha, verMonto } from "@/lib/montos";
import { MODALIDADES } from "@/lib/talleres";
import { empresaDeLaWeb, enEmpresaPublica, talleresDeLaWeb } from "@/lib/talleres-portal";
import { Portada, Tarjeta } from "../../ui/portada";
import { solicitarInformacion } from "./acciones";

export const metadata = { title: "Talleres · Laboratorio de Imperios", description: "Talleres de Empire Tax & Legal: fechas, precios y cupos." };
export const dynamic = "force-dynamic";

export default async function TalleresWeb({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const e = esUuid(fid) ? await empresaDeLaWeb(fid) : null;
  const talleres = e ? await enEmpresaPublica(e.id, talleresDeLaWeb) : [];
  if (!talleres.length) {
    return <Portada ancho={560}><Tarjeta titulo="Talleres"><p>Ahora mismo no hay talleres publicados. Vuelva pronto.</p></Tarjeta></Portada>;
  }
  return (
    <Portada ancho={760} larga>
      <Tarjeta titulo="Laboratorio de Imperios" descripcion="Nuestros talleres">
        {talleres.map((t) => (
          <section key={t.id} className="taller-web">
            <h2>{t.nombre}</h2>
            {t.descripcion && <p>{t.descripcion}</p>}
            <p className="sub">{[t.modalidades.map((m) => MODALIDADES[m as keyof typeof MODALIDADES]).join(" o "), t.duracion, t.horario].filter(Boolean).join(" · ")}</p>
            {t.fechas.length === 0 ? <p className="sub">Próxima fecha por anunciar.</p> : (
              <ul>
                {t.fechas.map((f) => (
                  <li key={f.id}>
                    <strong>{verFecha(f.inicio)}</strong> · {f.nombre} · RD$ {verMonto(f.precio)}
                    {[f.horario, f.lugar].filter(Boolean).map((x) => ` · ${x}`).join("")}
                    {f.libres === null ? "" : f.libres === 0 ? " · cupo lleno" : ` · quedan ${f.libres} ${f.libres === 1 ? "cupo" : "cupos"}`}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </Tarjeta>
      <Tarjeta titulo="Solicite información">
        <Formulario accion={solicitarInformacion.bind(null, fid)} boton="Enviar">
          <label>Taller
            <select name="eleccion" required defaultValue="">
              <option value="" disabled>Elija el taller</option>
              {talleres.map((t) => (
                <optgroup key={t.id} label={t.nombre}>
                  {t.fechas.filter((f) => f.libres !== 0).map((f) => <option key={f.id} value={`e:${f.id}`}>{t.nombre} · {verFecha(f.inicio)}</option>)}
                  <option value={`t:${t.id}`}>{t.nombre} · quiero información</option>
                </optgroup>
              ))}
            </select>
          </label>
          <label>Nombre y apellido<input name="nombre" required minLength={2} maxLength={120} autoComplete="name" /></label>
          <label>Teléfono<input name="telefono" inputMode="tel" maxLength={30} autoComplete="tel" /></label>
          <label>Correo<input type="email" name="email" maxLength={160} autoComplete="email" /></label>
          <label>Modalidad que prefiere<select name="modalidad" defaultValue=""><option value="">La que haya</option>{Object.entries(MODALIDADES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <input name="pagina" tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: "-9999px" }} />
          <label className="ui-casilla"><input type="checkbox" name="acepto" value="si" required /> Acepto que {e!.firma} use estos datos para contactarme sobre sus talleres (Ley 172-13).</label>
        </Formulario>
      </Tarjeta>
    </Portada>
  );
}
