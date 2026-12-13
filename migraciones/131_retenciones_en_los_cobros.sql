-- Correcciones del 12-dic-2026, punto 11: Empire no usa las retenciones al cobrar a sus clientes, así que sus pantallas dejan de
-- pedirlas. Quien las necesite las enciende en Configuración de cuentas. No borra ninguna retención guardada ni cambia los cálculos,
-- y no toca las retenciones que se anotan en las facturas y compras de los clientes (606, 607, IT-1, IR-17).
ALTER TABLE empresas ADD COLUMN usa_retenciones boolean NOT NULL DEFAULT false;
