-- Reconstrucción · Entrega 8b: Cargar formatos con su tipo (Recopilación general: «cada uno con su nombre y su tipo: estados financieros, levantamientos,
-- cartas laborales, cartas comerciales, etc.»). Las 8 categorías fijas de la entrega H pasan a ser una lista de tipos de la firma que Patricia amplía,
-- cambia de nombre o esconde. Nada se borra.

-- De la firma, como los formatos y las plantillas (sin RLS, siempre filtrados por firma).
CREATE TABLE tipos_formato (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firma_id uuid NOT NULL REFERENCES firmas(id) ON DELETE CASCADE,
  nombre text NOT NULL CHECK (length(btrim(nombre)) BETWEEN 2 AND 60),
  orden int NOT NULL DEFAULT 0,
  activo boolean NOT NULL DEFAULT true,                 -- esconder = no se ofrece para formatos nuevos; los que ya lo tienen lo conservan
  creado timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX tipos_formato_nombre ON tipos_formato (firma_id, lower(btrim(nombre)));

-- Los tipos con los que empieza cada firma. Si la firma ya tiene tipos (aunque estén escondidos) no hace nada.
CREATE FUNCTION crear_tipos_formato(p_firma uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM tipos_formato WHERE firma_id = p_firma) THEN
    RETURN;
  END IF;
  INSERT INTO tipos_formato (firma_id, nombre, orden)
    SELECT p_firma, n, o FROM unnest(ARRAY[
      'Estados financieros', 'Levantamientos', 'Cartas laborales', 'Cartas comerciales', 'Actas y estatutos', 'Contratos y acuerdos',
      'Impuestos', 'Laboral', 'Auditoría', 'Inventario', 'Cartas', 'Otros'
    ]) WITH ORDINALITY AS t(n, o);
END $$;

-- Los formatos que ya estaban pasan al tipo que lleva el nombre de su categoría de antes.
ALTER TABLE formatos_firma ADD COLUMN tipo_id uuid REFERENCES tipos_formato(id);
DO $$
DECLARE f record;
BEGIN
  FOR f IN SELECT id FROM firmas LOOP
    PERFORM crear_tipos_formato(f.id);
  END LOOP;
END $$;
UPDATE formatos_firma x SET tipo_id = t.id
  FROM tipos_formato t
 WHERE t.firma_id = x.firma_id
   AND t.nombre = CASE x.categoria
     WHEN 'estados' THEN 'Estados financieros' WHEN 'levantamientos' THEN 'Levantamientos' WHEN 'cartas' THEN 'Cartas'
     WHEN 'laboral' THEN 'Laboral' WHEN 'auditoria' THEN 'Auditoría' WHEN 'impuestos' THEN 'Impuestos'
     WHEN 'contratos' THEN 'Contratos y acuerdos' ELSE 'Otros' END;
ALTER TABLE formatos_firma ALTER COLUMN tipo_id SET NOT NULL;
-- La columna de antes se queda por si hace falta mirar de dónde venía; ya no se escribe ni se exige.
ALTER TABLE formatos_firma ALTER COLUMN categoria DROP NOT NULL;
ALTER TABLE formatos_firma DROP CONSTRAINT IF EXISTS formatos_firma_categoria_check;
DROP INDEX IF EXISTS formatos_firma_lista;
CREATE INDEX formatos_firma_lista ON formatos_firma (firma_id, activo, tipo_id, nombre);

-- Las plantillas de Word también llevan su tipo, para poder filtrarlas al elegir un formato en una solicitud, un trámite o un documento.
-- Las que nacieron de un formato heredan su tipo; las demás quedan «sin tipo» hasta que se les ponga uno.
ALTER TABLE plantillas_documento ADD COLUMN tipo_id uuid REFERENCES tipos_formato(id) ON DELETE SET NULL;
UPDATE plantillas_documento p SET tipo_id = x.tipo_id FROM formatos_firma x WHERE x.plantilla_id = p.id;
