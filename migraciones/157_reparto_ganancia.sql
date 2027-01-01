-- Fase 2, entrega 8: distribución de la ganancia. Lo cobrado de un mes por encima de su meta se reparte entre destinos; cada destino es una
-- transferencia (una salida) o un «apartado» que se queda en la misma cuenta.
CREATE TABLE repartos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  periodo text NOT NULL CHECK (periodo ~ '^\d{4}(0[1-9]|1[0-2])$'),
  meta numeric(18,2) NOT NULL,
  producido numeric(18,2) NOT NULL,
  ganancia numeric(18,2) NOT NULL CHECK (ganancia > 0),
  anulado boolean NOT NULL DEFAULT false,
  creado_por uuid NOT NULL REFERENCES usuarios(id),
  creado timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX repartos_del_mes ON repartos (empresa_id, periodo) WHERE NOT anulado;

CREATE TABLE reparto_destinos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  reparto_id uuid NOT NULL REFERENCES repartos(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('ahorro', 'negocio', 'mi', 'otro')),
  nombre text NOT NULL CHECK (length(nombre) BETWEEN 1 AND 80),
  monto numeric(18,2) NOT NULL CHECK (monto > 0),
  salida_id uuid REFERENCES salidas(id),   -- vacío = apartado (no se movió dinero)
  meta_id uuid REFERENCES metas_ahorro(id)
);
CREATE INDEX reparto_destinos_salida ON reparto_destinos (salida_id);
CREATE INDEX reparto_destinos_meta ON reparto_destinos (meta_id);
CREATE TRIGGER reparto_destinos_referencias BEFORE INSERT ON reparto_destinos FOR EACH ROW
  EXECUTE FUNCTION validar_referencias_empresa('repartos.reparto_id', 'salidas.salida_id', 'metas_ahorro.meta_id');

ALTER TABLE repartos ENABLE ROW LEVEL SECURITY;
ALTER TABLE repartos FORCE ROW LEVEL SECURITY;
CREATE POLICY repartos_empresa ON repartos USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
ALTER TABLE reparto_destinos ENABLE ROW LEVEL SECURITY;
ALTER TABLE reparto_destinos FORCE ROW LEVEL SECURITY;
CREATE POLICY reparto_destinos_empresa ON reparto_destinos USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
GRANT SELECT, INSERT ON repartos, reparto_destinos TO contable_app;
GRANT UPDATE (anulado) ON repartos TO contable_app;
CREATE TRIGGER z_auditar AFTER INSERT OR UPDATE OR DELETE ON repartos FOR EACH ROW EXECUTE FUNCTION auditar();
