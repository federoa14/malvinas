import { describe, it, expect } from 'vitest';
import { checkImpact } from '../../src/sim/collision';
import { initialFlight, type FlightState, type Vec3 } from '../../src/sim/flight';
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
    // Both endpoints are ABOVE the surface, but the straight path crosses a rise of terrain.
    let found: { a: Vec3; b: Vec3 } | undefined;
    for (let x0 = -712000 + 5000; x0 < -712000 + 120000 && !found; x0 += 500) {
      const z = 11000, span = 4000;
      const ha = heightAt(x0, z), hb = heightAt(x0 + span, z);
      let hm = 0;
      for (let d = 0; d <= span; d += 50) hm = Math.max(hm, heightAt(x0 + d, z));
      const y = Math.max(ha, hb) + 5;
      if (hm > y + 5 && ha > 0 && hb > 0) {
        found = { a: { x: x0, y, z }, b: { x: x0 + span, y, z } };
      }
    }
    expect(found).toBeDefined();
    const { a, b } = found!;
    expect(a.y).toBeGreaterThan(heightAt(a.x, a.z));
    expect(b.y).toBeGreaterThan(heightAt(b.x, b.z));
    const s = { ...initialFlight(spec, { position: b }), prevPosition: a };
    expect(checkImpact(s)).toBe('terrain');
  });

  it('test_gran_paso_sobre_mar_desde_arriba', () => {
    const p = findSea();
    const a = { x: p.x, y: 30, z: p.z };
    const b = { x: p.x, y: -300, z: p.z };
    const s = { ...initialFlight(spec, { position: b }), prevPosition: a };
    expect(checkImpact(s)).toBe('sea');
  });

  it('pasada rapida y baja sobre tierra sin contacto es none', () => {
    const z = 11000, x0 = -712000 + 50000;
    const y = 3000;
    const s = { ...initialFlight(spec, { position: { x: x0 + 300, y, z }, speed: spec.maxSpeedMs }),
      prevPosition: { x: x0, y, z } };
    expect(checkImpact(s)).toBe('none');
  });

  it('rodaje lento y arranque de despegue (velocidad 0) en pista no es impacto', () => {
    const a = (rw.headingDeg * Math.PI) / 180;
    for (const speed of [0, 20, spec.stallSpeedMs * 0.5]) {
      const s: FlightState = {
        ...initialFlight(spec, { speed, heading: a, position: { x: rw.x, y: rwElev, z: rw.z } }),
        gamma: 0,
      };
      expect(checkImpact(s)).toBe('none');
    }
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
