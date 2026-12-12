-- 12-dic-2026: dos clientes con el mismo RNC hacían fallar la preparación de Empire (clientes_rnc_idx) y la contabilidad y el
-- presupuesto no aparecían. El segundo queda en la facturación sin RNC hasta que se corrija su ficha.
CREATE OR REPLACE FUNCTION public.sincronizar_cliente_de_firma(eid uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  e record;
  propia uuid;
  antes text := current_setting('app.empresa_id', true);
  cid uuid;
  tipo text;
BEGIN
  SELECT id, firma_id, nombre, rnc, tipo_identificacion, correo, telefono, direccion, categoria, tipo_cliente, usa_aplicacion INTO e FROM empresas WHERE id = eid;
  IF e.id IS NULL OR e.firma_id IS NULL THEN RETURN; END IF;
  SELECT empresa_propia_id INTO propia FROM firmas WHERE id = e.firma_id;
  IF propia IS NULL OR propia = eid THEN RETURN; END IF;
  tipo := CASE WHEN e.rnc IS NULL THEN NULL WHEN length(e.rnc) = 9 THEN 'rnc' ELSE 'cedula' END;
  PERFORM set_config('app.empresa_id', propia::text, true);
  SELECT id INTO cid FROM clientes WHERE empresa_id = propia AND empresa_vinculada_id = eid;
  IF cid IS NULL AND e.rnc IS NOT NULL THEN
    SELECT id INTO cid FROM clientes WHERE empresa_id = propia AND rnc = e.rnc AND empresa_vinculada_id IS NULL;
  END IF;
  IF cid IS NULL THEN
    BEGIN
      INSERT INTO clientes (empresa_id, nombre, rnc, tipo_identificacion, email, telefono, direccion, categoria, tipo_cliente, usa_aplicacion, empresa_vinculada_id)
      VALUES (propia, e.nombre, e.rnc, tipo, e.correo, e.telefono, e.direccion, e.categoria, e.tipo_cliente, e.usa_aplicacion, eid);
    EXCEPTION WHEN unique_violation THEN
      INSERT INTO clientes (empresa_id, nombre, rnc, tipo_identificacion, email, telefono, direccion, categoria, tipo_cliente, usa_aplicacion, empresa_vinculada_id)
      VALUES (propia, e.nombre, NULL, NULL, e.correo, e.telefono, e.direccion, e.categoria, e.tipo_cliente, e.usa_aplicacion, eid);
    END;
  ELSE
    BEGIN
      UPDATE clientes SET nombre = e.nombre, rnc = e.rnc, tipo_identificacion = tipo, email = e.correo, telefono = e.telefono,
                          direccion = e.direccion, categoria = e.categoria, tipo_cliente = e.tipo_cliente, usa_aplicacion = e.usa_aplicacion, empresa_vinculada_id = eid
       WHERE id = cid;
    EXCEPTION WHEN unique_violation THEN
      UPDATE clientes SET nombre = e.nombre, email = e.correo, telefono = e.telefono, direccion = e.direccion,
                          categoria = e.categoria, tipo_cliente = e.tipo_cliente, usa_aplicacion = e.usa_aplicacion, empresa_vinculada_id = eid
       WHERE id = cid;
    END;
  END IF;
  PERFORM set_config('app.empresa_id', COALESCE(antes, ''), true);
END $function$;
