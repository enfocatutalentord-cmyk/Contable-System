"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { accesosDirectos, armarMenus, enlaceActivo, seccionActual, type DatosMenu } from "@/lib/menu";
import { PESTANAS_CLIENTE, puedeVer, FUERA_DEL_MENU } from "@/lib/pestanas";

// Cómo se llaman las pestañas para el cliente en su aplicación (bloque 8a).
const NOMBRES_CLIENTE: Record<string, string> = {
  "": "Inicio", "/facturas-subidas": "Mis facturas", "/recepcion": "Mis documentos", "/solicitudes": "Mis solicitudes",
  // Rol «Cliente · Factura» (E3a): factura desde el sistema.
  "/facturas": "Facturar", "/clientes": "Mis clientes", "/servicios": "Mis productos y servicios", "/certificado": "Mi certificado",
};

export const CLAVE_MENU = "menu-abiertos";

// El menú. Quien es usuario de una empresa cliente solo ve su aplicación; el equipo ve un menú aparte por cada trabajo (lib/menu.ts).
export function Menu({ soloCliente, ...datos }: DatosMenu & { soloCliente: boolean }) {
  const ruta = usePathname();
  // Todo empieza cerrado al entrar y solo hay un menú abierto a la vez; el abierto se recuerda mientras se trabaja (en esa pestaña
  // del navegador) y se olvida al volver a entrar.
  const [abierto, setAbierto] = useState<string | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    try { setAbierto(sessionStorage.getItem(CLAVE_MENU)); } catch { /* sin almacenamiento: queda cerrado */ }
  }, []);
  const alternar = (clave: string, abrir: boolean) => {
    const nuevo = abrir ? clave : abierto === clave ? null : abierto;
    if (nuevo === abierto) return;
    setAbierto(nuevo);
    try { if (nuevo) sessionStorage.setItem(CLAVE_MENU, nuevo); else sessionStorage.removeItem(CLAVE_MENU); } catch { /* sin almacenamiento */ }
  };

  if (soloCliente) {
    const base = `/e/${datos.empresaId}`;
    const todas = PESTANAS_CLIENTE.flatMap((s) => s.enlaces.map(([r]) => r));
    return (
      <>
        {PESTANAS_CLIENTE.map((s, i) => (
          <div key={i} className="subgrupo">
            {s.enlaces.filter(([r]) => !FUERA_DEL_MENU.includes(r) && puedeVer(datos.pestanas, r)).map(([r, nombre]) => {
              const activo = r === "" ? ruta === base
                : ruta === base + r || (ruta.startsWith(base + r + "/") && !todas.some((o) => o.length > r.length && ruta.startsWith(base + o)));
              return <Link key={r} href={base + r} aria-current={activo ? "page" : undefined}>{NOMBRES_CLIENTE[r] ?? nombre}</Link>;
            })}
          </div>
        ))}
        <div className="subgrupo">
          {([["/mi-cuenta", "Mi cuenta"], ["/firmas", "Firmar documentos"], ["/citas", "Pedir una cita"]] as const).map(([r, nombre]) => (
            <Link key={r} href={base + r} aria-current={ruta === base + r ? "page" : undefined}>{nombre}</Link>
          ))}
        </div>
      </>
    );
  }

  const secciones = armarMenus(datos);
  // Las pantallas del presupuesto comparten dirección: las distingue «ver».
  const consulta = useSearchParams();
  const ver = consulta.get("ver");
  // El Laboral de Empire es la pantalla de siempre con la empresa elegida: así se marca en Contabilidad y no en Laboral.
  const deEmpire = datos.propias.find((p) => p.empire)?.id;
  const laboralEmpire = !!deEmpire && consulta.get("empresa") === deEmpire && /\/(empleados|nomina|navidad|vacaciones|laboral|cartas)$/.test(ruta);
  const activos = enlaceActivo(secciones, /\/empire\/presupuesto$/.test(ruta) ? `${ruta}?ver=${ver ?? "resumen"}` : laboralEmpire ? `${ruta}?empresa=${deEmpire}` : ruta);
  const directos = accesosDirectos(datos.firmaId);
  const aqui = enlaceActivo([{ clave: "directos", titulo: "", grupos: [{ enlaces: directos }] }], ruta);
  const enContabilidad = datos.propias.some((p) => p.id === datos.empresaId) || ruta.startsWith(`/firma/${datos.firmaId}/empire`)
    || ruta.startsWith(`/firma/${datos.firmaId}/contabilidad`);
  const actual = seccionActual(secciones, activos, enContabilidad);

  return (
    <>
      <div className="subgrupo">
        {directos.map((x) => <Link key={x.href} href={x.href} aria-current={aqui.has(x.href) ? "page" : undefined}>{x.nombre}</Link>)}
      </div>
      {secciones.map((s) => (
        <details key={s.clave} className="seccion" open={abierto === s.clave} onToggle={(ev) => alternar(s.clave, (ev.currentTarget as HTMLDetailsElement).open)}>
          <summary aria-current={actual === s.clave ? "true" : undefined}>{s.titulo}</summary>
          <div className="seccion-cuerpo">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {s.clave === "laboratorio" && <img className="logo-laboratorio" src="/marca/laboratorio.png" alt="Laboratorio de Imperios" />}
            {s.grupos.map((g, i) => {
              const enlaces = g.enlaces.map((x) => <Link key={x.href + x.nombre} href={x.href} aria-current={activos.has(x.href) ? "page" : undefined}>{x.nombre}</Link>);
              return g.plegable ? (
                <details key={g.titulo} className="subseccion" open={g.enlaces.some((x) => activos.has(x.href)) || undefined}>
                  <summary>{g.titulo}</summary>
                  <div className="subgrupo">{enlaces}</div>
                </details>
              ) : (
                <div key={i} className="subgrupo">
                  {g.titulo && <div className="grupo">{g.titulo}</div>}
                  {enlaces}
                </div>
              );
            })}
            {s.nota && <p className="nota-menu">{s.nota}</p>}
          </div>
        </details>
      ))}
    </>
  );
}
