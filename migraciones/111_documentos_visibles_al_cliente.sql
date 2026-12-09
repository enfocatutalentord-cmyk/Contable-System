-- Reconstrucción · Entrega 8c: lo que el cliente puede ver del expediente. Cada documento subido al expediente es INTERNO (solo lo ve el equipo) hasta que
-- Patricia o quien lo subió lo marca como visible; entonces el cliente lo ve y lo baja en «Mis documentos». Todo lo que ya estaba guardado pasa a interno.

ALTER TABLE documentos ADD COLUMN visible_cliente boolean NOT NULL DEFAULT false;
ALTER TABLE documentos ADD COLUMN visible_por uuid REFERENCES usuarios(id);
ALTER TABLE documentos ADD COLUMN visible_en timestamptz;

-- Solo un documento del expediente puede ser visible; lo demás (soportes de facturas, evidencias de auditoría, conteos, trámites…) siempre es interno.
ALTER TABLE documentos ADD CONSTRAINT documentos_visible_solo_expediente CHECK (NOT visible_cliente OR entidad = 'expediente');

CREATE INDEX documentos_visibles ON documentos (empresa_id, subido_en DESC) WHERE visible_cliente AND NOT eliminado;

GRANT UPDATE (visible_cliente, visible_por, visible_en) ON documentos TO contable_app;
