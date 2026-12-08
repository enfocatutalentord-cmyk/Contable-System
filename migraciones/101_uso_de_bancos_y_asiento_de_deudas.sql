-- Reconstrucción, entrega 4c.

-- Para qué es cada cuenta de banco. Solo una puede ser la de la aplicación (el 10 %).
ALTER TABLE cuentas_bancarias
  ADD COLUMN uso text CHECK (uso IN ('operacion', 'ahorro', 'aplicacion', 'impuestos', 'otro')),
  ADD COLUMN uso_nota text CHECK (length(uso_nota) <= 200);
CREATE UNIQUE INDEX cuentas_bancarias_de_la_aplicacion ON cuentas_bancarias (empresa_id) WHERE uso = 'aplicacion' AND activa;
-- De esta tabla la aplicación solo puede cambiar las columnas que se le nombran.
GRANT UPDATE (uso, uso_nota) ON cuentas_bancarias TO contable_app;

-- El asiento con el que una deuda del negocio entra a la contabilidad. «registrada»: ya estaba registrada por otro lado.
ALTER TABLE deudas_presupuesto
  ADD COLUMN asiento_id uuid REFERENCES asientos(id),
  ADD COLUMN registrada boolean NOT NULL DEFAULT false;
CREATE TRIGGER deudas_presupuesto_asiento BEFORE INSERT OR UPDATE ON deudas_presupuesto FOR EACH ROW
  EXECUTE FUNCTION validar_referencias_empresa('asientos.asiento_id');
