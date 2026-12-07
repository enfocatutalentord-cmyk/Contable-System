-- Reconstrucción, entrega 2b (cobros): lo que dijo el cliente cada vez que se le cobró y la fecha de seguimiento.
-- Las notas son de la empresa que factura (Empire), no del cliente: son internas y no salen en su reporte ni en su aplicación.
-- No se editan ni se borran: al anotar algo nuevo, el seguimiento anterior de ese cliente queda hecho.

CREATE TABLE notas_cobro (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  cliente_id uuid NOT NULL REFERENCES clientes(id),
  fecha date NOT NULL,                              -- día en que se anotó (hora de República Dominicana)
  nota text NOT NULL CHECK (length(btrim(nota)) BETWEEN 1 AND 2000),
  seguimiento date CHECK (seguimiento IS NULL OR seguimiento >= fecha),
  promesa boolean NOT NULL DEFAULT false,           -- el cliente dijo que paga en la fecha de seguimiento
  hecha_en timestamptz,
  hecha_por uuid REFERENCES usuarios(id),
  creado_por uuid NOT NULL REFERENCES usuarios(id),
  creado timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (NOT promesa OR seguimiento IS NOT NULL)
);
CREATE INDEX notas_cobro_cliente ON notas_cobro (empresa_id, cliente_id, creado);
CREATE INDEX notas_cobro_seguimiento ON notas_cobro (empresa_id, seguimiento) WHERE seguimiento IS NOT NULL;

CREATE FUNCTION nota_cobro_de_la_empresa() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM clientes WHERE id = NEW.cliente_id AND empresa_id = NEW.empresa_id) THEN
    RAISE EXCEPTION 'Ese cliente no es de esta empresa';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER nota_cobro_cliente BEFORE INSERT ON notas_cobro FOR EACH ROW EXECUTE FUNCTION nota_cobro_de_la_empresa();

ALTER TABLE notas_cobro ENABLE ROW LEVEL SECURITY;
ALTER TABLE notas_cobro FORCE ROW LEVEL SECURITY;
CREATE POLICY notas_cobro_empresa ON notas_cobro USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
GRANT SELECT, INSERT ON notas_cobro TO contable_app;
GRANT UPDATE (hecha_en, hecha_por) ON notas_cobro TO contable_app;
CREATE TRIGGER z_auditar AFTER INSERT OR UPDATE OR DELETE ON notas_cobro FOR EACH ROW EXECUTE FUNCTION auditar();
