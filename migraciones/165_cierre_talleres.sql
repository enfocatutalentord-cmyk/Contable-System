-- Fase 3, entrega 17: cierre de una edición de taller. Queda lo cobrado, los gastos, el fondo y el reparto, ligado a los documentos
-- que se crearon (compras, pago, gastos por pagar y transferencias) para poder deshacerlo completo.
CREATE TABLE taller_cierres (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  edicion_id uuid NOT NULL REFERENCES taller_ediciones(id),
  fecha date NOT NULL,
  cobrado numeric(18,2) NOT NULL,
  itbis numeric(18,2) NOT NULL,
  gastos numeric(18,2) NOT NULL,
  ganancia numeric(18,2) NOT NULL,
  fondo numeric(18,2) NOT NULL,
  parte_propia numeric(18,2) NOT NULL,
  parte_socia numeric(18,2) NOT NULL,
  retencion numeric(18,2) NOT NULL,
  deben numeric(18,2) NOT NULL DEFAULT 0,
  motivo_deuda text CHECK (length(motivo_deuda) <= 300),
  socia_nombre text CHECK (length(socia_nombre) <= 120),
  salida_propia_id uuid REFERENCES salidas(id),
  salida_fondo_id uuid REFERENCES salidas(id),
  compra_socia_id uuid REFERENCES compras(id),
  pago_socia_id uuid REFERENCES pagos(id),
  anulado boolean NOT NULL DEFAULT false,
  creado_por uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  creado timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX taller_cierres_unico ON taller_cierres (edicion_id) WHERE NOT anulado;

CREATE TABLE taller_cierre_gastos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  cierre_id uuid NOT NULL REFERENCES taller_cierres(id) ON DELETE CASCADE,
  orden int NOT NULL,
  concepto text NOT NULL CHECK (length(concepto) BETWEEN 1 AND 120),
  monto numeric(18,2) NOT NULL CHECK (monto >= 0),
  como text NOT NULL CHECK (como IN ('pagado', 'pendiente', 'factura')),
  gasto_pendiente_id uuid REFERENCES gastos_pendientes(id),
  compra_id uuid REFERENCES compras(id)
);
CREATE INDEX taller_cierre_gastos_cierre ON taller_cierre_gastos (cierre_id, orden);

CREATE TRIGGER taller_cierres_referencias BEFORE INSERT OR UPDATE ON taller_cierres FOR EACH ROW
  EXECUTE FUNCTION validar_referencias_empresa('taller_ediciones.edicion_id');
CREATE TRIGGER taller_cierre_gastos_referencias BEFORE INSERT OR UPDATE ON taller_cierre_gastos FOR EACH ROW
  EXECUTE FUNCTION validar_referencias_empresa('taller_cierres.cierre_id');

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['taller_cierres', 'taller_cierre_gastos'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual())', t || '_empresa', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO contable_app', t);
    EXECUTE format('CREATE TRIGGER z_auditar AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION auditar()', t);
  END LOOP;
END $$;
