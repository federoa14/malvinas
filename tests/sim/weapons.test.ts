import { describe, it, expect } from 'vitest';
import { loadGameData } from '../../src/data/load';
import { DataError, validateGameData } from '../../src/data/schema';
import { initialFlight } from '../../src/sim/flight';
import {
  predictImpact, releaseBomb, stepBomb, resolveImpact, stepBombWithTerrain, bombImpactPoint, findShipHit,
} from '../../src/sim/weapons';
import type { Bomb, ShipState } from '../../src/sim/world';
import { heightAt, isSea } from '../../src/world/terrain';

const data = loadGameData();
const aircraft = data.aircraft.a4b;
const w = data.weapons.bomb_mk82;

function findSea(): { x: number; z: number } {
  for (let x = 200000; x < 400000; x += 1000) if (isSea(x, 0)) return { x, z: 0 };
  throw new Error('no sea found');
}

/** Falls (stepping in 0.1 s) until impact; returns the impact or null. */
function dropUntilImpact(b: Bomb) {
  let cur = b;
  for (let i = 0; i < 20000; i++) {
    const r = stepBombWithTerrain(cur, 0.1);
    if (r.impact) return r.impact;
    cur = r.bomb;
  }
  return null;
}

describe('releaseBomb / stepBomb', () => {
  it('hereda el vector velocidad de la aeronave', () => {
    const s = { ...initialFlight(aircraft, { speed: 200, heading: Math.PI / 2, altitude: 500 }), gamma: 0.1 };
    const b = releaseBomb(s, w);
    expect(b.weaponId).toBe(w.id);
    expect(b.armed).toBe(false);
    expect(b.age).toBe(0);
    expect(b.position).toEqual(s.position);
    expect(b.position).not.toBe(s.position);
    expect(b.velocity.x).toBeCloseTo(200 * Math.cos(0.1), 6);   // heading 90 deg = +x
    expect(b.velocity.z).toBeCloseTo(0, 6);
    expect(b.velocity.y).toBeCloseTo(200 * Math.sin(0.1), 6);
    const n = releaseBomb({ ...s, heading: 0, gamma: 0 }, w);
    expect(n.velocity.z).toBeCloseTo(-200, 6);                  // heading 0 = -z
  });

  it('integra balistica sin mutar la entrada y arma por tiempo', () => {
    const b = releaseBomb(initialFlight(aircraft, { speed: 100, altitude: 2000 }), w);
    const snap = JSON.stringify(b);
    const b2 = stepBomb(b, 1);
    expect(JSON.stringify(b)).toBe(snap);
    expect(b2.velocity.y).toBeCloseTo(-9.80665, 3);
    expect(b2.age).toBeCloseTo(1, 9);
    expect(b2.armed).toBe(false);
    const b3 = stepBomb(b2, w.armingTimeS);
    expect(b3.armed).toBe(true);
  });

  it('dt no positivo o NaN deja la bomba igual y dt grande es estable', () => {
    const b = releaseBomb(initialFlight(aircraft, { speed: 100, altitude: 2000 }), w);
    for (const dt of [0, -1, NaN]) expect(stepBomb(b, dt)).toEqual(b);
    const big = stepBomb(b, 10);
    const small = (() => { let c = b; for (let i = 0; i < 100; i++) c = stepBomb(c, 0.1); return c; })();
    expect(big.position.y).toBeCloseTo(small.position.y, 3);
  });
});

describe('espoleta: limite de armado', () => {
  const base = (): Bomb => releaseBomb(initialFlight(aircraft, { speed: 100, altitude: 5000 }), w, 'fixed');
  const synth = (age: number, armed = false): Bomb => ({ ...base(), age, armed });

  it('stepBomb arma exactamente en armingTimeS y no antes', () => {
    const at = stepBomb(base(), w.armingTimeS);
    expect(at.age).toBe(w.armingTimeS);
    expect(at.armed).toBe(true);
    const before = stepBomb(base(), w.armingTimeS - 1e-6);
    expect(before.armed).toBe(false);
  });

  it('resolveImpact fija el umbral de armado', () => {
    expect(resolveImpact(synth(w.armingTimeS - 1e-6))).toBe('falla');
    expect(resolveImpact(synth(w.armingTimeS))).toBe('detona');
    expect(resolveImpact(synth(w.armingTimeS + 1e-6))).toBe('detona');
    expect(resolveImpact(synth(0, true))).toBe('detona');
  });

  it('releaseBomb acepta id explicito (determinista)', () => {
    expect(base().id).toBe('fixed');
    expect(releaseBomb(initialFlight(aircraft), w).id).toMatch(/^bomb_\d+$/);
  });

  it('picado a ras de mar (gamma<0): falla desde muy bajo, detona desde mas alto', () => {
    const p = findSea();
    const dive = (alt: number) => {
      const s = { ...initialFlight(aircraft, { speed: 200, altitude: alt, position: { x: p.x, y: alt, z: p.z } }),
        gamma: -0.3 };
      const imp = dropUntilImpact(releaseBomb(s, w))!;
      expect(imp.surface).toBe('sea');
      return imp;
    };
    const low = dive(30);
    expect(low.bomb.age).toBeLessThan(w.armingTimeS);
    expect(resolveImpact(low.bomb)).toBe('falla');
    const high = dive(1500);
    expect(high.bomb.age).toBeGreaterThanOrEqual(w.armingTimeS);
    expect(resolveImpact(high.bomb)).toBe('detona');
  });
});

