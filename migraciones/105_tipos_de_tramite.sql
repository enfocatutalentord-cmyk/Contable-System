-- Reconstrucción, entrega 6a: tipos de trámite. La firma define cada tipo (pasos con sus tiempos, qué documento pide cada paso y con qué
-- formato, y qué se le pide al cliente). En los trámites nuevos los pasos van en orden y no se cierran sin su documento.

-- ───── Las plantillas de trámite pasan a ser los tipos ─────
-- pasos: [{ "texto": …, "dia": 3, "espera": 5, "documento": true, "formato": uuid }]. Sin «documento», el paso sí lo pide.
ALTER TABLE plantillas_tramite
  ADD COLUMN requisitos jsonb NOT NULL DEFAULT '[]',                        -- [{ "texto": …, "obligatorio": true }]
  ADD COLUMN mensaje text CHECK (mensaje IS NULL OR length(mensaje) <= 2000), -- para pedir los requisitos; vacío = el predeterminado
  ADD COLUMN activo boolean NOT NULL DEFAULT true;                          -- quitar = esconder
-- Un tipo puede no tener tiempo estimado todavía: se escribe al crear el trámite.
ALTER TABLE plantillas_tramite ALTER COLUMN dias_estimados DROP NOT NULL;

-- «Creación de empresa» arranca con los 9 pasos del manual, sin tiempo estimado, para que la firma los revise.
CREATE FUNCTION crear_tipos_tramite(fid uuid) RETURNS void LANGUAGE sql AS $$
  INSERT INTO plantillas_tramite (firma_id, nombre, institucion, dias_estimados, pasos)
  VALUES (fid, 'Creación de empresa', 'otra', NULL, (
    SELECT jsonb_agg(jsonb_build_object('texto', p.texto, 'dia', NULL) ORDER BY p.n)
      FROM unnest(ARRAY[
        'Nombre comercial en ONAPI (certificado)',
        'Estatutos (por Formalízate o con el formato del sistema)',
        'Acta de asamblea constitutiva y nómina de socios',
        'Registro mercantil',
        'RNC',
        'Oficina Virtual de la DGII',
        'Solicitud de comprobantes (NCF o e-CF)',
        'Registro en TSS y Ministerio de Trabajo (si tendrá empleados)',
        'Cuenta bancaria'
      ]) WITH ORDINALITY AS p(texto, n)))
  ON CONFLICT (firma_id, nombre) DO NOTHING;
$$;
SELECT crear_tipos_tramite(id) FROM firmas;

-- ───── El trámite y sus pasos ─────
-- Los trámites que ya estaban siguen como están (con_reglas = false).
ALTER TABLE tramites ADD COLUMN con_reglas boolean NOT NULL DEFAULT false;

ALTER TABLE pendientes_tramite
  ADD COLUMN pide_documento boolean NOT NULL DEFAULT false,
  ADD COLUMN documento_id uuid REFERENCES documentos(id) ON DELETE SET NULL,
  ADD COLUMN formato_id uuid REFERENCES plantillas_documento(id) ON DELETE SET NULL,  -- el formato de Word con que se prepara
  ADD COLUMN motivo text CHECK (motivo IS NULL OR length(motivo) <= 300);             -- por qué no aplica
-- «No aplica» cuenta como paso cerrado: no vuelve a avisar ni detiene al siguiente.
ALTER TABLE pendientes_tramite DROP CONSTRAINT pendientes_tramite_estado_check;
ALTER TABLE pendientes_tramite ADD CONSTRAINT pendientes_tramite_estado_check
  CHECK (estado IN ('pendiente', 'en_proceso', 'espera_cliente', 'hecho', 'no_aplica'));
ALTER TABLE pendientes_tramite DROP CONSTRAINT pendientes_tramite_estado_hecho;
ALTER TABLE pendientes_tramite ADD CONSTRAINT pendientes_tramite_estado_hecho CHECK (hecho = (estado IN ('hecho', 'no_aplica')));

-- El documento es del mismo cliente; «No aplica» solo lo pone quien autoriza (la aplicación lo marca en la transacción) y con su motivo;
-- en un trámite con reglas, un paso no se cierra antes que los anteriores ni sin el documento que pide.
CREATE FUNCTION paso_de_tramite() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE reglas boolean; antes text;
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
  IF NEW.estado = 'hecho' THEN
    SELECT con_reglas INTO reglas FROM tramites WHERE id = NEW.tramite_id;
    IF reglas THEN
      SELECT p.texto INTO antes FROM pendientes_tramite p
       WHERE p.tramite_id = NEW.tramite_id AND p.id <> NEW.id AND NOT p.hecho AND (p.orden, p.creado) < (NEW.orden, NEW.creado)
       ORDER BY p.orden, p.creado LIMIT 1;
      IF antes IS NOT NULL THEN
        RAISE EXCEPTION 'Los pasos van en orden: primero termina «%»', antes;
      END IF;
      IF NEW.pide_documento AND NEW.documento_id IS NULL THEN
        RAISE EXCEPTION 'Este paso no se cierra sin su documento';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER paso_de_tramite BEFORE INSERT OR UPDATE OF estado, documento_id ON pendientes_tramite
  FOR EACH ROW EXECUTE FUNCTION paso_de_tramite();

