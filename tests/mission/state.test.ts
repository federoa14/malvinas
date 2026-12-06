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

  it('fracaso: abandona sin bombas; sin combustible en vuelo NO termina al instante (planea)', () => {
    const left = advance(at('ataque'), cruise(T.x - T.egresoRadiusM - 5000, T.z));
    expect(outcome(left)).toBe('fracaso');
    const dry = advance(at('ingreso'), world({ x: -200000, y: 3000, z: 0 }, {}, { fuelKg: 0 }));
    expect(outcome(dry)).toBeNull();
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

  it('fuel-out: en vuelo planea (sin fracaso inmediato); rodando en pista a >30 m/s no termina', () => {
    const sea = advance(at('ingreso', { airborne: true }), world({ x: -200000, y: 3000, z: 0 }, {}, { fuelKg: 0 }));
    expect(outcome(sea)).toBeNull();
    // si el planeo termina en el mar, lo decide el impacto
    const splash = advance(at('ingreso', { airborne: true }), world({ x: -200000, y: -1, z: 0 }, {}, { fuelKg: 0 }));
    expect(outcome(splash)).toBe('derribado');
    const rolling = world({ x: R.x, y: heightAt(R.x, R.z) + 0.5, z: R.z }, {}, { speed: 60, gamma: 0, fuelKg: 0 });
    const m = advance(at('aterrizaje', { bombsInTarget: 1, airborne: true }), rolling);
    expect(outcome(m)).toBeNull();
    // once slowed down, the landing counts
    const slow0 = advance(m, world({ x: R.x, y: heightAt(R.x, R.z) + 0.5, z: R.z }, {}, { speed: 20, gamma: 0, fuelKg: 0 }));
    expect(outcome(slow0)).toBe('exito');
  });

  it('fuel-out sobre la huella de pista pero en el aire: sigue planeando (sin fracaso inmediato)', () => {
    const over = (agl: number) => world({ x: R.x, y: heightAt(R.x, R.z) + agl, z: R.z }, {}, { speed: 120, gamma: 0, fuelKg: 0 });
    for (const agl of [500, 50]) {
      const m = advance(at('ingreso', { airborne: true }), over(agl));
      expect(outcome(m)).toBeNull();
    }
  });

  it('una aeronave detenida sin combustible sobre la pista no se cuelga: fracaso (tambien estacionada en despegue)', () => {
    const stopped = world({ x: R.x, y: heightAt(R.x, R.z) + 0.05, z: R.z }, {}, { speed: 0, gamma: 0, fuelKg: 0 });
    expect(outcome(advance(at('despegue'), stopped))).toBe('fracaso');
    expect(outcome(advance(at('ingreso', { airborne: true }), stopped))).toBe('fracaso');
    // con combustible, detenida en despegue es normal (aun no despega)
    const fueled = world({ x: R.x, y: heightAt(R.x, R.z) + 0.05, z: R.z }, {}, { speed: 0, gamma: 0, fuelKg: 100 });
    expect(outcome(advance(at('despegue'), fueled))).toBeNull();
    // un aterrizaje completo sin combustible sigue siendo exito
    expect(outcome(advance(at('aterrizaje', { airborne: true, bombsInTarget: 1 }), stopped))).toBe('exito');
  });

  it('aterrizaje anticipado: exito solo con bomba en el objetivo', () => {
    const base = { airborne: true } as const;
    expect(outcome(advance(at('egreso', { ...base, bombsInTarget: 1 }), runwayWorld()))).toBe('exito');
    expect(outcome(advance(at('ingreso', { ...base, bombsInTarget: 0 }), runwayWorld()))).toBe('fracaso');
  });

  it('reabastecimiento opcional: llegar al radio de ingreso lo omite', () => {
    const m = advance(at('reabastecimiento', { airborne: true }), cruise(T.x - T.ingresoRadiusM + 500, T.z));
    expect(m.phase).toBe('ingreso');
    const far = advance(at('reabastecimiento', { airborne: true }), cruise(-300000, 0));
    expect(far.phase).toBe('reabastecimiento');
  });

  it('despegue: solo lejos o solo alto no basta; parado en pista no es derribado', () => {
    const farLow = world({ x: R.x + 4000, y: heightAt(R.x + 4000, R.z) + 10, z: R.z });
    expect(advance(at('despegue'), farLow).phase).toBe('despegue');
    const nearHigh = world({ x: R.x, y: heightAt(R.x, R.z) + 500, z: R.z });
    expect(advance(at('despegue'), nearHigh).phase).toBe('despegue');
    const parked = world({ x: R.x, y: heightAt(R.x, R.z) + 0.5, z: R.z }, {}, { speed: 0 });
    const m = advance(at('despegue'), parked);
    expect(m.phase).toBe('despegue');
    expect(outcome(m)).toBeNull();
    expect(m.airborne).toBe(false);
  });

  it('fin es terminal: advance devuelve el mismo estado', () => {
    const fin = advance(at('aterrizaje', { bombsInTarget: 1 }), runwayWorld());
    expect(fin.phase).toBe('fin');
    expect(advance(fin, world({ x: 0, y: -50, z: 0 }))).toBe(fin);
  });

  it('derribado tiene precedencia sobre aterrizar o bombardear', () => {
    const lethal = [{ targetId: PLAYER_ID, position: { x: 0, y: 0, z: 0 }, damage: 5, time: 1 }];
    const landing = advance(at('aterrizaje', { bombsInTarget: 1 }), runwayWorld({ hits: lethal }));
    expect(outcome(landing)).toBe('derribado');
    const bombing = advance(at('ataque'),
      world({ x: T.x, y: 300, z: T.z }, { hits: lethal, bombs: [bomb('b', T.x, T.z)] }));
    expect(outcome(bombing)).toBe('derribado');
    const crash = world({ x: T.x, y: -5, z: T.z }, { bombs: [bomb('b', T.x, T.z)] }, { prevPosition: { x: T.x, y: 200, z: T.z } });
    expect(outcome(advance(at('ataque', { bombsInTarget: 1 }), crash))).toBe('derribado');
  });

  it('una fase por llamada aunque se cumplan varios disparadores', () => {
    const m = at('briefing', { briefingDone: true, scrambleDone: true, refuelDone: true });
    const a = advance(m, cruise(T.x, T.z));
    expect(a.phase).toBe('alistamiento');
    expect(advance(a, cruise(T.x, T.z)).phase).toBe('despegue');
    const r = advance(at('reabastecimiento', { refuelDone: true, airborne: true }), cruise(T.x, T.z));
    expect(r.phase).toBe('ingreso');
  });

  it('advance no muta estado ni mundo (con bombas)', () => {
    const m = at('ataque');
    const w = world({ x: T.x, y: 300, z: T.z }, { bombs: [bomb('b1', T.x, T.z)] });
    const ms = JSON.stringify(m), ws = JSON.stringify(w);
    const out = advance(m, w);
    expect(out.bombsInTarget).toBe(1);
    expect(JSON.stringify(m)).toBe(ms);
    expect(JSON.stringify(w)).toBe(ws);
    expect(out.seenBombIds).not.toBe(m.seenBombIds);
  });

  it('dano no letal se acumula entre frames', () => {
    const hit = (d: number) => ({ targetId: PLAYER_ID, position: { x: 0, y: 0, z: 0 }, damage: d, time: 1 });
    const w = world({ x: T.x, y: 300, z: T.z }, { hits: [hit(0.4)] });
    let m = advance(at('ataque'), w);
    expect(m.damage).toBeCloseTo(0.4);
    m = advance(m, w);
    expect(outcome(m)).toBeNull();
    m = advance(m, w);
    expect(outcome(m)).toBe('derribado');
    // hits on other targets do not count
    const other = world({ x: T.x, y: 300, z: T.z }, { hits: [{ ...hit(9), targetId: 'ship_a' }] });
    expect(outcome(advance(at('ataque'), other))).toBeNull();
  });

  it('timeScale exacto por fase desde los datos (x20 en ingreso, egreso y aterrizaje; 1 en el resto)', () => {
    const scale = (p: Phase) => data.mission.phases.find(x => x.id === p)!.timeScale;
    for (const p of ['briefing', 'alistamiento', 'despegue', 'ataque'] as Phase[]) {
      expect(scale(p)).toBe(1);
    }
    for (const p of ['reabastecimiento', 'ingreso', 'egreso', 'aterrizaje'] as Phase[]) expect(scale(p)).toBe(20);
    expect(advance(at('reabastecimiento', { airborne: true }), cruise(-300000, 0)).timeScale).toBe(20);
    expect(advance(at('ingreso', { airborne: true }), cruise(-300000, 0)).timeScale).toBe(20);
    expect(advance(at('ataque', { airborne: true }), cruise(T.x, T.z)).timeScale).toBe(1);
  });

  it('regreso: x20 solo lejos del objetivo, de amenazas y de la pista; 1 cerca de ellos y en la final', () => {
    const R2 = data.mission.slowdownRadiusM;
    const E = T.egresoRadiusM;
    const dead = (x: number, z: number) => ({ id: 'd', defenseId: 'aa_gun', position: { x, y: 10, z }, hp: 0, cooldownS: 0 });
    const live = (x: number, z: number) => ({ ...dead(x, z), hp: 1 });
    const ret = (x: number, z: number, defenses: WorldState['defenses'] = []) =>
      world({ x, y: 4000, z }, { defenses });
    const land = (w: WorldState) => advance(at('aterrizaje', { airborne: true, bombsInTarget: 1 }), w).timeScale;
    // transito lejano (a mitad de camino): acelerado
    expect(land(ret(-300000, 0))).toBe(20);
    // cerca del objetivo (dentro del radio de egreso): 1
    expect(land(ret(T.x + E - 1000, T.z))).toBe(1);
    // cerca de la pista (final): 1, justo fuera del radio de frenado: 20
    expect(land(ret(R.x + R2 - 500, R.z))).toBe(1);
    expect(land(ret(R.x + R2 + 500, R.z))).toBe(20);
    // cualquier amenaza viva cercana: 1; una destruida no cuenta
    expect(land(ret(-300000, 0, [live(-300000 + 1000, 0)]))).toBe(1);
    expect(land(ret(-300000, 0, [dead(-300000 + 1000, 0)]))).toBe(20);
    // egreso: dentro del radio de egreso, 1 (aunque no haya amenazas)
    const eg = (w: WorldState) => advance(at('egreso', { airborne: true, bombsInTarget: 1 }), w);
    expect(eg(ret(T.x + 30000, T.z)).timeScale).toBe(1);
    expect(eg(ret(T.x + 30000, T.z, [live(T.x + 31000, T.z)])).timeScale).toBe(1);
    // al salir del radio de egreso pasa a aterrizaje y, lejos de todo, ya acelera
    const out = eg(ret(T.x + E + 1000, T.z));
    expect(out.phase).toBe('aterrizaje');
    expect(out.timeScale).toBe(20);
  });

  it('reabastecimiento: x20 en la travesia, 1 cerca del reabastecedor, de la pista (ascenso) y de amenazas', () => {
    const P = data.refuel.precisionRadiusM;
    const tankerAt = (x: number, y: number, z: number) => ({ position: { x, y, z }, velocity: { x: 200, y: 0, z: 0 }, fuelAvailableKg: 1000 });
    const refuel = (w: WorldState) => advance(at('reabastecimiento', { airborne: true }), w).timeScale;
    const pos = { x: -300000, y: 6000, z: 0 };
    expect(refuel(world(pos, { tanker: tankerAt(pos.x + P + 2000, 6000, 0) }))).toBe(20); // lejos del reabastecedor
    expect(refuel(world(pos, { tanker: null }))).toBe(20);
    expect(refuel(world(pos, { tanker: tankerAt(pos.x + P - 200, 6000, 0) }))).toBe(1);   // en su entorno: precision
    expect(refuel(world(pos, { tanker: tankerAt(pos.x, 6000 + P - 200, 0) }))).toBe(1);   // la distancia es 3D
    expect(refuel(world({ x: R.x + data.mission.slowdownRadiusM - 500, y: 3000, z: R.z }))).toBe(1); // ascenso inicial
    expect(refuel(world({ x: R.x + data.mission.slowdownRadiusM + 500, y: 3000, z: R.z }))).toBe(20);
    const threat = world(pos, { defenses: [{ id: 'd', defenseId: 'x', position: { x: pos.x + 1000, y: 0, z: 0 }, hp: 1, cooldownS: 0 }] });
    expect(refuel(threat)).toBe(1);
  });
});
