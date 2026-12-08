-- Reconstrucción 5a (8-dic-2026): la agenda de la auxiliar. Patricia carga pendientes, cada uno queda pendiente, en espera o realizado con
-- su comentario, se pasa a otra fecha y queda el historial de lo que pasó cada día. Las notas con fecha de otras pantallas caen aquí.

-- A quién le llega lo que se carga sin elegir persona.
ALTER TABLE firmas ADD COLUMN auxiliar_id uuid REFERENCES usuarios(id) ON DELETE SET NULL;

ALTER TABLE tareas
  ADD COLUMN comentario text CHECK (comentario IS NULL OR length(comentario) <= 500),
  ADD COLUMN enlace text CHECK (enlace IS NULL OR (enlace LIKE '/%' AND enlace NOT LIKE '//%' AND length(enlace) <= 300));
ALTER TABLE tareas DROP CONSTRAINT tareas_estado_check;
ALTER TABLE tareas ADD CONSTRAINT tareas_estado_check CHECK (estado IN ('pendiente', 'en_espera', 'hecha'));
ALTER TABLE tareas DROP CONSTRAINT tareas_tipo_check;
ALTER TABLE tareas ADD CONSTRAINT tareas_tipo_check CHECK (tipo IN ('cronograma', 'asignada', 'recordatorio', 'entrega', 'nota'));

-- Lo que pasó con cada pendiente: con esto se arma el reporte de un día aunque después se haya movido. No se cambia.
CREATE TABLE tarea_movimientos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tarea_id uuid NOT NULL REFERENCES tareas(id) ON DELETE CASCADE,
  firma_id uuid NOT NULL REFERENCES firmas(id) ON DELETE CASCADE,
  fecha date NOT NULL,                       -- el día en que pasó (hora de República Dominicana)
  que text NOT NULL CHECK (que IN ('hecha', 'en_espera', 'movida', 'pendiente', 'comentario')),
  estado_antes text NOT NULL,
  desde_antes date NOT NULL,
  hasta_antes date NOT NULL,
  hasta date NOT NULL,                       -- para cuándo quedó
  comentario text CHECK (comentario IS NULL OR length(comentario) <= 500),
  usuario_id uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  creado timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX tarea_movimientos_tarea ON tarea_movimientos(tarea_id, creado);
CREATE INDEX tarea_movimientos_dia ON tarea_movimientos(firma_id, fecha);
-- El historial no se reescribe (quitar a una persona solo deja vacío quién fue).
CREATE FUNCTION tarea_movimiento_fijo() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.usuario_id IS NULL AND ROW(NEW.tarea_id, NEW.fecha, NEW.que, NEW.estado_antes, NEW.desde_antes, NEW.hasta_antes, NEW.hasta, NEW.comentario)
     IS NOT DISTINCT FROM ROW(OLD.tarea_id, OLD.fecha, OLD.que, OLD.estado_antes, OLD.desde_antes, OLD.hasta_antes, OLD.hasta, OLD.comentario) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'El historial de un pendiente no se cambia' USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER tarea_movimientos_fijo BEFORE UPDATE ON tarea_movimientos FOR EACH ROW EXECUTE FUNCTION tarea_movimiento_fijo();

-- La entrega de un trámite puede estar «en espera»: sigue siendo de ese trámite mientras no esté realizada.
CREATE OR REPLACE FUNCTION tramite_entrega_tarea() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.etapa <> 'completado' THEN
    DELETE FROM tareas WHERE tramite_id = NEW.id AND tipo = 'entrega' AND estado <> 'hecha';
  ELSIF NEW.entrega_enviada IS NOT NULL AND OLD.entrega_enviada IS NULL THEN
    UPDATE tareas SET estado = 'hecha', hecha_por = NULLIF(current_setting('app.usuario_id', true), '')::uuid, hecha_en = now()
     WHERE tramite_id = NEW.id AND tipo = 'entrega' AND estado <> 'hecha';
  ELSIF NEW.entrega_enviada IS NULL AND OLD.entrega_enviada IS NOT NULL THEN
    UPDATE tareas SET estado = 'pendiente', hecha_por = NULL, hecha_en = NULL WHERE tramite_id = NEW.id AND tipo = 'entrega';
  END IF;
  RETURN NULL;
END $$;
