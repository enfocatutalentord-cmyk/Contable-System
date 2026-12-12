// Crea las dos claves de los avisos al celular. Se corre una sola vez y se pegan en Vercel (Settings › Environment Variables).
import webpush from "web-push";

const { publicKey, privateKey } = webpush.generateVAPIDKeys();
console.log(`VAPID_PUBLICA=${publicKey}\nVAPID_PRIVADA=${privateKey}`);
