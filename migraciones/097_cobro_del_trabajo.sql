-- Reconstrucción, entrega 3d: cómo se cobra cada trabajo. «iguala» = va incluido y no se factura; «aparte» = se factura.
-- Vacío = todavía no se ha dicho (se comporta como antes).
ALTER TABLE solicitudes ADD COLUMN cobro text CHECK (cobro IN ('iguala', 'aparte'));

-- Un trámite que no nació de una solicitud puede cobrarse: se le crea la suya y quedan ligados.
ALTER TABLE solicitudes DROP CONSTRAINT solicitudes_origen_check;
ALTER TABLE solicitudes ADD CONSTRAINT solicitudes_origen_check CHECK (origen IN ('formulario', 'whatsapp', 'escrito', 'llamada', 'app', 'tramite'));
GRANT UPDATE (solicitud_id) ON tramites TO contable_app;
