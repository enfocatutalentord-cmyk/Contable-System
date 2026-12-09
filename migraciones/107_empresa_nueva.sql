-- Reconstrucción, entrega 6c: empresa nueva dentro del trámite «Creación de empresa».
-- El nombre provisional se puede cambiar mientras ONAPI responde (con su historia) y al cargar el nombre aprobado pasa a ser el formal; al
-- completar el trámite la empresa deja de estar «en constitución» y queda como cliente por trabajo. Los papeles de cada paso pasan solos a
-- «Documentos del cliente». La factura ya emitida conserva el nombre con que salió.

-- ───── Qué tipos y qué trámites crean una empresa ─────
-- El trámite copia la marca del tipo al crearse: cambiar el tipo después no cambia lo que ya está en marcha.
ALTER TABLE plantillas_tramite ADD COLUMN crea_empresa boolean NOT NULL DEFAULT false;
ALTER TABLE tramites ADD COLUMN crea_empresa boolean NOT NULL DEFAULT false;

-- «Creación de empresa» crea una empresa y no entrega un definitivo único: cada papel (ONAPI, estatutos, acta…) queda en su lugar.
UPDATE plantillas_tramite SET crea_empresa = true, entrega_documento = false WHERE nombre = 'Creación de empresa';

CREATE OR REPLACE FUNCTION crear_tipos_tramite(fid uuid) RETURNS void LANGUAGE sql AS $$
  INSERT INTO plantillas_tramite (firma_id, nombre, institucion, dias_estimados, pasos, crea_empresa, entrega_documento)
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
      ]) WITH ORDINALITY AS p(texto, n)), true, false)
  ON CONFLICT (firma_id, nombre) DO NOTHING;
$$;

-- ───── Los nombres por los que pasó la empresa ─────
-- Cada nombre propuesto y, al final, el aprobado (con el certificado de ONAPI). Solo se agrega: no se cambia ni se borra.
CREATE TABLE empresa_nombres (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  nombre text NOT NULL CHECK (length(btrim(nombre)) BETWEEN 2 AND 200),
  aprobado boolean NOT NULL DEFAULT false,
  documento_id uuid REFERENCES documentos(id) ON DELETE SET NULL,     -- el certificado del nombre aprobado
  tramite_id uuid REFERENCES tramites(id) ON DELETE SET NULL,
  creado timestamptz NOT NULL DEFAULT now(),
  creado_por uuid REFERENCES usuarios(id)
);
CREATE INDEX empresa_nombres_idx ON empresa_nombres(empresa_id, creado);
ALTER TABLE empresa_nombres ENABLE ROW LEVEL SECURITY;
ALTER TABLE empresa_nombres FORCE ROW LEVEL SECURITY;
CREATE POLICY empresa_nombres_empresa ON empresa_nombres USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
GRANT SELECT, INSERT ON empresa_nombres TO contable_app;
CREATE TRIGGER z_auditar AFTER INSERT OR UPDATE OR DELETE ON empresa_nombres FOR EACH ROW EXECUTE FUNCTION auditar();

CREATE FUNCTION empresa_nombres_no_cambia() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Al borrar la empresa completa (cascada) no hay nada que proteger.
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM empresas WHERE id = OLD.empresa_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'La historia de nombres de la empresa no se cambia' USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER empresa_nombres_no_cambia BEFORE UPDATE OR DELETE ON empresa_nombres FOR EACH ROW EXECUTE FUNCTION empresa_nombres_no_cambia();

-- ───── Un trámite que crea una empresa no se completa sin el nombre aprobado ─────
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
    IF NEW.crea_empresa AND EXISTS (SELECT 1 FROM empresas WHERE id = NEW.empresa_id AND nombre_provisional) THEN
      RAISE EXCEPTION 'No se puede completar: falta cargar el nombre aprobado de la empresa';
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

-- ───── La factura emitida conserva el nombre del cliente con que salió ─────
-- Al aprobarse el nombre de la empresa, el cliente de la facturación toma el nombre nuevo: las facturas nuevas salen con él y las ya emitidas
-- se quedan como salieron. Los borradores no guardan nada: toman el nombre del cliente al emitirse.
ALTER TABLE facturas ADD COLUMN cliente_nombre text;

CREATE FUNCTION factura_guarda_cliente() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.estado = 'emitida' AND OLD.estado <> 'emitida' AND NEW.cliente_nombre IS NULL THEN
    SELECT nombre INTO NEW.cliente_nombre FROM clientes WHERE id = NEW.cliente_id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER facturas_cliente_nombre BEFORE UPDATE OF estado ON facturas FOR EACH ROW EXECUTE FUNCTION factura_guarda_cliente();

-- Lo ya emitido guarda el nombre de hoy (sin pasar por la protección de lo emitido, que solo deja anular).
ALTER TABLE facturas DISABLE TRIGGER USER;
UPDATE facturas f SET cliente_nombre = c.nombre FROM clientes c WHERE c.id = f.cliente_id AND f.estado <> 'borrador' AND f.cliente_nombre IS NULL;
ALTER TABLE facturas ENABLE TRIGGER USER;
