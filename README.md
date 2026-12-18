# Magnate — juego de mesa online

Juego de compraventa de propiedades para 2–6 jugadores, en tiempo real. Servidor Node.js + WebSockets; el cliente es una página web (sin build).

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
- `server.js` — HTTP estático + salas por WebSocket, reconexión, chat.
- `public/` — cliente (`board.js` define el tablero y lo comparten cliente y servidor).
- `test/fuzz.js` — prueba de estrés del motor: `npm test`.

## Reglas incluidas

Dados y dobles (3 dobles = cárcel), cárcel (pagar, carta o dobles), compra y subasta, alquileres (grupo completo ×2, casas y hotel, estaciones, compañías), impuestos, cartas de Suerte y Fondo Común, construcción pareja, hipotecas, tratos entre jugadores (dinero, propiedades y cartas), deudas, bancarrota (a un jugador o al banco) y victoria por ser el último en pie.

Simplificaciones: sin límite de casas/hoteles del banco, el Parking Gratis no da dinero, y solo se gestionan propiedades en tu propio turno.
