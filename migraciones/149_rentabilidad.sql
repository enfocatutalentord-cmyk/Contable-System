-- Rediseño de la firma, entrega 13: Rentabilidad. Tiempo estándar de cada servicio y de cada tarea fija, sueldo asignado de cada persona
-- del equipo y el margen desde el que un cliente sale en rojo. Todo nace vacío: lo escribe la administradora.
ALTER TABLE servicios ADD COLUMN minutos_estandar integer CHECK (minutos_estandar BETWEEN 1 AND 60000);
ALTER TABLE plantillas_tarea ADD COLUMN minutos_estandar integer CHECK (minutos_estandar BETWEEN 1 AND 60000);
ALTER TABLE miembros_firma ADD COLUMN sueldo_mensual numeric(18,2) CHECK (sueldo_mensual > 0);
ALTER TABLE firmas ADD COLUMN margen_minimo integer NOT NULL DEFAULT 20 CHECK (margen_minimo BETWEEN 0 AND 100);
