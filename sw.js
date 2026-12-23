// Guarda o app no aparelho para funcionar sem internet.
// IMPORTANTE: ao mudar qualquer arquivo do app, aumente este número.
const VERSAO = 'prodsol-2';
const ARQUIVOS = ['./', 'index.html', 'styles.css', 'manifest.webmanifest', 'js/app.js', 'js/ui.js', 'js/regras.js', 'js/xlsx.js',
  'js/planilha.js', 'js/relatorio.js', 'js/banco.js', 'js/backup.js', 'img/cesol.png', 'img/adesba.png', 'img/icone-180.png',
  'img/icone-192.png', 'img/icone-512.png', 'modelos/completo.xlsx', 'modelos/lite.xlsx'];

self.addEventListener('install', e => e.waitUntil(
  caches.open(VERSAO).then(c => c.addAll(ARQUIVOS.map(a => new Request(a, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('prodsol-') && k !== VERSAO).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSAO).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
