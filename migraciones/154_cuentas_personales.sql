-- Fase 2, entrega 5: el dinero personal de la dueña. Va en cuentas aparte, sin asientos: así nunca entra a los estados financieros, al 606
-- ni al IR-2 de la empresa. Lo que sale de la empresa hacia lo personal (el sueldo) sí lleva su salida, y el movimiento personal la señala.
CREATE TABLE cuentas_personales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  nombre text NOT NULL CHECK (length(btrim(nombre)) BETWEEN 1 AND 80),
  banco text CHECK (length(banco) <= 80),
  numero text CHECK (numero ~ '^[0-9]{1,4}$'),
  para_que text CHECK (length(para_que) <= 200),
  activa boolean NOT NULL DEFAULT true,
  creado timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cuentas_personales_idx ON cuentas_personales(empresa_id);

CREATE TABLE movimientos_personales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  cuenta_id uuid NOT NULL REFERENCES cuentas_personales(id) ON DELETE CASCADE,
  fecha date NOT NULL,
  monto numeric(18,2) NOT NULL CHECK (monto <> 0),          -- positivo entra, negativo sale
  tipo text NOT NULL CHECK (tipo IN ('inicial', 'sueldo', 'traspaso', 'ingreso', 'gasto', 'ajuste')),
  concepto text NOT NULL CHECK (length(concepto) BETWEEN 1 AND 200),
  salida_id uuid REFERENCES salidas(id),                    -- si la salida de la empresa se anula, esto deja de contar
  anulado boolean NOT NULL DEFAULT false,
  creado_por uuid NOT NULL REFERENCES usuarios(id),
  creado timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX movimientos_personales_idx ON movimientos_personales(empresa_id, cuenta_id, fecha);

CREATE FUNCTION revisar_movimiento_personal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM cuentas_personales c WHERE c.id = NEW.cuenta_id AND c.empresa_id = NEW.empresa_id) THEN
    RAISE EXCEPTION 'La cuenta no es de esta empresa' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.salida_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM salidas s WHERE s.id = NEW.salida_id AND s.empresa_id = NEW.empresa_id) THEN
    RAISE EXCEPTION 'La salida no es de esta empresa' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER movimientos_personales_revisar BEFORE INSERT OR UPDATE ON movimientos_personales FOR EACH ROW EXECUTE FUNCTION revisar_movimiento_personal();

ALTER TABLE cuentas_personales ENABLE ROW LEVEL SECURITY;
ALTER TABLE cuentas_personales FORCE ROW LEVEL SECURITY;
CREATE POLICY cuentas_personales_empresa ON cuentas_personales USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
ALTER TABLE movimientos_personales ENABLE ROW LEVEL SECURITY;
ALTER TABLE movimientos_personales FORCE ROW LEVEL SECURITY;
CREATE POLICY movimientos_personales_empresa ON movimientos_personales USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
GRANT SELECT, INSERT, UPDATE ON cuentas_personales, movimientos_personales TO contable_app;
CREATE TRIGGER z_auditar AFTER INSERT OR UPDATE OR DELETE ON cuentas_personales FOR EACH ROW EXECUTE FUNCTION auditar();
CREATE TRIGGER z_auditar AFTER INSERT OR UPDATE OR DELETE ON movimientos_personales FOR EACH ROW EXECUTE FUNCTION auditar();
