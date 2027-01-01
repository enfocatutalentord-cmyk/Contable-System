-- Fase 2, entrega 7: Conciliar. Cada cuenta dice cada cuánto se concilia, y cada conciliación cerrada queda guardada con su fecha de corte.
ALTER TABLE cuentas_bancarias
  ADD COLUMN frecuencia_conciliar text CHECK (frecuencia_conciliar IN ('semanal', 'quincenal', 'mensual')),
  ADD COLUMN frecuencia_desde date;
GRANT UPDATE (frecuencia_conciliar, frecuencia_desde) ON cuentas_bancarias TO contable_app;

CREATE TABLE conciliaciones_hechas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  cuenta_bancaria_id uuid NOT NULL REFERENCES cuentas_bancarias(id) ON DELETE CASCADE,
  hasta date NOT NULL,
  saldo_banco numeric(18,2) NOT NULL,
  saldo_libros numeric(18,2) NOT NULL,
  en_transito numeric(18,2) NOT NULL DEFAULT 0,
  movimientos int NOT NULL DEFAULT 0,
  cerrado_por uuid NOT NULL REFERENCES usuarios(id),
  cerrado_en timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cuenta_bancaria_id, hasta)
);
CREATE TRIGGER conciliaciones_hechas_referencias BEFORE INSERT ON conciliaciones_hechas FOR EACH ROW
  EXECUTE FUNCTION validar_referencias_empresa('cuentas_bancarias.cuenta_bancaria_id');
ALTER TABLE conciliaciones_hechas ENABLE ROW LEVEL SECURITY;
ALTER TABLE conciliaciones_hechas FORCE ROW LEVEL SECURITY;
CREATE POLICY conciliaciones_hechas_empresa ON conciliaciones_hechas USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
GRANT SELECT, INSERT, DELETE ON conciliaciones_hechas TO contable_app;
CREATE TRIGGER z_auditar AFTER INSERT OR UPDATE OR DELETE ON conciliaciones_hechas FOR EACH ROW EXECUTE FUNCTION auditar();
