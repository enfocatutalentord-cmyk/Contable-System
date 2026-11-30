import Link from "next/link";
import { esUuid } from "@/lib/acceso";

// El aviso con el documento recién generado, para bajarlo o verlo en el expediente.
export function DocumentoHecho({ hecho, empresa, referencia }: { hecho?: string; empresa?: string; referencia?: string }) {
  if (!esUuid(hecho ?? "") || !esUuid(empresa ?? "")) return null;
  return (
    <p className="exito" role="status" style={{ marginBottom: 16 }}>
      Documento {(referencia ?? "").slice(0, 30)} generado y guardado en el expediente. <a href={`/e/${empresa}/documentos/${hecho}`}>Bajar el Word</a> · <Link href={`/e/${empresa}/expediente`}>Ver el expediente</Link>
    </p>
  );
}
