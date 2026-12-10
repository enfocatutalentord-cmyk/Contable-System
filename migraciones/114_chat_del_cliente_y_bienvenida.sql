-- Reconstrucción 10c: el chat de cada cliente con la firma, y la bienvenida con los documentos que el cliente nuevo debe aportar.

-- Una conversación por cliente. Cada empresa solo ve la suya (reglas por empresa) y los mensajes no se cambian ni se borran.
CREATE TABLE chat_cliente (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  autor_id uuid NOT NULL REFERENCES usuarios(id),
  autor text NOT NULL,  -- el nombre al escribir: cada lado lo lee sin necesitar la ficha de la otra persona
  de_equipo boolean NOT NULL,
  texto text NOT NULL CHECK (length(btrim(texto)) BETWEEN 1 AND 2000),
  creado timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX chat_cliente_idx ON chat_cliente(empresa_id, creado);
ALTER TABLE chat_cliente ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_cliente FORCE ROW LEVEL SECURITY;
CREATE POLICY chat_cliente_empresa ON chat_cliente USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
GRANT SELECT, INSERT ON chat_cliente TO contable_app;

-- Hasta dónde leyó cada persona (para avisar de lo nuevo).
CREATE TABLE chat_cliente_lecturas (
  usuario_id uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  leido_hasta timestamptz NOT NULL,
  PRIMARY KEY (usuario_id, empresa_id)
);
ALTER TABLE chat_cliente_lecturas ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_cliente_lecturas FORCE ROW LEVEL SECURITY;
CREATE POLICY chat_cliente_lecturas_empresa ON chat_cliente_lecturas USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
GRANT SELECT, INSERT, UPDATE ON chat_cliente_lecturas TO contable_app;

-- La lista de documentos de la bienvenida, uno por línea, según a quién le toca. Es de la firma.
CREATE TABLE bienvenida_documentos (
  firma_id uuid NOT NULL REFERENCES firmas(id) ON DELETE CASCADE,
  para text NOT NULL CHECK (para IN ('todos', 'prospecto', 'fisica', 'juridica')),
  lista text NOT NULL CHECK (length(lista) <= 3000),
  PRIMARY KEY (firma_id, para)
);
