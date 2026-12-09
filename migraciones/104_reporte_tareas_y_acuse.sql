-- Reconstrucción 5c (8-dic-2026): reporte del mes completo, tareas «en proceso» y el acuse de la DGII que se carga después de marcar
-- la declaración (la alerta de un impuesto se quita cuando está cargado).

-- Tareas: pendiente, en proceso, en espera (agenda) y hecha.
ALTER TABLE tareas DROP CONSTRAINT tareas_estado_check;
ALTER TABLE tareas ADD CONSTRAINT tareas_estado_check CHECK (estado IN ('pendiente', 'en_proceso', 'en_espera', 'hecha'));
ALTER TABLE tarea_movimientos DROP CONSTRAINT tarea_movimientos_que_check;
ALTER TABLE tarea_movimientos ADD CONSTRAINT tarea_movimientos_que_check CHECK (que IN ('hecha', 'en_proceso', 'en_espera', 'movida', 'pendiente', 'comentario'));

-- El acuse se puede cargar después de marcar la declaración como presentada (solo se cambia ese dato).
GRANT UPDATE (constancia_id) ON envios_dgii TO contable_app;

-- Reporte del mes: solicitudes atendidas, trámites con su paso y documentos preparados. Lo ya aprobado no cambia: sus cifras guardadas
-- no traen esas secciones y no salen en su PDF.
ALTER TABLE reportes_mensuales
  ALTER COLUMN incluir SET DEFAULT ARRAY['servicios', 'solicitudes', 'tramites', 'documentos', 'facturas', 'itbis', 'retenciones', 'declaraciones', 'pendientes', 'cuenta', 'factura'];
UPDATE reportes_mensuales SET incluir = incluir || ARRAY['solicitudes', 'tramites', 'documentos']
 WHERE cardinality(incluir) > 0 AND NOT ('solicitudes' = ANY (incluir));
