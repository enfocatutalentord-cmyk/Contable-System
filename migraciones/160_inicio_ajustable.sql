-- Fase 2, entrega 13b: cada persona elige qué cuadros ve en su Inicio. Se guarda lo que esconde, así un cuadro nuevo aparece solo.
ALTER TABLE miembros_firma ADD COLUMN inicio_ocultos text[] NOT NULL DEFAULT '{}';
