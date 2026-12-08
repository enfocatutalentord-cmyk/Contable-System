-- Reconstrucción, entrega 4b: las deudas del negocio con su acuerdo de pago. A quién se le debe es un suplidor (o una persona, que queda
-- como suplidor) y la cuota se paga cada mes el mismo día. «cuotas_desde» marca desde cuándo se cuentan los pagos de ese calendario:
-- cada pago registrado después cierra la cuota más vieja.
ALTER TABLE deudas_presupuesto
  ADD COLUMN proveedor_id uuid REFERENCES proveedores(id),
  ADD COLUMN primera_cuota date,
  ADD COLUMN cuotas_desde timestamptz,
  ADD CONSTRAINT deudas_cuotas_check CHECK ((primera_cuota IS NULL) = (cuotas_desde IS NULL));

CREATE TRIGGER deudas_presupuesto_proveedor BEFORE INSERT OR UPDATE ON deudas_presupuesto FOR EACH ROW
  EXECUTE FUNCTION validar_referencias_empresa('proveedores.proveedor_id');

-- Los pagos de ITBIS, TSS y retenciones entran al presupuesto: una categoría también puede ir unida a la cuenta de un impuesto por pagar
-- (o al anticipo del impuesto sobre la renta), además de a un gasto o costo.
CREATE OR REPLACE FUNCTION revisar_cuenta_categoria() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.cuenta_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM cuentas c WHERE c.id = NEW.cuenta_id AND c.empresa_id = NEW.empresa_id AND c.de_detalle
       AND (c.tipo IN ('gasto', 'costo', 'pasivo') OR c.codigo = '110402')
  ) THEN
    RAISE EXCEPTION 'La cuenta de la categoría debe ser de gasto o de costo, o de un impuesto por pagar, de esta empresa' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
