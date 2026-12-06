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

  it('test_rechaza_buque_sin_verified_y_clase_desconocida', () => {
    const data = loadGameData();
    const { verified: _v, ...sin } = data.shipClasses['frigate'];
    expect(() => validateGameData({ ...data, shipClasses: { frigate: sin } })).toThrow(DataError);
    const { verified: _w, ...sinM } = data.missionShips['ship_a'];
    expect(() => validateGameData({ ...data, missionShips: { ship_a: sinM } })).toThrow(DataError);
    const bad = { ...data.missionShips['ship_a'], kind: 'submarine' };
    expect(() => validateGameData({ ...data, missionShips: { ship_a: bad } })).toThrow(DataError);
    expect(data.shipClasses['frigate'].verified).toBe(false);
    expect(Object.keys(data.missionShips).length).toBeGreaterThan(0);
  });

  it('test_rechaza_mision_sin_verified_o_sin_disparadores', () => {
    const data = loadGameData();
    const { verified: _v, ...sin } = data.mission;
    expect(() => validateGameData({ ...data, mission: sin })).toThrow(DataError);
    const { target: _t, ...sinT } = data.mission;
    expect(() => validateGameData({ ...data, mission: sinT })).toThrow(DataError);
    const ph = data.mission.phases.map((p, i) => (i ? p : { ...p, timeScale: 0 }));
    expect(() => validateGameData({ ...data, mission: { ...data.mission, phases: ph } })).toThrow(DataError);
    expect(data.mission.verified).toBe(false);
  });
});
