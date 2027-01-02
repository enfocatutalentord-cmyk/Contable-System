-- Fase 3, entrega 18a: la página pública de talleres y el espacio del estudiante. Solo agrega; todo es de la empresa que factura.

-- El enlace personal de cada estudiante. Solo se guarda la huella del código. Sin FORCE RLS: se busca por la huella sin sesión.
CREATE TABLE taller_enlaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  contacto_id uuid NOT NULL UNIQUE REFERENCES taller_contactos(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  vence date NOT NULL,
  creado timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE taller_materiales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  edicion_id uuid NOT NULL REFERENCES taller_ediciones(id) ON DELETE CASCADE,
  titulo text NOT NULL CHECK (length(btrim(titulo)) BETWEEN 2 AND 160),
  enlace text CHECK (length(enlace) <= 500 AND enlace ~* '^https://'),
  archivo bytea,
  archivo_nombre text,
  archivo_tipo text,
  creado timestamptz NOT NULL DEFAULT now(),
  CHECK ((enlace IS NULL) <> (archivo IS NULL))
);

-- El código de asistencia de cada sesión.
CREATE TABLE taller_codigos (
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  edicion_id uuid NOT NULL REFERENCES taller_ediciones(id) ON DELETE CASCADE,
  fecha date NOT NULL,
  codigo text NOT NULL CHECK (codigo ~ '^\d{6}$'),
  PRIMARY KEY (edicion_id, fecha)
);

-- Lo que el estudiante dice que pagó, con su comprobante, hasta que una administradora lo confirma.
CREATE TABLE taller_avisos_pago (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  inscripcion_id uuid NOT NULL REFERENCES taller_inscripciones(id) ON DELETE CASCADE,
  monto numeric(18,2) NOT NULL CHECK (monto > 0),
  fecha date NOT NULL,
  referencia text CHECK (length(referencia) <= 60),
  archivo bytea NOT NULL,
  archivo_nombre text NOT NULL,
  archivo_tipo text NOT NULL,
  estado text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'confirmado', 'rechazado')),
  motivo text CHECK (length(motivo) <= 300),
  creado timestamptz NOT NULL DEFAULT now()
);

-- Para frenar envíos repetidos desde la página pública.
CREATE TABLE taller_solicitudes_web (
  id bigserial PRIMARY KEY,
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  ip text,
  creado timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER taller_enlaces_referencias BEFORE INSERT OR UPDATE ON taller_enlaces FOR EACH ROW
  EXECUTE FUNCTION validar_referencias_empresa('taller_contactos.contacto_id');
CREATE TRIGGER taller_materiales_referencias BEFORE INSERT OR UPDATE ON taller_materiales FOR EACH ROW
  EXECUTE FUNCTION validar_referencias_empresa('taller_ediciones.edicion_id');
CREATE TRIGGER taller_codigos_referencias BEFORE INSERT OR UPDATE ON taller_codigos FOR EACH ROW
  EXECUTE FUNCTION validar_referencias_empresa('taller_ediciones.edicion_id');
CREATE TRIGGER taller_avisos_pago_referencias BEFORE INSERT OR UPDATE ON taller_avisos_pago FOR EACH ROW
  EXECUTE FUNCTION validar_referencias_empresa('taller_inscripciones.inscripcion_id');

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['taller_enlaces', 'taller_materiales', 'taller_codigos', 'taller_avisos_pago'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    IF t <> 'taller_enlaces' THEN EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t); END IF;
    EXECUTE format('CREATE POLICY %I ON %I USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual())', t || '_empresa', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO contable_app', t);
  END LOOP;
END $$;
