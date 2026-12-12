-- Ajustes del 11-dic, entrega 7b: devolver dinero con una nota de crédito de una factura ya cobrada.

CREATE TABLE devoluciones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  nota_id uuid NOT NULL UNIQUE REFERENCES facturas(id) ON DELETE CASCADE,
  factura_id uuid NOT NULL REFERENCES facturas(id) ON DELETE CASCADE,
  fecha date NOT NULL,
  monto numeric(18,2) NOT NULL CHECK (monto > 0),
  cuenta_id uuid NOT NULL REFERENCES cuentas(id),
  asiento_id uuid REFERENCES asientos(id),
  anulada boolean NOT NULL DEFAULT false,
  creado_por uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  creado timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX devoluciones_factura_idx ON devoluciones(factura_id);
ALTER TABLE devoluciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE devoluciones FORCE ROW LEVEL SECURITY;
CREATE POLICY devoluciones_empresa ON devoluciones USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
GRANT SELECT, INSERT ON devoluciones TO contable_app;
GRANT UPDATE (anulada) ON devoluciones TO contable_app;
CREATE TRIGGER z_auditar AFTER INSERT OR UPDATE OR DELETE ON devoluciones FOR EACH ROW EXECUTE FUNCTION auditar();

ALTER TABLE asientos DROP CONSTRAINT asientos_origen_check;
ALTER TABLE asientos ADD CONSTRAINT asientos_origen_check
  CHECK (origen IN ('manual', 'factura', 'nota_credito', 'cobro', 'compra', 'nota_credito_compra', 'pago', 'banco', 'cierre', 'anticipo', 'salida', 'liquidacion', 'vendario', 'cargo', 'devolucion'));

-- El saldo: lo facturado menos lo cobrado y las notas, más lo que se devolvió.
CREATE OR REPLACE VIEW saldos_factura WITH (security_invoker = true) AS
SELECT f.id AS factura_id,
       f.total
       - COALESCE((SELECT sum(a.monto) FROM aplicaciones_cobro a JOIN cobros c ON c.id = a.cobro_id
                    WHERE a.factura_id = f.id AND NOT c.anulado), 0)
       - COALESCE((SELECT sum(n.total) FROM facturas n
                    WHERE n.factura_origen_id = f.id AND n.estado = 'emitida' AND NOT n.anulada), 0)
       + COALESCE((SELECT sum(d.monto) FROM devoluciones d WHERE d.factura_id = f.id AND NOT d.anulada), 0)
       AS saldo
  FROM facturas f
 WHERE f.tipo_ncf NOT IN ('B04', 'E34') AND f.estado = 'emitida';

-- Lo cobrado de verdad, para el presupuesto y los reportes: cada cobro y, en negativo, cada devolución.
CREATE VIEW ingresos_cobrados WITH (security_invoker = true) AS
SELECT a.cobro_id::text || '/' || a.factura_id AS id, a.empresa_id, a.factura_id, c.fecha, a.monto
  FROM aplicaciones_cobro a JOIN cobros c ON c.id = a.cobro_id
 WHERE NOT c.anulado AND c.anticipo_id IS NULL
UNION ALL
SELECT d.id::text, d.empresa_id, d.factura_id, d.fecha, -d.monto FROM devoluciones d WHERE NOT d.anulada;
GRANT SELECT ON ingresos_cobrados TO contable_app;
