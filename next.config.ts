import type { NextConfig } from "next";

const config: NextConfig = {
  // Adjuntos de hasta 4 MB (más el resto del formulario).
  experimental: { serverActions: { bodySizeLimit: "5mb" } },
  // Generadores de Excel y PDF: se cargan desde node_modules con sus archivos de datos (métricas de fuentes del PDF).
  serverExternalPackages: ["exceljs", "pdfmake", "pdfkit"],
  outputFileTracingIncludes: {
    // El dictamen lleva el logo de la marca cuando Empire no tiene uno en su ficha.
    "/firma/[fid]/informe/archivo": ["./public/marca/logo.png"],
    "/firma/[fid]/informe": ["./public/marca/logo.png"],
    // Representaciones impresas de la certificación e-CF: logo de la marca y fuentes del PDF.
    "/e/[id]/fiscal/ecf/pruebas/archivo": ["./public/marca/logo.png", "./public/marca/logo-inverso.png", "./node_modules/pdfkit/js/data/**/*", "./node_modules/pdfmake/**/*"],
    "/firma/[fid]/manual/pdf": ["./public/manual/*", "./node_modules/pdfkit/js/data/**/*", "./node_modules/pdfmake/**/*"],
    "/e/[id]/exportar/[reporte]": ["./node_modules/pdfkit/js/data/**/*", "./node_modules/pdfmake/**/*"],
  },
};

export default config;
