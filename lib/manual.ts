// Manual de uso del equipo, pantalla por pantalla (ajustes del 11-dic-2026, entrega 7c; al día con el rediseño del 23-dic-2026). La pantalla y el PDF salen de esta misma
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
      "«Para hoy» muestra los cuadros con lo vencido y lo de hoy; en verde, lo que está al día.",
      "Toca un cuadro para ver su lista, y una línea para abrir su ficha. Debajo está «Lo más urgente».",
      "En «Próximos días» ves lo que viene. Quien administra ve además «Pendientes de otros usuarios».",
      "Arriba tienes el buscador, el chat, tu agenda, los pendientes y los impuestos del mes.",
    ] },
    { imagen: "avisos", titulo: "Mis avisos", donde: "Arriba, la campanita con el número azul", para: "Saber lo que te asignaron o te respondieron.", pasos: [
      "Aquí llega lo que otra persona te asigna o te escribe, las aprobaciones y los recordatorios de citas.",
      "Toca un aviso para ir a donde se resuelve.",
    ] },
    { imagen: "cuenta", titulo: "Mi cuenta", donde: "Tu nombre, arriba a la derecha", para: "Cambiar tu contraseña y cuidar tu acceso.", pasos: [
      "Guarda en un lugar seguro los códigos de recuperación de la verificación en dos pasos.",
      "Cambia tu contraseña cuando lo necesites.",
      "Si aparece «Activar avisos en este equipo», púlsalo desde el celular para recibirlos ahí.",
    ] },
  ] },
  { titulo: "El día a día", pantallas: [
    { imagen: "mi-agenda", titulo: "Mi agenda", donde: "Menú de la izquierda, arriba", para: "Tus pendientes y citas, por día, semana o mes.", pasos: [
      "Para anotar un pendiente llena «Anotar pendiente» y pulsa «Anotar».",
      "Los cuadritos (atrasado, pendiente, en espera, realizado) se tocan para ver solo eso.",
      "Toca una línea para abrir su ficha: comentar, cambiar la fecha, marcar realizado o descartar.",
      "En «Asignar agenda» le anotas algo a otra persona o agendas una cita.",
      "«Ver reporte del día» resume lo que se hizo.",
    ] },
    { imagen: "envios", titulo: "Bandeja de envíos", donde: "Menú de la izquierda, arriba", para: "Lo que está listo para mandarle al cliente.", pasos: [
      "Los cuadritos separan cobros, notificaciones de pago, documentos, reportes, firmas y pedidos.",
      "Toca una línea y elige por dónde enviar. Lo que termines en otras pantallas aparece aquí solo.",
      "En «Enviados» ves lo que ya salió y quién lo envió.",
      "Un correo enviado no se puede recoger: revisa antes de enviar.",
    ] },
    { imagen: "aprobaciones", titulo: "Por aprobar", donde: "Firma › Por aprobar", para: "Lo que espera una autorización.", pasos: [
      "Los cuadritos separan lo que espera tu aprobación, los descuentos, lo devuelto y lo que pediste.",
      "Quien autoriza aprueba, devuelve con un comentario o rechaza con el motivo.",
      "Desde una solicitud, un trámite o un pendiente puedes pulsar «Enviar a aprobación».",
    ] },
    { imagen: "chat", titulo: "Chat del equipo", donde: "Arriba, «Chat»", para: "Escribirse dentro del equipo.", pasos: [
      "Escribe el mensaje y pulsa «Enviar».",
      "Con «Pasar a la agenda» conviertes un mensaje en un pendiente.",
      "Los mensajes no salen por correo ni WhatsApp, y no se borran.",
    ] },
    { imagen: "tareas", titulo: "Tareas del mes", donde: "Firma › Tareas del mes", para: "Las tareas fijas que se repiten cada mes.", pasos: [
      "Arriba ves cuántas van hechas. Toca un cuadro o usa los filtros para ver las tareas.",
      "Abre una tarea para ponerla en proceso, en espera o hecha. También salen en Mi agenda.",
      "«Nueva tarea fija» agrega una que se repite; «Reportes» muestra el cumplimiento.",
    ] },
    { imagen: "reportes-mes", titulo: "Reportes del mes", donde: "Firma › Reportes del mes", para: "El resumen del trabajo de cada cliente.", pasos: [
      "Pulsa «Generar PDF» en el cliente, o «Generar todos».",
      "Entra al cliente para escoger qué actividades lleva.",
      "Se envía con la factura del mes; la columna «Enviado» dice cuáles salieron.",
    ] },
    { imagen: "mensajes", titulo: "Mensajes predeterminados", donde: "Firma › Mensajes predeterminados", para: "Los textos que se le mandan a los clientes.", pasos: [
      "Abre un mensaje para ver su texto. Los cambia quien administra.",
      "Un mensaje puede ser manual o programado por correo; nada sale solo hasta que se active.",
      "Los de cobro están en Facturación › Mensajes de cobro.",
    ] },
  ] },
  { titulo: "Clientes", pantallas: [
    { imagen: "clientes", titulo: "Lista de clientes", donde: "Clientes › Lista de clientes", para: "Encontrar un cliente y ver cómo va.", pasos: [
      "Los clientes se separan en fijos, por facturación y prospectos.",
      "Busca por nombre o RNC y toca uno para abrir su ficha.",
      "La lista dice si tiene iguala, si pagó, sus impuestos, pendientes y responsable.",
    ] },
    { imagen: "cliente-nuevo", titulo: "Nuevo cliente", donde: "Clientes › Nuevo cliente", para: "Registrar un cliente una sola vez.", pasos: [
      "Elige primero el tipo de cliente y cómo llegó.",
      "Escribe la razón social y el RNC o la cédula. «Buscar en la DGII» completa los datos si el padrón está cargado.",
      "Si la empresa se está constituyendo, marca la casilla de nombre provisional.",
      "Al crearlo se abre su ficha para completar contactos, documentos y lo demás.",
    ] },
    { imagen: "resumen", titulo: "La ficha del cliente", donde: "Clientes › Lista de clientes › toca el cliente", para: "Todo lo de un cliente en un solo lugar.", pasos: [
      "Las pestañas de arriba llevan a datos, documentos, actividad, trámites, cobros, impuestos, citas y reportes.",
      "Los botones de arriba sirven para anotar una solicitud o un trámite, agendar una nota, enviar un mensaje o facturar.",
      "El resumen dice qué le falta a la ficha y muestra lo pendiente.",
    ] },
    { imagen: "ficha", titulo: "Datos del cliente", donde: "Ficha del cliente › Datos", para: "Sus datos completos.", pasos: [
      "Usa las secciones: datos generales, sociedad, socios, contactos, operaciones, empleados y documentos que vencen.",
      "Pulsa «Editar» para cambiarlos y guarda.",
      "Completa los contactos: de ahí salen los mensajes de WhatsApp.",
    ] },
    { imagen: "documentos-cliente", titulo: "Documentos del cliente", donde: "Ficha del cliente › Documentos", para: "Guardar sus papeles legales.", pasos: [
      "Elige qué es el documento, ponle nombre y selecciona el archivo.",
      "Todo queda interno. Marca la casilla solo si el cliente debe verlo.",
      "Pulsa «Guardar».",
    ] },
  ] },
  { titulo: "Trámites y solicitudes", pantallas: [
    { imagen: "tramites", titulo: "Trámites abiertos", donde: "Trámites y solicitudes › Trámites abiertos", para: "Seguir cada trámite hasta entregarlo.", pasos: [
      "Los cuadritos muestran vencidos, recibidos, en proceso, en espera y listos por entregar.",
      "Filtra por cliente, responsable o institución y toca una línea para abrirlo.",
    ] },
    { imagen: "tramite-nuevo", titulo: "Crear un trámite", donde: "Trámites y solicitudes › Trámites abiertos › «Nuevo trámite»", para: "Anotar un trámite.", pasos: [
      "Elige el cliente y la persona de contacto.",
      "Elige el trámite de la lista o escríbelo: si tiene plantilla, los pasos salen solos y se pueden cambiar.",
      "Adjunta lo que mandó el cliente y el volante, y pulsa «Guardar trámite».",
    ] },
    { imagen: "tramite", titulo: "Dentro de un trámite", donde: "Trámites y solicitudes › toca un trámite", para: "Llevar sus pasos y entregarlo.", pasos: [
      "En «Pasos» pulsa «Marcar hecho». Los pasos se cambian, agregan o quitan cuando haga falta.",
      "En «Requisitos» está lo que hay que pedirle al cliente.",
      "En «Resumen» comentas, anotas el tiempo dedicado y cargas el documento definitivo; sin él no se completa, salvo que el trámite no entregue documento.",
      "En «Cobro» di cómo se cobra y anota los abonos, si tienes permiso para cobrar.",
    ] },
    { imagen: "solicitudes", titulo: "Solicitudes", donde: "Trámites y solicitudes › Solicitudes", para: "Lo que piden los clientes.", pasos: [
      "Pulsa «Nueva solicitud»: cliente, qué pide, responsable, fecha y cómo se cobra.",
      "Los cuadritos separan atrasadas, recibidas, en proceso, esperando al cliente, cotizadas y listas por enviar.",
      "Toca una línea para abrir su ficha.",
    ] },
    { imagen: "solicitud", titulo: "Dentro de una solicitud", donde: "Trámites y solicitudes › toca una solicitud", para: "Atenderla y completarla.", pasos: [
      "Márcala en proceso, esperando al cliente o completada. Para completarla carga el documento o la constancia.",
      "Los comentarios pueden sumar días a la fecha de entrega y salen en el reporte del mes del cliente.",
      "Anota los días y las horas que tomó en «Tiempo dedicado».",
      "Si el cliente desiste o está repetida, ciérrala con su motivo.",
    ] },
    { imagen: "calendario", titulo: "Calendario de trabajo", donde: "Trámites y solicitudes › Calendario de trabajo", para: "Ver pasos, esperas y entregas por fecha.", pasos: [
      "Arriba sale lo atrasado.",
      "Pulsa cualquier entrada para abrir el trámite o la solicitud.",
    ] },
  ] },
  { titulo: "Facturación y cobros", pantallas: [
    { imagen: "facturar", titulo: "Nueva factura", donde: "Facturación › Nueva factura", para: "Hacer una factura.", pasos: [
      "Busca el cliente. Si no está en la lista, créalo ahí mismo.",
      "Deja marcado «Con valor fiscal» si lleva comprobante; sin la marca sale sin comprobante.",
      "Elige el servicio: el precio sale de la lista. Si cobras menos, queda como descuento y necesita autorización; si cobras más, escribe por qué.",
      "Revisa «Así va quedando» y pulsa «Emitir factura», «Emitir y registrar pago» o «Guardar borrador».",
      "Una factura emitida no se borra: se anula o se corrige con nota de crédito.",
    ] },
    { imagen: "facturas", titulo: "Facturas emitidas", donde: "Facturación › Facturas emitidas", para: "Buscar y revisar facturas.", pasos: [
      "Filtra por mes, estado, servicio, cliente o número.",
      "Abre un grupo (borradores, por cobrar, pagadas) y luego la factura para imprimirla, enviarla o anotar su pago.",
      "Con «Excel» o «PDF» descargas la lista.",
    ] },
    { imagen: "propuestas", titulo: "Propuestas y cotizaciones", donde: "Facturación › Propuestas", para: "Cotizar un servicio.", pasos: [
      "Pulsa «Nueva propuesta», elige el cliente y los servicios.",
      "Los cuadritos separan borradores, enviadas, aceptadas, rechazadas y vencidas.",
      "Al aceptarla se puede preparar la factura del anticipo; la factura final lo resta.",
    ] },
    { imagen: "cobros", titulo: "Abonos y pagos", donde: "Facturación › Abonos y pagos", para: "Ver y registrar lo que pagan.", pasos: [
      "Pulsa «Registrar cobro», marca las facturas, escribe el monto, elige la cuenta y sube el comprobante.",
      "Cada pago tiene su recibo; «Recibos sin enviar» dice cuáles faltan por mandar.",
    ] },
    { imagen: "cxc", titulo: "Por cobrar", donde: "Facturación › Abonos y pagos › «Por cobrar»", para: "Dar seguimiento a lo que falta.", pasos: [
      "La lista dice cuánto debe cada cliente, de qué meses y su última nota.",
      "Entra al cliente para anotar lo que dijo, con la fecha de seguimiento, o para registrar su pago.",
      "Las notas de cobro son internas; el cliente no las ve.",
    ] },
    { imagen: "reportes-facturacion", titulo: "Reportes de facturación", donde: "Facturación › Reportes de facturación", para: "Ventas, cobros e igualas.", pasos: [
      "Elige el reporte que necesitas.",
      "Ajusta las fechas y descárgalo en Excel o PDF.",
    ] },
    { imagen: "catalogo", titulo: "Catálogo de servicios", donde: "Facturación › Configuración de facturación › Catálogo", para: "Los servicios y sus precios.", pasos: [
      "Busca por categoría o por nombre.",
      "Toca un servicio para ver sus precios y su historial. Los cambia quien administra.",
    ] },
    { imagen: "electronica", titulo: "Factura electrónica (en construcción)", donde: "Facturación › Factura electrónica", para: "Saber qué falta para emitir desde el sistema.", pasos: [
      "Todavía no se envían facturas a la DGII desde aquí.",
      "Si la emites en la DGII o con un proveedor, ábrela en el sistema y usa «Registrar como e-CF emitida».",
    ] },
  ] },
  { titulo: "Facturas del cliente e impuestos", pantallas: [
    { imagen: "facturas-documentos", titulo: "Facturas y documentos", donde: "Facturas y documentos", para: "Cargar y revisar lo que mandan los clientes.", pasos: [
      "Abre «Subir facturas o documentos de un cliente» y elige el cliente.",
      "En «Por revisar», completa los datos, compáralos con la imagen y aprueba o rechaza.",
      "Lo aprobado pasa al 606 (compras) o al 607 (ventas).",
    ] },
    { imagen: "impuestos", titulo: "Impuestos del mes", donde: "Impuestos › Impuestos del mes", para: "Ver qué falta declarar.", pasos: [
      "Cada casilla abre el formulario de ese cliente.",
      "Usa «En cero» solo cuando el formato no tiene operaciones.",
      "Al presentar, carga el acuse o la notificación: sin eso sigue avisando.",
    ] },
    { imagen: "comparar", titulo: "Calculado contra presentado", donde: "Impuestos › Calculado contra presentado", para: "Ver si lo presentado cuadra con lo cargado.", pasos: [
      "Elige el cliente y el mes, y pulsa «Ver».",
      "Escribe las cifras presentadas o, en el 606, 607 y 608, sube el TXT que enviaste.",
      "En rojo salen las diferencias: anota el motivo, adjunta el acuse y pulsa «Guardar lo presentado».",
      "En el 607, el resumen de facturas de consumo se escribe a mano.",
    ] },
  ] },
  { titulo: "Laboral", pantallas: [
    { imagen: "empleados", titulo: "Empleados por cliente", donde: "Laboral › Empleados por cliente", para: "La lista de empleados de cada cliente.", pasos: [
      "Elige el cliente y pulsa «Continuar».",
      "Agrega empleados y anota cambios de cargo o sueldo, vacaciones y salidas, con su motivo.",
      "Quien se va no se borra: se marca su salida.",
    ] },
    { imagen: "prestaciones", titulo: "Prestaciones laborales", donde: "Laboral › Prestaciones laborales", para: "Calcular lo que le toca a quien sale.", pasos: [
      "Elige el cliente y el empleado, o escribe los datos a mano.",
      "El desglose del sueldo se llena con su historial y se puede cambiar.",
      "Escoge con qué sueldo se paga y cómo terminó el contrato, calcula y revisa antes de entregar.",
    ] },
    { imagen: "nomina", titulo: "Nómina y archivo de la TSS", donde: "Laboral › Nómina y archivo TSS", para: "Calcular la nómina del mes.", pasos: [
      "Elige el cliente y el mes.",
      "Revisa los sueldos y pulsa «Calcular».",
      "Descarga la hoja en Excel o PDF y el archivo para la TSS, o guarda la hoja en el expediente.",
    ] },
    { imagen: "cartas", titulo: "Cartas de trabajo", donde: "Laboral › Cartas de trabajo", para: "Hacer una carta con los datos del empleado.", pasos: [
      "Elige el cliente y la carta, y pulsa «Continuar».",
      "Elige el empleado o escribe su cédula, y completa lo que falte.",
      "El documento sale en Word y queda en el expediente del cliente. Revísalo antes de entregarlo.",
    ] },
  ] },
  { titulo: "Para quien administra", pantallas: [
    { imagen: "presupuesto", titulo: "Presupuesto", donde: "Contabilidad › Presupuesto", para: "El dinero de la firma, mes a mes.", pasos: [
      "«Resumen del mes» muestra lo cobrado, los gastos, lo disponible, lo que hay que pagar y lo que deben.",
      "Con «+ Registrar» anotas un gasto, una compra, un pago por hacer, un ahorro o un ingreso.",
      "Las partidas y los montos se crean en «Configuración».",
    ] },
    { imagen: "bancos", titulo: "Bancos", donde: "Contabilidad › Bancos", para: "Ver cuánto hay en cada cuenta.", pasos: [
      "Cada tarjeta es una cuenta del catálogo con su saldo.",
      "«Traspaso entre cuentas» mueve dinero entre ellas en los libros; «Ajustar saldo» lo iguala al real.",
      "«Configurar» sirve para conectar cuentas e importar estados de cuenta.",
    ] },
    { imagen: "rentabilidad", titulo: "Rentabilidad", donde: "Firma › Rentabilidad por cliente", para: "Saber cuánto deja cada cliente.", pasos: [
      "Compara lo facturado a cada cliente con lo que cuesta atenderlo.",
      "El costo sale del tiempo anotado en sus trabajos y de los gastos del presupuesto.",
      "Los tiempos estándar y el costo se ven en «Tiempos y costos».",
    ] },
  ] },
];
