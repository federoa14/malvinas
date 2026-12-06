# Malvinas: Guerra Aérea — Misión San Carlos

Simulador de vuelo en el navegador (TypeScript, Vite, Three.js), jugado solo del lado argentino. Esta primera etapa
tiene **una sola misión, "tipo" (compuesta y ficticia)**, inspirada en el ataque a los buques británicos del 21 de mayo
de 1982: alerta en tierra, alistamiento, despegue de Río Gallegos, reabastecimiento en vuelo, cruce a baja altura,
pasada de ataque en el Estrecho de San Carlos, egreso y aterrizaje. El tono es documental y sobrio.

## Homenaje

Los créditos finales dicen, sin cambios:

> Respeto, honor y gloria para cada uno de los 649 soldados argentinos que perdieron la vida en las islas, y para cada uno de quienes perdieron la vida después en el continente.

## Cómo ejecutarlo

```
npm install
npm run dev       # servidor de desarrollo (Vite)
npm run build     # tsc + vite build
npm test          # pruebas unitarias (vitest)
npm run e2e       # humo en Chromium real (requiere playwright instalado en el entorno)
```

`npm run e2e` construye el juego, lo sirve con `vite preview` y lo prueba con Chromium (WebGL por software); guarda
capturas en `docs/screenshots/`. Con `?debug` en la URL se expone `window.__game` (instantánea de solo lectura) y
`?debug&spawn=approach|strait|ships` salta a vuelo; sin `?debug` no se expone nada.

## Controles

W/S cabeceo · A/D alabeo · Q/E guinada · Shift/Ctrl motor · Espacio soltar bomba · C cambiar cámara · P pausa.
Escape también pausa y reanuda; al perder el foco de la ventana o ocultar la pestaña el juego se pausa (y solo se
reanuda con P o Escape). En el alistamiento: Enter para confirmar y Espacio mantenido donde se indique. Hay soporte
opcional de joystick (Gamepad API).

## Datos provisionales

**Todos los datos históricos y técnicos son provisionales** y están marcados `verified: false` en `data/*.json`
(avión, armas, defensas, pista, procedimiento de salida, reabastecimiento, buques). Los buques son "Buque A/B/C
(ficticios)" de clases genéricas, los pilotos y la escuadrilla son ficticios y el terreno es una aproximación gruesa
de la geografía. Nada de esto debe leerse como un hecho histórico.

## Pendiente

- Reconstrucción histórica a partir de las fuentes oficiales (hoy inaccesibles desde la sesión de desarrollo):
  escuadrilla real, secuencia de alistamiento, puntos y alturas de reabastecimiento, armamento y defensas.
- Datos reales de elevación (DEM) en lugar del terreno aproximado.
- Arte 3D: modelos de avión y buques hechos por un artista (hoy se construyen por código).
- Balance de dificultad y modelo de vuelo; el tramo de regreso (hoy a tiempo real) y el reabastecimiento necesitan ajuste.