-- ───── Lo que se le pide al cliente para el trámite ─────
CREATE TABLE requisitos_tramite (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  tramite_id uuid NOT NULL REFERENCES tramites(id) ON DELETE CASCADE,
  texto text NOT NULL CHECK (length(btrim(texto)) BETWEEN 1 AND 300),
  obligatorio boolean NOT NULL DEFAULT true,
  orden integer NOT NULL DEFAULT 0,
  estado text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'recibido', 'no_aplica')),
  recibido_en timestamptz,
  recibido_por uuid REFERENCES usuarios(id),
  creado timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX requisitos_tramite_idx ON requisitos_tramite(tramite_id, orden);
ALTER TABLE requisitos_tramite ENABLE ROW LEVEL SECURITY;
ALTER TABLE requisitos_tramite FORCE ROW LEVEL SECURITY;
CREATE POLICY requisitos_tramite_empresa ON requisitos_tramite USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
GRANT SELECT, INSERT, UPDATE ON requisitos_tramite TO contable_app;
CREATE TRIGGER z_auditar AFTER INSERT OR UPDATE OR DELETE ON requisitos_tramite FOR EACH ROW EXECUTE FUNCTION auditar();

CREATE FUNCTION requisito_de_su_tramite() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM tramites WHERE id = NEW.tramite_id AND empresa_id = NEW.empresa_id) THEN
    RAISE EXCEPTION 'El trámite es de otro cliente' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER requisito_de_su_tramite BEFORE INSERT OR UPDATE ON requisitos_tramite FOR EACH ROW EXECUTE FUNCTION requisito_de_su_tramite();

-- Un trámite con reglas no se completa con pasos abiertos ni con requisitos obligatorios sin recibir.
CREATE FUNCTION tramite_completo() RETURNS trigger LANGUAGE plpgsql AS $$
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
  RETURN NEW;
END $$;
CREATE TRIGGER tramite_completo BEFORE UPDATE OF etapa, estado ON tramites FOR EACH ROW EXECUTE FUNCTION tramite_completo();

-- ───── El trámite y su solicitud se envían una sola vez ─────
-- Enviada la entrega del último trámite, la solicitud queda entregada; si ese envío se deshace, vuelve a «Completada, por enviar».
-- Reabrir el trámite (deja de estar completado) no deshace lo que ya se entregó.
CREATE FUNCTION tramite_entrega_solicitud() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.solicitud_id IS NULL OR NEW.etapa <> 'completado' THEN
    RETURN NULL;
  END IF;
  IF NEW.entrega_enviada IS NOT NULL AND OLD.entrega_enviada IS NULL THEN
    UPDATE solicitudes SET estado = 'entregada', entregada_en = now()
     WHERE id = NEW.solicitud_id AND estado = 'completada'
       AND NOT EXISTS (SELECT 1 FROM tramites x WHERE x.solicitud_id = NEW.solicitud_id AND x.id <> NEW.id
                          AND (x.etapa <> 'completado' OR (x.entrega_documento_id IS NOT NULL AND x.entrega_enviada IS NULL)));
  ELSIF NEW.entrega_enviada IS NULL AND OLD.entrega_enviada IS NOT NULL THEN
    UPDATE solicitudes SET estado = 'completada', entregada_en = NULL
     WHERE id = NEW.solicitud_id AND estado = 'entregada' AND documento_id = NEW.entrega_documento_id;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER tramites_entrega_solicitud AFTER UPDATE OF entrega_enviada ON tramites FOR EACH ROW EXECUTE FUNCTION tramite_entrega_solicitud();

-- Y al revés: si lo terminado se envía desde la solicitud, el trámite que entrega ese mismo documento queda entregado.
CREATE FUNCTION solicitud_entrega_tramite() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.documento_id IS NULL THEN
    RETURN NULL;
  END IF;
  IF NEW.estado = 'entregada' AND OLD.estado <> 'entregada' THEN
    UPDATE tramites SET entrega_enviada = now(), etapa_avisada = etapa
     WHERE solicitud_id = NEW.id AND etapa = 'completado' AND entrega_enviada IS NULL AND entrega_documento_id = NEW.documento_id;
  ELSIF NEW.estado = 'completada' AND OLD.estado = 'entregada' THEN
    UPDATE tramites SET entrega_enviada = NULL, etapa_avisada = NULL
     WHERE solicitud_id = NEW.id AND entrega_enviada IS NOT NULL AND entrega_documento_id = NEW.documento_id;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER solicitud_entrega_tramite AFTER UPDATE OF estado ON solicitudes FOR EACH ROW EXECUTE FUNCTION solicitud_entrega_tramite();

-- ───── WhatsApp: pedir los requisitos de un trámite ─────
ALTER TABLE mensajes_enviados DROP CONSTRAINT mensajes_enviados_ref_tipo_check;
ALTER TABLE mensajes_enviados ADD CONSTRAINT mensajes_enviados_ref_tipo_check
  CHECK (ref_tipo IN ('factura', 'cobro', 'propuesta', 'notificacion', 'reporte', 'proyeccion', 'expediente', 'formulario', 'diagnostico', 'tramite', 'cita', 'firma', 'entrega', 'pedido', 'entrega_solicitud', 'pedido_tramite'));
