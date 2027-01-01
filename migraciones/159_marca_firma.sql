-- Fase 2, entrega 13a: logo y colores propios de cada firma. Vacío = como está hoy (la marca de Empire); no cambia nada al publicarse.
ALTER TABLE firmas ADD COLUMN marca_logo bytea, ADD COLUMN marca_logo_tipo text,
  ADD COLUMN marca_color text CHECK (marca_color ~ '^#[0-9a-f]{6}$'), ADD COLUMN marca_acento text CHECK (marca_acento ~ '^#[0-9a-f]{6}$');
