# Malvinas: Guerra Aérea. Diseño de la primera misión

Fecha: 2026-12-03. Estado: borrador para aprobación.

## Intención y por qué

Un simulador serio de la guerra aérea de Malvinas, jugado solo del lado argentino. La persona que lo encarga quiere que se pueda **revivir lo que cuentan quienes volaron esos aviones**: el aviso, correr al avión, despegar, reabastecerse, cruzar el mar a baja altura, atacar y volver, o no volver.

Es un proyecto de largo plazo. Esta primera etapa construye **una sola misión bien hecha** sobre una base que luego se pueda ampliar (más misiones, transporte de tropas y armamento desde el continente, helicópteros en las islas, estrategia).

El juego es un homenaje. Sus créditos finales dicen, sin cambios:

> Respeto, honor y gloria para cada uno de los 649 soldados argentinos que perdieron la vida en las islas, y para cada uno de quienes perdieron la vida después en el continente.

## Objetivos

- Sensación de simulación seria: velocidades, alcances, autonomía de combustible, armamento y tiempos reales.
- Secuencia completa de la misión, desde la alerta en tierra hasta el aterrizaje.
- Un solo avión (A-4B Skyhawk), una sola zona (Estrecho de San Carlos y Río Gallegos) y una sola misión: el ataque a los buques británicos del 21 de mayo de 1982.
- Gráficos 3D de buen nivel, en PC, dentro del navegador.
- Datos históricos separados del código, para poder reemplazarlos por los verificados.
- Un tono respetuoso y documental.

## No objetivos (para esta etapa)

- Jugar del lado británico.
- Estrategia, helicópteros, transporte de tropas y armamento, y multijugador.
- Versión para celular. Queda posible más adelante, pero no se diseña ahora.
- Reconstruir una escuadrilla real minuto a minuto. Eso viene después, con fuentes.

## Anti-objetivos (lo que sería un fracaso aunque funcione)

- Tono de arcade o de "matar al enemigo".
- Inventar hechos históricos y presentarlos como reales.
- Reescribir la historia: el resultado general de la guerra no cambia. El jugador solo logra o no su misión y sobrevive o no.
- Mostrar a personas reales con nombre sin que haya una fuente y un cuidado explícito.

## Restricciones

- **Fuentes históricas bloqueadas por ahora.** La red de la sesión no permite leer el libro oficial de la Fuerza Aérea. Por eso la primera misión es "tipo" (compuesta), no una escuadrilla real. Todo dato técnico o histórico que se use queda marcado como "a verificar" hasta tener fuentes.
- **Datos de relieve.** Los datos de elevación abiertos tampoco están garantizados desde esta sesión. Alternativa: terreno aproximado a partir de geografía conocida, reemplazable más adelante.
- **Sin modelos 3D externos por ahora.** Los modelos de avión y barcos se construyen por código, con la mayor fidelidad posible, y se reemplazan después por modelos de un artista.

## Enfoques considerados

1. **Reconstruir una escuadrilla real minuto a minuto.** Es lo más fiel, pero requiere leer el libro oficial, hoy inaccesible. Se hará después.
2. **Misión "tipo" compuesta** (elegido). Usa condiciones y datos reales de armamento, defensas y geografía, pero no es un vuelo puntual. Se puede empezar ya. Si los datos están en archivos separados, se puede convertir luego en una reconstrucción histórica sin rehacer el juego.
3. **Prototipo descartable de vuelo y terreno.** Útil para probar cómo se siente, pero no entrega la misión completa. Queda como paso interno dentro del enfoque 2.

Elegido por la persona: enfoque 2, con lo histórico "de última", cuando haya fuentes.

## Decisiones de diseño

**De la persona (dichas por ella):**
- Solo lado argentino, más simulación que arcade, comenzar por una sola misión del 21 de mayo.
- La secuencia de salida debe ser lo más fidedigna posible.
- Créditos como los de arriba.
- Ampliaciones futuras: transporte desde el continente y helicópteros.

**Mías (propuestas, corregibles):**
- **Plataforma:** navegador en PC, con TypeScript y Three.js. Razón: no hay que instalar nada y deja abierta la puerta al celular.
- **Modelo de vuelo:** simplificado pero con números reales (velocidad, giro, consumo, carga). Los controles son manejables con teclado o joystick.
- **Secuencia de la misión:**
  1. Briefing y alistamiento.
  2. Caminata o carrera al avión y puesta en marcha abreviada.
  3. Despegue de Río Gallegos.
  4. Ascenso y reabastecimiento con KC-130 en un tramo alto.
  5. Descenso a nivel del mar y cruce hacia el Estrecho de San Carlos.
  6. Pasada de ataque a los buques.
  7. Egreso y regreso.
  8. Combustible justo y aterrizaje.
- **Defensas del adversario:** Sea Harrier, Sea Wolf, Sea Dart, Rapier, Blowpipe y artillería de los buques. Tipos y comportamiento a verificar.
- **Bombas:** representar la falla real de detonación por lanzamiento a muy baja altura (la espoleta no llega a armarse), con la mecánica a verificar.
- **Buques:** clases de buques británicos presentes en la zona, con nombres a verificar. No se afirma qué buque fue alcanzado por quién, hasta tener fuentes.
- **Personas:** el piloto del jugador y su escuadrilla son ficticios (indicativos genéricos). No se usan nombres de pilotos reales.
- **Datos:** misión, aviones, armas y defensas se describen en archivos de datos, separados del código.
- **Créditos:** texto fijo, sin cambios.

## Qué queda para quien construya

- Elegir la estructura exacta del proyecto y las librerías de apoyo.
- Detalles de controles, cámara e instrumentos de cabina.
- Afinar el modelo de vuelo y el balance de dificultad.
- Diseño visual del terreno, el mar y los efectos.
- Cómo guardar el progreso, si hace falta.

## Verificación pendiente (cuando haya fuentes)

- Número de aviones y organización de cada base el 21 de mayo.
- Secuencia real de alistamiento y despegue.
- Puntos y alturas de reabastecimiento.
- Armamento exacto del A-4B en esas misiones.
- Defensas encontradas y resultados por escuadrilla.
