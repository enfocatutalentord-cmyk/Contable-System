-- Reconstrucción, entrega 7: verificación automática de las facturas de gasto del 606 (documento «Sistema Empire · Recopilación general»,
-- Impuestos de clientes). Cada compra de un proveedor que se registra se revisa contra lo que el sistema puede comprobar (NCF bien escrito,
-- RNC del proveedor en el padrón de la DGII y, cuando hay QR, la consulta del timbre de la DGII). Lo que no es válido queda marcado, no pasa al
-- 606 (ni al ITBIS del IT-1) hasta resolverse y sale en el reporte «Facturas fuera del 606». Solo las compras nuevas: no se toca lo anterior.

CREATE TABLE verificaciones_compra (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  compra_id uuid NOT NULL UNIQUE REFERENCES compras(id) ON DELETE CASCADE,
  -- valida: todo lo que se pudo comprobar está bien. parcial: no hay errores pero algo no se pudo comprobar. invalida: hay un error.
  resultado text NOT NULL CHECK (resultado IN ('valida', 'parcial', 'invalida')),
  motivos jsonb NOT NULL DEFAULT '[]'::jsonb,            -- [{ nivel: 'error' | 'aviso', texto }]
  -- Lo que dijo la DGII al consultar el timbre del e-CF (solo cuando la factura trae su QR y la conexión llegó).
  en_vivo text CHECK (en_vivo IN ('aceptada', 'rechazada', 'no_encontrada', 'indeterminada')),
  en_vivo_en timestamptz,
  verificada_en timestamptz NOT NULL DEFAULT now(),
  -- Cómo se resuelve una factura marcada: pendiente → solicitada al suplidor → corregida (volvió a pasar la verificación),
  -- aceptada (la deja pasar quien tiene el permiso, con su motivo) o descartada (queda fuera del 606).
  gestion text CHECK (gestion IN ('pendiente', 'solicitada', 'corregida', 'aceptada', 'descartada')),
  gestion_nota text CHECK (length(gestion_nota) <= 500),
  gestion_por uuid REFERENCES usuarios(id),
  gestion_en timestamptz,
  solicitada_en timestamptz,
  -- Fuera del 606: marcada y sin resolver. «Descartada» sigue fuera para siempre, aunque después pase la verificación.
  fuera_606 boolean GENERATED ALWAYS AS (COALESCE((resultado = 'invalida' AND gestion IN ('pendiente', 'solicitada')) OR gestion = 'descartada', false)) STORED,
  CHECK (resultado <> 'invalida' OR gestion IS NOT NULL)
);
CREATE INDEX verificaciones_compra_fuera ON verificaciones_compra(empresa_id) WHERE fuera_606;
ALTER TABLE verificaciones_compra ENABLE ROW LEVEL SECURITY;
ALTER TABLE verificaciones_compra FORCE ROW LEVEL SECURITY;
CREATE POLICY verificaciones_compra_empresa ON verificaciones_compra USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());
GRANT SELECT, INSERT, UPDATE ON verificaciones_compra TO contable_app;
CREATE TRIGGER z_auditar AFTER INSERT OR UPDATE OR DELETE ON verificaciones_compra FOR EACH ROW EXECUTE FUNCTION auditar();
CREATE TRIGGER verificaciones_compra_referencias BEFORE INSERT OR UPDATE ON verificaciones_compra FOR EACH ROW
  EXECUTE FUNCTION validar_referencias_empresa('compras.compra_id');

