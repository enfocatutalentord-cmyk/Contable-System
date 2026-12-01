-- Rediseño por menú, entrega E (1-dic-2026): el presupuesto como centro. Cada categoría de oficina se une a su cuenta del catálogo
-- (así cada pago cae en su cuenta y el presupuesto lo reconoce venga de donde venga), la de los gastos de la aplicación queda marcada
-- y Laboratorio de Imperios deja de ser una unidad de Empire (va aparte, en otra fase). No se borra nada.

ALTER TABLE presupuesto_categorias
  ADD COLUMN cuenta_id uuid REFERENCES cuentas(id),
  ADD COLUMN aplicacion boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX presupuesto_categorias_app ON presupuesto_categorias(empresa_id) WHERE aplicacion;

CREATE FUNCTION revisar_cuenta_categoria() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.cuenta_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM cuentas c WHERE c.id = NEW.cuenta_id AND c.empresa_id = NEW.empresa_id AND c.de_detalle AND c.tipo IN ('gasto', 'costo')
  ) THEN
    RAISE EXCEPTION 'La cuenta de la categoría debe ser una cuenta de gasto o de costo de esta empresa' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER presupuesto_categorias_cuenta BEFORE INSERT OR UPDATE OF cuenta_id ON presupuesto_categorias
  FOR EACH ROW EXECUTE FUNCTION revisar_cuenta_categoria();

-- Las tablas tienen la seguridad por empresa forzada: se recorre una por una.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT id FROM empresas LOOP
    PERFORM set_config('app.empresa_id', r.id::text, true);

    -- Las categorías de la hoja del Excel que tienen una cuenta evidente en el catálogo. Las demás se unen en la pantalla.
    UPDATE presupuesto_categorias p SET cuenta_id = c.id
      FROM (VALUES ('alquiler local', '610201'), ('electricidad oficina', '610202'), ('internet oficina', '610204'), ('nómina', '610101'),
                   ('software', '610211'), ('marketing', '610209'), ('material gastable', '610206'), ('otros gastos operativos', '610214'),
                   ('impuestos', '610213')) AS m(nombre, codigo),
           cuentas c
     WHERE p.empresa_id = r.id AND p.lista = 'oficina' AND p.cuenta_id IS NULL AND lower(btrim(p.nombre)) = m.nombre
       AND c.empresa_id = r.id AND c.codigo = m.codigo AND c.de_detalle AND c.tipo IN ('gasto', 'costo');

    -- Laboratorio de Imperios, aparte: la unidad de la empresa que factura queda inactiva (lo ya registrado se sigue viendo).
    IF EXISTS (SELECT 1 FROM firmas f WHERE f.empresa_propia_id = r.id) THEN
      UPDATE servicios SET unidad_id = NULL WHERE empresa_id = r.id AND unidad_id IN
        (SELECT id FROM unidades_negocio WHERE empresa_id = r.id AND lower(btrim(nombre)) = 'laboratorio de imperios');
      UPDATE unidades_negocio SET activa = false WHERE empresa_id = r.id AND lower(btrim(nombre)) = 'laboratorio de imperios';
    END IF;
  END LOOP;
  PERFORM set_config('app.empresa_id', '', true);
END $$;
