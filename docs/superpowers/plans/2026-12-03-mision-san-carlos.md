# Malvinas: Guerra Aérea. Plan de implementación de la misión San Carlos

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Construir una misión jugable y completa de ataque del A-4B Skyhawk al Estrecho de San Carlos, con secuencia de salida, reabastecimiento, defensas, bombas y créditos.

**Architecture:** Un juego en el navegador. La lógica (vuelo, misión, armas, defensas) son módulos TypeScript puros y testeables, sin dependencias de gráficos. Three.js solo dibuja el estado. Aviones, armas, defensas y misión viven en archivos JSON validados, para poder reemplazar los datos "a verificar" por datos históricos sin tocar el código.

**Tech Stack:** TypeScript, Vite, Three.js, Vitest, Playwright (humo).

**Spec:** `docs/superpowers/specs/2026-12-03-mision-san-carlos-design.md`

## Global Constraints

- Solo lado argentino; una sola misión; un solo avión (A-4B Skyhawk); PC en navegador.
- Misión "tipo" (compuesta): no se presenta como reconstrucción de una escuadrilla real.
- Piloto y escuadrilla ficticios, con indicativos genéricos. No se usan nombres de pilotos reales.
- Todo dato técnico o histórico va en `data/*.json` con el campo `verified: false` hasta tener fuente.
- El resultado general de la guerra no se altera: el jugador logra o no su misión, sobrevive o no.
- Tono respetuoso y documental. Sin música ni efectos de "victoria arcade".
- Modelos 3D construidos por código (sin assets externos).
- Créditos finales, texto fijo y exacto: "Respeto, honor y gloria para cada uno de los 649 soldados argentinos que perdieron la vida en las islas, y para cada uno de quienes perdieron la vida después en el continente."

## Review Focus

- Pérdida de combustible a cero en vuelo: el motor se apaga y el avión planea, sin números negativos.
- Impacto contra el mar o el terreno a baja altura: fin de misión inmediato, sin atravesar la superficie.
- Bomba lanzada demasiado baja o demasiado lenta: no detona (falla de espoleta), sin error.
- Joystick no conectado o desconectado a mitad de vuelo: el teclado sigue funcionando.
- Cambio de tamaño de ventana o pérdida de foco: el juego se pausa y no acumula tiempo.

---

### Task 1: Proyecto base y datos validados

**Files:**
- Create: `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`
- Create: `src/data/schema.ts`, `src/data/load.ts`
- Create: `data/aircraft.json`, `data/weapons.json`, `data/defenses.json`, `data/mission.json`
- Test: `tests/data/load.test.ts`

**Interfaces:**
- Produces: `loadGameData(): GameData` con `aircraft: Record<string, AircraftSpec>`, `weapons: Record<string, WeaponSpec>`, `defenses: Record<string, DefenseSpec>`, `mission: MissionSpec`. Cada elemento lleva `verified: boolean`.

- [ ] **Step 1: Test que falla** `test_rechaza_dato_sin_campo_verified` (falta `verified` → lanza `DataError`) y `test_carga_datos_iniciales` (el A-4B existe y `verified === false`).
- [ ] **Step 2: Ejecutar** `npx vitest run tests/data` — Esperado: FAIL.
- [ ] **Step 3: Implementar** `loadGameData` en `src/data/load.ts` con validación manual en `schema.ts`; valores iniciales aproximados, todos `verified: false`.
- [ ] **Step 4: Ejecutar** el test — Esperado: PASS.
- [ ] **Step 5: Commit** `feat: proyecto base y carga de datos validados`.

### Task 2: Modelo de vuelo

**Files:**
- Create: `src/sim/flight.ts`
- Test: `tests/sim/flight.test.ts`

**Interfaces:**
- Consumes: `AircraftSpec` (Task 1).
- Produces: `type FlightState`, `type Controls { pitch, roll, yaw, throttle: number }`, `stepFlight(s: FlightState, c: Controls, spec: AircraftSpec, dt: number): FlightState`.

- [ ] **Step 1: Tests** `test_velocidad_maxima_respetada`, `test_perdida_por_baja_velocidad`, `test_combustible_cero_apaga_motor_y_planea` (combustible nunca negativo), `test_giro_limitado_por_factor_de_carga`.
- [ ] **Step 2: Ejecutar** — Esperado: FAIL.
- [ ] **Step 3: Implementar** `stepFlight` como modelo de masa puntual con sustentación, resistencia, empuje y consumo tomados de `AircraftSpec`.
- [ ] **Step 4: Ejecutar** — Esperado: PASS.
- [ ] **Step 5: Commit** `feat: modelo de vuelo`.

### Task 3: Terreno y mar

**Files:**
- Create: `src/world/terrain.ts`
- Test: `tests/world/terrain.test.ts`

**Interfaces:**
- Produces: `heightAt(x: number, z: number): number` (0 en el mar), `isSea(x, z): boolean`, `SEA_LEVEL = 0`.

