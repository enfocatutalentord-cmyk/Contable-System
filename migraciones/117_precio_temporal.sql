-- Formatos de Patricia, entrega 3: un cliente puede llevar por un tiempo los precios de otra categoría de la lista; al pasar la fecha vuelve
-- solo a la suya. La iguala temporal ya existía (tarifa especial con fecha).
ALTER TABLE clientes
  ADD COLUMN categoria_especial text CHECK (categoria_especial IN ('pequena', 'mediana', 'grande', 'emprendedor')),
  ADD COLUMN categoria_especial_hasta date,
  ADD CONSTRAINT clientes_precio_temporal CHECK ((categoria_especial IS NULL) = (categoria_especial_hasta IS NULL));

-- La categoría con la que se le cobra hoy (hora de República Dominicana).
CREATE FUNCTION categoria_vigente(c clientes) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN c.categoria_especial_hasta >= (now() AT TIME ZONE 'America/Santo_Domingo')::date THEN c.categoria_especial ELSE c.categoria END
$$;
