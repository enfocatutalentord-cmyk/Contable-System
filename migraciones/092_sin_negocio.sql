-- Reconstrucción, entrega 1 (documento «Sistema Empire · Recopilación general», 3-dic-2026): «Jenises: todo el sistema, menos Contabilidad
-- Empire, el presupuesto y los Reportes del negocio». Es una marca por persona, aparte de sus permisos: aunque sea administradora de la
-- firma, quien la tiene no ve las empresas propias (Contabilidad), el presupuesto ni la rentabilidad. Solo suma una columna; no cambia datos.
ALTER TABLE miembros_firma ADD COLUMN IF NOT EXISTS sin_negocio boolean NOT NULL DEFAULT false;
