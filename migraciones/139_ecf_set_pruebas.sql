-- Set de pruebas de la certificación de la DGII (portal CerteCF, Paso 2): los casos del Excel que baja el portal, ya armados y firmados.
-- Parte 1: leer el Excel, armar y firmar cada caso. El envío a CerteCF y su resultado llegan en la parte 2 (track_id, estado, mensaje).
CREATE TABLE ecf_set_pruebas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  caso text NOT NULL,                       -- «RNCE320000000006», como viene en la hoja
  clase text NOT NULL CHECK (clase IN ('ecf', 'rfce')),
  tipo text NOT NULL,
  encf text NOT NULL CHECK (encf ~ '^E\d{12}$'),
  monto_total text,
  archivo text NOT NULL,
  xml text NOT NULL,                        -- firmado: no se altera
  codigo_seguridad text NOT NULL,
  avisos text[] NOT NULL DEFAULT '{}',
  estado text NOT NULL DEFAULT 'generado' CHECK (estado IN ('generado', 'enviado', 'aceptado', 'rechazado', 'error')),
  track_id text,
  mensaje text,
  creado_por uuid NOT NULL REFERENCES usuarios(id),
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz
);
CREATE UNIQUE INDEX ecf_set_pruebas_caso ON ecf_set_pruebas (empresa_id, clase, encf);
ALTER TABLE ecf_set_pruebas ENABLE ROW LEVEL SECURITY;
ALTER TABLE ecf_set_pruebas FORCE ROW LEVEL SECURITY;
CREATE POLICY ecf_set_pruebas_empresa ON ecf_set_pruebas USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
GRANT SELECT, INSERT, UPDATE, DELETE ON ecf_set_pruebas TO contable_app;
