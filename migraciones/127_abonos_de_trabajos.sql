-- Correcciones del 12-dic-2026, entrega 4: el abono de un trámite o solicitud es un anticipo ligado a ese trabajo, con su comprobante.
ALTER TABLE anticipos ADD COLUMN solicitud_id uuid REFERENCES solicitudes(id) ON DELETE SET NULL;
CREATE INDEX anticipos_solicitud ON anticipos(solicitud_id) WHERE solicitud_id IS NOT NULL;

ALTER TABLE documentos DROP CONSTRAINT documentos_entidad_check;
ALTER TABLE documentos ADD CONSTRAINT documentos_entidad_check
  CHECK (entidad IN ('asiento', 'factura', 'cobro', 'compra', 'pago', 'empresa', 'notificacion', 'gestion', 'declaracion', 'expediente', 'tramite', 'formulario', 'factura_subida', 'pago_impuesto', 'auditoria', 'conteo', 'solicitud', 'anticipo'));
