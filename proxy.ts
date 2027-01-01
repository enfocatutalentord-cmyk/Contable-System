import { NextResponse, type NextRequest } from "next/server";

// Pasa la dirección pedida a las páginas de cada cliente, para revisar si el rol de la persona ve esa pestaña
// (lib/acceso.ts › accesoEmpresa). Los layouts no reciben la dirección; las páginas sí reciben este encabezado.
export function proxy(request: NextRequest) {
  const encabezados = new Headers(request.headers);
  const ruta = request.nextUrl.pathname;
  encabezados.set("x-ruta", ruta);
  // ¿El pedido guarda algo? Todo envío de un formulario, con o sin JavaScript; las descargas que se piden por envío no cuentan.
  if (request.method === "POST" && !/\/(pdf|hoja|archivo)$/.test(ruta)) encabezados.set("x-guarda", "1");
  else encabezados.delete("x-guarda");
  return NextResponse.next({ request: { headers: encabezados } });
}

// También las de la firma: ahí se revisan los módulos de cada persona.
export const config = { matcher: ["/e/:path*", "/firma/:path*"] };
