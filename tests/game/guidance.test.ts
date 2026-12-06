import { describe, it, expect } from 'vitest';
import { loadGameData } from '../../src/data/load';
import { createGame, skipToFlight, tick, neutralInput, acknowledge, type Game } from '../../src/game/loop';
import { guide, kmh } from '../../src/game/guidance';
import { RIO_GALLEGOS_RUNWAY } from '../../src/world/terrain';

const data = loadGameData();
const base = () => createGame(data);
const inPhase = (g: Game, phase: Game['mission']['phase']): Game => ({ ...g, mission: { ...g.mission, phase, airborne: phase !== 'despegue' } });
const withFlight = (g: Game, f: Partial<Game['world']['flight']>): Game => ({ ...g, world: { ...g.world, flight: { ...g.world.flight, ...f } } });

describe('inicio sensato', () => {
  it('tras el alistamiento el jugador esta quieto sobre la pista de Rio Gallegos, en tierra', () => {
    let g = tick(acknowledge(base()), neutralInput(), 1 / 60);
    for (let i = 0; i < 6000 && g.mission.phase === 'alistamiento'; i++) {
      const step = g.scramble.steps[g.scramble.stepIndex];
      g = tick(g, { ...neutralInput(), confirm: step?.kind === 'press', advance: step?.kind === 'hold' }, 1 / 60);
    }
    expect(g.mission.phase).toBe('despegue');
    const f = g.world.flight;
    expect(f.speed).toBe(0);
    expect(Math.hypot(f.position.x - RIO_GALLEGOS_RUNWAY.x, f.position.z - RIO_GALLEGOS_RUNWAY.z)).toBeLessThan(RIO_GALLEGOS_RUNWAY.lengthM / 2);
    expect(f.position.y).toBeLessThan(30);
  });
});

describe('instruccion por fase (siempre visible, en espanol)', () => {
  it('despegue: primero acelerar con Shift; al llegar a la velocidad de rotacion, levantar con S', () => {
    const slow = guide(withFlight(inPhase(base(), 'despegue'), { speed: 10 }));
    expect(slow.instruction).toMatch(/Shift/);
    expect(slow.instruction).toContain(String(kmh(data.mission.takeoff.rotateSpeedMs)));
    const fast = guide(withFlight(inPhase(base(), 'despegue'), { speed: data.mission.takeoff.rotateSpeedMs + 2 }));
    expect(fast.instruction).toMatch(/levant/i);
    expect(fast.instruction).toMatch(/\bS\b/); // S tira del morro hacia arriba (W pica)
  });

  it('cada fase de vuelo tiene una instruccion no vacia', () => {
    for (const p of ['despegue', 'reabastecimiento', 'ingreso', 'ataque', 'egreso', 'aterrizaje'] as const) {
      expect(guide(skipToFlightIn(p)).instruction.length).toBeGreaterThan(10);
    }
    expect(guide(inPhase(base(), 'briefing')).instruction).toBe('');
    expect(guide({ ...base(), mission: { ...base().mission, phase: 'fin' } }).instruction).toBe('');
  });
});

function skipToFlightIn(p: Game['mission']['phase']): Game {
  const g = skipToFlight(base(), 'approach');
  return { ...g, mission: { ...g.mission, phase: p } };
}

