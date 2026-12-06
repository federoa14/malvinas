import { describe, it, expect } from 'vitest';
import { loadGameData } from '../../src/data/load';
import { acknowledge, createGame, neutralInput, tick, type Game } from '../../src/game/loop';
import { createPauseWiring } from '../../src/game/pause';

const data = loadGameData();

function setup() {
  let game: Game = tick(acknowledge(createGame(data)), neutralInput(), 1 / 60); // alistamiento, paso 'alerta' (alarma)
  const calls: string[] = [];
  const alarm = { start: () => calls.push('start'), stop: () => calls.push('stop') };
  let cleared = 0;
  const w = createPauseWiring({ get: () => game, set: (g) => { game = g; }, alarm, clearInput: () => { cleared++; } });
  return { w, calls, get game() { return game; }, set game(g: Game) { game = g; }, get cleared() { return cleared; } };
}

describe('cableado pausa <-> alarma', () => {
  it('la alarma suena en el alistamiento (syncAlarm) y autoPause la detiene de inmediato', () => {
    const s = setup();
    s.w.syncAlarm();
    expect(s.calls).toEqual(['start']);
    s.w.autoPause(); // blur / pestana oculta / cambio de tamano: sin esperar al siguiente cuadro
    expect(s.game.paused).toBe(true);
    expect(s.calls[s.calls.length - 1]).toBe('stop');
    expect(s.cleared).toBe(1);
  });

  it('autoPause no alterna: repetirla estando en pausa la mantiene', () => {
    const s = setup();
    s.w.autoPause(); s.w.autoPause();
    expect(s.game.paused).toBe(true);
  });

  it('syncAlarm no la reinicia en pausa; al reanudar con alarma activa vuelve a sonar', () => {
    const s = setup();
    s.w.autoPause();
    s.calls.length = 0;
    s.w.syncAlarm();
    expect(s.calls).toEqual(['stop']);
    s.game = tick(s.game, { ...neutralInput(), actions: { release: false, toggleCamera: false, pause: true } }, 1 / 60); // P
    expect(s.game.paused).toBe(false);
    s.calls.length = 0;
    s.w.syncAlarm();
    expect(s.calls).toEqual(['start']);
  });

  it('la accion de pausa (P) silencia la alarma en el mismo cuadro via syncAlarm', () => {
    const s = setup();
    s.w.syncAlarm();
    s.game = tick(s.game, { ...neutralInput(), actions: { release: false, toggleCamera: false, pause: true } }, 1 / 60);
    s.calls.length = 0;
    s.w.syncAlarm();
    expect(s.calls).toEqual(['stop']);
  });
});
