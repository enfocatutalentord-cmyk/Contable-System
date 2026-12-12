-- Correcciones del 12-dic-2026, entrega 3: fotos y documentos en los pendientes, las tareas y las citas. Son de la firma (un pendiente puede no
-- tener cliente), así que se leen solo con el usuario dueño y filtrando por firma_id, como las constancias de la 119.
CREATE TABLE adjuntos_agenda (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firma_id uuid NOT NULL REFERENCES firmas(id) ON DELETE CASCADE,
  tarea_id uuid REFERENCES tareas(id) ON DELETE CASCADE,
  cita_id uuid REFERENCES citas(id) ON DELETE CASCADE,
  nombre text NOT NULL CHECK (length(nombre) BETWEEN 1 AND 200),
  tipo text NOT NULL,
  contenido bytea NOT NULL,
  usuario_id uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  creado timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(tarea_id, cita_id) = 1)
);
CREATE INDEX adjuntos_agenda_tarea ON adjuntos_agenda(tarea_id) WHERE tarea_id IS NOT NULL;
CREATE INDEX adjuntos_agenda_cita ON adjuntos_agenda(cita_id) WHERE cita_id IS NOT NULL;
