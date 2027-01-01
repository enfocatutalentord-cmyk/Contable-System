-- Fase 2, entrega 11: accesos por módulo en Personas y accesos («Acceso» o «Solo ver»). Vacío = la persona sigue como estaba (sus
-- permisos propios o su rol cliente por cliente) hasta que se guarden sus módulos. No cambia ningún acceso al publicarse.
ALTER TABLE miembros_firma ADD COLUMN modulos jsonb;
