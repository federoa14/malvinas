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
capturas en un directorio temporal (con `UPDATE_SCREENSHOTS=1` reescribe `docs/screenshots/`). Con `?debug` en la URL se expone `window.__game` (instantánea de solo lectura) y
`?debug&spawn=approach|strait|ships|close` salta a vuelo; sin `?debug` no se expone nada.

## Controles

W/S cabeceo (S o ↓ levanta el morro) · A/D alabeo · Q/E guinada · Shift/Ctrl motor · Espacio soltar bomba · C cámara (arranca en vista externa; C pasa a cabina) · H ayuda · P pausa. Una línea de instrucción arriba indica qué hacer en cada fase.
Escape también pausa y reanuda. Al perder el foco de la ventana, ocultar la pestaña o **cambiar el tamaño de la
ventana** el juego se pausa (la alarma se silencia de inmediato), aparece el aviso "PAUSA — pulse P para continuar" y
solo se reanuda con P o Escape, sin saltos de tiempo. En el alistamiento: Enter para confirmar y Espacio mantenido donde se indique. Hay soporte
opcional de joystick (Gamepad API).

## Aceleración del tiempo

El tiempo se acelera (x20, datos en `data/mission.json`) solo en los tramos de tránsito: ingreso, y el regreso
(egreso y aterrizaje) y la travesía de ida (reabastecimiento) lejos del objetivo y a más de `slowdownRadiusM` (30 km) de la pista. Vuelve a x1 cerca del
objetivo, del reabastecedor (`precisionRadiusM`) y de la pista en el ascenso, cerca de cualquier defensa viva (radio de amenaza) y en la final de aterrizaje. Se simula siempre con pasos
fijos de 1/60 s y un tope de pasos por cuadro.

## Datos provisionales

**Todos los datos históricos y técnicos son provisionales** y están marcados `verified: false` en `data/*.json`
(avión, armas, defensas, pista, procedimiento de salida, reabastecimiento, buques y `data/scenario.json`: combustible
inicial, salud de buques, frenado, ubicación de buques, defensas y reabastecedor). Los buques son "Buque A/B/C
(ficticios)" de clases genéricas, los pilotos y la escuadrilla son ficticios y el terreno es una aproximación gruesa
de la geografía. Nada de esto debe leerse como un hecho histórico.

## Pendiente

- Reconstrucción histórica a partir de las fuentes oficiales (hoy inaccesibles desde la sesión de desarrollo):
  escuadrilla real, secuencia de alistamiento, puntos y alturas de reabastecimiento, armamento y defensas.
- Datos reales de elevación (DEM) en lugar del terreno aproximado.
- Arte 3D: modelos de avión y buques hechos por un artista (hoy se construyen por código).
- Balance de dificultad y modelo de vuelo; el reabastecimiento en vuelo y la letalidad de las defensas necesitan ajuste.
