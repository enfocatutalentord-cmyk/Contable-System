-- Fase 2, entrega 13d: las tareas de impuestos que salen de cada iguala y los recordatorios al cliente. Los dos nacen apagados.
ALTER TABLE firmas ADD COLUMN impuestos_por_iguala boolean NOT NULL DEFAULT false;
ALTER TABLE firmas ADD COLUMN recordar_pendientes boolean NOT NULL DEFAULT false;

-- La declaración de una tarea creada sola ('606', 'IT-1', 'TSS'…); periodo = el mes declarado (AAAA-MM).
ALTER TABLE tareas ADD COLUMN obligacion text;
CREATE UNIQUE INDEX tareas_obligacion_idx ON tareas(empresa_id, obligacion, periodo) WHERE obligacion IS NOT NULL;
