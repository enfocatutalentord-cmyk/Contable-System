-- Rediseño del 21-dic-2026, entrega 6 · Notificaciones, Bandeja de envío y Por aprobar. No borra nada.

-- Cada recordatorio (cita que empieza, lo que vence hoy) sale una sola vez por persona.
ALTER TABLE avisos_usuario ADD COLUMN clave text;
-- El contador de la campanita: lo que la persona todavía no ha visto.
ALTER TABLE avisos_usuario ADD COLUMN leido_en timestamptz;
UPDATE avisos_usuario SET leido_en = now();
CREATE UNIQUE INDEX avisos_usuario_clave ON avisos_usuario(usuario_id, clave) WHERE clave IS NOT NULL;

-- «Enviar a aprobación» en las fichas de trabajo, y «rechazar» además de devolver.
ALTER TABLE aprobaciones DROP CONSTRAINT aprobaciones_tipo_check;
ALTER TABLE aprobaciones ADD CONSTRAINT aprobaciones_tipo_check CHECK (tipo IN ('factura', 'compra', 'accion', 'solicitud', 'tramite', 'tarea'));
ALTER TABLE aprobaciones DROP CONSTRAINT aprobaciones_estado_check;
ALTER TABLE aprobaciones ADD CONSTRAINT aprobaciones_estado_check CHECK (estado IN ('pendiente', 'devuelta', 'aprobada', 'cancelada', 'rechazada'));
ALTER TABLE aprobaciones_eventos DROP CONSTRAINT aprobaciones_eventos_evento_check;
ALTER TABLE aprobaciones_eventos ADD CONSTRAINT aprobaciones_eventos_evento_check
  CHECK (evento IN ('solicitada', 'devuelta', 'reenviada', 'aprobada', 'cancelada', 'rechazada'));

