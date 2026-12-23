-- Rediseño, entrega 11: factura del anticipo y factura final que lo resta.
-- `anticipo_de` es el trabajo o la propuesta por la que se facturó el anticipo (la solicitud vive en otra empresa: sin llave foránea).
ALTER TABLE facturas ADD COLUMN anticipo_de uuid, ADD COLUMN anticipo_factura_id uuid REFERENCES facturas(id);
-- Lo que la línea de la factura final rebaja porque ya se facturó como anticipo.
ALTER TABLE lineas_factura ADD COLUMN anticipo numeric(18,2) NOT NULL DEFAULT 0 CHECK (anticipo >= 0);
-- Un solo anticipo vigente por trabajo, y una sola factura final por anticipo.
CREATE UNIQUE INDEX facturas_anticipo_unico ON facturas (empresa_id, anticipo_de) WHERE anticipo_de IS NOT NULL AND NOT anulada;
CREATE UNIQUE INDEX facturas_final_unica ON facturas (anticipo_factura_id) WHERE anticipo_factura_id IS NOT NULL AND NOT anulada;
ALTER TABLE propuestas ADD COLUMN motivo_rechazo text;
-- Una solicitud también puede abrirse al aceptar una propuesta.
ALTER TABLE solicitudes DROP CONSTRAINT solicitudes_origen_check;
ALTER TABLE solicitudes ADD CONSTRAINT solicitudes_origen_check CHECK (origen IN ('formulario', 'whatsapp', 'escrito', 'llamada', 'app', 'tramite', 'agenda', 'propuesta'));
