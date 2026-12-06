-- Cuántas filas tiene cada tabla y una huella del contenido de los archivos guardados en la base.
-- Se corre igual sobre la base de producción y sobre la copia restaurada: si las dos salidas coinciden, no se perdió nada.
SELECT table_name || ' | ' || (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text
  FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name;
SELECT 'HUELLA documentos | ' || COALESCE(md5(string_agg(id::text || encode(sha256(contenido), 'hex'), ',' ORDER BY id)), 'vacío') FROM documentos;
SELECT 'HUELLA plantillas_documento | ' || COALESCE(md5(string_agg(id::text || encode(sha256(archivo), 'hex'), ',' ORDER BY id)), 'vacío') FROM plantillas_documento;
SELECT 'HUELLA formatos_firma | ' || COALESCE(md5(string_agg(id::text || encode(sha256(archivo), 'hex'), ',' ORDER BY id)), 'vacío') FROM formatos_firma;
