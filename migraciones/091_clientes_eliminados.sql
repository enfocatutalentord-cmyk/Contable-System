-- Rediseño por menú, pendientes del plan: un cliente sin facturas, documentos ni otro registro de trabajo se puede eliminar. Su historial se
-- borra con él, así que aquí queda quién lo eliminó y cuándo. Tabla de la firma (sin RLS; siempre filtrada por firma_id).
CREATE TABLE clientes_eliminados (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firma_id     uuid NOT NULL REFERENCES firmas(id) ON DELETE CASCADE,
  empresa_id   uuid NOT NULL,
  nombre       text NOT NULL,
  rnc          text,
  eliminado_por uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  eliminado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX clientes_eliminados_firma ON clientes_eliminados (firma_id, eliminado_en DESC);
