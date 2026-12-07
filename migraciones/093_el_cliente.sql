-- Reconstrucción, entrega 2a (documento «Sistema Empire · Recopilación general», apartado «Clientes»): cómo llegó el cliente, hasta qué día
-- paga su iguala, cambios de monto programados, «solo los fijos generan iguala» y los documentos legales clasificados. Solo suma columnas y
-- marca como fijos a los que ya tienen iguala; no borra ni cambia montos.

-- ───── Cómo llegó el cliente ─────
ALTER TABLE empresas
  ADD COLUMN como_llego text CHECK (como_llego IN ('web', 'instagram', 'facebook', 'whatsapp', 'google', 'taller', 'referido', 'otro')),
  ADD COLUMN referido_por text;

-- ───── Condiciones de la iguala ─────
-- Hasta qué día del mes siguiente paga (antes siempre el 5) y los cambios de monto programados: [{"periodo": "AAAAMM", "monto": "0.00"}].
ALTER TABLE acuerdos_cliente
  ADD COLUMN dia_pago int NOT NULL DEFAULT 5 CHECK (dia_pago BETWEEN 1 AND 30),
  ADD COLUMN cambios jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(cambios) = 'array');

-- ───── Solo los fijos generan iguala ─────
-- Poner o reactivar una iguala deja al cliente como fijo, venga de donde venga (alta, Igualas o una propuesta aceptada).
CREATE FUNCTION acuerdo_marca_fijo() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE vinculada uuid;
BEGIN
  SELECT empresa_vinculada_id INTO vinculada FROM clientes WHERE id = NEW.cliente_id AND empresa_id = NEW.empresa_id;
  IF vinculada IS NOT NULL THEN
    UPDATE empresas SET tipo_cliente = 'iguala' WHERE id = vinculada AND tipo_cliente IS DISTINCT FROM 'iguala';
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER acuerdo_nuevo_fijo AFTER INSERT ON acuerdos_cliente
  FOR EACH ROW WHEN (NEW.activo) EXECUTE FUNCTION acuerdo_marca_fijo();
CREATE TRIGGER acuerdo_reactivado_fijo AFTER UPDATE OF activo ON acuerdos_cliente
  FOR EACH ROW WHEN (NEW.activo AND NOT OLD.activo) EXECUTE FUNCTION acuerdo_marca_fijo();

-- Quien ya tiene una iguala activa queda como fijo, para que nadie deje de facturarse. La tabla tiene la seguridad por empresa forzada: se
-- recorre la empresa que factura de cada firma.
DO $$
DECLARE f record; ids uuid[];
BEGIN
  FOR f IN SELECT empresa_propia_id AS propia FROM firmas WHERE empresa_propia_id IS NOT NULL LOOP
    PERFORM set_config('app.empresa_id', f.propia::text, true);
    SELECT array_agg(c.empresa_vinculada_id) INTO ids
      FROM acuerdos_cliente a JOIN clientes c ON c.id = a.cliente_id
     WHERE a.empresa_id = f.propia AND a.activo AND c.empresa_vinculada_id IS NOT NULL;
    UPDATE empresas SET tipo_cliente = 'iguala' WHERE id = ANY (ids) AND tipo_cliente IS DISTINCT FROM 'iguala';
  END LOOP;
  PERFORM set_config('app.empresa_id', '', true);
END $$;

-- ───── Documentos legales del cliente ─────
-- Qué es cada documento (estatutos, registro mercantil, actas…). Lo que ya estaba en el expediente queda «sin clasificar».
ALTER TABLE documentos ADD COLUMN clase_legal text;
GRANT UPDATE (clase_legal) ON documentos TO contable_app;