- [ ] **Step 1: Tests** `test_mar_tiene_altura_cero`, `test_isla_tiene_altura_positiva_en_zona_conocida`, `test_determinista` (misma entrada, misma salida).
- [ ] **Step 2: Ejecutar** — Esperado: FAIL.
- [ ] **Step 3: Implementar** un mapa de altura aproximado de la geografía del Estrecho de San Carlos, con ruido determinista. Marcar en el código que es una aproximación a reemplazar por datos de relieve reales.
- [ ] **Step 4: Ejecutar** — Esperado: PASS.
- [ ] **Step 5: Commit** `feat: terreno y mar aproximados`.

### Task 4: Colisiones

**Files:**
- Create: `src/sim/collision.ts`
- Test: `tests/sim/collision.test.ts`

**Interfaces:**
- Consumes: `FlightState`, `heightAt`.
- Produces: `checkImpact(s: FlightState): 'none' | 'terrain' | 'sea'`.

- [ ] **Step 1: Tests** `test_impacto_mar_a_cero_metros`, `test_no_atraviesa_en_un_paso_grande` (dt grande no salta la superficie), `test_aterrizaje_suave_en_pista_no_es_impacto`.
- [ ] **Step 2: Ejecutar** — Esperado: FAIL.
- [ ] **Step 3: Implementar** `checkImpact` con barrido entre posición previa y nueva.
- [ ] **Step 4: Ejecutar** — Esperado: PASS.
- [ ] **Step 5: Commit** `feat: colisiones`.

### Task 5: Escena 3D, modelos por código y cámaras

**Files:**
- Create: `src/render/scene.ts`, `src/render/models.ts`, `src/render/cameras.ts`
- Test: `tests/render/models.test.ts`

**Interfaces:**
- Produces: `buildSkyhawk(): THREE.Group`, `buildShip(kind: string): THREE.Group`, `createGameScene(): { scene, camera, update(state: WorldState): void }`.

- [ ] **Step 1: Tests** `test_skyhawk_tiene_partes_esperadas` (fuselaje, alas, deriva) y `test_buques_distintos_por_clase`.
- [ ] **Step 2: Ejecutar** — Esperado: FAIL.
- [ ] **Step 3: Implementar** modelos con geometrías de Three.js, mar con oleaje, cielo y niebla; cámaras de cabina y externa.
- [ ] **Step 4: Ejecutar** — Esperado: PASS.
- [ ] **Step 5: Commit** `feat: escena 3D y modelos por código`.

### Task 6: Controles y cabina

**Files:**
- Create: `src/input/controls.ts`, `src/ui/cockpit.ts`
- Test: `tests/input/controls.test.ts`

**Interfaces:**
- Produces: `readControls(): Controls` (teclado y joystick), `renderCockpit(state: FlightState): void` (altímetro, velocímetro, combustible, rumbo).

- [ ] **Step 1: Tests** `test_teclado_mapea_a_controles`, `test_joystick_desconectado_no_rompe` (el teclado sigue funcionando).
- [ ] **Step 2: Ejecutar** — Esperado: FAIL.
- [ ] **Step 3: Implementar** lectura de teclado y Gamepad API con el joystick como opción.
- [ ] **Step 4: Ejecutar** — Esperado: PASS.
- [ ] **Step 5: Commit** `feat: controles y cabina`.

### Task 7: Máquina de estados de la misión

**Files:**
- Create: `src/mission/state.ts`
- Test: `tests/mission/state.test.ts`

**Interfaces:**
- Consumes: `MissionSpec`.
- Produces: `type Phase = 'briefing'|'alistamiento'|'despegue'|'reabastecimiento'|'ingreso'|'ataque'|'egreso'|'aterrizaje'|'fin'`, `advance(m: MissionState, w: WorldState): MissionState`, `outcome(m): 'exito'|'fracaso'|'derribado'|null`.

- [ ] **Step 1: Tests** `test_orden_de_fases`, `test_impacto_termina_en_derribado`, `test_misión_cumplida_requiere_aterrizar`.
- [ ] **Step 2: Ejecutar** — Esperado: FAIL.
- [ ] **Step 3: Implementar** la máquina de estados con las fases de la spec.
- [ ] **Step 4: Ejecutar** — Esperado: PASS.
- [ ] **Step 5: Commit** `feat: máquina de estados de la misión`.

### Task 8: Reabastecimiento en vuelo

**Files:**
- Create: `src/mission/refuel.ts`
- Test: `tests/mission/refuel.test.ts`

**Interfaces:**
- Produces: `stepRefuel(s: FlightState, tanker: TankerState, dt: number): { state: FlightState; connected: boolean }`.

- [ ] **Step 1: Tests** `test_conecta_dentro_de_rango`, `test_no_conecta_fuera_de_rango`, `test_combustible_no_supera_el_maximo`.
- [ ] **Step 2: Ejecutar** — Esperado: FAIL.
- [ ] **Step 3: Implementar** con rango y velocidad relativa tomados de datos.
- [ ] **Step 4: Ejecutar** — Esperado: PASS.
- [ ] **Step 5: Commit** `feat: reabastecimiento en vuelo`.

