-- Fase 3, entrega 16: asistencia, tareas y trabajos, encuestas y certificados. Solo agrega; todo es de la empresa que factura (Empire).

ALTER TABLE talleres_reglas
  ADD COLUMN asistencia_minima int NOT NULL DEFAULT 75 CHECK (asistencia_minima BETWEEN 0 AND 100),
  ADD COLUMN firma_nombre text NOT NULL DEFAULT 'Patricia Paulino' CHECK (length(firma_nombre) <= 80),
  ADD COLUMN firma_cargo text NOT NULL DEFAULT 'CEO y Fundadora · Empire Tax’N Legal' CHECK (length(firma_cargo) <= 120),
  ADD COLUMN firma_imagen bytea,
  ADD COLUMN sello_imagen bytea,
  ADD COLUMN seguimiento_usuario_id uuid REFERENCES usuarios(id) ON DELETE SET NULL;

CREATE TABLE taller_asistencia (
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  inscripcion_id uuid NOT NULL REFERENCES taller_inscripciones(id) ON DELETE CASCADE,
  fecha date NOT NULL,
  presente boolean NOT NULL,
  PRIMARY KEY (inscripcion_id, fecha)
);

CREATE TABLE taller_tarea_formatos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  taller_id uuid NOT NULL REFERENCES talleres(id) ON DELETE CASCADE,
  nombre text NOT NULL CHECK (length(btrim(nombre)) BETWEEN 2 AND 120),
  instrucciones text CHECK (length(instrucciones) <= 2000),
  puntos int NOT NULL DEFAULT 100 CHECK (puntos BETWEEN 0 AND 1000),
  archivo bytea,
  archivo_nombre text,
  archivo_tipo text,
  activo boolean NOT NULL DEFAULT true
);

CREATE TABLE edicion_tareas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  edicion_id uuid NOT NULL REFERENCES taller_ediciones(id) ON DELETE CASCADE,
  formato_id uuid NOT NULL REFERENCES taller_tarea_formatos(id),
  entrega date NOT NULL,
  en_equipo boolean NOT NULL DEFAULT false,
  requerida boolean NOT NULL DEFAULT false, -- sin ella aprobada no hay certificado
  creado timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE tarea_equipos (
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  edicion_tarea_id uuid NOT NULL REFERENCES edicion_tareas(id) ON DELETE CASCADE,
  inscripcion_id uuid NOT NULL REFERENCES taller_inscripciones(id) ON DELETE CASCADE,
  equipo int NOT NULL CHECK (equipo BETWEEN 1 AND 99),
  PRIMARY KEY (edicion_tarea_id, inscripcion_id)
);

-- Una entrega por persona, o una por equipo.
CREATE TABLE tarea_entregas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  edicion_tarea_id uuid NOT NULL REFERENCES edicion_tareas(id) ON DELETE CASCADE,
  inscripcion_id uuid REFERENCES taller_inscripciones(id) ON DELETE CASCADE,
  equipo int,
  archivo bytea NOT NULL,
  nombre text NOT NULL,
  tipo text NOT NULL,
  entregado_en timestamptz NOT NULL DEFAULT now(),
  puntos numeric(7,2) CHECK (puntos >= 0),
  aprobado boolean,
  comentario text CHECK (length(comentario) <= 2000),
  corregido bytea,
  corregido_nombre text,
  corregido_tipo text,
  calificado_en timestamptz,
  CHECK ((inscripcion_id IS NULL) <> (equipo IS NULL))
);
CREATE UNIQUE INDEX tarea_entregas_persona ON tarea_entregas (edicion_tarea_id, inscripcion_id) WHERE inscripcion_id IS NOT NULL;
CREATE UNIQUE INDEX tarea_entregas_equipo ON tarea_entregas (edicion_tarea_id, equipo) WHERE equipo IS NOT NULL;

CREATE TABLE taller_encuestas (
  taller_id uuid PRIMARY KEY REFERENCES talleres(id) ON DELETE CASCADE,
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  titulo text NOT NULL CHECK (length(titulo) BETWEEN 2 AND 120),
  preguntas jsonb NOT NULL DEFAULT '[]',   -- [{texto, opciones: {A: texto, …}}]
  resultados jsonb NOT NULL DEFAULT '[]'   -- [{letra, nombre, descripcion, acciones: []}]
);

