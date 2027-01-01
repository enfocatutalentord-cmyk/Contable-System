-- Fase 3, entrega 14: Laboratorio de Imperios. Talleres, sus ediciones con fechas y costos, y quién trabaja en ellos. Todo es de la
-- empresa que factura (Empire), como lo demás de su negocio. No hay talleres de ejemplo: la administradora crea los suyos.
CREATE TABLE talleres_reglas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL UNIQUE REFERENCES empresas(id) ON DELETE CASCADE,
  reserva numeric(18,2) NOT NULL DEFAULT 0 CHECK (reserva >= 0),
  reserva_devuelve boolean NOT NULL DEFAULT false,
  fondo_pct numeric(5,2) NOT NULL DEFAULT 5 CHECK (fondo_pct BETWEEN 0 AND 100),
  fondo_base text NOT NULL DEFAULT 'ganancia' CHECK (fondo_base IN ('ganancia', 'cobrado')),
  reparto_pct numeric(5,2) NOT NULL DEFAULT 60 CHECK (reparto_pct BETWEEN 0 AND 100),
  facilitacion numeric(18,2) NOT NULL DEFAULT 5000 CHECK (facilitacion >= 0),
  factura_empresas text NOT NULL DEFAULT 'consumo' CHECK (factura_empresas IN ('consumo', 'credito')),
  retencion_pct numeric(5,2) NOT NULL DEFAULT 15 CHECK (retencion_pct BETWEEN 0 AND 100)
);

CREATE TABLE talleres (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  nombre text NOT NULL CHECK (length(nombre) BETWEEN 2 AND 120),
  descripcion text CHECK (length(descripcion) <= 2000),
  descripcion_certificado text CHECK (length(descripcion_certificado) <= 300),
  modalidades text[] NOT NULL DEFAULT '{}' CHECK (modalidades <@ ARRAY['virtual', 'presencial', 'personalizado']),
  sesiones int NOT NULL DEFAULT 1 CHECK (sesiones BETWEEN 1 AND 60),
  duracion text CHECK (length(duracion) <= 80),
  horario text CHECK (length(horario) <= 120),
  cupo int NOT NULL DEFAULT 0 CHECK (cupo BETWEEN 0 AND 10000),
  precio_base numeric(18,2) NOT NULL DEFAULT 0 CHECK (precio_base >= 0),
  publicar_web boolean NOT NULL DEFAULT false,
  activo boolean NOT NULL DEFAULT true,
  creado timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX talleres_nombre ON talleres (empresa_id, lower(btrim(nombre)));

CREATE TABLE taller_ediciones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  taller_id uuid NOT NULL REFERENCES talleres(id),
  nombre text NOT NULL CHECK (length(nombre) BETWEEN 1 AND 80),
  -- «en curso» y «realizado» no se guardan: salen de las fechas.
  estado text NOT NULL DEFAULT 'programado' CHECK (estado IN ('programado', 'abierto', 'cancelado')),
  modalidad text CHECK (modalidad IN ('virtual', 'presencial', 'personalizado')),
  lugar text CHECK (length(lugar) <= 160),
  horario text CHECK (length(horario) <= 120),
  cupo int NOT NULL DEFAULT 0 CHECK (cupo BETWEEN 0 AND 10000),
  reserva numeric(18,2) NOT NULL DEFAULT 0 CHECK (reserva >= 0),
  cobro text NOT NULL DEFAULT 'persona' CHECK (cobro IN ('persona', 'grupo')),
  precio numeric(18,2) NOT NULL DEFAULT 0 CHECK (precio >= 0),
  margen numeric(5,2) NOT NULL DEFAULT 0 CHECK (margen >= 0 AND margen < 100),
  creado timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX taller_ediciones_taller ON taller_ediciones (taller_id);

CREATE TABLE edicion_sesiones (
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  edicion_id uuid NOT NULL REFERENCES taller_ediciones(id) ON DELETE CASCADE,
  fecha date NOT NULL,
  PRIMARY KEY (edicion_id, fecha)
);
CREATE INDEX edicion_sesiones_fecha ON edicion_sesiones (empresa_id, fecha);

CREATE TABLE taller_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  nombre text NOT NULL CHECK (length(nombre) BETWEEN 2 AND 80),
  funciones text CHECK (length(funciones) <= 500),
  -- 'reparto' = cobra por el reparto (la socia): no entra como gasto del curso.
  cobra text NOT NULL CHECK (cobra IN ('taller', 'sesion', 'porcentaje', 'reparto')),
  monto numeric(18,2) NOT NULL DEFAULT 0 CHECK (monto >= 0),
  CHECK (cobra <> 'porcentaje' OR monto < 100)
);
CREATE UNIQUE INDEX taller_roles_nombre ON taller_roles (empresa_id, lower(btrim(nombre)));

