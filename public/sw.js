// Muestra los avisos en el celular aunque el sistema esté cerrado, y al tocarlos abre la pantalla que corresponde.
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* aviso sin datos */ }
  e.waitUntil(self.registration.showNotification(d.titulo || "Empire Tax & Legal", {
    body: d.texto || "", icon: "/app/icono-192.png", badge: "/app/icono-192.png", data: { enlace: d.enlace || "/" },
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const enlace = e.notification.data && e.notification.data.enlace;
  const destino = typeof enlace === "string" && enlace.startsWith("/") && !enlace.startsWith("//") ? enlace : "/";
  e.waitUntil(self.clients.openWindow(destino));
});
