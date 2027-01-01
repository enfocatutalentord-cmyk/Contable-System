-- Fase 2, entrega 4: facturas y deudas en cuotas. Lo que no tiene comprobante son varios gastos pendientes del mismo grupo; una factura con
-- NCF sigue siendo una sola compra y aquí queda su calendario.
ALTER TABLE gastos_pendientes
  ADD COLUMN grupo uuid,
  ADD COLUMN cuota int CHECK (cuota > 0),
  ADD COLUMN cuotas int CHECK (cuotas > 0);

CREATE TABLE cuotas_compra (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  compra_id uuid NOT NULL REFERENCES compras(id) ON DELETE CASCADE,
  fecha date NOT NULL,
  monto numeric(18,2) NOT NULL CHECK (monto > 0),
  creado timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cuotas_compra_idx ON cuotas_compra(empresa_id, compra_id, fecha);

CREATE FUNCTION revisar_cuota_compra() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM compras c WHERE c.id = NEW.compra_id AND c.empresa_id = NEW.empresa_id) THEN
    RAISE EXCEPTION 'La factura no es de esta empresa' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER cuotas_compra_revisar BEFORE INSERT OR UPDATE ON cuotas_compra FOR EACH ROW EXECUTE FUNCTION revisar_cuota_compra();

ALTER TABLE cuotas_compra ENABLE ROW LEVEL SECURITY;
ALTER TABLE cuotas_compra FORCE ROW LEVEL SECURITY;
CREATE POLICY cuotas_compra_empresa ON cuotas_compra USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
GRANT SELECT, INSERT, DELETE ON cuotas_compra TO contable_app;
CREATE TRIGGER z_auditar AFTER INSERT OR UPDATE OR DELETE ON cuotas_compra FOR EACH ROW EXECUTE FUNCTION auditar();
