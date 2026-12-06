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

  it('test_endurece_esquema_de_mision', () => {
    const d = loadGameData();
    const bad = (mission: unknown) => expect(() => validateGameData({ ...d, mission })).toThrow(DataError);
    const ph = (i: number, patch: object) => d.mission.phases.map((p, j) => (j === i ? { ...p, ...patch } : p));
    bad({ ...d.mission, phases: ph(0, { timeScale: Infinity }) });
    bad({ ...d.mission, phases: ph(0, { timeScale: NaN }) });
    bad({ ...d.mission, phases: ph(0, { id: 'volando' }) });
    bad({ ...d.mission, phases: ph(1, { id: 'briefing' }) });
    const t = d.mission.target;
    bad({ ...d.mission, target: { ...t, areaRadiusM: 0 } });
    bad({ ...d.mission, target: { ...t, areaRadiusM: -5 } });
    bad({ ...d.mission, target: { ...t, areaRadiusM: t.ingresoRadiusM } });
    bad({ ...d.mission, target: { ...t, ingresoRadiusM: t.egresoRadiusM + 1 } });
    expect(() => validateGameData(d)).not.toThrow();
  });
});

describe('refuel data', () => {
  it('test_refuel_sin_verified_lanza_DataError', () => {
    const data = loadGameData();
    expect(data.refuel.verified).toBe(false);
    const { verified: _v, ...sin } = data.refuel;
    expect(() => validateGameData({ ...data, refuel: sin })).toThrow(DataError);
    expect(() => validateGameData({ ...data, refuel: { ...data.refuel, rangeM: 0 } })).toThrow(DataError);
  });
});

describe('scramble (alistamiento)', () => {
  it('test_scramble_provisional_verified_false', () => {
    const data = loadGameData();
    expect(data.scramble.verified).toBe(false);
    expect(data.scramble.steps.length).toBeGreaterThan(0);
  });
  it('test_rechaza_scramble_sin_verified_sin_pasos_o_duracion_invalida', () => {
    const data = loadGameData();
    const { verified: _v, ...sin } = data.scramble;
    expect(() => validateGameData({ ...data, scramble: sin })).toThrow(DataError);
    expect(() => validateGameData({ ...data, scramble: { ...data.scramble, steps: [] } })).toThrow(DataError);
    for (const d of [0, -1, NaN]) {
      const steps = data.scramble.steps.map((s, i) => (i === 0 ? { ...s, durationS: d } : s));
      expect(() => validateGameData({ ...data, scramble: { ...data.scramble, steps } })).toThrow(DataError);
    }
  });
});
