import * as THREE from 'three';
import { loadGameData } from './data/load';
import {
  acknowledge, createGame, isAlarmActive, outcomeLine, setPaused, skipToFlight, tick, type Game,
} from './game/loop';
import { attachInput, consumeActions, readControls } from './input/controls';
import { createGameScene } from './render/scene';
import { createAlarm } from './ui/alarm';
import { buildBriefing, disposeBriefing, renderBriefing } from './ui/briefing';
import { disposeCockpit, renderCockpit } from './ui/cockpit';
import { renderCredits } from './ui/credits';
import { disposeHud, renderHud, showOutcome } from './ui/hud';

/**
 * Punto de entrada: renderer, entrada, superposiciones y bucle requestAnimationFrame.
 *
 * Pausa:
 *  - blur de la ventana y document.hidden SOLO pausan (nunca reanudan): setPaused(game, true).
 *  - La accion de pausa (tecla P, boton 9 del mando) y Escape ALTERNAN: pausan y, si ya esta en pausa, reanudan.
 *  - attachInput marca "pausa" (alternar) en el blur; aqui se descarta esa marca y se pausa de forma explicita,
 *    para que un blur estando ya en pausa no la reanude.
 *  - Reanudar no salta el tiempo: el reloj real se actualiza en cada cuadro (tambien en pausa), y tick acota el dt.
 *  - Cambiar el tamano de la ventana solo ajusta el renderer y la camara; no toca la simulacion.
 */

const params = new URLSearchParams(location.search);
const debug = params.has('debug');

let game: Game = createGame(loadGameData());
const spawn = params.get('spawn');
if (debug && (spawn === 'approach' || spawn === 'strait' || spawn === 'ships')) game = skipToFlight(game, spawn);

const app = document.getElementById('app') ?? document.body;

// ---- Render (si WebGL no esta disponible el juego sigue: briefing, alistamiento y logica) ----
let renderer: THREE.WebGLRenderer | null = null;
let gs: ReturnType<typeof createGameScene> | null = null;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true });
  gs = createGameScene();
  renderer.domElement.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;display:block';
  app.appendChild(renderer.domElement);
} catch (e) {
  renderer = null; gs = null;
  const msg = document.createElement('p');
  msg.style.cssText = 'position:fixed;left:12px;bottom:60px;color:#c9a86a;font:13px ui-monospace,monospace;z-index:11';
  msg.textContent = 'WebGL no está disponible: no se puede mostrar la escena 3D.';
  document.body.appendChild(msg);
  console.warn('WebGL no disponible', e);
}

function resize(): void {
  if (!renderer || !gs) return;
  const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(w, h, false);
  gs.camera.aspect = w / h; // sin forzar 16:9
  gs.camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ---- Entrada ----
attachInput();
let confirmEdge = false;
let spaceHeld = false;
let pauseKey = false;
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  // Enter solo cuenta para el alistamiento; el Enter que reconoce el briefing llega con fase 'briefing' y se ignora.
  if (e.code === 'Enter' && game.mission.phase === 'alistamiento') confirmEdge = true;
  if (e.code === 'Space') spaceHeld = true;
  if (e.code === 'Escape' && game.mission.phase !== 'fin') pauseKey = true;
});
window.addEventListener('keyup', (e) => { if (e.code === 'Space') spaceHeld = false; });

function autoPause(): void {
  consumeActions();       // descarta la marca de "alternar pausa" que dejo attachInput en el blur
  spaceHeld = false;
  game = setPaused(game, true);
}
window.addEventListener('blur', autoPause);
document.addEventListener('visibilitychange', () => { if (document.hidden) autoPause(); });

// ---- Superposiciones y alarma ----
const alarm = createAlarm();
let briefingShown = false;
let endShown = false;

function showEnd(g: Game): void {
  endShown = true;
  alarm.stop();
  disposeCockpit();
  disposeHud();
  const result = g.mission.result;
  if (!result) return;
  showOutcome(outcomeLine(result), () => renderCredits(document.body, () => location.reload()));
}

// ---- Bucle ----
let last = performance.now();
function frame(now: number): void {
  requestAnimationFrame(frame);
  const realDt = Math.min(Math.max((now - last) / 1000, 0), 0.1);
  last = now;

  const controls = readControls(game.paused ? 0 : realDt);
  const actions = consumeActions();
  if (actions.toggleCamera) gs?.toggleCamera();
  const confirm = confirmEdge;
  confirmEdge = false;
  const pause = actions.pause || pauseKey;
  pauseKey = false;

  game = tick(game, { controls, actions: { ...actions, pause }, confirm, advance: spaceHeld }, realDt);

  if (!endShown) {
    if (game.mission.phase === 'briefing' && !briefingShown) {
      briefingShown = true;
      renderBriefing(buildBriefing(game.data), () => {
        disposeBriefing(); // antes del alistamiento: este Enter no debe llegar a la secuencia
        game = acknowledge(game);
      });
    }
    if (game.mission.result) showEnd(game);
    else {
      if (isAlarmActive(game)) alarm.start(); else alarm.stop();
      if (game.mission.phase !== 'briefing') renderCockpit(game.world.flight);
      renderHud(game);
    }
  }

  if (gs && renderer) {
    gs.update(game.world);
    renderer.render(gs.scene, gs.camera);
  }
}
requestAnimationFrame(frame);

// ---- Depuracion (solo con ?debug): instantanea de solo lectura para la prueba e2e ----
if (debug) {
  Object.defineProperty(window, '__game', {
    configurable: true,
    get() {
      const f = game.world.flight;
      return JSON.parse(JSON.stringify({
        phase: game.mission.phase, result: game.mission.result, time: game.world.time, paused: game.paused,
        timeScale: game.mission.timeScale, damage: game.mission.damage, bombsInTarget: game.mission.bombsInTarget,
        stats: game.stats, cameraMode: gs?.cameraMode ?? null, alarm: isAlarmActive(game), webgl: renderer !== null,
        flight: { x: f.position.x, y: f.position.y, z: f.position.z, speed: f.speed, heading: f.heading, fuelKg: f.fuelKg },
        ships: game.world.ships.map(s => ({ id: s.id, hp: s.hp })),
      }));
    },
  });
}
