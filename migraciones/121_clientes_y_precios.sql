-- Ajustes del 11-dic-2026, entrega 4 · Clientes y precios: emprendedor por seis meses con su categoría siguiente y el aviso de cambio de iguala.

ALTER TABLE clientes
  ADD COLUMN categoria_despues text CHECK (categoria_despues IN ('pequena', 'mediana', 'grande')),
  ADD COLUMN emprendedor_hasta date,
  ADD CONSTRAINT clientes_emprendedor CHECK ((categoria_despues IS NULL) = (emprendedor_hasta IS NULL));

-- La categoría con la que se le cobra hoy: la especial mientras rija; el emprendedor, al pasar su plazo, ya paga la siguiente.
CREATE OR REPLACE FUNCTION categoria_vigente(c clientes) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN c.categoria_especial_hasta >= (now() AT TIME ZONE 'America/Santo_Domingo')::date THEN c.categoria_especial
              WHEN c.categoria = 'emprendedor' AND c.emprendedor_hasta < (now() AT TIME ZONE 'America/Santo_Domingo')::date THEN c.categoria_despues
              ELSE c.categoria END
$$;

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
          'Buenos días, [nombre]. Le informamos que a partir de [mes] la iguala de [empresa] pasa a RD$[monto] al mes, más impuestos. Cualquier duda, con gusto le atendemos. -- Empire Tax & Legal')
  ON CONFLICT (firma_id, clave) DO NOTHING;
$$;

SELECT crear_plantillas_mensaje_extra(id) FROM firmas;
