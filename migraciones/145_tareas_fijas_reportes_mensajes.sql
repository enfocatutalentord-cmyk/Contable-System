-- Rediseño del 21-dic-2026, entrega 8: tareas fijas mensuales, reporte mensual sin cadena de revisión y mensajes con su grupo de clientes.
-- No borra nada.

-- ───── Tareas fijas ─────
-- Una tarea fija puede ser de un solo cliente, llevar su detalle y sus archivos, y tiene un tipo para filtrar.
ALTER TABLE plantillas_tarea
  ADD COLUMN empresa_id uuid REFERENCES empresas(id) ON DELETE CASCADE,
  ADD COLUMN detalle text CHECK (detalle IS NULL OR length(detalle) <= 2000),
  ADD COLUMN categoria text NOT NULL DEFAULT 'otras' CHECK (categoria IN ('igualas', 'facturas', 'impuestos', 'otras')),
  ADD COLUMN desde_fecha date; -- las tareas que vencían antes de esta fecha no se crean
ALTER TABLE plantillas_tarea DROP CONSTRAINT plantillas_tarea_alcance_check;
ALTER TABLE plantillas_tarea ADD CONSTRAINT plantillas_tarea_alcance_check CHECK (alcance IN ('firma', 'todos', 'tss', 'iguala', 'cliente'));
ALTER TABLE plantillas_tarea ADD CONSTRAINT plantillas_tarea_cliente_check CHECK ((alcance = 'cliente') = (empresa_id IS NOT NULL));
UPDATE plantillas_tarea SET categoria = CASE
  WHEN titulo ~* '(606|607|608|itbis|tss|ir-?[0-9]|declaraci|impuesto|anticipo)' THEN 'impuestos'
  WHEN titulo ~* 'factur' AND titulo !~* '606' THEN 'facturas'
  WHEN titulo ~* 'iguala' THEN 'igualas'
  ELSE 'otras' END;

ALTER TABLE adjuntos_agenda
  ADD COLUMN plantilla_id uuid REFERENCES plantillas_tarea(id) ON DELETE CASCADE,
  ADD COLUMN documento_id uuid REFERENCES documentos(id) ON DELETE SET NULL; -- la copia que pasó al expediente para enviarla
ALTER TABLE adjuntos_agenda DROP CONSTRAINT adjuntos_agenda_check;
ALTER TABLE adjuntos_agenda ADD CONSTRAINT adjuntos_agenda_check CHECK (num_nonnulls(tarea_id, cita_id, plantilla_id) = 1);
CREATE INDEX adjuntos_agenda_plantilla ON adjuntos_agenda(plantilla_id) WHERE plantilla_id IS NOT NULL;

-- ───── Reporte mensual: qué actividades no van al cliente (vacío = las internas, que no van por defecto) ─────
ALTER TABLE reportes_mensuales ADD COLUMN excluidas text[];

-- ───── Mensajes predeterminados: medio, manual o automático, cuándo sale y a qué grupo de clientes ─────
ALTER TABLE plantillas_mensaje
  ADD COLUMN medio text NOT NULL DEFAULT 'whatsapp' CHECK (medio IN ('whatsapp', 'correo', 'pdf')),
  ADD COLUMN modo text NOT NULL DEFAULT 'manual' CHECK (modo IN ('manual', 'automatico')),
  ADD COLUMN activo boolean NOT NULL DEFAULT true,
  ADD COLUMN cuando text NOT NULL DEFAULT 'ninguno' CHECK (cuando IN ('ninguno', 'semanal', 'mensual', 'cumpleanos', 'aniversario', 'al_emitir')),
  ADD COLUMN dia int CHECK (dia BETWEEN 1 AND 31),
  ADD COLUMN grupo text NOT NULL DEFAULT 'ninguno' CHECK (grupo IN ('ninguno', 'todos', 'iguala', 'tss')),
  ADD COLUMN desde_fecha date; -- desde cuándo corre su programación
-- Nada queda automático: lo decide la administradora en cada mensaje.

-- Clientes agregados o quitados a mano del grupo de un mensaje.
CREATE TABLE mensaje_clientes (
  plantilla_id uuid NOT NULL REFERENCES plantillas_mensaje(id) ON DELETE CASCADE,
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  incluido boolean NOT NULL,
  PRIMARY KEY (plantilla_id, empresa_id)
);

-- Lo que un mensaje programado tiene que mandar: una fila por mensaje, cliente y fecha.
CREATE TABLE mensajes_programados (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firma_id uuid NOT NULL REFERENCES firmas(id) ON DELETE CASCADE,
  plantilla_id uuid NOT NULL REFERENCES plantillas_mensaje(id) ON DELETE CASCADE,
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  fecha date NOT NULL,
  persona text,            -- a quién se felicita (cumpleaños)
  anios int,               -- años que cumple con la firma (aniversario)
  estado text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'enviado', 'fallo', 'descartado')),
  error text,
  enviado_en timestamptz,
  creado timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX mensajes_programados_una_vez ON mensajes_programados(plantilla_id, empresa_id, fecha, COALESCE(persona, ''));
