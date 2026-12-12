-- Ajustes del 11-dic, entrega 6 · Notificaciones: un aviso por persona cuando otra le asigna o le escribe algo, y su envío al celular.

CREATE TABLE avisos_usuario (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firma_id uuid NOT NULL REFERENCES firmas(id) ON DELETE CASCADE,
  usuario_id uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  titulo text NOT NULL,
  texto text NOT NULL,
  enlace text NOT NULL,
  creado timestamptz NOT NULL DEFAULT clock_timestamp(),
  push_en timestamptz
);
CREATE INDEX avisos_usuario_idx ON avisos_usuario(usuario_id, creado);
CREATE INDEX avisos_usuario_push_idx ON avisos_usuario(creado) WHERE push_en IS NULL;

-- Los teléfonos y computadoras donde cada persona activó los avisos.
CREATE TABLE push_suscripciones (
  endpoint text PRIMARY KEY CHECK (length(endpoint) <= 1000),
  usuario_id uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  creado timestamptz NOT NULL DEFAULT now()
);

-- Quién está haciendo el cambio, si la operación lo dijo.
CREATE FUNCTION aviso_actor() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.usuario_id', true), '')::uuid
$$;

-- No se avisa a quien hace el cambio, ni a quien no es del equipo.
CREATE FUNCTION poner_aviso(fid uuid, para uuid, actor uuid, titulo text, texto text, enlace text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO avisos_usuario (firma_id, usuario_id, titulo, texto, enlace)
  SELECT fid, para, titulo, left(texto, 200), enlace
   WHERE para IS NOT NULL AND para IS DISTINCT FROM actor
     AND EXISTS (SELECT 1 FROM miembros_firma m WHERE m.firma_id = fid AND m.usuario_id = para)
$$;

CREATE FUNCTION aviso_tarea() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE actor uuid := aviso_actor(); titulo text;
BEGIN
  IF NEW.tipo = 'cronograma' THEN RETURN NULL; END IF;
  IF TG_OP = 'INSERT' THEN
    actor := COALESCE(actor, NEW.creado_por);
    titulo := 'Te asignaron algo en la agenda';
  ELSIF actor IS NULL THEN RETURN NULL;
  ELSIF NEW.responsable_id IS DISTINCT FROM OLD.responsable_id THEN titulo := 'Te asignaron algo en la agenda';
  ELSIF NEW.cancelada AND NOT OLD.cancelada THEN titulo := 'Cancelaron algo de tu agenda';
  ELSE RETURN NULL;
  END IF;
  PERFORM poner_aviso(NEW.firma_id, NEW.responsable_id, actor, titulo, NEW.titulo, '/firma/' || NEW.firma_id || '/auxiliar?dia=' || to_char(NEW.desde, 'YYYY-MM-DD'));
  RETURN NULL;
END $$;
CREATE TRIGGER tareas_aviso AFTER INSERT OR UPDATE OF responsable_id, cancelada ON tareas FOR EACH ROW EXECUTE FUNCTION aviso_tarea();

-- Lo que otra persona escribe o mueve en la agenda de alguien.
CREATE FUNCTION aviso_movimiento() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t tareas; actor uuid := COALESCE(aviso_actor(), NEW.usuario_id);
BEGIN
  SELECT * INTO t FROM tareas WHERE id = NEW.tarea_id;
  PERFORM poner_aviso(t.firma_id, t.responsable_id, actor,
    CASE NEW.que WHEN 'comentario' THEN 'Escribieron en tu agenda' WHEN 'movida' THEN 'Cambiaron la fecha en tu agenda' ELSE 'Cambiaron algo de tu agenda' END,
    t.titulo || COALESCE(': ' || NEW.comentario, ''), '/firma/' || t.firma_id || '/auxiliar?dia=' || to_char(NEW.hasta, 'YYYY-MM-DD'));
  RETURN NULL;
END $$;
CREATE TRIGGER tarea_movimientos_aviso AFTER INSERT ON tarea_movimientos FOR EACH ROW EXECUTE FUNCTION aviso_movimiento();

-- Un trámite o una solicitud a cargo de alguien: cuando se lo ponen y cuando le escriben.
CREATE FUNCTION aviso_tramite() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE fid uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.responsable_id IS NOT DISTINCT FROM OLD.responsable_id THEN RETURN NULL; END IF;
  IF aviso_actor() IS NULL THEN RETURN NULL; END IF;
  SELECT firma_id INTO fid FROM empresas WHERE id = NEW.empresa_id;
  IF TG_TABLE_NAME = 'tramites' THEN
    PERFORM poner_aviso(fid, NEW.responsable_id, aviso_actor(), 'Te pusieron un trámite', to_jsonb(NEW)->>'tipo', '/firma/' || fid || '/tramites/' || NEW.empresa_id || '/' || NEW.id);
  ELSE
    PERFORM poner_aviso(fid, NEW.responsable_id, aviso_actor(), 'Te pusieron una solicitud',
      COALESCE(NULLIF(btrim(to_jsonb(NEW)->>'servicio'), ''), to_jsonb(NEW)->>'descripcion'), '/e/' || NEW.empresa_id || '/solicitudes/' || NEW.id);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER tramites_aviso AFTER INSERT OR UPDATE OF responsable_id ON tramites FOR EACH ROW EXECUTE FUNCTION aviso_tramite();
CREATE TRIGGER solicitudes_aviso AFTER INSERT OR UPDATE OF responsable_id ON solicitudes FOR EACH ROW EXECUTE FUNCTION aviso_tramite();

CREATE FUNCTION aviso_nota() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE fid uuid; para uuid; que text; destino text; actor uuid;
BEGIN
  actor := COALESCE(aviso_actor(), (to_jsonb(NEW)->>'creado_por')::uuid);
  SELECT firma_id INTO fid FROM empresas WHERE id = NEW.empresa_id;
  IF TG_TABLE_NAME = 'notas_tramite' THEN
    SELECT responsable_id, tipo, '/firma/' || fid || '/tramites/' || NEW.empresa_id || '/' || id INTO para, que, destino FROM tramites WHERE id = (to_jsonb(NEW)->>'tramite_id')::uuid;
  ELSE
    SELECT responsable_id, COALESCE(NULLIF(btrim(servicio), ''), descripcion), '/e/' || NEW.empresa_id || '/solicitudes/' || id
      INTO para, que, destino FROM solicitudes WHERE id = (to_jsonb(NEW)->>'solicitud_id')::uuid;
  END IF;
  PERFORM poner_aviso(fid, para, actor, 'Escribieron en algo que tienes a cargo', que || ': ' || NEW.texto, destino);
  RETURN NULL;
END $$;
CREATE TRIGGER notas_tramite_aviso AFTER INSERT ON notas_tramite FOR EACH ROW EXECUTE FUNCTION aviso_nota();
CREATE TRIGGER notas_solicitud_aviso AFTER INSERT ON notas_solicitud FOR EACH ROW EXECUTE FUNCTION aviso_nota();
