-- Factura sin comprobante fiscal (17-dic-2026): tipo SC con numeración interna (SC00000001), sin rango de NCF ni vencimiento.
-- No va al 607 ni al 608; en el IT-1 cuenta como venta sin comprobante. Es lo habitual mientras no se escoja un comprobante fiscal.
ALTER TABLE facturas DROP CONSTRAINT facturas_tipo_ncf_check;
ALTER TABLE facturas ADD CONSTRAINT facturas_tipo_ncf_check
  CHECK (tipo_ncf IN ('SC', 'B01', 'B02', 'B04', 'B14', 'B15', 'B16', 'E31', 'E32', 'E34', 'E44', 'E45', 'E46'));
ALTER TABLE facturas DROP CONSTRAINT facturas_emision_check;
ALTER TABLE facturas ADD CONSTRAINT facturas_emision_check CHECK (
  (estado = 'emitida' AND ncf IS NOT NULL AND (ncf_vence IS NOT NULL OR ncf_externo IS NOT NULL OR tipo_ncf = 'SC'))
  OR (estado = 'borrador' AND ncf IS NULL AND asiento_id IS NULL AND NOT anulada));
ALTER TABLE facturas_recurrentes DROP CONSTRAINT facturas_recurrentes_tipo_ncf_check;
ALTER TABLE facturas_recurrentes ADD CONSTRAINT facturas_recurrentes_tipo_ncf_check CHECK (tipo_ncf IN ('SC', 'B01', 'B02', 'B14', 'B15', 'B16'));
ALTER TABLE clientes DROP CONSTRAINT clientes_ncf_predeterminado_check;
ALTER TABLE clientes ADD CONSTRAINT clientes_ncf_predeterminado_check CHECK (ncf_predeterminado IN ('SC', 'B01', 'B02', 'B14', 'B15', 'B16'));
