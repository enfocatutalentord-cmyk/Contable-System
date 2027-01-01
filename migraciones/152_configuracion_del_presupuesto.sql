-- Fase 2, entrega 3 (documento «Segunda fase del sistema», 30-dic-2026): cada tipo de gasto dice si lleva comprobante, si va al 606 y cuáles
-- son sus proveedores de siempre; puede ser fijo, variable o anual; los tipos de meta de ahorro son una lista de la firma, y el presupuesto
-- también guarda lo que se espera cobrar. Solo agrega: lo que ya estaba sigue igual.
ALTER TABLE presupuesto_categorias DROP CONSTRAINT presupuesto_categorias_clase_check;
ALTER TABLE presupuesto_categorias ADD CONSTRAINT presupuesto_categorias_clase_check CHECK (clase IN ('fijo', 'variable', 'anual', 'esporadico'));
ALTER TABLE presupuesto_categorias DROP CONSTRAINT presupuesto_categorias_lista_check;
ALTER TABLE presupuesto_categorias ADD CONSTRAINT presupuesto_categorias_lista_check CHECK (lista IN ('oficina', 'personal', 'ingreso', 'meta'));
ALTER TABLE presupuesto_categorias
  ADD COLUMN comprobante text NOT NULL DEFAULT 'a_veces' CHECK (comprobante IN ('si', 'no', 'a_veces')),
  ADD COLUMN va_606 boolean NOT NULL DEFAULT false,
  ADD COLUMN proveedores uuid[] NOT NULL DEFAULT '{}';
ALTER TABLE presupuesto_montos DROP CONSTRAINT presupuesto_montos_lista_check;
ALTER TABLE presupuesto_montos ADD CONSTRAINT presupuesto_montos_lista_check CHECK (lista IN ('oficina', 'personal', 'ahorro', 'deuda', 'ingreso'));
GRANT DELETE ON presupuesto_categorias TO contable_app;
