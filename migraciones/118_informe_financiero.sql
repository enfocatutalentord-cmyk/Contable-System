-- Formatos de Patricia, entrega 4: los montos y datos del dictamen y los estados financieros de un cliente, por fecha de cierre.
CREATE TABLE informes_financieros (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  cierre date NOT NULL,
  datos jsonb NOT NULL CHECK (jsonb_typeof(datos) = 'object' AND length(datos::text) <= 60000),
  actualizado_por uuid REFERENCES usuarios(id),
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  UNIQUE (empresa_id, cierre)
);

ALTER TABLE informes_financieros ENABLE ROW LEVEL SECURITY;
ALTER TABLE informes_financieros FORCE ROW LEVEL SECURITY;
CREATE POLICY informes_financieros_empresa ON informes_financieros USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
GRANT SELECT, INSERT, UPDATE, DELETE ON informes_financieros TO contable_app;
CREATE TRIGGER z_auditar AFTER INSERT OR UPDATE OR DELETE ON informes_financieros FOR EACH ROW EXECUTE FUNCTION auditar();
