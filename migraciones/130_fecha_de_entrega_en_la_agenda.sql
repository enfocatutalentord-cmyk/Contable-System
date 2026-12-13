-- Correcciones del 12-dic-2026, punto 6: la tarea de una solicitud vence el día de su entrega y se mueve con ella.
CREATE FUNCTION solicitud_fecha_tarea() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.fecha_requerida IS NOT NULL AND NEW.fecha_requerida IS DISTINCT FROM OLD.fecha_requerida THEN
    UPDATE tareas SET hasta = NEW.fecha_requerida, desde = LEAST(desde, NEW.fecha_requerida)
     WHERE solicitud_id = NEW.id AND tipo <> 'entrega' AND estado <> 'hecha';
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER solicitudes_fecha_tarea AFTER UPDATE OF fecha_requerida ON solicitudes FOR EACH ROW EXECUTE FUNCTION solicitud_fecha_tarea();

-- Las que ya estaban: la que sigue con la fecha del día en que se anotó pasa a vencer el día de la entrega.
UPDATE tareas t SET hasta = s.fecha_requerida
  FROM solicitudes s
 WHERE s.id = t.solicitud_id AND t.tipo <> 'entrega' AND t.estado = 'pendiente' AND t.hasta = t.desde AND s.fecha_requerida > t.hasta;
