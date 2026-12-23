-- Rediseño de la firma, entrega 12: el plan de pagos. Lo fijo (alquiler, luz, internet, sueldos…) se escribe una vez; cada mes entra solo
-- al presupuesto y cada fecha cae en «Por pagar» como un gasto pendiente. No mueve banco ni contabilidad hasta que se paga.

CREATE TABLE plan_pagos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  nombre text NOT NULL CHECK (length(btrim(nombre)) BETWEEN 1 AND 120),
  proveedor_id uuid REFERENCES proveedores(id),
  categoria text NOT NULL CHECK (length(btrim(categoria)) BETWEEN 1 AND 80),
  cuenta_id uuid NOT NULL REFERENCES cuentas(id),
  banco_id uuid REFERENCES cuentas(id),
  monto numeric(18,2) NOT NULL CHECK (monto > 0),
  frecuencia text NOT NULL DEFAULT 'mensual' CHECK (frecuencia IN ('semanal', 'quincenal', 'mensual', 'trimestral', 'anual')),
  primera date NOT NULL,                       -- el primer pago; de ahí salen el día y los siguientes
  hasta date,                                  -- vacío: sigue hasta que se quite
  desde date NOT NULL,                         -- no se crean pagos anteriores (el mes en que se anotó)
  activo boolean NOT NULL DEFAULT true,
  creado_por uuid NOT NULL REFERENCES usuarios(id),
  creado timestamptz NOT NULL DEFAULT now(),
  CHECK (hasta IS NULL OR hasta >= primera)
);
CREATE INDEX plan_pagos_idx ON plan_pagos(empresa_id, activo);

CREATE FUNCTION revisar_plan_pago() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM cuentas c WHERE c.id = NEW.cuenta_id AND c.empresa_id = NEW.empresa_id)
     OR (NEW.banco_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM cuentas c WHERE c.id = NEW.banco_id AND c.empresa_id = NEW.empresa_id))
     OR (NEW.proveedor_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM proveedores p WHERE p.id = NEW.proveedor_id AND p.empresa_id = NEW.empresa_id)) THEN
    RAISE EXCEPTION 'La cuenta o el suplidor no es de esta empresa' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER plan_pagos_revisar BEFORE INSERT OR UPDATE ON plan_pagos FOR EACH ROW EXECUTE FUNCTION revisar_plan_pago();

ALTER TABLE plan_pagos ENABLE ROW LEVEL SECURITY;
ALTER TABLE plan_pagos FORCE ROW LEVEL SECURITY;
CREATE POLICY plan_pagos_empresa ON plan_pagos USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
GRANT SELECT, INSERT, UPDATE ON plan_pagos TO contable_app;
CREATE TRIGGER z_auditar AFTER INSERT OR UPDATE OR DELETE ON plan_pagos FOR EACH ROW EXECUTE FUNCTION auditar();

-- Cada fecha del plan es un gasto pendiente (una sola vez). Si llega la factura con NCF, el pendiente queda descartado y ligado a la compra.
ALTER TABLE gastos_pendientes
  ADD COLUMN plan_id uuid REFERENCES plan_pagos(id),
  ADD COLUMN vence date,
  ADD COLUMN compra_id uuid REFERENCES compras(id) ON DELETE SET NULL,
  ADD CONSTRAINT gastos_pendientes_plan CHECK ((plan_id IS NULL) = (vence IS NULL));
CREATE UNIQUE INDEX gastos_pendientes_plan_fecha ON gastos_pendientes(plan_id, vence) WHERE plan_id IS NOT NULL;
-- Al cambiar el plan se rehacen los pagos que todavía no se han hecho.
GRANT DELETE ON gastos_pendientes TO contable_app;
