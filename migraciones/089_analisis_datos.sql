-- Rediseño por menú, entrega G (1-dic-2026): los datos del análisis financiero se llenan a mano en su propia pantalla (no se toman de los
-- estados financieros, que pueden tener ajustes). Se guardan por cliente y período, junto a las observaciones.

CREATE TABLE analisis_datos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  desde date NOT NULL,
  hasta date NOT NULL,
  -- { "ingresos": "1000.00", "costo": "600.00", ... }: solo los que se llenaron.
  datos jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(datos) = 'object' AND length(datos::text) <= 2000),
  actualizado_por uuid REFERENCES usuarios(id),
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  CHECK (desde <= hasta),
  UNIQUE (empresa_id, desde, hasta)
);

ALTER TABLE analisis_datos ENABLE ROW LEVEL SECURITY;
ALTER TABLE analisis_datos FORCE ROW LEVEL SECURITY;
CREATE POLICY analisis_datos_empresa ON analisis_datos USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
GRANT SELECT, INSERT, UPDATE, DELETE ON analisis_datos TO contable_app;
CREATE TRIGGER z_auditar AFTER INSERT OR UPDATE OR DELETE ON analisis_datos FOR EACH ROW EXECUTE FUNCTION auditar();
