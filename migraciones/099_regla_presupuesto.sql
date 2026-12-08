-- Reconstrucción, entrega 4a: nada se paga fuera del presupuesto. La regla la enciende quien autoriza, después de escribir los montos, y
-- vale para lo que se pague con fecha desde ese mes. Apagada (como nace), no cambia nada.
ALTER TABLE firmas ADD COLUMN regla_presupuesto_desde date;

-- Desde cuándo vale la regla en la empresa en curso (solo la que factura la firma). SECURITY DEFINER: el rol de la aplicación no lee firmas.
CREATE FUNCTION regla_presupuesto_desde() RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT regla_presupuesto_desde FROM firmas WHERE empresa_propia_id = empresa_actual() LIMIT 1
$$;
GRANT EXECUTE ON FUNCTION regla_presupuesto_desde() TO contable_app;

-- Lo que entró por encima del presupuesto: «subido» = quien autoriza subió el monto al registrarlo; «banco» = lo cobró el banco solo y
-- falta agregarlo. Es un registro: no se cambia ni se borra.
CREATE TABLE presupuesto_fuera (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  anio int NOT NULL CHECK (anio BETWEEN 2000 AND 2100),
  mes int NOT NULL CHECK (mes BETWEEN 1 AND 12),
  lista text NOT NULL CHECK (lista IN ('oficina', 'deuda')),
  categoria text NOT NULL CHECK (length(btrim(categoria)) BETWEEN 1 AND 80),
  como text NOT NULL CHECK (como IN ('subido', 'banco')),
  presupuesto numeric(18,2) NOT NULL,
  exceso numeric(18,2) NOT NULL CHECK (exceso > 0),
  concepto text NOT NULL,
  creado_por uuid NOT NULL REFERENCES usuarios(id),
  creado timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX presupuesto_fuera_mes ON presupuesto_fuera(empresa_id, anio, mes);
ALTER TABLE presupuesto_fuera ENABLE ROW LEVEL SECURITY;
ALTER TABLE presupuesto_fuera FORCE ROW LEVEL SECURITY;
CREATE POLICY presupuesto_fuera_empresa ON presupuesto_fuera USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
GRANT SELECT, INSERT ON presupuesto_fuera TO contable_app;
