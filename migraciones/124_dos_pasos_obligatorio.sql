-- Ajustes del 11-dic, entrega 7a: la verificación en dos pasos es obligatoria para todo el equipo.
UPDATE firmas SET exigir_dos_pasos = true;
ALTER TABLE firmas ALTER COLUMN exigir_dos_pasos SET DEFAULT true;
