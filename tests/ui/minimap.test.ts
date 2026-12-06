import { describe, it, expect, afterEach } from 'vitest';
import { loadGameData } from '../../src/data/load';
import { createGame, skipToFlight } from '../../src/game/loop';
import { guide } from '../../src/game/guidance';
import { disposeMinimap, landGrid, minimapModel, renderMinimap, MAP_MIN_RADIUS_M } from '../../src/ui/minimap';

const data = loadGameData();
afterEach(() => { disposeMinimap(); document.body.innerHTML = ''; });

describe('minimapModel', () => {
  it('centrado en el jugador, con objetivo, pista, reabastecedor y buques cercanos', () => {
    let g = skipToFlight(createGame(data), 'strait');
    g = { ...g, mission: { ...g.mission, phase: 'ataque' } };
    const m = minimapModel(g, guide(g));
    expect(m.radiusM).toBeGreaterThanOrEqual(MAP_MIN_RADIUS_M);
    const kinds = m.points.map(p => p.kind);
    expect(kinds).toContain('target');
    expect(kinds).toContain('runway');
    expect(kinds).toContain('ship');
    const runway = m.points.find(p => p.kind === 'runway')!;
    expect(runway.inside).toBe(false); // a 700 km: sujeto al borde
    expect(Math.hypot(runway.rx, runway.ry)).toBeCloseTo(1, 6);
    const target = m.points.find(p => p.kind === 'target')!;
    expect(target.rx).toBeGreaterThan(0); // el objetivo esta al este del punto de partida
  });
  it('sin buques fuera del radio y sin reabastecedor una vez completado', () => {
    let g = skipToFlight(createGame(data), 'approach');
    g = { ...g, mission: { ...g.mission, phase: 'reabastecimiento', refuelDone: false } };
    expect(minimapModel(g, guide(g)).points.some(p => p.kind === 'tanker')).toBe(true);
    expect(minimapModel(g, guide(g)).points.some(p => p.kind === 'ship')).toBe(false);
    g = { ...g, mission: { ...g.mission, refuelDone: true } };
    expect(minimapModel(g, guide(g)).points.some(p => p.kind === 'tanker')).toBe(false);
  });
});

describe('landGrid y renderMinimap', () => {
  it('distingue mar y tierra (Estrecho vs costa)', () => {
    const grid = landGrid(-4000, 0, 30000, 12);
    expect(grid.some(Boolean)).toBe(true);
    expect(grid.some(c => !c)).toBe(true);
  });
  it('dibuja un SVG con el jugador, los puntos y la costa sin duplicar nodos', () => {
    let g = skipToFlight(createGame(data), 'strait');
    g = { ...g, mission: { ...g.mission, phase: 'ataque' } };
    renderMinimap(g, guide(g), 0);
    renderMinimap(g, guide(g), 1000);
    expect(document.querySelectorAll('#minimap').length).toBe(1);
    expect(document.querySelectorAll('#minimap circle').length).toBeGreaterThan(2);
    expect(document.querySelector('#minimap path')!.getAttribute('d')!.length).toBeGreaterThan(10);
    expect(document.querySelector('#minimap polygon')!.getAttribute('transform')).toMatch(/rotate/);
  });
});