-- ───── Mensaje predeterminado: las facturas que quedaron fuera del 606 ─────
-- (Patricia lo revisa y lo edita en Mensajes predeterminados.) La función se repite completa con los mensajes anteriores.
CREATE OR REPLACE FUNCTION crear_plantillas_mensaje_extra(fid uuid) RETURNS void LANGUAGE sql AS $$
  INSERT INTO plantillas_mensaje (firma_id, clave, orden, nombre, texto)
  VALUES (fid, 'solicitud_servicio', 25, 'Solicitud de servicio',
          'Buenos días, [nombre]. Para atender su solicitud, complete este formulario con lo que necesita y para cuándo: [enlace]. Con eso le preparamos la cotización. -- Empire Tax & Legal'),
         (fid, 'requisitos_servicio', 26, 'Requisitos del servicio',
          E'Buenos días, [nombre]. Para avanzar con [servicio] necesitamos que nos envíe lo siguiente:\n[requisitos]\nEn cuanto lo tengamos, empezamos. -- Empire Tax & Legal'),
         (fid, 'estado_tramite', 27, 'Estado del trámite',
          'Buenos días, [nombre]. Le contamos cómo va su trámite «[trámite]»: [estado]. [detalle] Cualquier duda, con gusto le atendemos. -- Empire Tax & Legal'),
         (fid, 'firma_documento', 28, 'Firma de documento',
          'Buenos días, [nombre]. Le enviamos «[documento]» para su firma. Puede leerlo y firmarlo desde su celular en este enlace: [enlace]. El enlace vence en 7 días. -- Empire Tax & Legal'),
         (fid, 'entrega_tramite', 29, 'Entrega de trámite',
          'Buenos días, [nombre]. Su trámite «[trámite]» está listo. Aquí puede ver el documento: [enlace]. El enlace vence en 30 días. Cualquier duda, con gusto le atendemos. -- Empire Tax & Legal'),
         (fid, 'correo_factura', 30, 'Correo: envío de factura',
          'Buenos días, [nombre]. Le compartimos su factura [número] por RD$[monto], que va adjunta en PDF. Agradecemos remitirnos el comprobante de pago respondiendo este correo.'),
         (fid, 'entrega_solicitud', 31, 'Entrega de solicitud',
          'Buenos días, [nombre]. Lo que nos pidió, «[servicio]», ya está listo. Aquí puede verlo: [enlace]. El enlace vence en 30 días. Cualquier duda, con gusto le atendemos. -- Empire Tax & Legal'),
         (fid, 'cronograma_tramite', 32, 'Cronograma del trámite',
          'Buenos días, [nombre]. En este enlace puede ver en qué paso va su trámite «[trámite]» y cuándo se lo entregamos: [enlace]. El enlace vence en 30 días. -- Empire Tax & Legal'),
         (fid, 'fuera_606', 33, 'Facturas fuera del 606',
          'Buenos días, [nombre]. Estas facturas de gastos de [empresa] no pudimos incluirlas en su 606 porque no pasaron la verificación (por ejemplo, un NCF que la DGII no reconoce o un RNC inactivo). En este enlace está el detalle con el suplidor, el NCF y el motivo: [enlace]. Le pedimos solicitar a cada suplidor la factura correcta y enviárnosla para incluirla. El enlace vence en 30 días. -- Empire Tax & Legal')
  ON CONFLICT (firma_id, clave) DO NOTHING;
$$;
SELECT crear_plantillas_mensaje_extra(id) FROM firmas;

-- ───── Consultar el padrón de la DGII desde una compra ─────
-- El padrón es de la plataforma (sin RLS y sin acceso del rol de la aplicación). Estas dos funciones dejan ver solo lo necesario para verificar un
-- RNC dentro de la misma transacción de la compra: la fecha de la última carga completa y los datos de un RNC.
CREATE OR REPLACE FUNCTION padron_cargado() RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT terminada::date FROM padron_cargas WHERE estado = 'completa' ORDER BY terminada DESC LIMIT 1
$$;
DROP FUNCTION IF EXISTS padron_de(text);
CREATE FUNCTION padron_de(p_rnc text)
RETURNS TABLE (rnc text, nombre text, nombre_comercial text, actividad text, estado text, regimen text, fecha_inicio text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.rnc, p.nombre, p.nombre_comercial, p.actividad, p.estado, p.regimen, to_char(p.fecha_inicio, 'YYYY-MM-DD') FROM padron_dgii p WHERE p.rnc = p_rnc
$$;
GRANT EXECUTE ON FUNCTION padron_cargado() TO contable_app;
GRANT EXECUTE ON FUNCTION padron_de(text) TO contable_app;
