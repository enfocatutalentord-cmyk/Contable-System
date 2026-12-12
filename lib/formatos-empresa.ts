import { docxDeParrafos, type Parrafo } from "./cartas-trabajo.ts";
import { DOCUMENTOS_DOCX } from "./formatos-empresa-docx.ts";
import { guardarPlantilla, plantillasDeFirma } from "./plantillas-documento.ts";

// Formatos de Patricia (10-dic-2026), entrega 5: los documentos de empresa (constitución y cesión de cuotas) y las cartas, como plantillas de
// Word. Los datos del cliente se llenan solos; los de terceros (nombres y cédulas) van en blanco y se escriben al generar cada uno.

export type Grupo = "documentos" | "cartas";
export const CODIGO: Record<Grupo, string> = { documentos: "DC", cartas: "CA" };

const ENCABEZADO: Parrafo[] = [
  { texto: "{{nombre_empresa}}", negrita: true, alinear: "center", tam: 14, despues: 0 },
  { texto: "RNC {{rnc}}", alinear: "center", despues: 0 },
  { texto: "{{direccion}}", alinear: "center", despues: 360 },
  { texto: "{{fecha}}", alinear: "right", despues: 360 },
];
const SALUDO = (destinatario: string, asunto: string): Parrafo[] => [
  { texto: "Señores", alinear: "left", despues: 0 }, { texto: destinatario, negrita: true, alinear: "left", despues: 240 },
  { texto: `Asunto: ${asunto}`, alinear: "left" }, { texto: "Distinguidos señores:", alinear: "left" },
];
const FIRMA = (nombre: string, cargo: string): Parrafo[] => [
  { texto: "Sin otro particular, se despide atentamente,", antes: 240, despues: 720, alinear: "left" },
  { texto: "______________________________", alinear: "left", despues: 0 },
  { texto: nombre, negrita: true, alinear: "left", despues: 0 },
  { texto: cargo, alinear: "left", despues: 0 },
];

