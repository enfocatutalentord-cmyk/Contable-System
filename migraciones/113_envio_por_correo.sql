-- Reconstrucción 10a: la bandeja de envíos también manda por correo. El envío queda en la misma lista que los de WhatsApp.
ALTER TABLE mensajes_enviados DROP CONSTRAINT mensajes_enviados_destino_check;
ALTER TABLE mensajes_enviados ADD CONSTRAINT mensajes_enviados_destino_check CHECK (destino IN ('contacto', 'elegir', 'correo'));
ALTER TABLE mensajes_enviados ADD COLUMN correo text CHECK (length(correo) <= 600);

CREATE OR REPLACE FUNCTION gestion_mensaje() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE titulo text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- Deshacer el envío quita también su gestión.
    DELETE FROM gestiones WHERE empresa_id = OLD.empresa_id AND origen = 'mensaje' AND origen_id = OLD.id;
    RETURN NULL;
  END IF;
  SELECT e.titulo INTO titulo FROM enlaces_documento e WHERE e.id = NEW.enlace_id;
  PERFORM anotar_gestion(NEW.empresa_id, (NEW.enviado_en AT TIME ZONE 'America/Santo_Domingo')::date, 'mensaje',
    CASE WHEN NEW.destino = 'correo' THEN 'Correo: ' ELSE 'WhatsApp: ' END || NEW.nombre || COALESCE(' · ' || titulo, '') ||
    CASE WHEN NEW.destino = 'correo' THEN ' (a ' || NEW.correo || ')'
         WHEN NEW.destino = 'contacto' AND NEW.telefono IS NOT NULL THEN ' (al ' || NEW.telefono || ')'
         ELSE ' (chat o grupo elegido)' END,
    'mensaje', NEW.id);
  RETURN NULL;
END $$;
