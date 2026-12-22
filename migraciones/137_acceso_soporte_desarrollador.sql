-- Acceso de soporte del desarrollador (22-dic-2026, «sí» de Patricia): Manaury Enrique Gomez Guerrero, quien hizo el sistema,
-- vuelve a la firma de Empire como administrador y entra a la consola de la plataforma para resolver problemas técnicos.
-- Se identifica por su correo. Si la cuenta o la firma no existen (por ejemplo en una base de pruebas), no hace nada.
-- Entrar a los datos de una firma desde la consola sigue pidiendo dos pasos y el permiso de supervisión que da la firma.

INSERT INTO duenas_plataforma (correo) VALUES ('manaurig17@gmail.com') ON CONFLICT DO NOTHING;

INSERT INTO miembros_firma (firma_id, usuario_id, administrador)
SELECT DISTINCT mf.firma_id, u.id, true
  FROM usuarios u
  JOIN usuarios p ON p.email = 'empiretaxnlegal@gmail.com'
  JOIN miembros_firma mf ON mf.usuario_id = p.id AND mf.administrador
 WHERE u.email = 'manaurig17@gmail.com'
ON CONFLICT (firma_id, usuario_id) DO UPDATE SET administrador = true;
