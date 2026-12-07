-- Reconstrucción, entrega 3a (documento «Sistema Empire · Recopilación general», apartados «Igualas y cobros», «Política de igualas» y
-- «Cobro de la mensualidad del sistema»; «sí, con las recomendadas» del 7-dic-2026): las igualas se preparan solas, el aumento anual se
-- aplica solo, la mensualidad del sistema sale en la misma factura y se recuerda cobrar el IR-2 aparte. Solo suma; no borra ni cambia datos.

-- ───── Aumento anual automático ─────
-- Los que aplica el sistema no tienen quién los confirmó.
ALTER TABLE aumentos_iguala ALTER COLUMN confirmado_por DROP NOT NULL;
ALTER TABLE aumentos_iguala ADD COLUMN automatico boolean NOT NULL DEFAULT false;
ALTER TABLE aumentos_iguala ADD CONSTRAINT aumentos_iguala_quien_check CHECK (automatico OR confirmado_por IS NOT NULL);

-- ───── Mensualidad del sistema ─────
-- El servicio del catálogo «Pago de sistema contable» (uno por empresa). Su línea no lleva el cargo por la aplicación.
ALTER TABLE servicios ADD COLUMN pago_sistema boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX servicios_pago_sistema_idx ON servicios(empresa_id) WHERE pago_sistema;

-- Qué clientes de la empresa que factura pagan el sistema y cuánto al mes (sin ITBIS). El día de facturación y el de pago solo se usan
-- cuando el cliente no tiene iguala: con iguala sale en la misma factura.
CREATE TABLE mensualidades_sistema (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  cliente_id uuid NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  monto numeric(18,2) NOT NULL CHECK (monto > 0),
  desde date NOT NULL,
  dia_facturacion int NOT NULL DEFAULT 25 CHECK (dia_facturacion BETWEEN 25 AND 30),
  dia_pago int NOT NULL DEFAULT 5 CHECK (dia_pago BETWEEN 1 AND 30),
  activa boolean NOT NULL DEFAULT true,
  creado timestamptz NOT NULL DEFAULT now(),
  UNIQUE (empresa_id, cliente_id)
);

ALTER TABLE facturas ADD COLUMN mensualidad_id uuid REFERENCES mensualidades_sistema(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX facturas_mensualidad_periodo_idx ON facturas(mensualidad_id, periodo) WHERE mensualidad_id IS NOT NULL AND NOT anulada;

-- ───── IR-2 aparte de la iguala ─────
-- «Ya se cobró»: quita el recordatorio de ese cliente para ese ejercicio (AAAAMM del mes de cierre).
CREATE TABLE cobros_ir2 (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  cliente_id uuid NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  ejercicio text NOT NULL CHECK (ejercicio ~ '^[0-9]{6}$'),
  marcado_por uuid NOT NULL REFERENCES usuarios(id),
  marcado_en timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cliente_id, ejercicio)
);

-- ───── Preparación diaria ─────
-- Qué días corrió la preparación de las igualas y qué pasó: sirve para no repetirla, para recuperar un día perdido y para verla en pantalla.
CREATE TABLE generaciones_igualas (
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  fecha date NOT NULL,
  creadas int NOT NULL DEFAULT 0,
  errores jsonb NOT NULL DEFAULT '[]'::jsonb,
  ejecutada timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (empresa_id, fecha)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['mensualidades_sistema', 'cobros_ir2', 'generaciones_igualas'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual())', t || '_empresa', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO contable_app', t);
  END LOOP;
END $$;
CREATE TRIGGER z_auditar AFTER INSERT OR UPDATE OR DELETE ON mensualidades_sistema FOR EACH ROW EXECUTE FUNCTION auditar();
CREATE TRIGGER z_auditar AFTER INSERT OR UPDATE OR DELETE ON cobros_ir2 FOR EACH ROW EXECUTE FUNCTION auditar();
-- El cliente es de la misma empresa (la función ya existe para acuerdos y plantillas).
CREATE TRIGGER mensualidades_referencias BEFORE INSERT OR UPDATE ON mensualidades_sistema FOR EACH ROW EXECUTE FUNCTION acuerdo_referencias();
CREATE TRIGGER cobros_ir2_referencias BEFORE INSERT OR UPDATE ON cobros_ir2 FOR EACH ROW EXECUTE FUNCTION acuerdo_referencias();

-- La factura que solo lleva la mensualidad del sistema también se verifica antes de enviarse.
DROP POLICY verificaciones_iguala_empresa ON verificaciones_iguala;
CREATE POLICY verificaciones_iguala_empresa ON verificaciones_iguala
  USING (empresa_id = empresa_actual())
  WITH CHECK (empresa_id = empresa_actual()
              AND EXISTS (SELECT 1 FROM facturas f WHERE f.id = factura_id AND f.empresa_id = empresa_actual()
                             AND (f.acuerdo_id IS NOT NULL OR f.mensualidad_id IS NOT NULL)));

-- El cargo por la aplicación no sale de la línea del pago del sistema.
CREATE OR REPLACE FUNCTION cargo_de_factura(fid uuid) RETURNS numeric LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN f.cargo_app_pct IS NULL OR f.tipo_ncf IN ('B04', 'E34') THEN 0
              ELSE round(COALESCE((SELECT sum(l.subtotal) FROM lineas_factura l JOIN servicios s ON s.id = l.servicio_id
                                    WHERE l.factura_id = f.id AND NOT s.pago_sistema), 0)
                         * f.cargo_app_pct / (100 + f.cargo_app_pct), 2) END
    FROM facturas f WHERE f.id = fid
$$;

-- El mes de cierre de un cliente que presenta IR-2 (persona jurídica). La empresa que factura no puede leer la ficha de otra empresa.
CREATE FUNCTION cierre_ir2_de_cliente(cid uuid) RETURNS int LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT e.mes_cierre FROM clientes c JOIN empresas e ON e.id = c.empresa_vinculada_id
   WHERE c.id = cid AND c.empresa_id = empresa_actual() AND e.tipo_persona = 'juridica'
$$;
GRANT EXECUTE ON FUNCTION cierre_ir2_de_cliente(uuid) TO contable_app;
