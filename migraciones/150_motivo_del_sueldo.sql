-- Rediseño de la firma · Entrega 14 (Laboral): el historial de sueldo de cada empleado dice además el motivo de cada cambio.
-- Los sueldos anteriores ya están en la cronología (empleados_eventos), que no se cambia; aquí solo se anota el motivo en los cambios nuevos.

CREATE OR REPLACE FUNCTION empleados_cronologia() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  hoy date := (now() AT TIME ZONE 'America/Santo_Domingo')::date;
  cuando date := COALESCE(NULLIF(current_setting('app.fecha_empleado', true), '')::date, hoy);
  quien uuid := NULLIF(current_setting('app.usuario_id', true), '')::uuid;
  motivo text := NULLIF(current_setting('app.motivo_empleado', true), '');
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
    INSERT INTO empleados_eventos (empresa_id, empleado_id, fecha, tipo, detalle, antes, despues, creado_por)
      VALUES (NEW.empresa_id, NEW.id, cuando, 'sueldo', motivo, OLD.sueldo::text, NEW.sueldo::text, quien);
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
