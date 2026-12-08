-- Reconstrucción, entrega 5b: tipos de solicitud. Cada tipo sabe a quién le toca, qué requisitos pide y con qué mensaje; una solicitud con
-- tipo no se completa sin su documento y, completada, se le envía al cliente con un clic.

-- Los tipos son de la firma (los crea una administradora); la aplicación los lee y escribe filtrando siempre por la firma.
CREATE TABLE tipos_solicitud (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firma_id uuid NOT NULL REFERENCES firmas(id) ON DELETE CASCADE,
  nombre text NOT NULL CHECK (length(btrim(nombre)) BETWEEN 3 AND 120),
  responsable_id uuid REFERENCES usuarios(id) ON DELETE SET NULL,          -- quién la trabaja
  servicio_id uuid,                                                        -- del catálogo de la empresa que factura, para el precio
  plantilla_id uuid REFERENCES plantillas_documento(id) ON DELETE SET NULL,  -- el formato de Word que se ofrece primero
  requisitos jsonb NOT NULL DEFAULT '[]',                                  -- [{ "texto": …, "obligatorio": true }]
  mensaje text CHECK (mensaje IS NULL OR length(mensaje) <= 2000),          -- para pedir los requisitos; vacío = el predeterminado
  activo boolean NOT NULL DEFAULT true,                                    -- quitar = esconder
  creado_por uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  creado timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX tipos_solicitud_nombre ON tipos_solicitud (firma_id, lower(btrim(nombre))) WHERE activo;

ALTER TABLE solicitudes
  ADD COLUMN tipo_solicitud_id uuid REFERENCES tipos_solicitud(id),
  ADD COLUMN documento_id uuid REFERENCES documentos(id) ON DELETE SET NULL,  -- el documento terminado
  ADD COLUMN completada_en timestamptz;
-- «Completada»: el documento está listo y falta enviárselo al cliente. «Entregada» sigue siendo que ya le llegó.
ALTER TABLE solicitudes DROP CONSTRAINT solicitudes_estado_check;
ALTER TABLE solicitudes ADD CONSTRAINT solicitudes_estado_check
  CHECK (estado IN ('recibida', 'cotizada', 'en_proceso', 'completada', 'entregada', 'descartada'));

-- El tipo es de la firma del cliente y el documento es de ese mismo cliente. SECURITY DEFINER: la empresa no lee los tipos.
CREATE FUNCTION solicitud_tipo_y_documento() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.tipo_solicitud_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM tipos_solicitud t JOIN empresas e ON e.firma_id = t.firma_id WHERE t.id = NEW.tipo_solicitud_id AND e.id = NEW.empresa_id) THEN
    RAISE EXCEPTION 'Ese tipo de solicitud no es de esta firma' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.documento_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.documento_id IS DISTINCT FROM OLD.documento_id) AND NOT EXISTS (
       SELECT 1 FROM documentos d WHERE d.id = NEW.documento_id AND d.empresa_id = NEW.empresa_id AND NOT d.eliminado) THEN
    RAISE EXCEPTION 'Ese documento no es de este cliente' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER solicitud_tipo_y_documento BEFORE INSERT OR UPDATE OF tipo_solicitud_id, documento_id ON solicitudes
  FOR EACH ROW EXECUTE FUNCTION solicitud_tipo_y_documento();

-- Una solicitud con tipo no se completa ni se entrega sin su documento.
CREATE FUNCTION solicitud_con_documento() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.tipo_solicitud_id IS NOT NULL AND NEW.estado IN ('completada', 'entregada') AND OLD.estado IS DISTINCT FROM NEW.estado AND NEW.documento_id IS NULL THEN
    RAISE EXCEPTION 'No se puede completar: falta cargar el documento terminado';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER solicitud_con_documento BEFORE UPDATE OF estado ON solicitudes FOR EACH ROW EXECUTE FUNCTION solicitud_con_documento();

-- Los requisitos obligatorios se piden antes de completar, igual que antes de entregar.
CREATE OR REPLACE FUNCTION solicitud_requisitos_pendientes() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE n integer; verbo text;
BEGIN
  IF NEW.estado IN ('completada', 'entregada') AND OLD.estado NOT IN ('completada', 'entregada') THEN
    SELECT count(*) INTO n FROM requisitos_solicitud WHERE solicitud_id = NEW.id AND obligatorio AND estado = 'pendiente';
    IF n > 0 THEN
      verbo := CASE NEW.estado WHEN 'completada' THEN 'completar' ELSE 'entregar' END;
      IF n = 1 THEN
        RAISE EXCEPTION 'No se puede %: falta 1 requisito obligatorio por recibir', verbo;
      END IF;
      RAISE EXCEPTION 'No se puede %: faltan % requisitos obligatorios por recibir', verbo, n;
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- ───── La solicitud en la agenda ─────
-- La tarea de quien la trabaja y la de quien la envía llevan su solicitud y se cierran solas.
ALTER TABLE tareas ADD COLUMN solicitud_id uuid REFERENCES solicitudes(id) ON DELETE CASCADE;
CREATE INDEX tareas_solicitud_idx ON tareas(solicitud_id) WHERE solicitud_id IS NOT NULL;

