-- Rediseño de la firma · Entrega 15: lo calculado contra lo presentado (impuestos de los clientes).
-- Aquí se guarda lo que de verdad se declaró en la DGII, escrito a mano o leído del archivo TXT que se envió. Lo calculado no se guarda:
-- se vuelve a calcular con las facturas cargadas.

CREATE TABLE declarado_dgii (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  formato text NOT NULL CHECK (formato IN ('606', '607', '608', 'IT-1', 'IR-17')),
  periodo char(6) NOT NULL CHECK (periodo ~ '^[0-9]{4}(0[1-9]|1[0-2])$'),
  valores jsonb NOT NULL DEFAULT '{}',   -- concepto → monto («1500.00») o cantidad («12»)
  motivos jsonb NOT NULL DEFAULT '{}',   -- concepto → por qué no coincide
  cargado_por uuid NOT NULL REFERENCES usuarios(id),
  actualizado timestamptz NOT NULL DEFAULT now(),
  UNIQUE (empresa_id, formato, periodo)
);
ALTER TABLE declarado_dgii ENABLE ROW LEVEL SECURITY;
ALTER TABLE declarado_dgii FORCE ROW LEVEL SECURITY;
CREATE POLICY declarado_dgii_empresa ON declarado_dgii USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
GRANT SELECT, INSERT, UPDATE ON declarado_dgii TO contable_app;
CREATE TRIGGER z_auditar AFTER INSERT OR UPDATE OR DELETE ON declarado_dgii FOR EACH ROW EXECUTE FUNCTION auditar();
