-- Ajustes del 11-dic, entrega 5: bienvenida del cliente nuevo (gastos por tipo de negocio y manual), vacaciones y datos de la propuesta.

CREATE TABLE tipos_negocio (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firma_id uuid NOT NULL REFERENCES firmas(id) ON DELETE CASCADE,
  nombre text NOT NULL CHECK (length(btrim(nombre)) BETWEEN 2 AND 80),
  gastos text NOT NULL DEFAULT '' CHECK (length(gastos) <= 4000),
  UNIQUE (firma_id, nombre)
);
CREATE TABLE bienvenida_manual (
  firma_id uuid PRIMARY KEY REFERENCES firmas(id) ON DELETE CASCADE,
  nombre text NOT NULL,
  contenido bytea NOT NULL,
  subido_en timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE empresas ADD COLUMN tipo_negocio_id uuid REFERENCES tipos_negocio(id) ON DELETE SET NULL;

ALTER TABLE propuestas ADD COLUMN procedimiento text CHECK (length(procedimiento) <= 3000),
                       ADD COLUMN etapas text CHECK (length(etapas) <= 3000);

ALTER TABLE enlaces_documento DROP CONSTRAINT enlaces_documento_tipo_check;
ALTER TABLE enlaces_documento ADD CONSTRAINT enlaces_documento_tipo_check
  CHECK (tipo IN ('factura', 'propuesta', 'documento', 'reporte', 'proyeccion', 'diagnostico', 'iguala', 'cronograma', 'bienvenida'));
ALTER TABLE mensajes_enviados DROP CONSTRAINT mensajes_enviados_ref_tipo_check;
ALTER TABLE mensajes_enviados ADD CONSTRAINT mensajes_enviados_ref_tipo_check
  CHECK (ref_tipo IN ('factura', 'cobro', 'propuesta', 'notificacion', 'reporte', 'proyeccion', 'expediente', 'formulario', 'diagnostico', 'tramite', 'cita', 'firma', 'entrega', 'pedido', 'entrega_solicitud', 'pedido_tramite', 'cronograma', 'bienvenida'));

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
          'Buenos días, [nombre]. Estas facturas de gastos de [empresa] no pudimos incluirlas en su 606 porque no pasaron la verificación (por ejemplo, un NCF que la DGII no reconoce o un RNC inactivo). En este enlace está el detalle con el suplidor, el NCF y el motivo: [enlace]. Le pedimos solicitar a cada suplidor la factura correcta y enviárnosla para incluirla. El enlace vence en 30 días. -- Empire Tax & Legal'),
         (fid, 'cambio_iguala', 34, 'Cambio de la iguala',
          'Buenos días, [nombre]. Le informamos que a partir de [mes] la iguala de [empresa] pasa a RD$[monto] al mes, más impuestos. Cualquier duda, con gusto le atendemos. -- Empire Tax & Legal'),
         (fid, 'bienvenida_cliente', 35, 'Bienvenida con gastos y manual',
          'Buenos días, [nombre]. Le damos la bienvenida a Empire Tax & Legal. En este enlace encontrará cómo trabajamos y la lista de gastos y compras que puede hacer para su negocio: [enlace]. El enlace vence en 30 días. -- Empire Tax & Legal')
  ON CONFLICT (firma_id, clave) DO NOTHING;
$$;

SELECT crear_plantillas_mensaje_extra(id) FROM firmas;