describe('resolveImpact', () => {
  it('test_bomba_baja_y_lenta_falla', () => {
    const p = findSea();
    const s = initialFlight(aircraft, { speed: 120, altitude: 20, position: { x: p.x, y: 20, z: p.z } });
    const imp = dropUntilImpact(releaseBomb(s, w));
    expect(imp).not.toBeNull();
    expect(imp!.surface).toBe('sea');
    expect(imp!.bomb.age).toBeLessThan(w.armingTimeS);
    expect(resolveImpact(imp!.bomb)).toBe('falla');
  });

  it('test_bomba_con_tiempo_de_armado_suficiente_detona', () => {
    const p = findSea();
    const s = initialFlight(aircraft, { speed: 200, altitude: 1000, position: { x: p.x, y: 1000, z: p.z } });
    const imp = dropUntilImpact(releaseBomb(s, w));
    expect(imp).not.toBeNull();
    expect(imp!.bomb.age).toBeGreaterThanOrEqual(w.armingTimeS);
    expect(imp!.bomb.armed).toBe(true);
    expect(resolveImpact(imp!.bomb)).toBe('detona');
  });

  it('test_no_error_si_no_impacta_nada', () => {
    const b = releaseBomb(initialFlight(aircraft, { speed: 150, altitude: 5000 }), w);
    expect(bombImpactPoint(b, 0.5)).toBeNull();
    expect(() => resolveImpact(b)).not.toThrow();
    expect(resolveImpact(b)).toBe('falla'); // not armed yet, nothing hit: neutral, never throws
    const r = stepBombWithTerrain(b, 0.5);
    expect(r.impact).toBeNull();
    expect(r.bomb.age).toBeCloseTo(0.5, 9);
  });
});

describe('barrido contra el terreno', () => {
  it('no atraviesa el mar con dt grande y reporta edad real de impacto', () => {
    const p = findSea();
    const b: Bomb = { id: 'b', weaponId: w.id, position: { x: p.x, y: 50, z: p.z },
      velocity: { x: 0, y: -100, z: 0 }, armed: false, age: 0 };
    const imp = bombImpactPoint(b, 10)!;
    expect(imp.surface).toBe('sea');
    expect(imp.position.y).toBeCloseTo(0, 0);
    expect(imp.bomb.age).toBeLessThan(1);
  });

  it('con dt grande sobre tierra reporta el punto de impacto en la superficie, no el punto final', () => {
    // The terrain model is smooth, so a ridge to tunnel through does not exist; this checks that the
    // impact is located on the surface along the path (x between start and end), with the partial age.
    const x0 = -712000 + 50000, z = 11000;
    const h = heightAt(x0, z);
    expect(h).toBeGreaterThan(0);
    const b: Bomb = { id: 'b', weaponId: w.id, position: { x: x0, y: h + 300, z },
      velocity: { x: 200, y: 0, z: 0 }, armed: false, age: 0 };
    const dt = 60;
    const end = stepBomb(b, dt);
    expect(end.position.y).toBeLessThan(heightAt(end.position.x, z) - 1000);
    const imp = bombImpactPoint(b, dt)!;
    expect(imp.surface).toBe('terrain');
    expect(imp.position.y).toBeCloseTo(heightAt(imp.position.x, imp.position.z), 1);
    expect(imp.position.x).toBeGreaterThan(x0);
    expect(imp.position.x).toBeLessThan(end.position.x);
    expect(imp.bomb.age).toBeCloseTo(Math.sqrt((2 * 300) / 9.80665), 0);
    expect(imp.bomb.age).toBeLessThan(dt);
  });
});

