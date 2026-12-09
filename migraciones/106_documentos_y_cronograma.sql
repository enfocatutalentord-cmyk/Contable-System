-- Reconstrucción, entrega 6b: el definitivo del trámite y el cronograma que ve el cliente.

-- ───── El definitivo ─────
-- Un trámite que entrega documento no se completa sin él. Hay tipos que no entregan nada (una actualización, una activación).
ALTER TABLE plantillas_tramite ADD COLUMN entrega_documento boolean NOT NULL DEFAULT true;
-- Los trámites que ya estaban siguen como están (pide_definitivo = false).
ALTER TABLE tramites ADD COLUMN pide_definitivo boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION tramite_completo() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
  IF NEW.con_reglas AND ((NEW.etapa = 'completado' AND OLD.etapa <> 'completado') OR (NEW.estado = 'cerrado' AND OLD.estado <> 'cerrado')) THEN
    SELECT count(*) INTO n FROM pendientes_tramite WHERE tramite_id = NEW.id AND NOT hecho;
    IF n = 1 THEN
      RAISE EXCEPTION 'No se puede completar: falta 1 paso por cerrar';
    ELSIF n > 1 THEN
      RAISE EXCEPTION 'No se puede completar: faltan % pasos por cerrar', n;
    END IF;
    SELECT count(*) INTO n FROM requisitos_tramite WHERE tramite_id = NEW.id AND obligatorio AND estado = 'pendiente';
    IF n = 1 THEN
      RAISE EXCEPTION 'No se puede completar: falta 1 requisito obligatorio por recibir';
    ELSIF n > 1 THEN
      RAISE EXCEPTION 'No se puede completar: faltan % requisitos obligatorios por recibir', n;
    END IF;
  END IF;
  IF NEW.pide_definitivo AND NEW.etapa = 'completado' AND NEW.entrega_documento_id IS NULL THEN
    IF OLD.etapa <> 'completado' THEN
      RAISE EXCEPTION 'No se puede completar: falta cargar el definitivo';
    -- Si el documento ya no existe (se está borrando el cliente), no se detiene el borrado.
    ELSIF OLD.entrega_documento_id IS NOT NULL AND EXISTS (SELECT 1 FROM documentos WHERE id = OLD.entrega_documento_id) THEN
      RAISE EXCEPTION 'Un trámite completado no se queda sin su definitivo: reábrelo primero';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER tramite_completo ON tramites;
CREATE TRIGGER tramite_completo BEFORE UPDATE OF etapa, estado, entrega_documento_id ON tramites FOR EACH ROW EXECUTE FUNCTION tramite_completo();

-- ───── El cronograma que ve el cliente ─────
-- Enlace sin cuenta, de 30 días y que se puede retirar, como los demás (solo se guarda su huella).
ALTER TABLE enlaces_documento DROP CONSTRAINT enlaces_documento_tipo_check;
ALTER TABLE enlaces_documento ADD CONSTRAINT enlaces_documento_tipo_check
  CHECK (tipo IN ('factura', 'propuesta', 'documento', 'reporte', 'proyeccion', 'diagnostico', 'iguala', 'cronograma'));
ALTER TABLE mensajes_enviados DROP CONSTRAINT mensajes_enviados_ref_tipo_check;
ALTER TABLE mensajes_enviados ADD CONSTRAINT mensajes_enviados_ref_tipo_check
  CHECK (ref_tipo IN ('factura', 'cobro', 'propuesta', 'notificacion', 'reporte', 'proyeccion', 'expediente', 'formulario', 'diagnostico', 'tramite', 'cita', 'firma', 'entrega', 'pedido', 'entrega_solicitud', 'pedido_tramite', 'cronograma'));

-- Mensaje predeterminado del cronograma (Patricia lo revisa y lo edita en Mensajes predeterminados).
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
          'Buenos días, [nombre]. Lo que nos pidió, «[servicio]», ya está listo. Aquí puede verlo: [enlace]. El enlace vence en 30 días. Cualquier duda, con gusto le atendemos. -- Empire Tax & Legal'),
         (fid, 'cronograma_tramite', 32, 'Cronograma del trámite',
          'Buenos días, [nombre]. En este enlace puede ver en qué paso va su trámite «[trámite]» y cuándo se lo entregamos: [enlace]. El enlace vence en 30 días. -- Empire Tax & Legal')
  ON CONFLICT (firma_id, clave) DO NOTHING;
$$;
SELECT crear_plantillas_mensaje_extra(id) FROM firmas;
