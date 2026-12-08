-- Reconstrucción, entrega 3c: el precio del catálogo no se toca; el descuento va aparte, se ve en la factura y solo lo autoriza la dueña.
-- La factura con un descuento sin autorizar no se puede emitir por ningún camino.

ALTER TABLE lineas_factura ADD COLUMN descuento numeric(18,2) NOT NULL DEFAULT 0 CHECK (descuento >= 0);

ALTER TABLE facturas
  ADD COLUMN descuento_estado text CHECK (descuento_estado IN ('pedido', 'autorizado', 'rechazado')),
  ADD COLUMN descuento_motivo text,
  ADD COLUMN descuento_pedido_por uuid REFERENCES usuarios(id),
  ADD COLUMN descuento_resuelto_por uuid REFERENCES usuarios(id),
  ADD COLUMN descuento_resuelto_en timestamptz;

CREATE FUNCTION factura_descuento_autorizado() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.estado = 'emitida' AND OLD.estado = 'borrador' AND NEW.descuento_estado IS DISTINCT FROM 'autorizado'
     AND EXISTS (SELECT 1 FROM lineas_factura l WHERE l.factura_id = NEW.id AND l.descuento > 0) THEN
    RAISE EXCEPTION 'El descuento de esta factura todavía no está autorizado' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER facturas_descuento BEFORE UPDATE ON facturas
  FOR EACH ROW EXECUTE FUNCTION factura_descuento_autorizado();
