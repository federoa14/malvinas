import { describe, it, expect } from 'vitest';
import { checkImpact } from '../../src/sim/collision';
import { initialFlight, stepFlight, type FlightState } from '../../src/sim/flight';
import { loadGameData } from '../../src/data/load';
import { RIO_GALLEGOS_RUNWAY, heightAt, isSea } from '../../src/world/terrain';

const spec = loadGameData().aircraft.a4b;
const rw = RIO_GALLEGOS_RUNWAY;
const rwElev = loadGameData().airfields['rioGallegos'].elevationM;

function findSea(): { x: number; z: number } {
  for (let x = 200000; x < 400000; x += 1000) if (isSea(x, 0)) return { x, z: 0 };
  throw new Error('no sea found');
}

describe('checkImpact', () => {
  it('test_impacto_mar_a_cero_metros', () => {
    const p = findSea();
    const s = initialFlight(spec, { position: { x: p.x, y: -0.5, z: p.z } });
    expect(checkImpact(s)).toBe('sea');
    const above = initialFlight(spec, { position: { x: p.x, y: 100, z: p.z } });
    expect(checkImpact(above)).toBe('none');
  });

  it('test_impacto_terreno', () => {
    let x = -712000 + 50000, z = 11000;
    const h = heightAt(x, z);
    expect(h).toBeGreaterThan(0);
    const s = initialFlight(spec, { position: { x, y: h - 1, z } });
    expect(checkImpact(s)).toBe('terrain');
  });

  it('test_no_atraviesa_en_un_paso_grande', () => {
    const p = findSea();
    const s0 = initialFlight(spec, { position: { x: p.x, y: 30, z: p.z }, speed: 250 });
    const dive: FlightState = { ...s0, gamma: -Math.PI / 2 };
    // One huge step carries the aircraft far below the surface.
    const s1 = stepFlight(dive, { pitch: 0, roll: 0, yaw: 0, throttle: 0 }, spec, 2);
    expect(s1.position.y).toBeLessThan(-100);
    expect(checkImpact(s1)).toBe('sea');
  });

  it('test_gran_paso_horizontal_sobre_loma_detecta_terreno', () => {
    // Previous above ground, new position back above ground but path crosses terrain.
    const x = -712000 + 50000, z = 11000;
    const h = heightAt(x, z);
    const s = initialFlight(spec, { position: { x, y: h + 500, z } });
    const mid: FlightState = { ...s, position: { x, y: h + 500, z }, prevPosition: { x, y: h + 500, z } };
    expect(checkImpact(mid)).toBe('none');
    const through: FlightState = { ...s, position: { x, y: h + 500, z }, prevPosition: { x, y: h - 500, z } };
    expect(checkImpact(through)).toBe('terrain');
  });

  it('test_aterrizaje_suave_en_pista_no_es_impacto', () => {
    const a = (rw.headingDeg * Math.PI) / 180;
    const speed = (spec.stallSpeedMs + spec.maxLandingSpeedMs) / 2;
    const gamma = -(spec.maxLandingSinkMs * 0.5) / speed;
    const s: FlightState = {
      ...initialFlight(spec, { speed, heading: a, position: { x: rw.x, y: rwElev - 0.05, z: rw.z } }),
      gamma,
      prevPosition: { x: rw.x - Math.sin(a) * 5, y: rwElev + 0.2, z: rw.z + Math.cos(a) * 5 },
    };
    expect(checkImpact(s)).toBe('none');
  });

  it('aterrizaje brusco o fuera de pista es impacto', () => {
    const a = (rw.headingDeg * Math.PI) / 180;
    const speed = (spec.stallSpeedMs + spec.maxLandingSpeedMs) / 2;
    const base = initialFlight(spec, { speed, heading: a, position: { x: rw.x, y: rwElev - 0.05, z: rw.z } });
    const hard: FlightState = { ...base, gamma: -(spec.maxLandingSinkMs * 3) / speed };
    expect(checkImpact(hard)).toBe('terrain');
    const fast: FlightState = { ...base, speed: spec.maxLandingSpeedMs * 1.5, gamma: -0.01 };
    expect(checkImpact(fast)).toBe('terrain');
    const off: FlightState = { ...base, gamma: -0.01, position: { x: rw.x + 3000, y: heightAt(rw.x + 3000, rw.z) - 0.05, z: rw.z + 3000 } };
    expect(checkImpact(off)).toBe('terrain');
  });
});