-- Avisa a las administradoras de la firma (no a quien lo hizo: eso ya lo cuida poner_aviso).
CREATE FUNCTION avisar_administradoras(fid uuid, actor uuid, titulo text, texto text, enlace text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT poner_aviso(fid, m.usuario_id, actor, titulo, texto, enlace) FROM miembros_firma m WHERE m.firma_id = fid AND m.administrador
$$;

CREATE FUNCTION aviso_aprobacion() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE fid uuid; enlace text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.estado = OLD.estado THEN RETURN NULL; END IF;
  SELECT firma_id INTO fid FROM empresas WHERE id = NEW.empresa_id;
  IF fid IS NULL THEN RETURN NULL; END IF;
  enlace := '/firma/' || fid || '/aprobaciones';
  IF NEW.estado = 'pendiente' AND (TG_OP = 'INSERT' OR OLD.estado <> 'aprobada') THEN
    PERFORM avisar_administradoras(fid, NEW.solicitado_por, 'Te piden una aprobación', NEW.titulo, enlace);
  ELSIF NEW.estado = 'aprobada' THEN
    PERFORM poner_aviso(fid, NEW.solicitado_por, NEW.resuelto_por,
      CASE WHEN NEW.tipo IN ('solicitud', 'tramite', 'tarea') THEN 'Aprobado, ya puedes enviarlo' ELSE 'Aprobado' END, NEW.titulo, enlace);
  ELSIF NEW.estado = 'devuelta' THEN
    PERFORM poner_aviso(fid, NEW.solicitado_por, NEW.resuelto_por, 'Te lo devolvieron para corregir', NEW.titulo || ': ' || COALESCE(NEW.motivo_devolucion, ''), enlace);
  ELSIF NEW.estado = 'rechazada' THEN
    PERFORM poner_aviso(fid, NEW.solicitado_por, NEW.resuelto_por, 'Lo rechazaron', NEW.titulo || ': ' || COALESCE(NEW.motivo_devolucion, ''), enlace);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER aprobaciones_aviso AFTER INSERT OR UPDATE OF estado ON aprobaciones FOR EACH ROW EXECUTE FUNCTION aviso_aprobacion();

-- Descuentos: avisa a quien autoriza y a quien lo pidió, y deja en la actividad del cliente qué se decidió y quién.
ALTER TABLE gestiones DROP CONSTRAINT gestiones_origen_check;
ALTER TABLE gestiones ADD CONSTRAINT gestiones_origen_check
  CHECK (origen IN ('manual', 'factura', 'declaracion', 'recepcion', 'notificacion', 'mensaje', 'tramite', 'tramite_cierre', 'formulario', 'solicitud', 'solicitud_entrega', 'correo',
                    'firma', 'firma_rechazo', 'nota_tramite', 'paso_tramite', 'nota_solicitud', 'descuento'));

CREATE FUNCTION aviso_descuento() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE fid uuid; cliente text; vinculada uuid; monto text; anterior text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.descuento_estado IS NOT DISTINCT FROM OLD.descuento_estado THEN RETURN NULL; END IF;
  IF NEW.descuento_estado IS NULL THEN RETURN NULL; END IF;
  SELECT firma_id INTO fid FROM empresas WHERE id = NEW.empresa_id;
  SELECT c.nombre, c.empresa_vinculada_id INTO cliente, vinculada FROM clientes c WHERE c.id = NEW.cliente_id;
  IF NEW.descuento_estado = 'pedido' THEN
    PERFORM poner_aviso(fid, m.usuario_id, NEW.descuento_pedido_por, 'Descuento por autorizar', cliente, '/firma/' || fid || '/aprobaciones?ver=descuentos')
       FROM miembros_firma m WHERE m.firma_id = fid AND m.administrador AND NOT m.sin_negocio;
    RETURN NULL;
  END IF;
  PERFORM poner_aviso(fid, NEW.descuento_pedido_por, NEW.descuento_resuelto_por,
    CASE NEW.descuento_estado WHEN 'autorizado' THEN 'Autorizaron tu descuento' ELSE 'Rechazaron tu descuento' END, cliente, '/e/' || NEW.empresa_id || '/facturas/' || NEW.id);
  IF vinculada IS NULL THEN RETURN NULL; END IF;
  -- Al rechazar, el descuento ya se quitó de las líneas: entonces se dice sin monto.
  SELECT CASE WHEN sum(descuento) > 0 THEN ' de ' || CASE WHEN NEW.moneda = 'USD' THEN 'US$' ELSE 'RD$' END || to_char(sum(descuento), 'FM999,999,990.00') ELSE '' END
    INTO monto FROM lineas_factura WHERE factura_id = NEW.id;
  anterior := current_setting('app.empresa_id', true);
  PERFORM set_config('app.empresa_id', vinculada::text, true);
  PERFORM anotar_gestion(vinculada, (now() AT TIME ZONE 'America/Santo_Domingo')::date, 'factura',
    'Descuento' || COALESCE(monto, '') ||
    CASE NEW.descuento_estado WHEN 'autorizado' THEN ' autorizado' ELSE ' rechazado' END ||
    ' por ' || COALESCE((SELECT nombre FROM usuarios WHERE id = NEW.descuento_resuelto_por), 'la administradora') ||
    COALESCE('. Motivo: ' || NEW.descuento_motivo, ''), 'descuento', gen_random_uuid());
  PERFORM set_config('app.empresa_id', COALESCE(anterior, ''), true);
  RETURN NULL;
END $$;
CREATE TRIGGER facturas_aviso_descuento AFTER INSERT OR UPDATE OF descuento_estado ON facturas FOR EACH ROW EXECUTE FUNCTION aviso_descuento();

-- Mensaje en el chat del equipo: avisa a los demás del equipo (no a los usuarios de clientes).
CREATE FUNCTION aviso_chat() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.hilo <> 'general' THEN RETURN NULL; END IF;
  PERFORM poner_aviso(NEW.firma_id, mf.usuario_id, NEW.autor_id, 'Mensaje de ' || (SELECT nombre FROM usuarios WHERE id = NEW.autor_id), NEW.texto,
                      '/firma/' || NEW.firma_id || '/chat')
     FROM miembros_firma mf
    WHERE mf.firma_id = NEW.firma_id
      AND NOT (NOT mf.administrador AND mf.permisos_clientes IS NULL AND mf.permisos_empire IS NULL
               AND EXISTS (SELECT 1 FROM miembros m JOIN empresas e ON e.id = m.empresa_id WHERE m.usuario_id = mf.usuario_id AND e.firma_id = mf.firma_id)
               AND NOT EXISTS (SELECT 1 FROM miembros m JOIN empresas e ON e.id = m.empresa_id JOIN perfiles p ON p.id = m.perfil_id
                                WHERE m.usuario_id = mf.usuario_id AND e.firma_id = mf.firma_id AND NOT p.para_clientes));
  RETURN NULL;
END $$;
CREATE TRIGGER chat_aviso AFTER INSERT ON chat_mensajes FOR EACH ROW EXECUTE FUNCTION aviso_chat();

-- Un correo que no salió se le avisa a la administradora (y a ella también si fue la que lo mandó).
CREATE FUNCTION aviso_correo() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE fid uuid;
BEGIN
  IF NEW.estado = 'enviado' THEN RETURN NULL; END IF;
  SELECT firma_id INTO fid FROM empresas WHERE id = NEW.empresa_id;
  PERFORM avisar_administradoras(fid, NULL, 'Un correo no salió', NEW.asunto || ' · ' || NEW.para, '/firma/' || fid || '/envios?vista=enviados&solo=no_salio');
  RETURN NULL;
END $$;
CREATE TRIGGER correos_aviso AFTER INSERT ON correos_enviados FOR EACH ROW EXECUTE FUNCTION aviso_correo();

-- Cita nueva: se le avisa a quien va.
CREATE FUNCTION aviso_cita() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE fid uuid;
BEGIN
  SELECT firma_id INTO fid FROM empresas WHERE id = NEW.empresa_id;
  PERFORM poner_aviso(fid, a, NEW.creado_por, 'Te agendaron una cita', NEW.titulo || ' · ' || to_char(NEW.fecha, 'DD/MM') || ' ' || to_char(NEW.hora, 'HH12:MI AM'),
                      '/firma/' || fid || '/mi-agenda?dia=' || to_char(NEW.fecha, 'YYYY-MM-DD'))
     FROM unnest(NEW.asistentes) a;
  RETURN NULL;
END $$;
CREATE TRIGGER citas_aviso AFTER INSERT ON citas FOR EACH ROW EXECUTE FUNCTION aviso_cita();

-- El comprobante de un envío no se borra ni se cambia. «Deshacer» sigue quitando el envío de las listas, pero queda aquí tal como fue.
CREATE TABLE envios_deshechos (
  id uuid PRIMARY KEY,
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  mensaje jsonb NOT NULL,
  deshecho_por uuid REFERENCES usuarios(id),
  deshecho_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX envios_deshechos_empresa ON envios_deshechos(empresa_id, deshecho_en DESC);
ALTER TABLE envios_deshechos ENABLE ROW LEVEL SECURITY;
ALTER TABLE envios_deshechos FORCE ROW LEVEL SECURITY;
CREATE POLICY envios_deshechos_empresa ON envios_deshechos USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
GRANT SELECT ON envios_deshechos TO contable_app;

CREATE FUNCTION guardar_envio_deshecho() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- Al borrar la empresa completa no hay nada que conservar.
  IF EXISTS (SELECT 1 FROM empresas WHERE id = OLD.empresa_id) THEN
    INSERT INTO envios_deshechos (id, empresa_id, mensaje, deshecho_por) VALUES (OLD.id, OLD.empresa_id, to_jsonb(OLD), aviso_actor());
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER mensajes_enviados_conservar BEFORE DELETE ON mensajes_enviados FOR EACH ROW EXECUTE FUNCTION guardar_envio_deshecho();
