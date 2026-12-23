# Rediseño del sistema de la firma: plan de entregas

Sobre la «Especificación para el programador» de Patricia Paulino (21-dic-2026, 39 páginas).
Estado: **entregas 1 a 7 publicadas el 22-dic-2026**; las demás sin empezar. Cada entrega se muestra y se publica solo con el «sí» de Patricia.

## Orden propuesto

| N.º | Entrega | Qué incluye |
|---|---|---|
| 1 | Arreglos de lo que hoy no cuadra | Contadores de Agenda y «Sin formalizar»; resultado por lo cobrado y por lo facturado; Bancos conectado al catálogo; historial de «Enviados»; la agenda de una persona no le sale a otra |
| 2 | Base visual | Ficha en panel a la derecha, cuadritos que filtran (máximo 6), listas de una línea con color de estado, calendario «Desde – Hasta», textos largos detrás de «?», celular |
| 3 | Agenda | Mi agenda (mes, semana, día), Asignar agenda, Calendario general, ficha de tarea, citas dentro de la agenda con horario |
| 4 | Solicitudes | Formulario por bloques, requisitos del cliente, ficha con pestañas, estados nuevos, tiempo dedicado |
| 5 | Trámites | Pasos uno debajo del otro y editables, plantillas en Configuración, nombre provisional que se vuelve cliente |
| 6 | Notificaciones, Bandeja de envío y Por aprobar | Aviso con sonido, comprobante de envío, aprobar / devolver / rechazar |
| 7 | Inicio de la firma | Vencidos y para hoy, «Lo más urgente», pendientes de otros usuarios |
| 8 | Tareas del mes, Reportes del mes y Mensajes | Tarea fija mensual, «Generar PDF» y «Generar todos», plantillas con grupo de clientes (publicada el 22-dic) |
| 9 | Clientes | Ficha única, lista por tipo, «Esporádico» pasa a «Por facturación» (publicada el 22-dic) |
| 10 | Facturación | Catálogo en tarjetas, factura con vista previa, Abonos y pagos, reportes (publicada el 23-dic) |
| 11 | Propuestas y cotizaciones | Anticipo del 60 % y factura final, también desde solicitudes y trámites (publicada el 23-dic) |
| 12 | Contabilidad | «+ Registrar», plan de pagos, Por pagar, Bancos simplificado (publicada el 23-dic) |
| 13 | Rentabilidad | Tiempo estándar por servicio y costo real de la firma (publicada el 23-dic) |
| 14 | Laboral | Desglose del sueldo del año usado por Navidad, vacaciones y prestaciones (publicada el 23-dic) |
| 15 | Impuestos calculados contra presentados | De los clientes (respuesta del 23-dic) (lista, sin publicar) |

Las pantallas que se eliminan se quitan en la entrega que trae su reemplazo, nunca antes. No se borran datos.

## Cosas que cambian lo que pide el documento

1. **WhatsApp.** No permite enviar solo a grupos ni adjuntar solo. Lo automático (lunes, cumpleaños, factura) puede salir
   por correo; por WhatsApp sigue siendo un toque de la persona.
2. **«Con valor fiscal» = factura electrónica.** La certificación con la DGII está en curso. Hasta terminarla, la factura
   con valor fiscal sale con NCF de serie B.
3. **Factura final después del anticipo.** Si el anticipo se factura con comprobante, la final debe restarlo en una línea;
   si sale por el total completo, el ITBIS y el 607 se declaran dos veces. Confirmarlo con la contadora antes de la entrega 11.
4. **Claves de clientes en trámites.** Hasta hoy el sistema nunca las guarda. Guardarlas significa que una falla o un acceso
   indebido expone las cuentas de los clientes ante la DGII. Si se hace: cifradas, ocultas, con permiso y registro de quién las vio.
5. **El mapa del menú no nombra** Facturas y documentos (carga para el 606 y 607), Impuestos de clientes, Documentos,
   Laboral, Auditoría, Inventario, Vendario ni Administración. Recomendado: se conservan como están, debajo de los módulos nuevos.

## Las preguntas del documento (sección final)

| Pregunta | Respuesta |
|---|---|
| 1. Firma digital | Firma electrónica sencilla: el cliente recibe un enlace, firma en el celular y vuelve un PDF con constancia. No usa certificado |
| 2. Unidad de negocio | Separa ingresos y gastos por línea de negocio. Recomendado: ocultarla en el gasto si solo se usa la firma |
| 3. WhatsApp a grupos | No de forma automática (ver punto 1) |
| 4. Bandeja de envío | Solo muestra lo pendiente y lo enviado hoy. Los envíos sí se guardan, así que el historial se puede mostrar. Lo enviado por fuera del sistema no se recupera |
| 5. Descuento de RD$4,948 | Sin revisar: hay que verlo en el sistema real |
| 6. Cliente posiblemente duplicado | Sin revisar: hay que verlo en el sistema real |
| 7. «Sin formalizar» mayor que activos | Cuenta a todos los que no son retirados ni prospectos (también inactivos, suspendidos y en cero); «activos» solo cuenta los activos |
| 8. Resultado del presupuesto | Ese cuadro usa lo facturado y lo gastado según la contabilidad, no lo cobrado |
| 9. Bancos en 0 | La pantalla cuenta las cuentas registradas para conciliar; el presupuesto muestra las del catálogo |
| 10. Comprobantes B01 | Lo hace la firma en Comprobantes, con el rango que autorizó la DGII |
| 11. Firma certificada | Es una decisión legal de la firma; hoy no la hay |
| 12. Contadores de Agenda | Sin reproducir todavía |

## Falta de Patricia, antes de la entrega que lo usa

- Pantallas actuales de Laboral y la base de cada cálculo (entrega 14).
- Qué se recoge en las solicitudes de levantamiento (entrega 4).
- Impuestos de clientes y notificaciones de pago (entrega 15).
- Tiempo estándar de cada servicio y sueldo asignado (entrega 13).
