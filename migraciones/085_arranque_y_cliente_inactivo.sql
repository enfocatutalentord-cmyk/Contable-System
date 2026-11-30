-- Rediseño por menú, entrega A (30-nov-2026): «todo se maneja desde diciembre 2026 en adelante» y un cliente inactivo no genera iguala.

-- Fecha de arranque de la firma: las obligaciones periódicas (declaraciones, tareas del cronograma, reporte del mes) que vencían antes
-- no se avisan ni se arrastran. Se corta por fecha de vencimiento: las declaraciones de noviembre, que vencen en diciembre, sí salen.
-- Lo que sigue pendiente hoy (documentos vencidos, pagos sin hacer, trámites, comprobantes, certificados) no se corta. Vacía = sin corte.
ALTER TABLE firmas ADD COLUMN fecha_arranque date;
UPDATE firmas SET fecha_arranque = DATE '2026-12-01';

-- La fecha de arranque de la firma de la empresa en curso (las alertas e Impuestos del mes corren con el rol de la empresa).
CREATE FUNCTION arranque_firma() RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT f.fecha_arranque FROM empresas e JOIN firmas f ON f.id = e.firma_id WHERE e.id = empresa_actual()
$$;
GRANT EXECUTE ON FUNCTION arranque_firma() TO contable_app;

-- ¿Este cliente de la facturación de Empire es una empresa de la firma que está inactiva o retirada? Entonces no se le preparan
-- igualas ni facturas recurrentes. Solo responde por clientes de la empresa en curso.
CREATE FUNCTION cliente_inactivo_en_firma(cid uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM clientes c JOIN empresas e ON e.id = c.empresa_vinculada_id
                  WHERE c.id = cid AND c.empresa_id = empresa_actual() AND (NOT e.activa OR e.estado_cliente = 'retirado'))
$$;
GRANT EXECUTE ON FUNCTION cliente_inactivo_en_firma(uuid) TO contable_app;
