import { describe, it, expect } from 'vitest';
import {
  SEA_LEVEL,
  heightAt,
  isSea,
  onRunway,
  RIO_GALLEGOS_RUNWAY,
} from '../../src/world/terrain';

describe('terrain', () => {
  it('test_mar_tiene_altura_cero', () => {
    // Open South Atlantic far to the east, and the middle of the strait.
    expect(heightAt(300_000, 0)).toBe(SEA_LEVEL);
    expect(heightAt(-8_000, 0)).toBe(SEA_LEVEL);
    expect(isSea(300_000, 0)).toBe(true);
    expect(isSea(-8_000, 0)).toBe(true);
  });

  it('test_isla_tiene_altura_positiva_en_zona_conocida', () => {
    // Approximate interior of East Falkland east of San Carlos Water.
    expect(heightAt(15_000, 0)).toBeGreaterThan(0);
    expect(isSea(15_000, 0)).toBe(false);
  });

  it('test_determinista', () => {
    // Pinned value: guards against change across processes/runs.
    expect(heightAt(15_000, 3_000)).toBeCloseTo(216.6888739766525, 6);
  });

  it('test_pista_plana_y_sobre_el_mar', () => {
    const r = RIO_GALLEGOS_RUNWAY;
    expect(onRunway(r.x, r.z)).toBe(true);
    expect(onRunway(r.x + 50_000, r.z)).toBe(false);
    // Just outside the runway width (perpendicular to heading).
    const ah = (r.headingDeg * Math.PI) / 180;
    const off = r.widthM / 2 + 5;
    expect(onRunway(r.x + Math.cos(ah) * off, r.z + Math.sin(ah) * off)).toBe(false);
    expect(onRunway(r.x - Math.cos(ah) * off, r.z - Math.sin(ah) * off)).toBe(false);
    const h0 = heightAt(r.x, r.z);
    expect(h0).toBeGreaterThan(0);
    const a = (r.headingDeg * Math.PI) / 180;
    for (const t of [-0.4, -0.2, 0.2, 0.4]) {
      const x = r.x + Math.sin(a) * r.lengthM * t;
      const z = r.z - Math.cos(a) * r.lengthM * t;
      expect(onRunway(x, z)).toBe(true);
      expect(heightAt(x, z)).toBe(h0);
      expect(isSea(x, z)).toBe(false);
    }
  });
});
