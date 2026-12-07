import { headers } from "next/headers";
import { Portada, Tarjeta } from "../../ui/portada";
import { marcarVista, porToken } from "@/lib/firma-digital";
import { FirmaForm } from "./firma-form";

export const metadata = { title: "Firmar un documento · Empire Tax & Legal", robots: { index: false, follow: false } };

const fecha = (d: Date | string | null) => (d ? new Date(d).toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "long", timeStyle: "short" }) : "");

// Firma de un documento (Prioridad 3, P3e): la abre el cliente desde el enlace que le llegó por WhatsApp, sin cuenta y desde el celular. Lee el PDF, firma y
// escribe su nombre y su identificación. Es una firma electrónica simple con constancia.
export default async function Firmar({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const s = await porToken(token);
  if (s && s.estado === "pendiente") {
    const h = await headers();
    await marcarVista(s.id, s.empresa_id, h.get("x-forwarded-for")?.split(",")[0].trim() || h.get("x-real-ip") || null).catch(() => {});
  }
  return (
    <Portada ancho={760} larga>
      {!s ? (
        <Tarjeta titulo="Enlace no disponible"><p>El enlace venció, ya se usó o no existe. Pida a la firma que se lo envíe de nuevo.</p></Tarjeta>
      ) : s.estado === "firmada" ? (
        <Tarjeta titulo="Documento firmado">
          <p><strong>{s.titulo}</strong> fue firmado por {s.firmante_nombre} el {fecha(s.firmado_en)}.</p>
          <p><a className="ui-boton primario" href={`/firmar/${token}/firmado`}>Bajar la copia firmada (PDF)</a></p>
        </Tarjeta>
      ) : s.estado === "rechazada" ? (
        <Tarjeta titulo="Firma rechazada"><p>Usted indicó que no firma <strong>{s.titulo}</strong>. La firma ya fue avisada.</p></Tarjeta>
      ) : (
        <>
          <div className="ui-portada-titulo">
            <h1>{s.titulo}</h1>
            <p>
              {s.firma} le envía este documento para firmar{s.firmante ? ` (a nombre de ${s.firmante})` : ""}. Es para {s.empresa}. El enlace vence el {fecha(s.vence)}.
            </p>
          </div>
          <section className="ui-panel">
            <header>
              <h2>El documento</h2>
              <a className="ui-boton primario chico" href={`/firmar/${token}/documento`} target="_blank" rel="noopener noreferrer">Abrir y leer el documento completo</a>
            </header>
            <div className="cuerpo">
              <iframe src={`/firmar/${token}/documento`} title={`Documento: ${s.titulo}`} style={{ width: "100%", height: "60vh", border: "1px solid var(--borde)", borderRadius: 8, background: "#fff", display: "block" }} />
            </div>
          </section>
          <FirmaForm token={token} />
          <p className="sub" style={{ margin: 0 }}>
            Esta es una firma electrónica simple: queda guardada su firma, su nombre, su identificación, la fecha y hora y la dirección de internet desde la que firma, junto con una huella
            del documento. No es una firma digital con certificado.
          </p>
        </>
      )}
    </Portada>
  );
}
