// URL del servidor WebSocket. Vacío = el mismo sitio que sirve la página (local u Render).
// Si la web está en Firebase Hosting, aquí va la URL del servidor.
window.MAGNATE_WS = (location.hostname.endsWith('.web.app') || location.hostname.endsWith('.firebaseapp.com'))
  ? 'wss://magnate-online.onrender.com'
  : '';
