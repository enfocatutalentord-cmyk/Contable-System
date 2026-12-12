// Manual de uso para la secretaria, pantalla por pantalla (ajustes del 11-dic-2026, entrega 7c). La pantalla y el PDF salen de esta misma
// lista. Las capturas están en public/manual y son de una firma de prueba con datos inventados: ningún cliente real.

export type Paso = { imagen: string; titulo: string; donde: string; para: string; pasos: string[] };
export type Capitulo = { titulo: string; pantallas: Paso[] };

export const MANUAL: Capitulo[] = [
  { titulo: "Para empezar", pantallas: [
    { imagen: "entrar", titulo: "Entrar al sistema", donde: "la dirección del sistema en el navegador", para: "Entrar con tu cuenta.", pasos: [
      "Escribe tu correo y tu contraseña y pulsa «Entrar».",
      "Escribe el código de 6 números de la aplicación de autenticación de tu celular.",
      "Si olvidaste la contraseña, pulsa «¿Olvidaste tu contraseña?» y sigue el correo que te llega.",
    ] },
    { imagen: "inicio", titulo: "Inicio: tus pendientes", donde: "Firma › Inicio de la firma", para: "Ver lo que toca hacer.", pasos: [
      "«Requiere tu atención» muestra una tarjeta por tema con cuántos pendientes tiene. Las de punto rojo tienen algo para hoy o vencido.",
      "Toca una tarjeta para ver su lista debajo; cada aviso te lleva a donde se resuelve. «Por aprobar», «Mis tareas para hoy» y «Clientes activos» abren su pantalla.",
      "Si ya lo hiciste fuera del sistema, usa «Marcar terminado», escribe un comentario y, si quieres, sube una foto.",
      "Arriba tienes el chat, tu agenda, los pendientes urgentes y los impuestos del mes.",
    ] },
    { imagen: "cuenta", titulo: "Mi cuenta", donde: "Tu nombre, arriba a la derecha", para: "Cambiar tu contraseña y activar avisos.", pasos: [
      "Para recibir avisos en el celular, entra desde el celular y pulsa «Activar avisos en este equipo».",
      "Guarda en un lugar seguro los códigos de recuperación de la verificación en dos pasos.",
      "Cambia tu contraseña cuando lo necesites.",
    ] },
  ] },
  { titulo: "El día a día", pantallas: [
    { imagen: "mi-agenda", titulo: "Mi agenda", donde: "Menú de la izquierda, arriba", para: "Tu mes en calendario: pendientes, pasos, entregas y citas.", pasos: [
      "Arriba sale lo atrasado. Pulsa un día para ver lo que tiene.",
      "Para anotar algo, abre «Anotar un pendiente»: puede ser para ti o para una administradora.",
      "Lo que asignaste sale abajo, en «Lo que asigné».",
    ] },
    { imagen: "agenda", titulo: "Agenda de la auxiliar", donde: "Menú de la izquierda, arriba", para: "Lo que tienes asignado cada día.", pasos: [
      "Usa «Día anterior», «Día siguiente» o el calendario para cambiar de día.",
      "En cada tarea marca «Realizado», «En espera» o «Pasar a otra fecha», y escribe un comentario si hace falta.",
      "Lo que no se hace pasa solo al siguiente día laborable.",
      "Para anotar algo nuevo, abre «Cargar un pendiente».",
      "Con «Foto o documento» anexas una constancia: sirve también en Tareas del mes y en las citas.",
      "«Anular» deja constancia. Lo que tú creaste y no se ha hecho lo puedes eliminar.",
    ] },
    { imagen: "envios", titulo: "Bandeja de envíos", donde: "Menú de la izquierda, arriba", para: "Lo que está listo para mandarle al cliente.", pasos: [
      "Revisa la lista y elige por dónde enviar: el chat del cliente, su grupo o el correo.",
      "Lo que termines en otras pantallas aparece aquí solo.",
      "Un correo enviado no se puede deshacer: revisa antes de enviar.",
    ] },
    { imagen: "chat", titulo: "Chat del equipo", donde: "Arriba, «Chat»", para: "Escribirse dentro del equipo.", pasos: [
      "Escribe el mensaje y pulsa «Enviar».",
      "Si es sobre un cliente, pon su nombre en el mensaje.",
      "Los mensajes no salen por correo ni WhatsApp, y no se borran.",
    ] },
  ] },
  { titulo: "Clientes", pantallas: [
    { imagen: "cliente-nuevo", titulo: "Nuevo cliente", donde: "Clientes › Nuevo cliente", para: "Registrar un cliente una sola vez.", pasos: [
      "Escribe la razón social y el RNC o la cédula. «Buscar en la DGII» completa los datos si el padrón está cargado.",
      "Si la empresa se está constituyendo, marca la casilla de nombre provisional.",
      "Elige el tipo de cliente y cómo llegó, y pulsa «Crear cliente».",
      "El cliente queda listo para facturarle: no hay que agregarlo otra vez.",
    ] },
    { imagen: "resumen", titulo: "Resumen del cliente", donde: "Clientes › Resumen del cliente", para: "Ver cómo va un cliente.", pasos: [
      "Elige el cliente en la lista de arriba.",
      "Las cifras muestran documentos, impuestos, trámites, pendientes y lo que debe.",
      "En «Nota con fecha» anota algo que haya que hacer o revisar: sale en la agenda ese día.",
    ] },
    { imagen: "ficha", titulo: "Ficha del cliente", donde: "Clientes › Ficha del cliente", para: "Sus datos completos.", pasos: [
      "Usa las pestañas de arriba: datos generales, sociedad, socios, contactos, operaciones, documentos que vencen y citas.",
      "Completa los contactos: de ahí salen los mensajes de WhatsApp.",
      "Guarda después de cada cambio. Las condiciones de precio las cambia una administradora.",
    ] },
    { imagen: "documentos-cliente", titulo: "Documentos del cliente", donde: "Clientes › Documentos del cliente", para: "Guardar sus papeles legales.", pasos: [
      "Elige qué es el documento, ponle nombre y selecciona el archivo.",
      "Todo queda interno. Marca la casilla solo si el cliente debe verlo.",
      "Pulsa «Guardar».",
    ] },
  ] },
  { titulo: "Trámites y solicitudes", pantallas: [
    { imagen: "tramites", titulo: "Trámites abiertos", donde: "Trámites y solicitudes › Trámites abiertos", para: "Seguir cada trámite hasta entregarlo.", pasos: [
      "Para crear uno, pulsa «Nuevo trámite» y elige el tipo y el cliente.",
      "Dentro del trámite cierra los pasos en orden; cada paso pide su documento.",
      "Los comentarios pueden sumar días a la fecha de entrega.",
      "Al terminar carga el documento definitivo y envíaselo al cliente.",
      "En «Cobro» di cómo se cobra y pon el precio pactado. Si es menor que el de la lista, sale como descuento y necesita autorización.",
      "Los abonos se anotan ahí con su comprobante, si tienes permiso para cobrar; la factura sale por lo pendiente.",
    ] },
    { imagen: "solicitudes", titulo: "Solicitudes", donde: "Trámites y solicitudes › Solicitudes", para: "Lo que piden los clientes.", pasos: [
      "Abre «Nueva solicitud» y anota qué pide, para cuándo y quién la trabaja.",
      "Pon el nombre y teléfono de la persona con quien hay que hablar.",
      "Para concluirla, carga el documento entregado o la foto de constancia.",
      "El precio y los abonos se anotan en «Cobro», igual que en los trámites.",
      "Lo que concluyas sale en el reporte del mes del cliente.",
    ] },
    { imagen: "calendario", titulo: "Calendario de trabajo", donde: "Trámites y solicitudes › Calendario de trabajo", para: "Ver pasos, esperas y entregas por fecha.", pasos: [
      "Arriba sale lo atrasado.",
      "Pulsa cualquier entrada para abrir el trámite o la solicitud.",
      "Ves lo que tienes asignado.",
    ] },
  ] },
  { titulo: "Facturación y cobros", pantallas: [
    { imagen: "facturar", titulo: "Facturar", donde: "Facturación › Facturar", para: "Hacer una factura.", pasos: [
      "Elige el cliente y el tipo de comprobante.",
      "Elige el servicio: el precio sale del catálogo y no se cambia aquí.",
      "Si lleva descuento, escríbelo con su motivo: queda esperando la autorización de Patricia.",
      "Revisa el total y pulsa «Emitir factura», o «Guardar borrador» para revisarla después.",
      "Una factura emitida no se borra: se anula o se corrige con nota de crédito.",
    ] },
    { imagen: "facturas", titulo: "Facturas emitidas", donde: "Facturación › Facturas emitidas", para: "Buscar y revisar facturas.", pasos: [
      "Filtra por mes, estado, cliente o número.",
      "Abre una factura para imprimirla, enviarla o anotar su pago.",
      "Desde «Excel» o «PDF» descargas la lista.",
    ] },
    { imagen: "cxc", titulo: "Cuentas por cobrar", donde: "Facturación o Clientes › Cuentas por cobrar", para: "Ver quién debe y registrar pagos.", pasos: [
      "Pulsa «Registrar pago» en la línea del cliente.",
      "Marca las facturas, escribe el monto, elige la cuenta y sube el comprobante.",
      "El sistema hace el recibo y rebaja la deuda.",
    ] },
    { imagen: "cobros", titulo: "Lista de cobros", donde: "Clientes › Lista de cobros", para: "Dar seguimiento a lo que falta.", pasos: [
      "Entra al cliente y anota lo que dijo, con la fecha de seguimiento.",
      "Si prometió pagar, márcalo: el sistema te avisa ese día.",
      "Estas notas son internas; el cliente no las ve.",
    ] },
    { imagen: "electronica", titulo: "Factura electrónica (en construcción)", donde: "Facturación › Factura electrónica", para: "Saber qué falta para emitir desde el sistema.", pasos: [
      "Todavía no se envían facturas a la DGII desde aquí.",
      "Si la emites en la DGII o con un proveedor, ábrela en el sistema y usa «Registrar como e-CF emitida».",
    ] },
  ] },
  { titulo: "Facturas del cliente e impuestos", pantallas: [
    { imagen: "facturas-documentos", titulo: "Facturas y documentos", donde: "Facturas y documentos", para: "Cargar y revisar lo que mandan los clientes.", pasos: [
      "Abre «Subir facturas o documentos» y elige el cliente.",
      "En «Por revisar», completa los datos, compáralos con la imagen y aprueba o rechaza.",
      "Lo aprobado pasa al 606 (compras) o al 607 (ventas).",
    ] },
    { imagen: "impuestos", titulo: "Impuestos del mes", donde: "Impuestos › Impuestos del mes", para: "Ver qué falta declarar.", pasos: [
      "Cada casilla abre el formulario de ese cliente.",
      "Usa «En cero» solo cuando el formato no tiene operaciones.",
      "Al presentar, carga el acuse o la notificación: sin eso sigue avisando.",
    ] },
  ] },
  { titulo: "Laboral y documentos", pantallas: [
    { imagen: "empleados", titulo: "Empleados por cliente", donde: "Laboral › Empleados por cliente", para: "La lista de empleados de cada cliente.", pasos: [
      "Elige el cliente y pulsa «Continuar».",
      "Agrega empleados y anota cambios de cargo o sueldo, vacaciones y salidas.",
      "Quien se va no se borra: se marca su salida.",
    ] },
    { imagen: "nomina", titulo: "Nómina y archivo de la TSS", donde: "Laboral › Nómina y archivo TSS", para: "Calcular la nómina del mes.", pasos: [
      "Elige el cliente y el mes.",
      "Revisa los sueldos y calcula.",
      "Descarga la hoja en Excel o PDF y el archivo para la TSS.",
    ] },
    { imagen: "cartas", titulo: "Cartas de trabajo", donde: "Laboral › Cartas de trabajo", para: "Hacer una carta con los datos del empleado.", pasos: [
      "Elige el cliente y la carta.",
      "Elige el empleado o escribe su cédula, y completa lo que falte.",
      "El documento sale en Word y queda en el expediente del cliente. Revísalo antes de entregarlo.",
    ] },
  ] },
];