### Task 9: Armamento y espoleta

**Files:**
- Create: `src/sim/weapons.ts`
- Test: `tests/sim/weapons.test.ts`

**Interfaces:**
- Produces: `releaseBomb(s: FlightState, w: WeaponSpec): Bomb`, `stepBomb(b: Bomb, dt: number): Bomb`, `resolveImpact(b: Bomb): 'detona'|'falla'`.

- [ ] **Step 1: Tests** `test_bomba_baja_y_lenta_falla`, `test_bomba_con_tiempo_de_armado_suficiente_detona`, `test_no_error_si_no_impacta_nada`.
- [ ] **Step 2: Ejecutar** — Esperado: FAIL.
- [ ] **Step 3: Implementar** balística simple y regla de armado por tiempo de caída tomada de `WeaponSpec` (`verified: false`).
- [ ] **Step 4: Ejecutar** — Esperado: PASS.
- [ ] **Step 5: Commit** `feat: armamento y espoleta`.

### Task 10: Defensas y Sea Harrier

**Files:**
- Create: `src/sim/defenses.ts`
- Test: `tests/sim/defenses.test.ts`

**Interfaces:**
- Produces: `stepDefenses(d: DefenseState[], player: FlightState, dt: number): { defenses: DefenseState[]; hits: Hit[] }`.

- [ ] **Step 1: Tests** `test_fuera_de_alcance_no_dispara`, `test_dentro_de_alcance_puede_impactar`, `test_determinista_con_semilla`.
- [ ] **Step 2: Ejecutar** — Esperado: FAIL.
- [ ] **Step 3: Implementar** antiaérea, misiles y patrulla de Sea Harrier con alcance, cadencia y probabilidad desde datos (`verified: false`) y un generador con semilla.
- [ ] **Step 4: Ejecutar** — Esperado: PASS.
- [ ] **Step 5: Commit** `feat: defensas y Sea Harrier`.

### Task 11: Briefing y secuencia de salida

**Files:**
- Create: `src/ui/briefing.ts`, `src/ui/scramble.ts`
- Test: `tests/ui/scramble.test.ts`

**Interfaces:**
- Produces: `startAlistamiento(): ScrambleState`, `stepScramble(s, input, dt): ScrambleState` (alerta, correr al avión, subir, puesta en marcha abreviada).

- [ ] **Step 1: Tests** `test_no_se_puede_despegar_sin_completar_secuencia`, `test_secuencia_completa_termina_en_despegue`.
- [ ] **Step 2: Ejecutar** — Esperado: FAIL.
- [ ] **Step 3: Implementar** el briefing en pantalla y la secuencia de alistamiento con pasos tomados de datos (`verified: false`).
- [ ] **Step 4: Ejecutar** — Esperado: PASS.
- [ ] **Step 5: Commit** `feat: briefing y secuencia de salida`.

### Task 12: Créditos finales

**Files:**
- Create: `src/ui/credits.ts`
- Test: `tests/ui/credits.test.ts`

**Interfaces:**
- Produces: `CREDITS_TEXT: string`, `renderCredits(): void`.

- [ ] **Step 1: Test** `test_texto_de_creditos_exacto` comparando `CREDITS_TEXT` con el texto fijo de Global Constraints.
- [ ] **Step 2: Ejecutar** — Esperado: FAIL.
- [ ] **Step 3: Implementar** la pantalla de créditos, sobria y sin música.
- [ ] **Step 4: Ejecutar** — Esperado: PASS.
- [ ] **Step 5: Commit** `feat: créditos finales`.

### Task 13: Bucle de juego, pausa y humo de punta a punta

**Files:**
- Create: `src/main.ts`
- Test: `tests/e2e/smoke.spec.ts`

**Interfaces:**
- Consumes: todos los módulos anteriores.
- Produces: bucle principal con pausa por pérdida de foco, y flujo briefing → misión → créditos.

- [ ] **Step 1: Test de humo (Playwright)** `test_arranca_y_muestra_briefing`, `test_pausa_al_perder_foco_no_acumula_tiempo`.
- [ ] **Step 2: Ejecutar** — Esperado: FAIL.
- [ ] **Step 3: Implementar** el bucle con paso fijo, pausa y cambio de tamaño de ventana.
- [ ] **Step 4: Ejecutar** `npx playwright test --trace off` — Esperado: PASS.
- [ ] **Step 5: Commit** `feat: bucle de juego y humo e2e`.

---

## Autorrevisión

- **Cobertura de la spec:** secuencia completa (Tasks 7, 8, 11), avión y vuelo (2), terreno (3), gráficos (5), armas y espoleta (9), defensas (10), datos separados (1), créditos (12), pausa y bucle (13). Sin huecos.
- **Consistencia de tipos:** `FlightState`, `Controls`, `AircraftSpec`, `WeaponSpec` y `MissionSpec` se definen una vez y se reutilizan.
- **Pendiente histórico:** todos los valores de `data/*.json` quedan en `verified: false` hasta tener fuentes.
