-- «purchase.corrected»: Vendario corrige el costo de una compra ya enviada. Empire cambia los importes de la compra (para que el 606 salga
-- bien) y registra el asiento de ajuste. Una compra registrada no se modifica (triggers de la fase 4); la corrección de Vendario es la única
-- excepción y solo para la compra que el sistema marca con «app.vendario_corrige» dentro de su propia transacción: cambian los tres importes
-- (subtotal, ITBIS y total) y sus líneas; nada más.
CREATE OR REPLACE FUNCTION compras_proteger() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  libres text[] := ARRAY['anulada', 'motivo_anulacion', 'motivo_608', 'anulada_por', 'anulada_en'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.estado <> 'borrador' AND EXISTS (SELECT 1 FROM empresas WHERE id = OLD.empresa_id) THEN
      RAISE EXCEPTION 'Una compra registrada no se borra; se anula' USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF current_setting('app.vendario_corrige', true) = OLD.id::text THEN
    libres := libres || ARRAY['subtotal', 'itbis', 'total', 'modificado_por', 'modificado_en'];
  END IF;
  IF OLD.estado = 'registrada' AND (to_jsonb(NEW) - libres) <> (to_jsonb(OLD) - libres) THEN
    RAISE EXCEPTION 'Una compra registrada no se modifica; se anula o se corrige con la nota de crédito del proveedor' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.anulada AND NOT NEW.anulada THEN
    RAISE EXCEPTION 'Una compra anulada no se puede reactivar' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION lineas_compra_proteger() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  cid uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.compra_id ELSE NEW.compra_id END;
BEGIN
  IF current_setting('app.vendario_corrige', true) = cid::text THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF EXISTS (SELECT 1 FROM compras c JOIN empresas e ON e.id = c.empresa_id WHERE c.id = cid AND c.estado <> 'borrador') THEN
    RAISE EXCEPTION 'Las líneas de una compra registrada no se modifican' USING ERRCODE = 'check_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;

-- Las correcciones que llegaron antes de que Empire las entendiera quedaron registradas solo como asiento y la compra sigue con el costo
-- anterior. Vuelven a la cola; el asiento que ya tienen se conserva y no se repite.
UPDATE vendario_eventos x
   SET estado = 'pendiente', motivo = 'Falta corregir la compra (el asiento ya está registrado)'
  FROM vendario_eventos o
 WHERE x.tipo = 'purchase.corrected' AND x.estado = 'contabilizado' AND x.compra_id IS NULL
   AND o.id = x.revierte AND o.compra_id IS NOT NULL;
