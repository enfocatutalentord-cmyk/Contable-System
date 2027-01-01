-- Fase 3, entrega 15: interesados, inscripciones y abonos de los talleres. Solo agrega; todo es de la empresa que factura (Empire).

-- El precio del taller es lo que la persona paga: con el ITBIS adentro, o exento (lo confirma la contadora).
ALTER TABLE talleres_reglas ADD COLUMN itbis text NOT NULL DEFAULT 'incluido' CHECK (itbis IN ('incluido', 'exento'));

-- La persona (el respaldo permanente del estudiante).
CREATE TABLE taller_contactos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  nombre text NOT NULL CHECK (length(btrim(nombre)) BETWEEN 2 AND 120),
  telefono text CHECK (length(telefono) <= 30),
  email text CHECK (length(email) <= 160),
  cedula text CHECK (cedula ~ '^(\d{9}|\d{11})$'),
  tiene_negocio boolean NOT NULL DEFAULT false,
  negocio_nombre text CHECK (length(negocio_nombre) <= 120),
  negocio_rnc text CHECK (negocio_rnc ~ '^(\d{9}|\d{11})$'),
  cliente_id uuid REFERENCES clientes(id) ON DELETE SET NULL,      -- a quién se le factura en Empire
  firma_cliente_id uuid REFERENCES empresas(id) ON DELETE SET NULL, -- si pasó a cliente de Empire
  creado timestamptz NOT NULL DEFAULT now()
);

-- El camino de una persona en un taller. «Reservó» e «inscrito» no se guardan: salen de lo que ha pagado.
CREATE TABLE taller_inscripciones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  contacto_id uuid NOT NULL REFERENCES taller_contactos(id) ON DELETE CASCADE,
  taller_id uuid REFERENCES talleres(id),
  edicion_id uuid REFERENCES taller_ediciones(id),
  pide text CHECK (length(pide) <= 300), -- un taller que todavía no existe
  modalidad text CHECK (modalidad IN ('virtual', 'presencial', 'personalizado')),
  estado text NOT NULL DEFAULT 'nuevo' CHECK (estado IN ('nuevo', 'contactado', 'no_interesado')),
  motivo text CHECK (length(motivo) <= 300),
  origen text NOT NULL DEFAULT 'manual' CHECK (origen IN ('manual', 'web')),
  precio numeric(18,2) NOT NULL DEFAULT 0 CHECK (precio >= 0),
  empresa_nombre text CHECK (length(empresa_nombre) <= 120), -- cuando quien inscribe es una empresa
  empresa_rnc text CHECK (empresa_rnc ~ '^(\d{9}|\d{11})$'),
  creado timestamptz NOT NULL DEFAULT now(),
  creado_por uuid REFERENCES usuarios(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX taller_inscripciones_unica ON taller_inscripciones (contacto_id, edicion_id) WHERE edicion_id IS NOT NULL;
CREATE INDEX taller_inscripciones_edicion ON taller_inscripciones (edicion_id);

-- Cada reserva o abono tiene su factura; su cobro es el de siempre.
CREATE TABLE taller_pagos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  inscripcion_id uuid NOT NULL REFERENCES taller_inscripciones(id),
  factura_id uuid NOT NULL UNIQUE REFERENCES facturas(id),
  creado timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX taller_pagos_inscripcion ON taller_pagos (inscripcion_id);

CREATE TRIGGER taller_contactos_referencias BEFORE INSERT OR UPDATE ON taller_contactos FOR EACH ROW
  EXECUTE FUNCTION validar_referencias_empresa('clientes.cliente_id');
CREATE TRIGGER taller_inscripciones_referencias BEFORE INSERT OR UPDATE ON taller_inscripciones FOR EACH ROW
  EXECUTE FUNCTION validar_referencias_empresa('taller_contactos.contacto_id', 'talleres.taller_id', 'taller_ediciones.edicion_id');
CREATE TRIGGER taller_pagos_referencias BEFORE INSERT OR UPDATE ON taller_pagos FOR EACH ROW
  EXECUTE FUNCTION validar_referencias_empresa('taller_inscripciones.inscripcion_id', 'facturas.factura_id');

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['taller_contactos', 'taller_inscripciones', 'taller_pagos'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual())', t || '_empresa', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO contable_app', t);
    EXECUTE format('CREATE TRIGGER z_auditar AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION auditar()', t);
  END LOOP;
END $$;

-- Mensaje de WhatsApp para un interesado.
CREATE OR REPLACE FUNCTION crear_plantillas_mensaje_talleres(fid uuid) RETURNS void LANGUAGE sql AS $$
  INSERT INTO plantillas_mensaje (firma_id, clave, orden, nombre, texto)
  VALUES (fid, 'info_taller', 40, 'Talleres: información del taller',
          E'Hola, [nombre]. Le compartimos la información de «[servicio]»:\n[detalle]\nSi desea reservar su cupo, nos avisa y le indicamos cómo. -- Laboratorio de Imperios, Empire Tax & Legal')
  ON CONFLICT (firma_id, clave) DO NOTHING;
$$;
SELECT crear_plantillas_mensaje_talleres(id) FROM firmas;
