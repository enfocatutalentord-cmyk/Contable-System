-- Paso 4 de la certificación (pruebas de simulación): comprobantes propios con números e-NCF nuevos, guardados junto al set del Paso 2.
-- etapa 2 = set de pruebas de datos; etapa 4 = simulación.
ALTER TABLE ecf_set_pruebas ADD COLUMN etapa smallint NOT NULL DEFAULT 2 CHECK (etapa IN (2, 4));
DROP INDEX ecf_set_pruebas_caso;
CREATE UNIQUE INDEX ecf_set_pruebas_caso ON ecf_set_pruebas (empresa_id, etapa, clase, encf);
