-- Fase 2, entrega 6: «Cargar gasto por foto». La foto de un gasto personal se guarda aparte de los documentos de la empresa: solo la ve quien
-- administra y ve el negocio, y no pasa por el historial de cambios (que copiaría el archivo entero).
CREATE TABLE fotos_personales (
  movimiento_id uuid PRIMARY KEY REFERENCES movimientos_personales(id) ON DELETE CASCADE,
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  nombre text NOT NULL CHECK (length(nombre) BETWEEN 1 AND 200),
  tipo text NOT NULL CHECK (tipo IN ('application/pdf', 'image/jpeg', 'image/png')),
  sha256 text NOT NULL,
  contenido bytea NOT NULL CHECK (octet_length(contenido) <= 5242880),
  creado timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE fotos_personales ENABLE ROW LEVEL SECURITY;
ALTER TABLE fotos_personales FORCE ROW LEVEL SECURITY;
CREATE POLICY fotos_personales_empresa ON fotos_personales USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
GRANT SELECT, INSERT ON fotos_personales TO contable_app;