CREATE FUNCTION solicitud_tareas() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE u uuid := NULLIF(current_setting('app.usuario_id', true), '')::uuid;
BEGIN
  IF NEW.estado = OLD.estado THEN
    RETURN NULL;
  END IF;
  -- Trabajarla: hecha al completarse; vuelve si se reabre.
  IF NEW.estado IN ('completada', 'entregada', 'descartada') THEN
    UPDATE tareas SET estado = 'hecha', hecha_por = u, hecha_en = now() WHERE solicitud_id = NEW.id AND tipo <> 'entrega' AND estado <> 'hecha';
  ELSIF OLD.estado IN ('completada', 'entregada', 'descartada') THEN
    UPDATE tareas SET estado = 'pendiente', hecha_por = NULL, hecha_en = NULL WHERE solicitud_id = NEW.id AND tipo <> 'entrega';
    DELETE FROM tareas WHERE solicitud_id = NEW.id AND tipo = 'entrega' AND estado <> 'hecha';
  END IF;
  -- Enviarla: hecha al entregarse; vuelve si se deshace el envío.
  IF NEW.estado IN ('entregada', 'descartada') THEN
    UPDATE tareas SET estado = 'hecha', hecha_por = u, hecha_en = now() WHERE solicitud_id = NEW.id AND tipo = 'entrega' AND estado <> 'hecha';
  ELSIF NEW.estado = 'completada' AND OLD.estado = 'entregada' THEN
    UPDATE tareas SET estado = 'pendiente', hecha_por = NULL, hecha_en = NULL WHERE solicitud_id = NEW.id AND tipo = 'entrega';
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER solicitudes_tareas AFTER UPDATE OF estado ON solicitudes FOR EACH ROW EXECUTE FUNCTION solicitud_tareas();

-- ───── WhatsApp: pedir los requisitos y enviar lo terminado ─────
ALTER TABLE mensajes_enviados DROP CONSTRAINT mensajes_enviados_ref_tipo_check;
ALTER TABLE mensajes_enviados ADD CONSTRAINT mensajes_enviados_ref_tipo_check
  CHECK (ref_tipo IN ('factura', 'cobro', 'propuesta', 'notificacion', 'reporte', 'proyeccion', 'expediente', 'formulario', 'diagnostico', 'tramite', 'cita', 'firma', 'entrega', 'pedido', 'entrega_solicitud'));

-- Mensaje predeterminado de la entrega de una solicitud (Patricia lo revisa y lo edita en Mensajes predeterminados).
CREATE OR REPLACE FUNCTION crear_plantillas_mensaje_extra(fid uuid) RETURNS void LANGUAGE sql AS $$
  INSERT INTO plantillas_mensaje (firma_id, clave, orden, nombre, texto)
  VALUES (fid, 'solicitud_servicio', 25, 'Solicitud de servicio',
          'Buenos días, [nombre]. Para atender su solicitud, complete este formulario con lo que necesita y para cuándo: [enlace]. Con eso le preparamos la cotización. -- Empire Tax & Legal'),
         (fid, 'requisitos_servicio', 26, 'Requisitos del servicio',
          E'Buenos días, [nombre]. Para avanzar con [servicio] necesitamos que nos envíe lo siguiente:\n[requisitos]\nEn cuanto lo tengamos, empezamos. -- Empire Tax & Legal'),
         (fid, 'estado_tramite', 27, 'Estado del trámite',
          'Buenos días, [nombre]. Le contamos cómo va su trámite «[trámite]»: [estado]. [detalle] Cualquier duda, con gusto le atendemos. -- Empire Tax & Legal'),
         (fid, 'firma_documento', 28, 'Firma de documento',
          'Buenos días, [nombre]. Le enviamos «[documento]» para su firma. Puede leerlo y firmarlo desde su celular en este enlace: [enlace]. El enlace vence en 7 días. -- Empire Tax & Legal'),
         (fid, 'entrega_tramite', 29, 'Entrega de trámite',
          'Buenos días, [nombre]. Su trámite «[trámite]» está listo. Aquí puede ver el documento: [enlace]. El enlace vence en 30 días. Cualquier duda, con gusto le atendemos. -- Empire Tax & Legal'),
         (fid, 'correo_factura', 30, 'Correo: envío de factura',
          'Buenos días, [nombre]. Le compartimos su factura [número] por RD$[monto], que va adjunta en PDF. Agradecemos remitirnos el comprobante de pago respondiendo este correo.'),
         (fid, 'entrega_solicitud', 31, 'Entrega de solicitud',
          'Buenos días, [nombre]. Lo que nos pidió, «[servicio]», ya está listo. Aquí puede verlo: [enlace]. El enlace vence en 30 días. Cualquier duda, con gusto le atendemos. -- Empire Tax & Legal')
  ON CONFLICT (firma_id, clave) DO NOTHING;
$$;
SELECT crear_plantillas_mensaje_extra(id) FROM firmas;
