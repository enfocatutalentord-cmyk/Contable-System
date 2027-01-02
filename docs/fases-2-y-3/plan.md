# Fases 2 y 3: plan de entregas

Sobre los documentos de Patricia Paulino del 30-dic-2026: «Segunda fase del sistema – Contabilidad de Empire y Administración»
(17 págs.) y «Tercera fase del sistema – Laboratorio de Imperios y aplicación» (20 págs.).
Estado: **entregas 1 (`523b8ed`) y 2 (`687eebc`) publicadas el 31-dic-2026**; entrega 3 (`b314c62`) publicada el mismo día; entrega 4 (`362cdb5`) publicada el mismo día; entrega 5 (`fa1c3cf`) publicada el mismo día; entrega 6 (`2538db5`) publicada el 1-ene-2027; entrega 7 (`397523d`) publicada el 1-ene-2027; entrega 8 (`e2c69cb`) publicada el 1-ene-2027; entrega 9 (`e44b2d7`) publicada el 1-ene-2027; entrega 10 (`2fb0adf`) publicada el 1-ene-2027; entrega 11 (`7da08f0`) publicada el 1-ene-2027; entrega 12 (`85fe749`) publicada el 1-ene-2027; entrega 13a (`1c3d903`) publicada el 1-ene-2027; entrega 13b (`15ce2b9`) publicada el 1-ene-2027; entrega 13c (`9746cad`) publicada el 1-ene-2027; entrega 13d (`d5499a3`) publicada el 1-ene-2027; entrega 13e, respaldo diario (`9ef2b07`), publicada el 1-ene-2027; entrega 14 (`efde832`) publicada el 1-ene-2027; entrega 15 (`1832288`) publicada el 1-ene-2027; entrega 16 (`c2d861d`) publicada el 1-ene-2027; entrega 17 (`3ea36a4`) publicada el 1-ene-2027; entrega 18a, web y estudiantes (`3554a13`), publicada el 1-ene-2027; 18b, clientes, lista en la rama de trabajo y sin publicar.

## Cómo se cuida lo que ya existe

- Se trabaja en una rama; nada pasa a `main` (producción) sin el «sí» de Patricia.
- Las migraciones solo agregan; no se borra información. Antes de publicar una entrega con migración, copia de la base en Neon.
- Una pantalla se quita solo en la entrega que trae su reemplazo.
- Cada entrega pasa las pruebas automáticas y se prueba en pantalla (computadora y celular) antes de ofrecerla.

## Fase 2: Contabilidad de Empire y Administración

| N.º | Entrega | Qué incluye |
|---|---|---|
| 1 | Menú y orden | Menú final de Contabilidad, sin repetir «Empire», Administración después de Contabilidad, Laboratorio al final con Talleres dentro, «Unidad de negocio» oculta. Arreglo de las fechas del plan de pagos quincenal (hoy suma 15 días en vez de ir al 15 y al 30) |
| 2 | Pantalla completa | Cuadritos que abren su pantalla con «Volver»; sin paneles al lado ni listas con flechita, en todo el sistema |
| 3 | Presupuesto | Resumen del mes, Presupuesto (líneas, clase, avance, copiar del mes anterior), Configuración (tipos de gasto, proveedores, tipos de meta) |
| 4 | Por pagar | Registrar factura o deuda con cuotas editables, pagar varios a la vez, Movimientos, Ahorro y metas |
| 5 | Bancos | Mis cuentas (Empresa o Personal), Transferir, sueldo de la dueña, ajustar saldo |
| 6 | Cargar gasto por foto | Lectura de la factura, tipo de gasto sugerido, lo que queda del presupuesto antes de guardar |
| 7 | Conciliar | Subir el estado (PDF, Excel o CSV), unir solo, mostrar lo que no cuadra, aviso en la Agenda |
| 8 | Distribución de la ganancia | Meta de producción del mes y por día, reparto con sus transferencias |
| 9 | Resumen y Reportes | Resumen de Contabilidad nuevo; una sola opción «Reportes» |
| 10 | Asientos, catálogo y Laboral | Catálogo ampliado, todo genera su asiento, Laboral de Empire con la nómina como gasto |
| 11 | Administración | Personas y accesos por módulo («Acceso» y «Solo ver»), sin Roles y permisos ni Usuarios aparte, Actividad dentro de Historial |
| 12 | Documentos | Un solo generador y una pantalla de plantillas, con envío a firma |
| 13 | Para vender el sistema | Logo y colores por firma, asistente de arranque, plantillas listas, calendario que crea tareas, recordatorios, correo a tarea, inicio ajustable, respaldos |

## Fase 3: Laboratorio de Imperios y aplicación

| N.º | Entrega | Qué incluye |
|---|---|---|
| 14 | Talleres y costos | Configuración, ediciones, hoja «Costos del curso», calendario, equipo y roles |
| 15 | Inscripciones | Interesados, reservas y abonos con su factura, estudiantes y empresas |
| 16 | Asistencia y certificados | Asistencia, tareas, encuestas, certificado con el formato oficial |
| 17 | Cierre y reportes | Fondo, reparto 60/40, honorarios con retención, resumen y reportes |
| 18 | Aplicación y web | Clientes y estudiantes en la misma aplicación; web de Empire |

## Puntos a decidir

1. **Falta el documento de la primera fase.** Los dos lo nombran (error 14, secuencias de comprobantes, unidad de negocio).
2. **Dinero personal en Contabilidad** (antes de la entrega 3). El documento pide llevar ahí también lo personal de la dueña;
   antes se dijo que no iba en el presupuesto. Recomendado: cada cuenta y gasto marcado Empresa o Personal, y lo personal
   fuera del 606, los estados financieros y el IR-2 de Empire Tax'N Legal SRL.
3. **Sueldo de la dueña** (entrega 5): confirmar con la contadora si va por nómina con TSS y retención.
4. **Claves de clientes** (entrega 13): hasta hoy se decidió no guardarlas.
5. **Respaldo diario** (entrega 13): hoy es quincenal; diario no cabe en el espacio gratis de GitHub.
6. **Documentos en PDF desde Word** (entrega 12): necesita un servicio de conversión.
7. **Pagos desde la aplicación** (entrega 18): necesita contratar una pasarela de pago.
