# Magnate — juego de mesa online

Juego de compraventa de propiedades para 2–6 jugadores, en tiempo real y en 3D. Servidor Node.js + WebSockets; el cliente es una página web sin build (Three.js incluido en `public/vendor`).

- Tablero 3D con fichas, dados, casas y hoteles; cámara que sigue la acción (o libre: arrastrar para girar, rueda/pellizco para zoom).
- Efectos de sonido sintetizados (sin archivos de audio).
- Jugar solo contra la compu (1–5 bots) o salas privadas con código; se pueden añadir bots a cualquier sala.
- Reglas de la sala: dinero inicial, bote del Parking, Salida doble, subastas, cobrar desde la cárcel.
- Tratos con contraofertas; los bots aceptan, rechazan y proponen tratos.
- Atajos: Espacio/Enter para tirar o terminar turno, E para terminar.

## Ejecutar en local

```
npm install
npm start
```

Abre http://localhost:3000, crea una sala y comparte el código de 4 letras (o el enlace) con tus amigos.

## Jugar con amigos por internet

El servidor tiene que ser accesible desde internet. Dos opciones:

1. **Temporal (desde tu PC):** con el servidor en marcha, crea un túnel, por ejemplo `cloudflared tunnel --url http://localhost:3000`, y comparte la URL https que te dé.
2. **Permanente:** súbelo a cualquier hosting de Node con WebSockets (Render, Railway, Fly.io…). Comando de arranque: `npm start`. Usa la variable `PORT` que te dé el hosting (ya se respeta). Ruta de salud: `/healthz`.

> Las salas viven en la memoria del servidor: si el servidor se reinicia, las partidas en curso se pierden.

## Estructura

- `game.js` — motor de reglas (autoritativo: valida todo en el servidor).
- `bots.js` — decisiones de los bots.
- `server.js` — HTTP estático + salas por WebSocket, reconexión, chat.
- `public/` — cliente: `app.js` (interfaz), `scene3d.js` (escena 3D), `sound.js` (sonidos), `board.js` (tablero, compartido con el servidor).
- `test/fuzz.js` — prueba de estrés del motor: `npm test`.

## Reglas incluidas

Dados y dobles (3 dobles = cárcel), cárcel (pagar, carta o dobles), compra y subasta, alquileres (grupo completo ×2, casas y hotel, estaciones, compañías), impuestos, cartas de Suerte y Fondo Común, construcción pareja, hipotecas, tratos entre jugadores (dinero, propiedades y cartas), deudas, bancarrota (a un jugador o al banco) y victoria por ser el último en pie.

Simplificaciones: sin límite de casas/hoteles del banco y solo se gestionan propiedades en tu propio turno.

Para actualizar Three.js o la fuente: `npm install` y copiar los archivos de `node_modules/three/build`, `node_modules/three/examples/jsm` y `node_modules/@fontsource/fredoka/files` a `public/vendor` y `public/fonts`.
