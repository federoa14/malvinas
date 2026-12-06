import { describe, it, expect } from 'vitest';
import { loadGameData } from '../../src/data/load';
import { initialFlight } from '../../src/sim/flight';
import type { WorldState, Bomb } from '../../src/sim/world';
import { RIO_GALLEGOS_RUNWAY, heightAt } from '../../src/world/terrain';
import { advance, newMission, outcome, PLAYER_ID, type MissionState, type Phase } from '../../src/mission/state';

const data = loadGameData();
const spec = data.aircraft.a4b;
const T = data.mission.target;
const R = RIO_GALLEGOS_RUNWAY;

function world(pos: { x: number; y: number; z: number }, extra: Partial<WorldState> = {}, flight = {}): WorldState {
  return {
    time: 0,
    flight: { ...initialFlight(spec, { position: pos, speed: 200 }), ...flight },
    ships: [], bombs: [], tanker: null, defenses: [], ...extra,
  };
}
const bomb = (id: string, x: number, z: number): Bomb => ({
  id, weaponId: 'mk82', position: { x, y: 300, z }, velocity: { x: 0, y: 0, z: 0 }, armed: true, age: 0.1,
});
const at = (phase: Phase, over: Partial<MissionState> = {}): MissionState =>
  ({ ...newMission(data.mission), phase, ...over });
const cruise = (x: number, z: number) => world({ x, y: 4000, z });
const runwayWorld = (extra: Partial<WorldState> = {}) =>
  world({ x: R.x, y: heightAt(R.x, R.z) + 0.5, z: R.z }, extra, { speed: 25, gamma: 0, fuelKg: 500 });

describe('mission state machine', () => {
  it('test_orden_de_fases', () => {
    let m = newMission(data.mission);
    const seen: Phase[] = [m.phase];
    const step = (w: WorldState) => {
      m = advance(m, w);
      if (seen[seen.length - 1] !== m.phase) seen.push(m.phase);
    };
    step(cruise(R.x, R.z)); // nothing external done yet
    expect(m.phase).toBe('briefing');
    m = { ...m, briefingDone: true }; step(runwayWorld());
    expect(m.phase).toBe('alistamiento');
    m = { ...m, scrambleDone: true }; step(runwayWorld());
    expect(m.phase).toBe('despegue');
    step(runwayWorld()); // still on the runway
    expect(m.phase).toBe('despegue');
    step(world({ x: R.x + 4000, y: heightAt(R.x + 4000, R.z) + 300, z: R.z }));
    expect(m.phase).toBe('reabastecimiento');
    m = { ...m, refuelDone: true }; step(cruise(-300000, 0));
    expect(m.phase).toBe('ingreso');
    step(cruise(T.x - T.ingresoRadiusM + 1000, T.z));
    expect(m.phase).toBe('ataque');
    step(world({ x: T.x, y: 300, z: T.z }, { bombs: [bomb('b1', T.x, T.z)] }));
    step(cruise(T.x + T.areaRadiusM + 500, T.z));
    expect(m.phase).toBe('egreso');
    step(cruise(T.x - T.egresoRadiusM - 1000, T.z));
    expect(m.phase).toBe('aterrizaje');
    step(runwayWorld());
    expect(m.phase).toBe('fin');
    expect(seen).toEqual(['briefing', 'alistamiento', 'despegue', 'reabastecimiento', 'ingreso',
      'ataque', 'egreso', 'aterrizaje', 'fin']);
    expect(data.mission.phases.map(p => p.id)).toEqual(seen.slice(0, 8));
  });

  it('advance es puro', () => {
    const m = at('briefing', { briefingDone: true });
    const copy = JSON.stringify(m);
    const out = advance(m, runwayWorld());
    expect(JSON.stringify(m)).toBe(copy);
    expect(out).not.toBe(m);
  });

  it('test_impacto_termina_en_derribado', () => {
    const sea = world({ x: -300000, y: -5, z: 0 }, {}, { prevPosition: { x: -300000, y: 100, z: 0 } });
    const m = advance(at('reabastecimiento'), sea);
    expect(m.phase).toBe('fin');
    expect(outcome(m)).toBe('derribado');
    const hit = advance(at('ataque'), world({ x: T.x, y: 300, z: T.z }, {
      hits: [{ targetId: PLAYER_ID, position: { x: 0, y: 300, z: 0 }, damage: data.mission.lethalDamage, time: 1 }],
    }));
    expect(outcome(hit)).toBe('derribado');
    const nonLethal = advance(at('ataque'), world({ x: T.x, y: 300, z: T.z }, {
      hits: [{ targetId: PLAYER_ID, position: { x: 0, y: 300, z: 0 }, damage: 0.2, time: 1 }],
    }));
    expect(outcome(nonLethal)).toBeNull();
  });

  it('test_misión_cumplida_requiere_aterrizar', () => {
    // bomb dropped, but still airborne on egress: no outcome yet
    const m1 = advance(at('egreso', { bombsInTarget: 1 }), cruise(T.x - 20000, T.z));
    expect(outcome(m1)).toBeNull();
    // landing without having dropped anything inside the target area is a failure
    const noBomb = advance(at('aterrizaje', { bombsInTarget: 0 }), runwayWorld());
    expect(outcome(noBomb)).toBe('fracaso');
    // landing after hitting the target area: success
    const ok = advance(at('aterrizaje', { bombsInTarget: 1 }), runwayWorld());
    expect(outcome(ok)).toBe('exito');
    // too fast on the runway is not a safe landing
    const fast = advance(at('aterrizaje', { bombsInTarget: 1 }),
      world({ x: R.x, y: heightAt(R.x, R.z) + 0.5, z: R.z }, {}, { speed: 80, gamma: 0 }));
    expect(outcome(fast)).toBeNull();
  });

  it('bombas fuera del area no cuentan; las de dentro se cuentan una vez', () => {
    let m = at('ataque');
    m = advance(m, world({ x: T.x, y: 300, z: T.z }, { bombs: [bomb('far', T.x + 20000, T.z)] }));
    expect(m.bombsInTarget).toBe(0);
    const w = world({ x: T.x, y: 300, z: T.z }, { bombs: [bomb('in', T.x + 100, T.z)] });
    m = advance(advance(m, w), w);
    expect(m.bombsInTarget).toBe(1);
  });

  it('fracaso: abandona sin bombas, o sin combustible lejos de pista', () => {
    const left = advance(at('ataque'), cruise(T.x - T.egresoRadiusM - 5000, T.z));
    expect(outcome(left)).toBe('fracaso');
    const dry = advance(at('ingreso'), world({ x: -200000, y: 3000, z: 0 }, {}, { fuelKg: 0 }));
    expect(outcome(dry)).toBe('fracaso');
  });

  it('timeScale: 1 en ataque, acelerado en transito sin amenaza', () => {
    expect(advance(at('ataque'), cruise(T.x, T.z)).timeScale).toBe(1);
    const far = advance(at('ingreso'), cruise(-300000, 0));
    expect(far.timeScale).toBeGreaterThan(1);
    const threat = world({ x: -300000, y: 4000, z: 0 }, {
      defenses: [{ id: 'd', defenseId: 'x', position: { x: -299000, y: 0, z: 0 }, hp: 1, cooldownS: 0 }],
    });
    expect(advance(at('ingreso'), threat).timeScale).toBe(1);
  });
});
