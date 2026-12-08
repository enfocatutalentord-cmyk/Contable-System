-- Reconstrucción, entrega 3b (documento «Sistema Empire · Recopilación general», «Facturas pendientes y suspensión»): al llegar a la
-- tercera factura de iguala vencida el cliente queda suspendido, el sistema prepara el cargo de activación (10 % de su iguala) y la
-- suspensión se quita sola al pagar todo, o la levanta quien autoriza escribiendo el motivo. Solo suma; no borra ni cambia datos.

-- El servicio del catálogo «Cargo de activación» (uno por empresa).
ALTER TABLE servicios ADD COLUMN cargo_activacion boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX servicios_cargo_activacion_idx ON servicios(empresa_id) WHERE cargo_activacion;

-- empresa_id es la empresa que factura; cliente_empresa_id, la empresa del cliente en la firma (para marcarla y cerrarle trabajos nuevos).
CREATE TABLE suspensiones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  cliente_id uuid NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  cliente_empresa_id uuid REFERENCES empresas(id) ON DELETE SET NULL,
  desde date NOT NULL,
  detalle text NOT NULL,
  factura_cargo_id uuid REFERENCES facturas(id) ON DELETE SET NULL,
  levantada date,
  como text CHECK (como IN ('pago', 'autorizacion')),
  levantada_por uuid REFERENCES usuarios(id),
  motivo text,
  creado timestamptz NOT NULL DEFAULT now(),
  CHECK ((levantada IS NULL) = (como IS NULL)),
  CHECK (como IS DISTINCT FROM 'autorizacion' OR (motivo IS NOT NULL AND levantada_por IS NOT NULL))
);
CREATE UNIQUE INDEX suspensiones_abierta_idx ON suspensiones(cliente_id) WHERE levantada IS NULL;
CREATE INDEX suspensiones_empresa_cliente_idx ON suspensiones(cliente_empresa_id) WHERE levantada IS NULL;

-- Sin FORCE: la marca de «suspendido» se consulta también desde las pantallas de la firma y del cliente (como los formularios).
ALTER TABLE suspensiones ENABLE ROW LEVEL SECURITY;
CREATE POLICY suspensiones_empresa ON suspensiones USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
GRANT SELECT, INSERT, UPDATE ON suspensiones TO contable_app;
CREATE TRIGGER z_auditar AFTER INSERT OR UPDATE OR DELETE ON suspensiones FOR EACH ROW EXECUTE FUNCTION auditar();
CREATE TRIGGER suspensiones_referencias BEFORE INSERT ON suspensiones FOR EACH ROW EXECUTE FUNCTION acuerdo_referencias();

-- Se quita sola cuando el cargo de activación está emitido y pagado y al cliente no le queda ninguna factura con saldo.
CREATE FUNCTION levantar_si_pago(sid uuid) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
  UPDATE suspensiones s SET levantada = (now() AT TIME ZONE 'America/Santo_Domingo')::date, como = 'pago'
   WHERE s.id = sid AND s.levantada IS NULL
     AND EXISTS (SELECT 1 FROM facturas c JOIN saldos_factura x ON x.factura_id = c.id
                  WHERE c.id = s.factura_cargo_id AND NOT c.anulada AND x.saldo <= 0)
     AND NOT EXISTS (SELECT 1 FROM facturas f JOIN saldos_factura x ON x.factura_id = f.id
                      WHERE f.cliente_id = s.cliente_id AND f.empresa_id = s.empresa_id AND NOT f.anulada AND x.saldo > 0);
  RETURN FOUND;
END $$;
GRANT EXECUTE ON FUNCTION levantar_si_pago(uuid) TO contable_app;

-- Al registrar un pago, por cualquier camino, se mira si con él se quita la suspensión.
CREATE FUNCTION suspension_al_cobrar() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM levantar_si_pago(s.id) FROM suspensiones s JOIN facturas f ON f.cliente_id = s.cliente_id
    WHERE f.id = NEW.factura_id AND s.levantada IS NULL;
  RETURN NULL;
END $$;
CREATE TRIGGER suspension_al_cobrar AFTER INSERT ON aplicaciones_cobro FOR EACH ROW EXECUTE FUNCTION suspension_al_cobrar();

-- Si se anula el pago con el que se quitó, vuelve a estar suspendido (con el mismo cargo).
CREATE FUNCTION suspension_al_anular_cobro() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE suspensiones s SET levantada = NULL, como = NULL
   WHERE s.id = (SELECT x.id FROM suspensiones x WHERE x.cliente_id = NEW.cliente_id ORDER BY x.creado DESC LIMIT 1)
     AND s.como = 'pago' AND s.levantada >= (NEW.creado AT TIME ZONE 'America/Santo_Domingo')::date;
  RETURN NULL;
END $$;
CREATE TRIGGER suspension_al_anular_cobro AFTER UPDATE OF anulado ON cobros
  FOR EACH ROW WHEN (NEW.anulado AND NOT OLD.anulado) EXECUTE FUNCTION suspension_al_anular_cobro();

-- Con el cliente suspendido no se le abren solicitudes ni trámites nuevos. La aplicación lo permite (app.suspendido_autorizado) cuando
-- quien lo crea es quien autoriza, o cuando es el propio cliente quien escribe (su pedido llega marcado, pero no es trabajo todavía).
CREATE FUNCTION trabajo_de_suspendido() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF COALESCE(current_setting('app.suspendido_autorizado', true), '') <> '1' AND EXISTS (
       SELECT 1 FROM suspensiones s JOIN empresas e ON e.id = s.cliente_empresa_id JOIN firmas f ON f.id = e.firma_id
        WHERE s.cliente_empresa_id = NEW.empresa_id AND s.levantada IS NULL AND f.empresa_propia_id = s.empresa_id) THEN
    RAISE EXCEPTION 'Este cliente está suspendido por falta de pago: no se le abren trabajos nuevos. Solo quien autoriza puede hacerlo.'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER solicitudes_suspendido BEFORE INSERT ON solicitudes FOR EACH ROW EXECUTE FUNCTION trabajo_de_suspendido();
CREATE TRIGGER tramites_suspendido BEFORE INSERT ON tramites FOR EACH ROW EXECUTE FUNCTION trabajo_de_suspendido();