CREATE TABLE taller_personas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  rol_id uuid NOT NULL REFERENCES taller_roles(id),
  nombre text NOT NULL CHECK (length(nombre) BETWEEN 2 AND 120),
  activa boolean NOT NULL DEFAULT true
);

CREATE TABLE edicion_equipo (
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  edicion_id uuid NOT NULL REFERENCES taller_ediciones(id) ON DELETE CASCADE,
  persona_id uuid NOT NULL REFERENCES taller_personas(id),
  PRIMARY KEY (edicion_id, persona_id)
);

CREATE TABLE edicion_costos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  edicion_id uuid NOT NULL REFERENCES taller_ediciones(id) ON DELETE CASCADE,
  orden int NOT NULL,
  concepto text NOT NULL CHECK (length(concepto) BETWEEN 1 AND 120),
  como text NOT NULL CHECK (como IN ('una_vez', 'sesion', 'taller', 'porcentaje')),
  monto numeric(18,2) NOT NULL DEFAULT 0 CHECK (monto >= 0),
  persona_id uuid REFERENCES taller_personas(id),
  CHECK (como <> 'porcentaje' OR monto < 100)
);
CREATE INDEX edicion_costos_edicion ON edicion_costos (edicion_id, orden);

CREATE TRIGGER taller_ediciones_referencias BEFORE INSERT OR UPDATE ON taller_ediciones FOR EACH ROW
  EXECUTE FUNCTION validar_referencias_empresa('talleres.taller_id');
CREATE TRIGGER edicion_sesiones_referencias BEFORE INSERT OR UPDATE ON edicion_sesiones FOR EACH ROW
  EXECUTE FUNCTION validar_referencias_empresa('taller_ediciones.edicion_id');
CREATE TRIGGER taller_personas_referencias BEFORE INSERT OR UPDATE ON taller_personas FOR EACH ROW
  EXECUTE FUNCTION validar_referencias_empresa('taller_roles.rol_id');
CREATE TRIGGER edicion_equipo_referencias BEFORE INSERT OR UPDATE ON edicion_equipo FOR EACH ROW
  EXECUTE FUNCTION validar_referencias_empresa('taller_ediciones.edicion_id', 'taller_personas.persona_id');
CREATE TRIGGER edicion_costos_referencias BEFORE INSERT OR UPDATE ON edicion_costos FOR EACH ROW
  EXECUTE FUNCTION validar_referencias_empresa('taller_ediciones.edicion_id', 'taller_personas.persona_id');

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['talleres_reglas', 'talleres', 'taller_ediciones', 'edicion_sesiones', 'taller_roles', 'taller_personas', 'edicion_equipo', 'edicion_costos'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual())', t || '_empresa', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO contable_app', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['talleres_reglas', 'talleres', 'taller_ediciones', 'taller_roles', 'taller_personas'] LOOP
    EXECUTE format('CREATE TRIGGER z_auditar AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION auditar()', t);
  END LOOP;
END $$;
