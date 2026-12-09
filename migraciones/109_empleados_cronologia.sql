-- Reconstrucción · Entrega 8a: Empleados por cliente con su cronología (Recopilación general, «Documentos, reportes y laboral»).
-- Cada cliente tiene su lista de empleados; ahora cada empleado tiene además su historia (ingreso, cambios de cargo y de sueldo, vacaciones,
-- notas y salida) y, cuando se va, no se borra: queda como «salió» con su fecha. Lleva sueldos: solo lo ve y lo cambia quien tiene el
-- permiso «empresa», como hasta hoy.

ALTER TABLE empleados_empresa
  ADD COLUMN salio date,                 -- fecha de salida; vacío = sigue trabajando
  ADD COLUMN motivo_salida text CHECK (motivo_salida IS NULL OR length(motivo_salida) <= 200),
  ADD COLUMN creado timestamptz NOT NULL DEFAULT now();
ALTER TABLE empleados_empresa ADD CONSTRAINT empleados_salida_check CHECK (motivo_salida IS NULL OR salio IS NOT NULL);

-- ───── La cronología: solo se agrega, no se cambia ni se borra ─────
CREATE TABLE empleados_eventos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  empleado_id uuid NOT NULL REFERENCES empleados_empresa(id) ON DELETE CASCADE,
  fecha date NOT NULL,                    -- cuándo pasó (puede ser anterior a cuando se anotó)
  tipo text NOT NULL CHECK (tipo IN ('ingreso', 'cargo', 'sueldo', 'vacaciones', 'nota', 'salida', 'reingreso')),
  detalle text CHECK (detalle IS NULL OR length(detalle) <= 500),
  antes text,                             -- el cargo o el sueldo de antes
  despues text,                           -- el cargo o el sueldo nuevo
  creado timestamptz NOT NULL DEFAULT now(),
  creado_por uuid REFERENCES usuarios(id)
);
CREATE INDEX empleados_eventos_idx ON empleados_eventos(empleado_id, fecha, creado);

-- Lo que ya había: cada empleado empieza con su ingreso (y su sueldo de hoy). La tabla es de la empresa y está forzada: para llenarla desde
-- aquí se suelta un momento la fuerza, igual que otras migraciones.
ALTER TABLE empleados_empresa NO FORCE ROW LEVEL SECURITY;
INSERT INTO empleados_eventos (empresa_id, empleado_id, fecha, tipo, detalle)
  SELECT empresa_id, id, COALESCE(fecha_ingreso, (creado AT TIME ZONE 'America/Santo_Domingo')::date), 'ingreso', cargo FROM empleados_empresa;
INSERT INTO empleados_eventos (empresa_id, empleado_id, fecha, tipo, detalle, despues)
  SELECT empresa_id, id, COALESCE(fecha_ingreso, (creado AT TIME ZONE 'America/Santo_Domingo')::date), 'sueldo', 'Sueldo registrado en la ficha', sueldo::text
    FROM empleados_empresa WHERE sueldo IS NOT NULL;
ALTER TABLE empleados_empresa FORCE ROW LEVEL SECURITY;

ALTER TABLE empleados_eventos ENABLE ROW LEVEL SECURITY;
ALTER TABLE empleados_eventos FORCE ROW LEVEL SECURITY;
CREATE POLICY empleados_eventos_empresa ON empleados_eventos USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
GRANT SELECT, INSERT ON empleados_eventos TO contable_app;

CREATE FUNCTION empleados_eventos_no_cambia() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Al borrar la empresa o el empleado completos (cascada) no hay nada que proteger.
  IF TG_OP = 'DELETE' AND (NOT EXISTS (SELECT 1 FROM empresas WHERE id = OLD.empresa_id)
                           OR NOT EXISTS (SELECT 1 FROM empleados_empresa WHERE id = OLD.empleado_id)) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'La cronología de un empleado no se cambia' USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER empleados_eventos_no_cambia BEFORE UPDATE OR DELETE ON empleados_eventos FOR EACH ROW EXECUTE FUNCTION empleados_eventos_no_cambia();

-- ───── Se anota sola, venga el cambio de donde venga (pantalla de empleados, levantamiento, ficha) ─────
-- La pantalla puede decir desde cuándo vale un cambio (app.fecha_empleado); si no, es hoy.
CREATE FUNCTION empleados_cronologia() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  hoy date := (now() AT TIME ZONE 'America/Santo_Domingo')::date;
  cuando date := COALESCE(NULLIF(current_setting('app.fecha_empleado', true), '')::date, hoy);
  quien uuid := NULLIF(current_setting('app.usuario_id', true), '')::uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO empleados_eventos (empresa_id, empleado_id, fecha, tipo, detalle, creado_por)
      VALUES (NEW.empresa_id, NEW.id, COALESCE(NEW.fecha_ingreso, cuando), 'ingreso', NEW.cargo, quien);
    IF NEW.sueldo IS NOT NULL THEN
      INSERT INTO empleados_eventos (empresa_id, empleado_id, fecha, tipo, detalle, despues, creado_por)
        VALUES (NEW.empresa_id, NEW.id, COALESCE(NEW.fecha_ingreso, cuando), 'sueldo', 'Sueldo de ingreso', NEW.sueldo::text, quien);
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.cargo IS DISTINCT FROM OLD.cargo THEN
    INSERT INTO empleados_eventos (empresa_id, empleado_id, fecha, tipo, antes, despues, creado_por)
      VALUES (NEW.empresa_id, NEW.id, cuando, 'cargo', OLD.cargo, NEW.cargo, quien);
  END IF;
  IF NEW.sueldo IS DISTINCT FROM OLD.sueldo THEN
    INSERT INTO empleados_eventos (empresa_id, empleado_id, fecha, tipo, antes, despues, creado_por)
      VALUES (NEW.empresa_id, NEW.id, cuando, 'sueldo', OLD.sueldo::text, NEW.sueldo::text, quien);
  END IF;
  IF OLD.salio IS NULL AND NEW.salio IS NOT NULL THEN
    INSERT INTO empleados_eventos (empresa_id, empleado_id, fecha, tipo, detalle, creado_por)
      VALUES (NEW.empresa_id, NEW.id, NEW.salio, 'salida', NEW.motivo_salida, quien);
  ELSIF OLD.salio IS NOT NULL AND NEW.salio IS NULL THEN
    INSERT INTO empleados_eventos (empresa_id, empleado_id, fecha, tipo, detalle, creado_por)
      VALUES (NEW.empresa_id, NEW.id, cuando, 'reingreso', 'Volvió a ingresar', quien);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER empleados_cronologia AFTER INSERT OR UPDATE ON empleados_empresa FOR EACH ROW EXECUTE FUNCTION empleados_cronologia();
