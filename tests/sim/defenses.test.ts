import { describe, it, expect } from 'vitest';
import { loadGameData } from '../../src/data/load';
import { DataError, validateGameData } from '../../src/data/schema';
import { initialFlight, type FlightState } from '../../src/sim/flight';
import type { DefenseState } from '../../src/sim/world';
import { stepDefenses, applyBombDamage, hitProbability, mulberry32 } from '../../src/sim/defenses';

const data = loadGameData();
const player = (x = 0, y = 300, z = 0, speed = 200): FlightState =>
  initialFlight(data.aircraft['a4b'], { position: { x, y, z }, speed });
const def = (defenseId: string, x: number, y = 0, z = 0, extra: Partial<DefenseState> = {}): DefenseState =>
  ({ id: `${defenseId}-1`, defenseId, position: { x, y, z }, hp: 1, cooldownS: 0, ...extra });

function run(d: DefenseState[], p: FlightState, steps: number, dt = 0.1, seed?: number) {
  let cur = d;
  let rngState = seed;
  const hits = [];
  for (let i = 0; i < steps; i++) {
    const r = stepDefenses(cur, p, dt, { rngState });
    cur = r.defenses;
    rngState = r.rngState;
    hits.push(...r.hits);
  }
  return { defenses: cur, hits, rngState };
}

describe('stepDefenses', () => {
  it('test_fuera_de_alcance_no_dispara', () => {
    const range = data.defenses['aa_gun'].rangeM;
    const d = [def('aa_gun', range + 500)];
    const r = run(d, player(), 600);
    expect(r.hits).toEqual([]);
  });

  it('test_dentro_de_alcance_puede_impactar', () => {
    const d = [def('aa_gun', 800)];
    const r = run(d, player(0, 200), 600);
    expect(r.hits.length).toBeGreaterThan(0);
    expect(r.hits[0].targetId).toBe('player');
    expect(r.hits[0].damage).toBe(data.defenses['aa_gun'].damage);
  });

  it('test_determinista_con_semilla', () => {
    const d = [def('aa_gun', 800), def('rapier', -1500, 0, 500)];
    const a = run(d, player(0, 200), 300, 0.1, 42);
    const b = run(d, player(0, 200), 300, 0.1, 42);
    const c = run(d, player(0, 200), 300, 0.1, 43);
    expect(a).toEqual(b);
    expect(c.rngState).not.toBe(a.rngState);
    // 3-argument call works with the documented default seed and is repeatable
    expect(stepDefenses(d, player(0, 200), 0.1)).toEqual(stepDefenses(d, player(0, 200), 0.1));
  });

  it('test_respeta_cooldown', () => {
    const d = [def('rapier', 1000)];
    const spec = data.defenses['rapier'];
    // force a hit: probability 1 via custom specs
    const specs = { ...data.defenses, rapier: { ...spec, hitProbability: 1, speedRefMs: 0 } };
    const r1 = stepDefenses(d, player(0, 100, 0, 100), 0.1, { specs });
    expect(r1.hits.length).toBe(1);
    expect(r1.defenses[0].cooldownS).toBeCloseTo(spec.cooldownS, 6);
    const r2 = stepDefenses(r1.defenses, player(0, 100, 0, 100), 0.1, { specs, rngState: r1.rngState });
    expect(r2.hits).toEqual([]);
    expect(r2.defenses[0].cooldownS).toBeCloseTo(spec.cooldownS - 0.1, 6);
  });

  it('test_defensa_muerta_no_dispara', () => {
    const r = run([def('aa_gun', 500, 0, 0, { hp: 0 })], player(0, 100), 600);
    expect(r.hits).toEqual([]);
  });

  it('test_pura_no_muta_y_dt_invalido', () => {
    const d = [def('aa_gun', 500)];
    const snap = JSON.parse(JSON.stringify(d));
    const p = player(0, 100);
    stepDefenses(d, p, 0.1);
    expect(d).toEqual(snap);
    for (const dt of [0, -1, NaN]) {
      const r = stepDefenses(d, p, dt);
      expect(r.hits).toEqual([]);
      expect(r.defenses).toEqual(d);
    }
  });

  it('test_antiaerea_ineficaz_a_gran_altura', () => {
    const spec = data.defenses['aa_gun'];
    const low = hitProbability(spec, 1000, player(0, 100));
    const high = hitProbability(spec, 1000, player(0, spec.maxAltitudeM + 100));
    expect(low).toBeGreaterThan(0);
    expect(high).toBe(0);
  });

  it('test_probabilidad_misil_cae_con_velocidad_y_distancia', () => {
    const spec = data.defenses['rapier'];
    const slow = hitProbability(spec, 2000, player(0, 100, 0, 100));
    const fast = hitProbability(spec, 2000, player(0, 100, 0, 300));
    const far = hitProbability(spec, 5000, player(0, 100, 0, 100));
    expect(fast).toBeLessThan(slow);
    expect(far).toBeLessThan(slow);
    expect(slow).toBeLessThanOrEqual(1);
  });

  it('test_sea_harrier_persigue_y_dispara', () => {
    const d = [def('sea_harrier_patrol', 15000, 3000)];
    const p = player(0, 300);
    const r1 = stepDefenses(d, p, 1);
    const dist = (a: DefenseState) => Math.hypot(a.position.x - p.position.x, a.position.y - p.position.y,
      a.position.z - p.position.z);
    expect(dist(r1.defenses[0])).toBeLessThan(dist(d[0]));
    expect(d[0].position.x).toBe(15000);
    const r = run(d, p, 600, 0.5);
    expect(r.hits.length).toBeGreaterThan(0);
  });

  it('test_semilla_mulberry_reproducible', () => {
    const a = mulberry32(7), b = mulberry32(7);
    expect([a.next(), a.next()]).toEqual([b.next(), b.next()]);
  });
});

describe('applyBombDamage', () => {
  it('reduce hp solo dentro del radio y no muta', () => {
    const d = [def('aa_gun', 0), { ...def('rapier', 200), id: 'r' }, { ...def('blowpipe', 5000), id: 'far' }];
    const snap = JSON.parse(JSON.stringify(d));
    const out = applyBombDamage(d, { x: 10, y: 0, z: 0 }, 300);
    expect(d).toEqual(snap);
    expect(out[0].hp).toBe(0);
    expect(out[1].hp).toBe(0);
    expect(out[2].hp).toBe(1);
  });
});

describe('schema de defensas', () => {
  it('todas verified:false con parametros en rango', () => {
    for (const s of Object.values(data.defenses)) {
      expect(s.verified).toBe(false);
      expect(s.hitProbability).toBeGreaterThanOrEqual(0);
      expect(s.hitProbability).toBeLessThanOrEqual(1);
      expect(s.cooldownS).toBeGreaterThan(0);
    }
  });
  it('test_rechaza_defensa_invalida', () => {
    const base = data.defenses['aa_gun'];
    for (const bad of [{ hitProbability: 1.5 }, { cooldownS: 0 }, { damage: -1 }, { rangeM: 0 },
      { speedRefMs: -1 }, { hitProbability: undefined }]) {
      expect(() => validateGameData({ ...data, defenses: { aa_gun: { ...base, ...bad } } })).toThrow(DataError);
    }
  });
});