export const CARTAS_EMPRESA: { nombre: string; descripcion: string; parrafos: Parrafo[] }[] = [
  {
    nombre: "Carta a la TSS: cambio de representante", descripcion: "Solicita asignar un nuevo representante ante la Tesorería de la Seguridad Social.",
    parrafos: [...ENCABEZADO, ...SALUDO("Tesorería de la Seguridad Social, Dirección de Asistencia al Empleador", "Asignación de nuevo representante"),
      { texto: "Por medio de la presente, yo, {{nombre_firmante}}, cédula No. {{cedula_firmante}}, en mi calidad de Presidente / Gerente General de {{nombre_empresa}}, RNC {{rnc}}, solicito la asignación como nuevo representante de {{nombre_autorizado}}, cédula No. {{cedula_autorizado}}, correo {{correo_autorizado}}, con el fin de realizar novedades y consultas en el SUIR." },
      { texto: "Número de contacto del representante: {{telefono_autorizado}}.", despues: 0 }, { texto: "Número de contacto de quien firma la carta: {{telefono_firmante}}." },
      ...FIRMA("{{nombre_firmante}}", "Presidente / Gerente General · Sello de la empresa")],
  },
  {
    nombre: "Carta al Banco de Reservas: vinculación a las cuentas", descripcion: "Autoriza a una persona a vincularse a las cuentas empresariales y firmar ante el banco.",
    parrafos: [...ENCABEZADO, ...SALUDO("Banco de Reservas de la República Dominicana", "Vinculación a las cuentas empresariales"),
      { texto: "Por medio de la presente, yo, {{nombre_firmante}}, cédula No. {{cedula_firmante}}, en mi calidad de Gerente General de {{nombre_empresa}}, RNC {{rnc}}, autorizo al Banco de Reservas a realizar la vinculación completa a las cuentas empresariales de {{nombre_autorizado}}, cédula No. {{cedula_autorizado}}, {{calidad_autorizado}} de la sociedad, otorgándole poder para firmar, gestionar y tramitar ante esta institución financiera." },
      { texto: "Esperando que nuestra solicitud sea acogida satisfactoriamente." },
      ...FIRMA("{{nombre_firmante}}", "Gerente General")],
  },
  {
    nombre: "Carta al banco: apertura de cuenta de nómina", descripcion: "Pide abrir una cuenta de nómina para un colaborador.",
    parrafos: [...ENCABEZADO, ...SALUDO("{{banco}}", "Solicitud de apertura de cuenta de nómina"),
      { texto: "Por medio de la presente, la empresa {{nombre_empresa}}, RNC {{rnc}}, tiene a bien solicitar la apertura de una cuenta de nómina en esa institución bancaria a favor de nuestra colaboradora o colaborador:" },
      { texto: "Nombre: {{nombre_colaborador}}", alinear: "left", despues: 0 }, { texto: "Cédula No.: {{cedula_colaborador}}", alinear: "left", despues: 0 }, { texto: "Puesto: {{puesto_colaborador}}", alinear: "left" },
      { texto: "La persona antes mencionada estará laborando con nuestra empresa, por lo que requerimos la apertura de dicha cuenta para fines de depósito de salario y manejo de nómina." },
      { texto: "Agradecemos de antemano la colaboración brindada para la gestión de esta solicitud. Quedamos a su disposición para cualquier información adicional." },
      ...FIRMA("{{nombre_firmante}}", "{{cargo_firmante}}")],
  },
  {
    nombre: "Carta a ONAPI: poder de representación", descripcion: "Autoriza a una persona a representar en la gestión del nombre comercial.",
    parrafos: [...ENCABEZADO, ...SALUDO("Oficina Nacional de la Propiedad Industrial (ONAPI)", "Poder de representación"),
      { texto: "Por este medio autorizamos a {{nombre_autorizado}}, cédula de identidad No. {{cedula_autorizado}}, para que nos pueda representar en la gestión del nombre comercial {{nombre_comercial_solicitado}} solicitado por vía virtual." },
      ...FIRMA("{{nombre_firmante}}", "Cédula No. {{cedula_firmante}}")],
  },
  {
    nombre: "Carta a la Cámara de Comercio: autorización de representación", descripcion: "Un socio autoriza a una persona a tramitar ante la Cámara de Comercio y Producción.",
    parrafos: [...ENCABEZADO, ...SALUDO("Cámara de Comercio y Producción de {{camara}}", "Autorización de representación"),
      { texto: "Luego de un cordial saludo, {{nombre_firmante}}, {{nacionalidad_firmante}}, mayor de edad, {{estado_civil_firmante}}, con documento de identidad No. {{cedula_firmante}}, en calidad de socio de la sociedad denominada {{nombre_empresa}}, constituida según las leyes de la República Dominicana y registrada en la Cámara de Comercio y Producción con el Registro Mercantil No. {{registro_mercantil}}, tiene a bien solicitarles lo siguiente:" },
      { texto: "Autorizar a {{nombre_autorizado}}, {{nacionalidad_autorizado}}, mayor de edad, {{estado_civil_autorizado}}, con cédula No. {{cedula_autorizado}}, domicilio en {{domicilio_autorizado}}, a tramitar solicitudes de renovación, depósitos de documentos, modificaciones y cualquier otra solicitud que requiera asistencia o representación ante la Cámara de Comercio y Producción." },
      ...FIRMA("{{nombre_firmante}}", "Socio")],
  },
];

const bytesDe = (base64: string) => new Uint8Array(Buffer.from(base64, "base64"));
export const formatosDe = (grupo: Grupo): { nombre: string; descripcion: string; bytes: () => Uint8Array }[] => (grupo === "cartas"
  ? CARTAS_EMPRESA.map((c) => ({ nombre: c.nombre, descripcion: c.descripcion, bytes: () => docxDeParrafos(c.parrafos) }))
  : DOCUMENTOS_DOCX.map((d) => ({ nombre: d.nombre, descripcion: "Borrador de la firma para completar y revisar.", bytes: () => bytesDe(d.base64) })));

// Carga en «Documentos y plantillas» los formatos del grupo que todavía no estén (por nombre).
export async function agregarFormatosDeEmpresa(firmaId: string, usuarioId: string, grupo: Grupo): Promise<string[]> {
  const ya = new Set((await plantillasDeFirma(firmaId)).map((p) => p.nombre.toLowerCase()));
  const agregados: string[] = [];
  for (const f of formatosDe(grupo)) {
    if (ya.has(f.nombre.toLowerCase())) continue;
    await guardarPlantilla(firmaId, usuarioId, {
      nombre: f.nombre, codigo: CODIGO[grupo], carpeta: "06", descripcion: f.descripcion,
      archivo: { nombre: `${f.nombre.replace(/:/g, "")}.docx`, bytes: f.bytes() },
    });
    agregados.push(f.nombre);
  }
  return agregados;
}
