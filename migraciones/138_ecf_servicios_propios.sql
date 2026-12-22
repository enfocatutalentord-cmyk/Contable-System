-- Servicios propios de factura electrónica que la DGII pide en la postulación de Facturador Electrónico (Paso 1):
-- autenticación (semilla y token), recepción de e-CF de otros emisores y aprobación comercial.
-- Son tablas de la plataforma: solo las usa el servidor con la conexión dueña (no se dan al rol de la app).

-- Semillas entregadas a quien pide autenticarse: de un solo uso y de corta vida.
CREATE TABLE ecf_semillas (
  valor text PRIMARY KEY,
  creada_en timestamptz NOT NULL DEFAULT now(),
  usada_en timestamptz
);
CREATE INDEX ecf_semillas_creada ON ecf_semillas (creada_en);

-- Permisos de acceso (token) entregados al cambiar una semilla firmada. Solo se guarda el hash.
CREATE TABLE ecf_tokens (
  hash text PRIMARY KEY,
  identificacion text,                 -- RNC, cédula o pasaporte del certificado que firmó
  titular text,
  creado_en timestamptz NOT NULL DEFAULT now(),
  expira_en timestamptz NOT NULL
);
CREATE INDEX ecf_tokens_expira ON ecf_tokens (expira_en);

-- e-CF recibidos de otros emisores (somos el comprador). Un mismo e-NCF del mismo emisor no se repite.
CREATE TABLE ecf_recibidos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid REFERENCES empresas(id) ON DELETE CASCADE,
  rnc_emisor text,
  rnc_comprador text,
  encf text,
  estado int NOT NULL CHECK (estado IN (0, 1)),              -- 0 recibido, 1 no recibido
  motivo int CHECK (motivo IN (1, 2, 3, 4)),                 -- 1 especificación, 2 firma, 3 duplicado, 4 comprador no corresponde
  xml text,
  acuse text,                                                -- ARECF firmado que se devolvió
  recibido_en timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ecf_recibidos_unico ON ecf_recibidos (empresa_id, rnc_emisor, encf) WHERE estado = 0;
CREATE INDEX ecf_recibidos_empresa ON ecf_recibidos (empresa_id, recibido_en DESC);

-- Aprobaciones o rechazos comerciales que nos mandan los compradores de lo que emitimos.
CREATE TABLE ecf_aprobaciones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  rnc_emisor text NOT NULL,
  rnc_comprador text NOT NULL,
  encf text NOT NULL,
  estado int NOT NULL CHECK (estado IN (1, 2)),              -- 1 aceptado, 2 rechazado
  motivo text,
  xml text NOT NULL,
  recibido_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ecf_aprobaciones_empresa ON ecf_aprobaciones (empresa_id, recibido_en DESC);