CREATE INDEX mensajes_programados_firma ON mensajes_programados(firma_id, fecha);
-- El usuario dueño las lee todas filtrando por firma; la aplicación, solo las de la empresa en curso.
ALTER TABLE mensajes_programados ENABLE ROW LEVEL SECURITY;
CREATE POLICY mensajes_programados_empresa ON mensajes_programados USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
GRANT SELECT, UPDATE ON mensajes_programados TO contable_app;

ALTER TABLE mensajes_enviados DROP CONSTRAINT mensajes_enviados_ref_tipo_check;
ALTER TABLE mensajes_enviados ADD CONSTRAINT mensajes_enviados_ref_tipo_check
  CHECK (ref_tipo IN ('factura', 'cobro', 'propuesta', 'notificacion', 'reporte', 'proyeccion', 'expediente', 'formulario', 'diagnostico', 'tramite', 'cita', 'firma', 'entrega', 'pedido', 'entrega_solicitud', 'pedido_tramite', 'cronograma', 'bienvenida', 'programado'));

-- Los que ya tenían un momento claro quedan con su programación puesta, en manual.
UPDATE plantillas_mensaje SET cuando = 'semanal', dia = 1, grupo = 'iguala', desde_fecha = current_date WHERE clave = 'saludo_lunes';
UPDATE plantillas_mensaje SET cuando = 'cumpleanos', grupo = 'todos', desde_fecha = current_date WHERE clave = 'cumpleanos';
UPDATE plantillas_mensaje SET cuando = 'aniversario', grupo = 'todos', desde_fecha = current_date WHERE clave = 'aniversario';
UPDATE plantillas_mensaje SET cuando = 'al_emitir', grupo = 'todos', medio = 'correo', desde_fecha = current_date WHERE clave = 'envio_factura';

-- Un envío automático que no salió le avisa a las administradoras (el de las facturas ya avisa como cualquier correo).
CREATE FUNCTION aviso_mensaje_programado() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.estado = 'fallo' AND OLD.estado <> 'fallo' THEN
    PERFORM avisar_administradoras(NEW.firma_id, NULL, 'Un mensaje automático no salió',
      (SELECT p.nombre FROM plantillas_mensaje p WHERE p.id = NEW.plantilla_id) || ' · ' || (SELECT e.nombre FROM empresas e WHERE e.id = NEW.empresa_id)
        || COALESCE(': ' || NEW.error, ''), '/firma/' || NEW.firma_id || '/envios');
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER mensajes_programados_aviso AFTER UPDATE OF estado ON mensajes_programados FOR EACH ROW EXECUTE FUNCTION aviso_mensaje_programado();

-- Las firmas nuevas nacen igual: el cronograma y los mensajes de fábrica quedan con su tipo y su programación (en manual).
CREATE FUNCTION tarea_de_fabrica() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.categoria = 'otras' AND NEW.desde_fecha IS NULL THEN
    NEW.categoria := CASE
      WHEN NEW.titulo ~* '(606|607|608|itbis|tss|ir-?[0-9]|declaraci|impuesto|anticipo)' THEN 'impuestos'
      WHEN NEW.titulo ~* 'factur' THEN 'facturas'
      WHEN NEW.titulo ~* 'iguala' THEN 'igualas'
      ELSE 'otras' END;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER plantillas_tarea_fabrica BEFORE INSERT ON plantillas_tarea FOR EACH ROW EXECUTE FUNCTION tarea_de_fabrica();

CREATE FUNCTION mensaje_de_fabrica() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.cuando = 'ninguno' AND NEW.desde_fecha IS NULL AND NEW.clave IN ('saludo_lunes', 'cumpleanos', 'aniversario', 'envio_factura') THEN
    NEW.cuando := CASE NEW.clave WHEN 'saludo_lunes' THEN 'semanal' WHEN 'envio_factura' THEN 'al_emitir' ELSE NEW.clave END;
    NEW.dia := CASE WHEN NEW.clave = 'saludo_lunes' THEN 1 END;
    NEW.grupo := CASE WHEN NEW.clave = 'saludo_lunes' THEN 'iguala' ELSE 'todos' END;
    IF NEW.clave = 'envio_factura' THEN NEW.medio := 'correo'; END IF;
    NEW.desde_fecha := current_date;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER plantillas_mensaje_fabrica BEFORE INSERT ON plantillas_mensaje FOR EACH ROW EXECUTE FUNCTION mensaje_de_fabrica();
