-- Facturar en Empire: la secretaria puede cobrar más que el precio de lista si dice por qué. Ese motivo solo lo lee la dueña:
-- no sale en la factura, el PDF, el correo ni lo que ve el cliente.
ALTER TABLE facturas ADD COLUMN precio_motivo text;