describe('findShipHit', () => {
  const frigate: ShipState = { id: 'f1', kind: 'frigate', position: { x: 1000, y: 0, z: 2000 },
    velocity: { x: 0, y: 0, z: -10 }, hp: 100 };
  const imp = (x: number, z: number) => ({ position: { x, y: 0, z }, surface: 'sea' as const,
    bomb: {} as Bomb });

  it('acierta dentro de las dimensiones del buque y erra fuera', () => {
    const len = data.shipClasses.frigate.lengthM, beam = data.shipClasses.frigate.beamM;
    expect(findShipHit(imp(1000, 2000), [frigate], 0)?.id).toBe('f1');
    // along the ship axis (z, since it moves along -z) up to half length; beyond it, a miss.
    expect(findShipHit(imp(1000, 2000 + len / 2 - 1), [frigate], 0)?.id).toBe('f1');
    expect(findShipHit(imp(1000, 2000 + len / 2 + 5), [frigate], 0)).toBeNull();
    // across the beam is narrower than along the hull
    expect(findShipHit(imp(1000 + beam / 2 + 5, 2000), [frigate], 0)).toBeNull();
    // the hit radius widens the target
    expect(findShipHit(imp(1000 + beam / 2 + 5, 2000), [frigate], 10)?.id).toBe('f1');
    expect(findShipHit(imp(1500, 2500), [frigate], 30)).toBeNull();
  });

  it('buque detenido: eje del casco asumido a lo largo de z', () => {
    const len = data.shipClasses.frigate.lengthM, beam = data.shipClasses.frigate.beamM;
    const still: ShipState = { ...frigate, velocity: { x: 0, y: 0, z: 0 } };
    expect(findShipHit(imp(1000, 2000 + len / 2 - 1), [still], 0)?.id).toBe('f1');
    expect(findShipHit(imp(1000 + len / 2 - 1, 2000), [still], 0)).toBeNull();
    expect(findShipHit(imp(1000 + beam / 2 - 1, 2000), [still], 0)?.id).toBe('f1');
  });

  it('elige el buque mas cercano y no acierta con impacto en tierra', () => {
    const other: ShipState = { ...frigate, id: 'f2', position: { x: 1004, y: 0, z: 2000 } };
    expect(findShipHit(imp(1003, 2000), [frigate, other], 0)?.id).toBe('f2');
    expect(findShipHit({ ...imp(1000, 2000), surface: 'terrain' }, [frigate], 50)).toBeNull();
    expect(findShipHit(imp(1000, 2000), [], 50)).toBeNull();
  });
});

describe('esquema de armas', () => {
  it('rechaza armas con valores invalidos o sin verified', () => {
    const d = loadGameData();
    const bad = (patch: object) => expect(() => validateGameData({ ...d,
      weapons: { bomb_mk82: { ...d.weapons.bomb_mk82, ...patch } } })).toThrow(DataError);
    bad({ armingTimeS: -1 });
    bad({ massKg: 0 });
    bad({ blastRadiusM: 0 });
    bad({ verified: undefined });
    expect(d.weapons.bomb_mk82.verified).toBe(false);
  });
});

describe('predictImpact', () => {
  it('coincide con la caida real: alcance balistico y armado segun la altura', () => {
    const level = (alt: number) => ({ ...initialFlight(aircraft, { speed: 200, heading: Math.PI / 2, altitude: alt, position: { x: -5200, y: alt, z: -2500 } }) });
    const p = predictImpact(level(300), w)!;
    expect(p.surface).toBe('sea');
    expect(p.position.x - -5200).toBeCloseTo(200 * Math.sqrt((2 * 300) / 9.80665), 0);
    expect(p.armed).toBe(true);
    expect(p.timeS).toBeCloseTo(Math.sqrt((2 * 300) / 9.80665), 1);
    expect(predictImpact(level(20), w)!.armed).toBe(false);
    // coincide con la bomba realmente soltada
    const real = dropUntilImpact(releaseBomb(level(300), w))!;
    expect(real.position.x).toBeCloseTo(p.position.x, 0);
  });
  it('devuelve null si no hay impacto dentro del horizonte', () => {
    const s = initialFlight(aircraft, { speed: 200, altitude: 60000, position: { x: -5200, y: 60000, z: 0 } });
    expect(predictImpact(s, w, 5)).toBeNull();
  });
});
