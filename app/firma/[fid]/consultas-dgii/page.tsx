import { notFound } from "next/navigation";
import { Pagina } from "@/app/ui/componentes";
import { accesoFirma, soloCliente } from "@/lib/acceso";
import { verFecha } from "@/lib/montos";
import { estadoPadron } from "@/lib/padron-db";
import { Consultas } from "./consultas";

export const metadata = { title: "Consultas DGII · Empire Tax & Legal" };

// Consultas DGII (entrega 7): verificar al momento un RNC o una cédula, un NCF o e-NCF y el código QR de una factura electrónica.
export default async function ConsultasDgii({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const { usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound(); // solo el equipo de la firma
  const padron = await estadoPadron();
  return (
    <Pagina
      migas={[{ texto: "Impuestos" }, { texto: "Consultas DGII" }]}
      titulo="Consultas DGII"
      descripcion={padron.al
        ? `El RNC se consulta en el padrón de la DGII cargado el ${verFecha(padron.al)} (${padron.filas.toLocaleString("es-DO")} contribuyentes). Los e-CF se consultan en la DGII al momento.`
        : "El padrón de la DGII todavía no está cargado: el RNC no se puede comprobar hasta que la dueña de la plataforma lo cargue. Los e-CF se consultan en la DGII al momento."}
    >
      <Consultas fid={fid} />
    </Pagina>
  );
}
