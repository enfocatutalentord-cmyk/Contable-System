// Quién puede importar y exportar cada lista: los mismos permisos que crear en ella.
import { accesoFirma, exigirPermiso, soloCliente } from "@/lib/acceso";
import { ErrorImportar, type TipoLista } from "@/lib/importar";

const PERMISO = {
  clientes: ["registrar", "/clientes"], proveedores: ["registrar", "/proveedores"], servicios: ["registrar", "/servicios"], empleados: ["empresa", undefined],
} as const;

export async function accesoLista(tipo: TipoLista, destino: string) {
  if (tipo === "clientes-firma") {
    const { usuario, firma } = await accesoFirma(destino, false);
    if (await soloCliente(destino, usuario.id)) throw new ErrorImportar("No tienes permiso.");
    return { tipo, usuario, firma, empresa: null };
  }
  const [permiso, pestana] = PERMISO[tipo];
  const { usuario, empresa, paraClientes } = await exigirPermiso(destino, permiso, pestana);
  if (paraClientes) throw new ErrorImportar("No tienes permiso.");
  return { tipo, usuario, empresa, firma: null };
}
