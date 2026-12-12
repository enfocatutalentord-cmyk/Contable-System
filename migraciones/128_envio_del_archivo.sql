-- El mensaje puede llevar el archivo en sí en vez de un enlace: queda anotado para que entregas y «deshacer» sigan igual.
ALTER TABLE mensajes_enviados ADD COLUMN adjunto boolean NOT NULL DEFAULT false;