-- Los dos que siguen se buscan sin sesión por el código del enlace: sin seguridad forzada, como los enlaces de documentos.
CREATE TABLE encuesta_envios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  inscripcion_id uuid NOT NULL UNIQUE REFERENCES taller_inscripciones(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  enviado_en timestamptz NOT NULL DEFAULT now(),
  respondida_en timestamptz,
  respuestas jsonb,
  resultado text
);

CREATE TABLE taller_certificados (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  inscripcion_id uuid NOT NULL UNIQUE REFERENCES taller_inscripciones(id) ON DELETE CASCADE,
  nombre text NOT NULL,
  taller text NOT NULL,
  descripcion text,
  fechas jsonb NOT NULL,
  lugar text,
  emitido date NOT NULL,
  token_hash text UNIQUE,
  enviado_en timestamptz
);

CREATE TRIGGER taller_asistencia_referencias BEFORE INSERT OR UPDATE ON taller_asistencia FOR EACH ROW
  EXECUTE FUNCTION validar_referencias_empresa('taller_inscripciones.inscripcion_id');
CREATE TRIGGER taller_tarea_formatos_referencias BEFORE INSERT OR UPDATE ON taller_tarea_formatos FOR EACH ROW
  EXECUTE FUNCTION validar_referencias_empresa('talleres.taller_id');
CREATE TRIGGER edicion_tareas_referencias BEFORE INSERT OR UPDATE ON edicion_tareas FOR EACH ROW
  EXECUTE FUNCTION validar_referencias_empresa('taller_ediciones.edicion_id', 'taller_tarea_formatos.formato_id');
CREATE TRIGGER tarea_equipos_referencias BEFORE INSERT OR UPDATE ON tarea_equipos FOR EACH ROW
  EXECUTE FUNCTION validar_referencias_empresa('edicion_tareas.edicion_tarea_id', 'taller_inscripciones.inscripcion_id');
CREATE TRIGGER tarea_entregas_referencias BEFORE INSERT OR UPDATE ON tarea_entregas FOR EACH ROW
  EXECUTE FUNCTION validar_referencias_empresa('edicion_tareas.edicion_tarea_id', 'taller_inscripciones.inscripcion_id');

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['taller_asistencia', 'taller_tarea_formatos', 'edicion_tareas', 'tarea_equipos', 'tarea_entregas', 'taller_encuestas', 'encuesta_envios', 'taller_certificados'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    IF t NOT IN ('encuesta_envios', 'taller_certificados') THEN EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t); END IF;
    EXECUTE format('CREATE POLICY %I ON %I USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual())', t || '_empresa', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO contable_app', t);
  END LOOP;
END $$;

-- Mensajes de WhatsApp y correo de los talleres.
CREATE OR REPLACE FUNCTION crear_plantillas_mensaje_talleres(fid uuid) RETURNS void LANGUAGE sql AS $$
  INSERT INTO plantillas_mensaje (firma_id, clave, orden, nombre, texto)
  VALUES (fid, 'info_taller', 40, 'Talleres: información del taller',
          E'Hola, [nombre]. Le compartimos la información de «[servicio]»:\n[detalle]\nSi desea reservar su cupo, nos avisa y le indicamos cómo. -- Laboratorio de Imperios, Empire Tax & Legal'),
         (fid, 'encuesta_taller', 41, 'Talleres: encuesta',
          'Hola, [nombre]. Le invitamos a responder la encuesta del taller «[servicio]» desde su celular: [enlace] -- Laboratorio de Imperios'),
         (fid, 'tarea_taller', 42, 'Talleres: tarea pendiente',
          'Hola, [nombre]. Le recordamos la tarea «[documento]» del taller «[servicio]». La fecha de entrega es el [fecha]. -- Laboratorio de Imperios'),
         (fid, 'certificado_taller', 43, 'Talleres: certificado',
          'Hola, [nombre]. Felicidades: aquí está su certificado del taller «[servicio]»: [enlace] -- Laboratorio de Imperios')
  ON CONFLICT (firma_id, clave) DO NOTHING;
$$;
SELECT crear_plantillas_mensaje_talleres(id) FROM firmas;
