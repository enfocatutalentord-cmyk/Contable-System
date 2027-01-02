-- Fase 3, entrega 18b: lo que le faltaba a la aplicación del cliente (pedir cita y avisar un pago). Solo agrega.

-- Las citas que pide el propio cliente desde su aplicación: así sabe cuáles puede cancelar.
ALTER TABLE citas ADD COLUMN pedida_por_cliente boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION aviso_cita() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE fid uuid; cliente text;
BEGIN
  SELECT firma_id, nombre INTO fid, cliente FROM empresas WHERE id = NEW.empresa_id;
  PERFORM poner_aviso(fid, a, NEW.creado_por, CASE WHEN NEW.pedida_por_cliente THEN 'Un cliente pidió una cita' ELSE 'Te agendaron una cita' END,
                      CASE WHEN NEW.pedida_por_cliente THEN cliente ELSE NEW.titulo END || ' · ' || to_char(NEW.fecha, 'DD/MM') || ' ' || to_char(NEW.hora, 'HH12:MI AM'),
                      '/firma/' || fid || '/mi-agenda?dia=' || to_char(NEW.fecha, 'YYYY-MM-DD'))
     FROM unnest(NEW.asistentes) a;
  RETURN NULL;
END $$;

-- Lo que el cliente dice que pagó, con su comprobante, hasta que alguien de la firma lo registra. Vive en la empresa que factura.
-- No toca la contabilidad: el cobro se hace al confirmar, con la función de siempre.
CREATE TABLE pagos_avisados (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  cliente_id uuid NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  monto numeric(18,2) NOT NULL CHECK (monto > 0),
  fecha date NOT NULL,
  referencia text CHECK (length(referencia) <= 60),
  archivo bytea NOT NULL,
  archivo_nombre text NOT NULL,
  archivo_tipo text NOT NULL,
  estado text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'confirmado', 'rechazado')),
  motivo text CHECK (length(motivo) <= 300),
  avisado_por uuid NOT NULL REFERENCES usuarios(id),
  creado timestamptz NOT NULL DEFAULT now(),
  resuelto_por uuid REFERENCES usuarios(id),
  resuelto_en timestamptz
);
CREATE INDEX pagos_avisados_cliente ON pagos_avisados (empresa_id, cliente_id, creado);

ALTER TABLE pagos_avisados ENABLE ROW LEVEL SECURITY;
ALTER TABLE pagos_avisados FORCE ROW LEVEL SECURITY;
CREATE POLICY pagos_avisados_empresa ON pagos_avisados USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
GRANT SELECT, INSERT, UPDATE ON pagos_avisados TO contable_app;
CREATE TRIGGER pagos_avisados_referencias BEFORE INSERT OR UPDATE ON pagos_avisados FOR EACH ROW
  EXECUTE FUNCTION validar_referencias_empresa('clientes.cliente_id');

CREATE FUNCTION aviso_pago_cliente() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE fid uuid;
BEGIN
  SELECT firma_id INTO fid FROM empresas WHERE id = NEW.empresa_id;
  PERFORM poner_aviso(fid, m.usuario_id, NEW.avisado_por, 'Un cliente avisó un pago', c.nombre || ' · ' || to_char(NEW.monto, 'FM999,999,990.00'),
                      '/e/' || NEW.empresa_id || '/cobros')
     FROM miembros_firma m, clientes c WHERE m.firma_id = fid AND m.administrador AND NOT m.sin_negocio AND c.id = NEW.cliente_id;
  RETURN NULL;
END $$;
CREATE TRIGGER pagos_avisados_aviso AFTER INSERT ON pagos_avisados FOR EACH ROW EXECUTE FUNCTION aviso_pago_cliente();
