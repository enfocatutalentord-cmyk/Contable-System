-- Rediseño del 21-dic-2026, entrega 9 · Clientes: «Esporádico» pasa a «Por facturación». No borra nada; el cambio queda en el historial.
UPDATE empresas SET tipo_cliente = 'por_trabajo' WHERE tipo_cliente = 'esporadico';

-- Lo que todavía escriba «esporádico» (una importación vieja) queda como «por facturación».
CREATE FUNCTION tipo_cliente_unico() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.tipo_cliente = 'esporadico' THEN NEW.tipo_cliente := 'por_trabajo'; END IF;
  RETURN NEW;
END $$;
-- El nombre hace que corra antes de copiar el tipo a la facturación.
CREATE TRIGGER a_tipo_cliente_unico BEFORE INSERT OR UPDATE OF tipo_cliente ON empresas FOR EACH ROW EXECUTE FUNCTION tipo_cliente_unico();
