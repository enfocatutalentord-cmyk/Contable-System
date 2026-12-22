-- Rediseño de la firma, entrega 4: Solicitudes. Estados «esperando al cliente» y «cancelada por la firma», solicitud creada desde la
-- agenda, notas internas, archivos que manda el cliente y tiempo dedicado. No se borra ni se cambia nada de lo que ya estaba.

ALTER TABLE solicitudes DROP CONSTRAINT solicitudes_estado_check;
ALTER TABLE solicitudes ADD CONSTRAINT solicitudes_estado_check
  CHECK (estado IN ('recibida', 'en_proceso', 'esperando', 'cotizada', 'completada', 'entregada', 'descartada', 'cancelada'));
ALTER TABLE solicitudes DROP CONSTRAINT solicitudes_origen_check;
ALTER TABLE solicitudes ADD CONSTRAINT solicitudes_origen_check CHECK (origen IN ('formulario', 'whatsapp', 'escrito', 'llamada', 'app', 'tramite', 'agenda'));
ALTER TABLE solicitudes
  ADD COLUMN notas text CHECK (length(notas) <= 2000),           -- internas: el cliente no las ve ni salen en su reporte
  ADD COLUMN cerrada_motivo text CHECK (length(cerrada_motivo) <= 500);

-- Los archivos que entrega el cliente van aparte: «solicitud» sigue siendo la constancia de lo que se le entregó a él.
ALTER TABLE documentos DROP CONSTRAINT documentos_entidad_check;
ALTER TABLE documentos ADD CONSTRAINT documentos_entidad_check
  CHECK (entidad IN ('asiento', 'factura', 'cobro', 'compra', 'pago', 'empresa', 'notificacion', 'gestion', 'declaracion', 'expediente', 'tramite', 'formulario', 'factura_subida', 'pago_impuesto', 'auditoria', 'conteo', 'solicitud', 'anticipo', 'solicitud_adjunto'));

-- ───── Tiempo dedicado: días y horas por día de cada persona que trabajó (pasa a Rentabilidad). Quitar = anular. ─────
CREATE TABLE tiempos_solicitud (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  solicitud_id uuid NOT NULL REFERENCES solicitudes(id) ON DELETE CASCADE,
  usuario_id uuid NOT NULL REFERENCES usuarios(id),
  fecha date NOT NULL,
  dias int NOT NULL CHECK (dias BETWEEN 1 AND 365),
  minutos_dia int NOT NULL CHECK (minutos_dia BETWEEN 1 AND 1440),
  anulado boolean NOT NULL DEFAULT false,
  creado_por uuid REFERENCES usuarios(id),
  creado timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tiempos_solicitud_idx ON tiempos_solicitud(solicitud_id);
CREATE INDEX tiempos_solicitud_fecha_idx ON tiempos_solicitud(empresa_id, fecha) WHERE NOT anulado;
ALTER TABLE tiempos_solicitud ENABLE ROW LEVEL SECURITY;
ALTER TABLE tiempos_solicitud FORCE ROW LEVEL SECURITY;
CREATE POLICY tiempos_solicitud_empresa ON tiempos_solicitud USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
GRANT SELECT, INSERT, UPDATE ON tiempos_solicitud TO contable_app;
CREATE TRIGGER z_auditar AFTER INSERT OR UPDATE OR DELETE ON tiempos_solicitud FOR EACH ROW EXECUTE FUNCTION auditar();

-- Lo cancelado por la firma cierra sus pendientes igual que lo descartado.
CREATE OR REPLACE FUNCTION solicitud_tareas() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE u uuid := NULLIF(current_setting('app.usuario_id', true), '')::uuid;
BEGIN
  IF NEW.estado = OLD.estado THEN
    RETURN NULL;
  END IF;
  IF NEW.estado IN ('completada', 'entregada', 'descartada', 'cancelada') THEN
    UPDATE tareas SET estado = 'hecha', hecha_por = u, hecha_en = now(), cancelada = (NEW.estado = 'cancelada')
     WHERE solicitud_id = NEW.id AND tipo <> 'entrega' AND estado <> 'hecha';
  ELSIF OLD.estado IN ('completada', 'entregada', 'descartada', 'cancelada') THEN
    UPDATE tareas SET estado = 'pendiente', hecha_por = NULL, hecha_en = NULL, cancelada = false WHERE solicitud_id = NEW.id AND tipo <> 'entrega';
    DELETE FROM tareas WHERE solicitud_id = NEW.id AND tipo = 'entrega' AND estado <> 'hecha';
  END IF;
  IF NEW.estado IN ('entregada', 'descartada', 'cancelada') THEN
    UPDATE tareas SET estado = 'hecha', hecha_por = u, hecha_en = now() WHERE solicitud_id = NEW.id AND tipo = 'entrega' AND estado <> 'hecha';
  ELSIF NEW.estado = 'completada' AND OLD.estado = 'entregada' THEN
    UPDATE tareas SET estado = 'pendiente', hecha_por = NULL, hecha_en = NULL WHERE solicitud_id = NEW.id AND tipo = 'entrega';
  END IF;
  RETURN NULL;
END $$;

-- Si cambia quién la trabaja o cómo se llama, su pendiente en la agenda cambia con ella.
CREATE FUNCTION solicitud_responsable_tarea() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE tareas SET responsable_id = NEW.responsable_id,
         titulo = left('Solicitud: ' || COALESCE(NULLIF(btrim(NEW.servicio), ''), NEW.descripcion), 200)
   WHERE solicitud_id = NEW.id AND tipo <> 'entrega' AND estado <> 'hecha';
  RETURN NULL;
END $$;
CREATE TRIGGER solicitudes_responsable_tarea AFTER UPDATE OF responsable_id, servicio, descripcion ON solicitudes FOR EACH ROW
  WHEN (OLD.responsable_id IS DISTINCT FROM NEW.responsable_id OR OLD.servicio IS DISTINCT FROM NEW.servicio OR OLD.descripcion IS DISTINCT FROM NEW.descripcion)
  EXECUTE FUNCTION solicitud_responsable_tarea();
