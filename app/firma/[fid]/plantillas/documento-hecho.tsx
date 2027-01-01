import Link from "next/link";
import { esUuid } from "@/lib/acceso";

// El aviso con el documento recién generado, para bajarlo o verlo en el expediente.
export function DocumentoHecho({ hecho, empresa, referencia, formato, firmaId }: { hecho?: string; empresa?: string; referencia?: string; formato?: string; firmaId: string }) {
  if (!esUuid(hecho ?? "") || !esUuid(empresa ?? "")) return null;
  return (
    <p className="ui-nota ok" role="status">
      Documento {(referencia ?? "").slice(0, 30)} generado y guardado en el expediente. <a href={`/e/${empresa}/documentos/${hecho}`}>Bajar el {formato === "pdf" ? "PDF" : "Word"}</a> · <Link href={`/e/${empresa}/expediente`}>Ver el expediente</Link>{" · "}
      {formato === "pdf" ? <Link href={`/firma/${firmaId}/firmas/nueva?empresa=${empresa}&documento=${hecho}`}>Enviar a firmar</Link> : "Para enviarlo a firmar, genéralo en PDF."}
    </p>
  );
}
