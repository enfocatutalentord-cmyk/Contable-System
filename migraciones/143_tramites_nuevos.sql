-- Rediseño de la firma, entrega 5 · Trámites: pasos que se editan en cualquier momento, estados como los de las solicitudes, tiempo dedicado y
-- el nombre provisional que se vuelve cliente solo.

-- ───── Pasos: cada uno con su responsable y sus notas; se agregan, se quitan y se mueven ─────
ALTER TABLE pendientes_tramite
  ADD COLUMN responsable_id uuid REFERENCES usuarios(id),
  ADD COLUMN notas text CHECK (notas IS NULL OR length(notas) <= 1000);
GRANT DELETE ON pendientes_tramite TO contable_app;

-- El documento de un paso es opcional y los pasos se cierran en el orden que haga falta. Queda: el documento es del mismo cliente y
-- «No aplica» solo lo pone quien autoriza, con su motivo.
CREATE OR REPLACE FUNCTION paso_de_tramite() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.documento_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.documento_id IS DISTINCT FROM OLD.documento_id) AND NOT EXISTS (
       SELECT 1 FROM documentos d WHERE d.id = NEW.documento_id AND d.empresa_id = NEW.empresa_id AND NOT d.eliminado) THEN
    RAISE EXCEPTION 'Ese documento no es de este cliente' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.estado = OLD.estado THEN
    RETURN NEW;
  END IF;
  IF NEW.estado = 'no_aplica' THEN
    IF current_setting('app.paso_no_aplica', true) IS DISTINCT FROM '1' THEN
      RAISE EXCEPTION 'Solo quien autoriza puede marcar un paso como «No aplica»';
    END IF;
    IF length(btrim(COALESCE(NEW.motivo, ''))) < 3 THEN
      RAISE EXCEPTION 'Escribe por qué ese paso no aplica';
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- ───── Estados nuevos: esperando al cliente, descartado por el cliente y cancelado por la firma ─────
ALTER TABLE tramites DROP CONSTRAINT tramites_etapa_check;
ALTER TABLE tramites ADD CONSTRAINT tramites_etapa_check
  CHECK (etapa IN ('pendiente', 'en_proceso', 'en_espera', 'esperando', 'completado', 'descartado', 'cancelado'));
ALTER TABLE tramites ADD COLUMN notas text CHECK (notas IS NULL OR length(notas) <= 2000);

-- Las reglas de completar valen solo al completar: descartar o cancelar no pide pasos ni definitivo.
CREATE OR REPLACE FUNCTION tramite_completo() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
  IF NEW.con_reglas AND NEW.etapa = 'completado' AND OLD.etapa <> 'completado' THEN
    SELECT count(*) INTO n FROM pendientes_tramite WHERE tramite_id = NEW.id AND NOT hecho;
    IF n = 1 THEN
      RAISE EXCEPTION 'No se puede completar: falta 1 paso por cerrar (márcalo o quítalo)';
    ELSIF n > 1 THEN
      RAISE EXCEPTION 'No se puede completar: faltan % pasos por cerrar (márcalos o quítalos)', n;
    END IF;
    SELECT count(*) INTO n FROM requisitos_tramite WHERE tramite_id = NEW.id AND obligatorio AND estado = 'pendiente';
    IF n = 1 THEN
      RAISE EXCEPTION 'No se puede completar: falta 1 requisito obligatorio por recibir';
    ELSIF n > 1 THEN
      RAISE EXCEPTION 'No se puede completar: faltan % requisitos obligatorios por recibir', n;
    END IF;
    IF EXISTS (SELECT 1 FROM empresas WHERE id = NEW.empresa_id AND nombre_provisional) AND NEW.crea_empresa THEN
      RAISE EXCEPTION 'No se puede completar: falta el nombre definitivo de la empresa';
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

-- Un trámite descartado o cancelado no detiene la entrega de su solicitud.
CREATE OR REPLACE FUNCTION tramite_entrega_solicitud() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.solicitud_id IS NULL OR NEW.etapa <> 'completado' THEN
    RETURN NULL;
  END IF;
  IF NEW.entrega_enviada IS NOT NULL AND OLD.entrega_enviada IS NULL THEN
    UPDATE solicitudes SET estado = 'entregada', entregada_en = now()
     WHERE id = NEW.solicitud_id AND estado = 'completada'
       AND NOT EXISTS (SELECT 1 FROM tramites x WHERE x.solicitud_id = NEW.solicitud_id AND x.id <> NEW.id
                          AND (x.etapa NOT IN ('completado', 'descartado', 'cancelado') OR (x.etapa = 'completado' AND x.entrega_documento_id IS NOT NULL AND x.entrega_enviada IS NULL)));
  ELSIF NEW.entrega_enviada IS NULL AND OLD.entrega_enviada IS NOT NULL THEN
    UPDATE solicitudes SET estado = 'completada', entregada_en = NULL
     WHERE id = NEW.solicitud_id AND estado = 'entregada' AND documento_id = NEW.entrega_documento_id;
  END IF;
  RETURN NULL;
END $$;

-- ───── La plantilla puede traer el servicio del catálogo con que se cobra (es un servicio de la empresa que factura) ─────
ALTER TABLE plantillas_tramite ADD COLUMN servicio_id uuid;

-- ───── Tiempo dedicado también en los trámites ─────
ALTER TABLE tiempos_solicitud ALTER COLUMN solicitud_id DROP NOT NULL;
ALTER TABLE tiempos_solicitud ADD COLUMN tramite_id uuid REFERENCES tramites(id) ON DELETE CASCADE;
ALTER TABLE tiempos_solicitud ADD CONSTRAINT tiempos_de_algo CHECK (num_nonnulls(solicitud_id, tramite_id) = 1);
CREATE INDEX tiempos_tramite_idx ON tiempos_solicitud(tramite_id) WHERE tramite_id IS NOT NULL;

-- ───── Con RNC y nombre definitivo, la empresa que se estaba creando pasa a ser cliente sola ─────
CREATE FUNCTION empresa_constituida() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.estado_cliente = 'prospecto' AND NEW.estado_cliente = 'prospecto' AND NOT NEW.nombre_provisional AND NEW.rnc IS NOT NULL
     AND EXISTS (SELECT 1 FROM tramites t WHERE t.empresa_id = NEW.id AND t.crea_empresa AND t.etapa NOT IN ('descartado', 'cancelado')) THEN
    NEW.estado_cliente := 'activo';
    NEW.paso_a_cliente := now();
    NEW.tipo_cliente := COALESCE(NEW.tipo_cliente, 'por_trabajo');
    -- Se avisa a las administradoras para que completen lo que falte de su ficha.
    PERFORM poner_aviso(NEW.firma_id, m.usuario_id, aviso_actor(), 'Nuevo cliente: completa sus datos', NEW.nombre, '/e/' || NEW.id || '/empresa')
       FROM miembros_firma m WHERE m.firma_id = NEW.firma_id AND m.administrador;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER empresa_constituida BEFORE UPDATE OF rnc, nombre_provisional ON empresas FOR EACH ROW EXECUTE FUNCTION empresa_constituida();
