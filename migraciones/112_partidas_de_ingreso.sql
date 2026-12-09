-- El presupuesto lo arma la firma desde su pestaña «Configuración»: además de las partidas de gasto, puede crear los nombres de sus
-- ingresos. Cada partida va unida a su cuenta: las de ingreso, a una cuenta de ingreso. No se borra ni se cambia nada de lo guardado.

ALTER TABLE presupuesto_categorias DROP CONSTRAINT presupuesto_categorias_lista_check;
ALTER TABLE presupuesto_categorias ADD CONSTRAINT presupuesto_categorias_lista_check CHECK (lista IN ('oficina', 'personal', 'ingreso'));

CREATE OR REPLACE FUNCTION revisar_cuenta_categoria() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.cuenta_id IS NULL THEN RETURN NEW; END IF;
  IF NEW.lista = 'ingreso' THEN
    IF NOT EXISTS (SELECT 1 FROM cuentas c WHERE c.id = NEW.cuenta_id AND c.empresa_id = NEW.empresa_id AND c.de_detalle AND c.tipo = 'ingreso') THEN
      RAISE EXCEPTION 'La cuenta de un ingreso debe ser una cuenta de ingreso de esta empresa' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NOT EXISTS (
    SELECT 1 FROM cuentas c WHERE c.id = NEW.cuenta_id AND c.empresa_id = NEW.empresa_id AND c.de_detalle
       AND (c.tipo IN ('gasto', 'costo', 'pasivo') OR c.codigo = '110402')
  ) THEN
    RAISE EXCEPTION 'La cuenta de la categoría debe ser de gasto o de costo, o de un impuesto por pagar, de esta empresa' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
