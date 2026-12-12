-- Ajustes del 11-dic-2026, entrega 3 · Trámites y solicitudes: persona de contacto, comentarios con días extra, constancias de las
-- solicitudes, cada movimiento en la bitácora del cliente y cancelar lo de la agenda.

ALTER TABLE tramites ADD COLUMN contacto_nombre text CHECK (length(contacto_nombre) <= 120), ADD COLUMN contacto_telefono text CHECK (length(contacto_telefono) <= 40);
ALTER TABLE solicitudes ADD COLUMN contacto_nombre text CHECK (length(contacto_nombre) <= 120), ADD COLUMN contacto_telefono text CHECK (length(contacto_telefono) <= 40);

CREATE TABLE notas_solicitud (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  solicitud_id uuid NOT NULL REFERENCES solicitudes(id) ON DELETE CASCADE,
  fecha date NOT NULL,
  texto text NOT NULL CHECK (length(btrim(texto)) BETWEEN 2 AND 1000),
  creado_por uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  creado timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX notas_solicitud_idx ON notas_solicitud(solicitud_id, creado);
ALTER TABLE notas_solicitud ENABLE ROW LEVEL SECURITY;
ALTER TABLE notas_solicitud FORCE ROW LEVEL SECURITY;
CREATE POLICY notas_solicitud_empresa ON notas_solicitud USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
GRANT SELECT, INSERT ON notas_solicitud TO contable_app;
CREATE TRIGGER z_auditar AFTER INSERT OR UPDATE OR DELETE ON notas_solicitud FOR EACH ROW EXECUTE FUNCTION auditar();

ALTER TABLE documentos DROP CONSTRAINT documentos_entidad_check;
ALTER TABLE documentos ADD CONSTRAINT documentos_entidad_check
  CHECK (entidad IN ('asiento', 'factura', 'cobro', 'compra', 'pago', 'empresa', 'notificacion', 'gestion', 'declaracion', 'expediente', 'tramite', 'formulario', 'factura_subida', 'pago_impuesto', 'auditoria', 'conteo', 'solicitud'));

-- Cada comentario y cada paso hecho queda en la actividad del cliente (y por eso en su reporte del mes).
ALTER TABLE gestiones DROP CONSTRAINT gestiones_origen_check;
ALTER TABLE gestiones ADD CONSTRAINT gestiones_origen_check
  CHECK (origen IN ('manual', 'factura', 'declaracion', 'recepcion', 'notificacion', 'mensaje', 'tramite', 'tramite_cierre', 'formulario', 'solicitud', 'solicitud_entrega', 'correo',
                    'firma', 'firma_rechazo', 'nota_tramite', 'paso_tramite', 'nota_solicitud'));

CREATE FUNCTION gestion_nota_tramite() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE nombre text;
BEGIN
  -- El cierre ya tiene su gestión.
  IF NEW.texto LIKE 'Estado: Completado%' THEN RETURN NULL; END IF;
  SELECT tipo INTO nombre FROM tramites WHERE id = NEW.tramite_id;
  PERFORM anotar_gestion(NEW.empresa_id, NEW.fecha, 'tramite', 'Trámite «' || nombre || '»: ' || NEW.texto, 'nota_tramite', NEW.id);
  RETURN NULL;
END $$;
CREATE TRIGGER notas_tramite_gestion AFTER INSERT ON notas_tramite FOR EACH ROW EXECUTE FUNCTION gestion_nota_tramite();

CREATE FUNCTION gestion_paso_tramite() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE nombre text;
BEGIN
  IF NEW.estado = 'hecho' AND OLD.estado IS DISTINCT FROM 'hecho' THEN
    SELECT tipo INTO nombre FROM tramites WHERE id = NEW.tramite_id;
    PERFORM anotar_gestion(NEW.empresa_id, (now() AT TIME ZONE 'America/Santo_Domingo')::date, 'tramite', 'Trámite «' || nombre || '»: ' || NEW.texto || ' (hecho)', 'paso_tramite', NEW.id);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER pendientes_tramite_gestion AFTER UPDATE OF estado ON pendientes_tramite FOR EACH ROW EXECUTE FUNCTION gestion_paso_tramite();

CREATE FUNCTION gestion_nota_solicitud() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE nombre text;
BEGIN
  SELECT COALESCE(NULLIF(btrim(servicio), ''), left(descripcion, 80)) INTO nombre FROM solicitudes WHERE id = NEW.solicitud_id;
  PERFORM anotar_gestion(NEW.empresa_id, NEW.fecha, 'solicitud', 'Solicitud «' || nombre || '»: ' || NEW.texto, 'nota_solicitud', NEW.id);
  RETURN NULL;
END $$;
CREATE TRIGGER notas_solicitud_gestion AFTER INSERT ON notas_solicitud FOR EACH ROW EXECUTE FUNCTION gestion_nota_solicitud();

-- Cancelar algo de la agenda: queda cerrado, pero no cuenta como realizado.
ALTER TABLE tareas ADD COLUMN cancelada boolean NOT NULL DEFAULT false;
