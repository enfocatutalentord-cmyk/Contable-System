-- Correcciones del 12-dic-2026, puntos 4 y 13: en el Registro del presupuesto, cada deuda lleva su frecuencia y un plan de cuotas que se
-- revisa y se aprueba; cada meta, lo que se aparta y cada cuánto; y cada gasto, si es fijo, variable o esporádico. Lo ya cargado queda
-- aprobado, mensual y variable: nada cambia hasta que se toque.
ALTER TABLE deudas_presupuesto
  ADD COLUMN frecuencia text NOT NULL DEFAULT 'mensual' CHECK (frecuencia IN ('semanal', 'quincenal', 'mensual', 'trimestral', 'anual')),
  ADD COLUMN aprobada boolean NOT NULL DEFAULT true;
ALTER TABLE metas_ahorro
  ADD COLUMN aporte numeric(18,2) NOT NULL DEFAULT 0 CHECK (aporte >= 0),
  ADD COLUMN frecuencia text NOT NULL DEFAULT 'mensual' CHECK (frecuencia IN ('semanal', 'quincenal', 'mensual', 'trimestral', 'anual'));
ALTER TABLE presupuesto_categorias
  ADD COLUMN clase text NOT NULL DEFAULT 'variable' CHECK (clase IN ('fijo', 'variable', 'esporadico'));
