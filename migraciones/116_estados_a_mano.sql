-- Estados financieros escritos a mano: todos los montos los pone la firma, por cliente y período. No salen de las facturas ni cambian los estados calculados.
CREATE TABLE estados_manuales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  desde date NOT NULL,
  hasta date NOT NULL,
  montos jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(montos) = 'object' AND length(montos::text) <= 3000),
  notas text CHECK (length(notas) <= 3000),
  actualizado_por uuid REFERENCES usuarios(id),
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  CHECK (desde <= hasta),
  UNIQUE (empresa_id, desde, hasta)
);

ALTER TABLE estados_manuales ENABLE ROW LEVEL SECURITY;
ALTER TABLE estados_manuales FORCE ROW LEVEL SECURITY;
CREATE POLICY estados_manuales_empresa ON estados_manuales USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
GRANT SELECT, INSERT, UPDATE, DELETE ON estados_manuales TO contable_app;
CREATE TRIGGER z_auditar AFTER INSERT OR UPDATE OR DELETE ON estados_manuales FOR EACH ROW EXECUTE FUNCTION auditar();
