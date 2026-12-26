// Service worker mínimo: deixa o app instalável sem guardar cache
// (cache velho já causou tela desatualizada — aqui todo pedido vai à rede).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
