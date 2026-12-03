import { describe, it, expect } from 'vitest';
import { loadGameData } from '../../src/data/load';
import { DataError, validateGameData } from '../../src/data/schema';

describe('loadGameData', () => {
  it('test_carga_datos_iniciales', () => {
    const data = loadGameData();
    expect(data.aircraft['a4b']).toBeDefined();
    expect(data.aircraft['a4b'].verified).toBe(false);
    expect(data.mission.phases.length).toBe(8);
    expect(Object.keys(data.weapons).length).toBeGreaterThan(0);
    expect(Object.keys(data.defenses).length).toBeGreaterThan(0);
  });

  it('test_rechaza_dato_sin_campo_verified', () => {
    const data = loadGameData();
    const { verified: _v, ...sinVerified } = data.aircraft['a4b'];
    const bad = { ...data, aircraft: { a4b: sinVerified } };
    expect(() => validateGameData(bad)).toThrow(DataError);
  });

  it('test_rechaza_aerodromo_sin_campo_verified', () => {
    const data = loadGameData();
    const { verified: _v, ...sin } = data.airfields['rioGallegos'];
    expect(() => validateGameData({ ...data, airfields: { rioGallegos: sin } })).toThrow(DataError);
    expect(data.airfields['rioGallegos'].verified).toBe(false);
  });
});
