import { describe, it, expect, afterEach } from 'vitest';
import { loadGameData } from '../../src/data/load';
import { acknowledge, createGame, setPaused, tick, neutralInput } from '../../src/game/loop';
import { disposeHud, hudText, renderHud, scrambleText, showOutcome } from '../../src/ui/hud';

const data = loadGameData();
afterEach(() => { disposeHud(); document.body.innerHTML = ''; });

describe('hud', () => {
  it('muestra la fase y la escala de tiempo solo si es mayor que 1', () => {
    const g = createGame(data);
    expect(hudText(g)).toBe('Briefing');
    expect(hudText({ ...g, mission: { ...g.mission, phase: 'ingreso', timeScale: 20 } })).toBe('Ingreso · tiempo x20');
  });

  it('el texto del alistamiento solo aparece en esa fase', () => {
    let g = createGame(data);
    expect(scrambleText(g)).toBe('');
    g = tick(acknowledge(g), neutralInput(), 1 / 60);
    expect(scrambleText(g)).toContain('Alerta');
  });

  it('renderHud crea nodos una vez y marca la pausa', () => {
    let g = createGame(data);
    renderHud(g);
    const n = document.body.children.length;
    renderHud(g);
    expect(document.body.children.length).toBe(n);
    expect(document.getElementById('hud-pause')!.classList.contains('on')).toBe(false);
    g = setPaused(g, true);
    renderHud(g);
    expect(document.getElementById('hud-pause')!.classList.contains('on')).toBe(true);
  });

  it('showOutcome llama a onDone una sola vez (Enter o tiempo)', () => {
    let calls = 0;
    showOutcome('Misión no cumplida.', () => { calls++; }, 10_000);
    expect(document.getElementById('outcome')!.textContent).toBe('Misión no cumplida.');
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter' }));
    expect(calls).toBe(1);
    expect(document.getElementById('outcome')).toBeNull();
  });
});
