-- Rediseño por menú, entrega D (30-nov-2026): trámites y responsables. «Responsable de» en cada persona (las tareas le caen solas), lo que
-- se asigna y los recordatorios, y en los trámites el estado de cada paso con sus días de espera, la entrega al cliente y de dónde nacieron.

-- ───── Responsable de ─────
-- A quién le caen las tareas de cada renglón del cronograma, y quién envía al cliente las entregas de los trámites.
ALTER TABLE plantillas_tarea ADD COLUMN responsable_id uuid REFERENCES usuarios(id) ON DELETE SET NULL;
ALTER TABLE firmas ADD COLUMN responsable_entregas_id uuid REFERENCES usuarios(id) ON DELETE SET NULL;

-- ───── Tareas: además de las del cronograma, lo que se asigna, los recordatorios y las entregas por enviar ─────
ALTER TABLE tareas
  ADD COLUMN tipo text NOT NULL DEFAULT 'cronograma' CHECK (tipo IN ('cronograma', 'asignada', 'recordatorio', 'entrega')),
  ADD COLUMN hora time,
  ADD COLUMN creado_por uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  ADD COLUMN tramite_id uuid REFERENCES tramites(id) ON DELETE CASCADE;
CREATE INDEX tareas_tramite_idx ON tareas(tramite_id) WHERE tramite_id IS NOT NULL;

-- ───── Pasos del trámite: su estado y los días de espera antes del siguiente ─────
ALTER TABLE pendientes_tramite
  ADD COLUMN estado text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'en_proceso', 'espera_cliente', 'hecho')),
  ADD COLUMN espera_dias int CHECK (espera_dias BETWEEN 1 AND 365);
-- La tabla tiene la seguridad por empresa forzada: se recorre una por una.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT id FROM empresas LOOP
    PERFORM set_config('app.empresa_id', r.id::text, true);
    UPDATE pendientes_tramite SET estado = 'hecho' WHERE empresa_id = r.id AND hecho;
  END LOOP;
  PERFORM set_config('app.empresa_id', '', true);
END $$;
ALTER TABLE pendientes_tramite ADD CONSTRAINT pendientes_tramite_estado_hecho CHECK (hecho = (estado = 'hecho'));

-- ───── El trámite: de qué solicitud nació, qué documento se entrega y cuándo se entregó ─────
ALTER TABLE tramites
  ADD COLUMN solicitud_id uuid REFERENCES solicitudes(id) ON DELETE SET NULL,
  ADD COLUMN entrega_documento_id uuid REFERENCES documentos(id) ON DELETE SET NULL,
  ADD COLUMN entrega_enviada timestamptz;
-- Lo que ya estaba completado antes de esta entrega se da por entregado: no pide envío.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT id FROM empresas LOOP
    PERFORM set_config('app.empresa_id', r.id::text, true);
    UPDATE tramites SET entrega_enviada = COALESCE(cerrado_en, now()) WHERE empresa_id = r.id AND etapa = 'completado';
  END LOOP;
  PERFORM set_config('app.empresa_id', '', true);
END $$;
-- La solicitud y el documento tienen que ser de la misma empresa que el trámite.
CREATE FUNCTION tramite_misma_empresa() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.solicitud_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM solicitudes WHERE id = NEW.solicitud_id AND empresa_id = NEW.empresa_id) THEN
    RAISE EXCEPTION 'La solicitud es de otro cliente' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.entrega_documento_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM documentos WHERE id = NEW.entrega_documento_id AND empresa_id = NEW.empresa_id AND NOT eliminado) THEN
    RAISE EXCEPTION 'Ese documento no es de este cliente' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tramites_misma_empresa BEFORE INSERT OR UPDATE OF solicitud_id, entrega_documento_id ON tramites
  FOR EACH ROW EXECUTE FUNCTION tramite_misma_empresa();

-- La tarea «enviar la entrega» se marca hecha sola cuando la entrega sale (por el mensaje o marcada a mano), vuelve a quedar pendiente si se
-- deshace el envío y se quita si el trámite se reabre. SECURITY DEFINER: la empresa no escribe en las tareas, que son de la firma.
CREATE FUNCTION tramite_entrega_tarea() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.etapa <> 'completado' THEN
    DELETE FROM tareas WHERE tramite_id = NEW.id AND tipo = 'entrega' AND estado = 'pendiente';
  ELSIF NEW.entrega_enviada IS NOT NULL AND OLD.entrega_enviada IS NULL THEN
    UPDATE tareas SET estado = 'hecha', hecha_por = NULLIF(current_setting('app.usuario_id', true), '')::uuid, hecha_en = now()
     WHERE tramite_id = NEW.id AND tipo = 'entrega' AND estado = 'pendiente';
  ELSIF NEW.entrega_enviada IS NULL AND OLD.entrega_enviada IS NOT NULL THEN
    UPDATE tareas SET estado = 'pendiente', hecha_por = NULL, hecha_en = NULL WHERE tramite_id = NEW.id AND tipo = 'entrega';
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER tramites_entrega AFTER UPDATE OF entrega_enviada, etapa ON tramites FOR EACH ROW EXECUTE FUNCTION tramite_entrega_tarea();

-- ───── Chat: los avisos del sistema pueden llevar a la pantalla que toca ─────
ALTER TABLE chat_mensajes ADD COLUMN enlace text CHECK (enlace IS NULL OR (enlace LIKE '/%' AND enlace NOT LIKE '//%' AND length(enlace) <= 300));

-- ───── Enviar la entrega por WhatsApp con un clic ─────
ALTER TABLE mensajes_enviados DROP CONSTRAINT mensajes_enviados_ref_tipo_check;
ALTER TABLE mensajes_enviados ADD CONSTRAINT mensajes_enviados_ref_tipo_check
  CHECK (ref_tipo IN ('factura', 'cobro', 'propuesta', 'notificacion', 'reporte', 'proyeccion', 'expediente', 'formulario', 'diagnostico', 'tramite', 'cita', 'firma', 'entrega'));

-- Mensaje predeterminado de la entrega (Patricia lo revisa y lo edita en Mensajes predeterminados).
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
          'Buenos días, [nombre]. Le compartimos su factura [número] por RD$[monto], que va adjunta en PDF. Agradecemos remitirnos el comprobante de pago respondiendo este correo.')
  ON CONFLICT (firma_id, clave) DO NOTHING;
$$;
SELECT crear_plantillas_mensaje_extra(id) FROM firmas;
