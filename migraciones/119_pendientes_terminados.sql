-- Ajustes del 11-dic-2026: lo que se hizo fuera del sistema se marca terminado a mano, con comentario y, si se quiere, una foto.
CREATE TABLE pendientes_terminados (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firma_id uuid NOT NULL REFERENCES firmas(id) ON DELETE CASCADE,
  clave text NOT NULL,
  cliente text NOT NULL,
  texto text NOT NULL,
  comentario text NOT NULL CHECK (length(comentario) BETWEEN 1 AND 500),
  foto bytea,
  foto_tipo text,
  usuario_id uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  creado timestamptz NOT NULL DEFAULT now(),
  UNIQUE (firma_id, clave)
);
