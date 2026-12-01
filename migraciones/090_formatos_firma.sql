-- Rediseño por menú, entrega H (1-dic-2026): «Cargar formatos». La firma guarda cualquier formato de trabajo (estados financieros,
-- levantamientos, cartas…) como respaldo, y los Word con espacios {{así}} se pueden usar como plantilla.

-- De la firma, como las plantillas (sin RLS, siempre filtrados por firma; la aplicación no los lee con el rol de la empresa). No se borran:
-- «quitar» los esconde y se pueden devolver.
CREATE TABLE formatos_firma (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firma_id uuid NOT NULL REFERENCES firmas(id) ON DELETE CASCADE,
  categoria text NOT NULL CHECK (categoria IN ('estados', 'levantamientos', 'cartas', 'laboral', 'auditoria', 'impuestos', 'contratos', 'otros')),
  nombre text NOT NULL CHECK (length(btrim(nombre)) BETWEEN 1 AND 150),
  descripcion text CHECK (descripcion IS NULL OR length(descripcion) <= 500),
  archivo_nombre text NOT NULL,
  tipo text NOT NULL,
  tamano int NOT NULL,
  sha256 text NOT NULL,
  archivo bytea NOT NULL CHECK (octet_length(archivo) <= 4194304),
  espacios int NOT NULL DEFAULT 0,                      -- cuántos espacios {{así}} tiene (solo Word): con alguno sirve de plantilla
  plantilla_id uuid REFERENCES plantillas_documento(id) ON DELETE SET NULL,
  activo boolean NOT NULL DEFAULT true,
  subido_por uuid REFERENCES usuarios(id),
  creado timestamptz NOT NULL DEFAULT now(),
  quitado_por uuid REFERENCES usuarios(id),
  quitado_en timestamptz
);
CREATE INDEX formatos_firma_lista ON formatos_firma (firma_id, activo, categoria, nombre);
CREATE UNIQUE INDEX formatos_firma_repetido ON formatos_firma (firma_id, sha256) WHERE activo;
