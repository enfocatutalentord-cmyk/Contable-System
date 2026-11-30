-- Rediseño por menú, entrega B (30-nov-2026): clientes y cobros. Las igualas se facturan del 25 al 30, se verifican antes de enviarse,
-- el cobro sale por WhatsApp con el estado de cuenta y el cliente paga del 1 al 5.

-- ───── Día de facturación del 25 al 30 ─────
-- Los acuerdos con otro día pasan al más cercano del rango. La tabla tiene la seguridad por empresa forzada: se recorre una por una.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT id FROM empresas LOOP
    PERFORM set_config('app.empresa_id', r.id::text, true);
    UPDATE acuerdos_cliente SET dia_facturacion = LEAST(30, GREATEST(25, dia_facturacion))
     WHERE empresa_id = r.id AND dia_facturacion NOT BETWEEN 25 AND 30;
  END LOOP;
  PERFORM set_config('app.empresa_id', '', true);
END $$;
ALTER TABLE acuerdos_cliente ALTER COLUMN dia_facturacion SET DEFAULT 25;
ALTER TABLE acuerdos_cliente DROP CONSTRAINT acuerdos_cliente_dia_facturacion_check;
ALTER TABLE acuerdos_cliente ADD CONSTRAINT acuerdos_cliente_dia_facturacion_check CHECK (dia_facturacion BETWEEN 25 AND 30);

-- ───── Verificación de la iguala antes de enviarla ─────
-- Se guarda el total que se vio: si la factura cambia, hay que verificarla otra vez.
CREATE TABLE verificaciones_iguala (
  factura_id uuid PRIMARY KEY REFERENCES facturas(id) ON DELETE CASCADE,
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  total numeric(18,2) NOT NULL,
  verificada_por uuid NOT NULL REFERENCES usuarios(id),
  verificada_en timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE verificaciones_iguala ENABLE ROW LEVEL SECURITY;
ALTER TABLE verificaciones_iguala FORCE ROW LEVEL SECURITY;
CREATE POLICY verificaciones_iguala_empresa ON verificaciones_iguala
  USING (empresa_id = empresa_actual())
  WITH CHECK (empresa_id = empresa_actual()
              AND EXISTS (SELECT 1 FROM facturas f WHERE f.id = factura_id AND f.empresa_id = empresa_actual() AND f.acuerdo_id IS NOT NULL));
GRANT SELECT, INSERT, UPDATE ON verificaciones_iguala TO contable_app;
CREATE TRIGGER z_auditar AFTER INSERT OR UPDATE OR DELETE ON verificaciones_iguala FOR EACH ROW EXECUTE FUNCTION auditar();

-- ───── El enlace del cobro lleva la factura y el estado de cuenta ─────
ALTER TABLE enlaces_documento DROP CONSTRAINT enlaces_documento_tipo_check;
ALTER TABLE enlaces_documento ADD CONSTRAINT enlaces_documento_tipo_check
  CHECK (tipo IN ('factura', 'propuesta', 'documento', 'reporte', 'proyeccion', 'diagnostico', 'iguala'));

-- ───── Cronograma de cobros: facturar del 25 al 30, enviar el 30, recibir el voucher del 1 al 5 ─────
-- Solo se cambian las tareas que siguen como vinieron; las que la firma editó se quedan.
UPDATE plantillas_tarea SET titulo = 'Facturar las igualas y recurrentes (del 25 al 30)', dia_desde = 25
 WHERE titulo = 'Emitir facturas de igualas y recurrentes; crear cuentas por cobrar' AND dia_desde = 30 AND dia_hasta = 30;
UPDATE plantillas_tarea SET titulo = 'Registrar el pago de la iguala con su voucher'
 WHERE titulo = 'Enviar estado de cuenta y cobrar la iguala' AND dia_desde = 1 AND dia_hasta = 5;
INSERT INTO plantillas_tarea (firma_id, orden, titulo, dia_desde, dia_hasta, alcance, seccion)
SELECT f.id, x.orden, x.titulo, x.desde, x.hasta, x.alcance, 'empire'
  FROM firmas f
 CROSS JOIN (VALUES (3, 'Verificar las igualas antes de enviarlas', 25, 30, 'firma'),
                    (3, 'Enviar el cobro de la iguala con el estado de cuenta (WhatsApp)', 30, 30, 'iguala')) AS x(orden, titulo, desde, hasta, alcance)
 WHERE EXISTS (SELECT 1 FROM plantillas_tarea p WHERE p.firma_id = f.id)
   AND NOT EXISTS (SELECT 1 FROM plantillas_tarea p WHERE p.firma_id = f.id AND p.titulo = x.titulo);

-- Las firmas nuevas reciben el mismo cronograma.
CREATE OR REPLACE FUNCTION crear_plantillas_tarea(fid uuid) RETURNS void LANGUAGE sql AS $$
  INSERT INTO plantillas_tarea (firma_id, orden, titulo, dia_desde, dia_hasta, dia_semana, alcance, seccion)
  SELECT fid, x.orden, x.titulo, x.desde, x.hasta, x.semana, x.alcance, x.seccion
    FROM (VALUES
      (1, 'Saludo en los grupos de contabilidad', NULL::int, NULL::int, 1, 'firma', 'firma'),
      (2, 'Revisar igualas del mes, acuerdos especiales y vencimientos', 25, 27, NULL, 'firma', 'empire'),
      (3, 'Facturar las igualas y recurrentes (del 25 al 30)', 25, 30, NULL, 'firma', 'empire'),
      (3, 'Verificar las igualas antes de enviarlas', 25, 30, NULL, 'firma', 'empire'),
      (3, 'Enviar el cobro de la iguala con el estado de cuenta (WhatsApp)', 30, 30, NULL, 'iguala', 'empire'),
      (4, 'Enviar notificación de pago de la TSS', 1, 3, NULL, 'tss', 'firma'),
      (5, 'Registrar el pago de la iguala con su voucher', 1, 5, NULL, 'iguala', 'empire'),
      (6, 'Solicitar facturas de compras para el 606 y dar seguimiento', 1, 10, NULL, 'todos', 'firma'),
      (7, 'Confirmar documentos y entregarlos a la socia para digitar', 10, 15, NULL, 'firma', 'firma'),
      (8, 'Enviar constancias de declaraciones e ITBIS con fecha límite', 15, 20, NULL, 'todos', 'firma'),
      (9, 'Recopilar información del reporte mensual', 25, 30, NULL, 'firma', 'firma'),
      (10, 'Agenda de la semana siguiente', NULL, NULL, 5, 'firma', 'firma')
    ) AS x(orden, titulo, desde, hasta, semana, alcance, seccion)
   WHERE NOT EXISTS (SELECT 1 FROM plantillas_tarea WHERE firma_id = fid);
$$;
