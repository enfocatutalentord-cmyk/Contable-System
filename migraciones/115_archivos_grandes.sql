-- Documentos de hasta 25 MB. Como Vercel no deja pasar más de 4.5 MB por envío, el archivo llega por partes y se arma en el servidor.
ALTER TABLE documentos DROP CONSTRAINT documentos_tamano_check, ADD CONSTRAINT documentos_tamano_check CHECK (tamano > 0 AND tamano <= 26214400);
ALTER TABLE recepciones DROP CONSTRAINT recepciones_tamano_check, ADD CONSTRAINT recepciones_tamano_check CHECK (tamano > 0 AND tamano <= 26214400);
ALTER TABLE formatos_firma DROP CONSTRAINT formatos_firma_archivo_check, ADD CONSTRAINT formatos_firma_archivo_check CHECK (octet_length(archivo) <= 26214400);

-- Las partes mientras llegan. Solo la usa la conexión dueña, filtrando por la persona; lo que quede se borra al día siguiente.
CREATE TABLE subidas_partes (
  id uuid NOT NULL,
  usuario_id uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  n int NOT NULL CHECK (n >= 0 AND n < 20),
  contenido bytea NOT NULL CHECK (octet_length(contenido) <= 3145728),
  creado timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id, usuario_id, n)
);
