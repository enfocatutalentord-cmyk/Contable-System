-- «purchase.voided»: las anulaciones de compra que llegaron antes de que Empire las entendiera quedaron registradas solo como asiento, y la
-- compra sigue en el 606. Vuelven a la cola para anular la compra; el asiento que ya tienen se conserva y no se repite.
UPDATE vendario_eventos x
   SET estado = 'pendiente', motivo = 'Falta anular la compra (el asiento ya está registrado)'
  FROM vendario_eventos o
 WHERE x.tipo = 'purchase.voided' AND x.estado = 'contabilizado' AND x.compra_id IS NULL
   AND o.id = x.revierte AND o.compra_id IS NOT NULL;
