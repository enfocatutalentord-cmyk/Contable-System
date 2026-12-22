-- Rediseño del 21-dic-2026, entrega 3 (Agenda). No borra nada.
-- Cada pendiente puede llevar el contacto con quien hay que comunicarse y el detalle; «descartado por el cliente» se distingue de lo
-- cancelado por la firma (cancelada, que ya existía) y de lo realizado.
ALTER TABLE tareas
  ADD COLUMN contacto_nombre text CHECK (contacto_nombre IS NULL OR length(contacto_nombre) <= 120),
  ADD COLUMN contacto_telefono text CHECK (contacto_telefono IS NULL OR length(contacto_telefono) <= 40),
  ADD COLUMN detalle text CHECK (detalle IS NULL OR length(detalle) <= 2000),
  ADD COLUMN descartada boolean NOT NULL DEFAULT false;

-- Las citas: contacto y teléfono, y «visita» además de en la oficina, virtual o llamada.
ALTER TABLE citas
  ADD COLUMN contacto_nombre text CHECK (contacto_nombre IS NULL OR length(contacto_nombre) <= 120),
  ADD COLUMN contacto_telefono text CHECK (contacto_telefono IS NULL OR length(contacto_telefono) <= 40);
ALTER TABLE citas DROP CONSTRAINT citas_modalidad_check;
ALTER TABLE citas ADD CONSTRAINT citas_modalidad_check CHECK (modalidad IN ('presencial', 'visita', 'virtual', 'llamada'));

-- Horario de citas de una persona (la administradora que las recibe). dia: 0 domingo … 6 sábado; sin fila, ese día no hay citas.
ALTER TABLE firmas ADD COLUMN citas_de uuid REFERENCES usuarios(id) ON DELETE SET NULL;
CREATE TABLE horario_citas (
  firma_id uuid NOT NULL REFERENCES firmas(id) ON DELETE CASCADE,
  dia int NOT NULL CHECK (dia BETWEEN 0 AND 6),
  desde time NOT NULL,
  hasta time NOT NULL CHECK (hasta > desde),
  PRIMARY KEY (firma_id, dia)
);
CREATE TABLE citas_no_disponible (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firma_id uuid NOT NULL REFERENCES firmas(id) ON DELETE CASCADE,
  desde date NOT NULL,
  hasta date NOT NULL CHECK (hasta >= desde),
  motivo text CHECK (motivo IS NULL OR length(motivo) <= 200)
);
CREATE INDEX citas_no_disponible_firma ON citas_no_disponible (firma_id, hasta);

-- El horario de la especificación, y la persona: Patricia si es administradora; si no, la primera administradora.
INSERT INTO horario_citas (firma_id, dia, desde, hasta)
SELECT f.id, h.dia, h.desde::time, h.hasta::time FROM firmas f
 CROSS JOIN (VALUES (1, '18:00', '20:00'), (2, '18:00', '20:00'), (3, '18:00', '20:00'), (4, '18:00', '20:00'), (5, '17:30', '20:00'), (6, '09:00', '18:00')) AS h(dia, desde, hasta);
UPDATE firmas f SET citas_de = (
  SELECT m.usuario_id FROM miembros_firma m JOIN usuarios u ON u.id = m.usuario_id
   WHERE m.firma_id = f.id AND m.administrador ORDER BY (lower(u.email) = 'patriciapm2312@gmail.com') DESC, u.nombre LIMIT 1);