describe('navegacion', () => {
  it('reabastecimiento: apunta al reabastecedor con distancia, rumbo y velocidad de cierre', () => {
    let g = skipToFlight(base(), 'approach');
    const t = g.world.tanker!;
    g = withFlight({ ...g, mission: { ...g.mission, phase: 'reabastecimiento', refuelDone: false }, world: { ...g.world, tanker: { ...t, position: { x: -60000 + 5000, y: 1500, z: 0 }, velocity: { x: 100, y: 0, z: 0 } } } },
      { position: { x: -60000, y: 1500, z: 0 }, heading: Math.PI / 2, speed: 200 });
    const r = guide(g);
    expect(r.waypoint?.id).toBe('tanker');
    expect(r.nav!.distanceM).toBeCloseTo(5000, 0);
    expect(r.nav!.bearingDeg).toBeCloseTo(90, 3);
    expect(r.nav!.relativeDeg).toBeCloseTo(0, 3);
    expect(r.readouts.join(' ')).toMatch(/cierre\s+100 m\/s/);
  });

  it('reabastecimiento: indica CONECTADO solo en rango y con velocidad relativa baja', () => {
    let g = skipToFlight(base(), 'approach');
    const t = g.world.tanker!;
    const mk = (gap: number, tv: number) => withFlight({ ...g, mission: { ...g.mission, phase: 'reabastecimiento', refuelDone: false }, world: { ...g.world, tanker: { ...t, position: { x: -60000 + gap, y: 1500, z: 0 }, velocity: { x: tv, y: 0, z: 0 } } } },
      { position: { x: -60000, y: 1500, z: 0 }, heading: Math.PI / 2, speed: 200 });
    expect(guide(mk(15, 200)).readouts.join(' ')).toMatch(/CONECTADO/);
    expect(guide(mk(15, 100)).readouts.join(' ')).not.toMatch(/CONECTADO/);
    expect(guide(mk(80, 200)).readouts.join(' ')).not.toMatch(/CONECTADO/);
  });

  it('ingreso: rumbo y distancia al objetivo; aterrizaje y egreso: a la pista', () => {
    const ing = guide(skipToFlightIn('ingreso'));
    expect(ing.waypoint?.id).toBe('target');
    expect(ing.nav!.distanceM).toBeGreaterThan(50000);
    expect(ing.instruction).toMatch(/\d{3}°/);
    const ret = guide(skipToFlightIn('aterrizaje'));
    expect(ret.waypoint?.id).toBe('runway');
    expect(guide(skipToFlightIn('egreso')).waypoint?.id).toBe('runway');
    expect(guide(inPhase(base(), 'despegue')).waypoint).toBeNull();
  });
});

describe('ayuda de bombardeo', () => {
  const nearShip = (alt: number, back: number, speed = 200) => {
    let g = skipToFlight(base(), 'strait');
    const ship = g.world.ships[2];
    g = { ...g, mission: { ...g.mission, phase: 'ataque' } };
    return { g: withFlight(g, { position: { x: ship.position.x - back, y: alt, z: ship.position.z }, heading: Math.PI / 2, speed, gamma: 0 }), ship };
  };
  const range = (alt: number, v = 200) => v * Math.sqrt((2 * alt) / 9.80665);

  it('punto de impacto previsto con la balistica real; SOLTAR cuando cae sobre un buque y la bomba armaria', () => {
    const { g, ship } = nearShip(300, range(300));
    const a = guide(g).bomb!;
    expect(a.impact.y).toBeLessThanOrEqual(0.5);
    expect(a.armed).toBe(true);
    expect(a.shipId).toBe(ship.id);
    expect(a.cue).toBe('soltar');
  });

  it('muy bajo: el impacto caeria en el buque pero la bomba no armaria', () => {
    const { g } = nearShip(20, range(20));
    const a = guide(g).bomb!;
    expect(a.armed).toBe(false);
    expect(a.cue).toBe('muy-bajo');
    expect(a.text).toMatch(/no armar/i);
  });

  it('apuntar cuando el buque esta cerca pero el impacto cae lejos; sin cue lejos de todo', () => {
    const { g } = nearShip(300, range(300) + 1500);
    expect(guide(g).bomb!.cue).toBe('apuntar');
    const far = nearShip(300, data.scenario.gameplay.shipMarkerRangeM + 20000).g;
    expect(guide(far).bomb!.cue).toBeNull();
  });

  it('sin bombas: lo indica y no hay cue de soltar', () => {
    const { g } = nearShip(300, range(300));
    const empty = { ...g, stats: { ...g.stats, bombsDropped: data.scenario.gameplay.bombLoad } };
    const a = guide(empty).bomb!;
    expect(a.cue).toBe('sin-bombas');
  });

  it('en tierra / antes del despegue no hay ayuda de bombardeo', () => {
    expect(guide(inPhase(base(), 'despegue')).bomb).toBeNull();
  });
});

describe('marcadores de buques', () => {
  it('solo los buques vivos dentro del alcance de data.scenario.gameplay.shipMarkerRangeM', () => {
    let g = skipToFlight(base(), 'strait');
    g = { ...g, mission: { ...g.mission, phase: 'ataque' } };
    const near = guide(g).shipMarkers.map(m => m.id);
    expect(near.length).toBeGreaterThan(0);
    const far = guide(withFlight(g, { position: { x: -90000, y: 500, z: 0 } })).shipMarkers;
    expect(far).toEqual([]);
    const sunk = { ...g, world: { ...g.world, ships: g.world.ships.map(s => ({ ...s, hp: 0 })) } };
    expect(guide(sunk).shipMarkers).toEqual([]);
  });
});
