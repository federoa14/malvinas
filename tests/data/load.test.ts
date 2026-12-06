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

  describe('scenario (valores de juego provisionales)', () => {
    const d = loadGameData();
    const bad = (scenario: unknown) => expect(() => validateGameData({ ...d, scenario })).toThrow(DataError);
    const sc = d.scenario;

    it('esta marcado verified:false y carga', () => {
      expect(sc.verified).toBe(false);
      expect(sc.ships.length).toBeGreaterThan(0);
    });
    it('rechaza escenario sin verified, sin gameplay o con fracciones fuera de rango', () => {
      const { verified: _v, ...sin } = sc;
      void _v;
      bad(sin);
      bad({ ...sc, gameplay: undefined });
      bad({ ...sc, gameplay: { ...sc.gameplay, startFuelFraction: 1.5 } });
      bad({ ...sc, gameplay: { ...sc.gameplay, refuelDoneFraction: 0 } });
      bad({ ...sc, gameplay: { ...sc.gameplay, shipHp: 0 } });
      bad({ ...sc, gameplay: { ...sc.gameplay, bombShipDamage: -1 } });
      bad({ ...sc, gameplay: { ...sc.gameplay, groundBrakeMs2: 'x' } });
      bad({ ...sc, tanker: { aheadM: -5 } });
    });
    it('rechaza buques desconocidos, duplicados o sin posicion', () => {
      bad({ ...sc, ships: [] });
      bad({ ...sc, ships: [{ id: 'nope', x: 0, z: 0, vx: 0, vz: 0 }] });
      bad({ ...sc, ships: [sc.ships[0], sc.ships[0]] });
      bad({ ...sc, ships: [{ ...sc.ships[0], x: undefined }] });
    });
    it('rechaza defensas con tipo desconocido, id duplicado, hp <= 0 o montaje sobre buque inexistente', () => {
      const dd = sc.defenses[0];
      bad({ ...sc, defenses: [{ ...dd, defenseId: 'nope' }] });
      bad({ ...sc, defenses: [dd, dd] });
      bad({ ...sc, defenses: [{ ...dd, hp: 0 }] });
      bad({ ...sc, defenses: [{ ...dd, mount: { shipId: 'nope', dx: 0, dy: 0, dz: 0 } }] });
      bad({ ...sc, defenses: [{ ...dd, mount: { shipId: sc.ships[0].id, dx: 0 } }] });
    });
  });

  it('mission.slowdownRadiusM es obligatorio y positivo', () => {
    const d = loadGameData();
    const { slowdownRadiusM: _s, ...sin } = d.mission;
    void _s;
    expect(() => validateGameData({ ...d, mission: sin })).toThrow(DataError);
    expect(() => validateGameData({ ...d, mission: { ...d.mission, slowdownRadiusM: 0 } })).toThrow(DataError);
  });

  it('exige aircraft.a4b, weapons.bomb_mk82 y airfields.rioGallegos (el codigo los usa por id)', () => {
    const d = loadGameData();
    const without = <K extends 'aircraft' | 'weapons' | 'airfields'>(k: K, id: string) => {
      const { [id]: _x, ...rest } = d[k] as Record<string, unknown>;
      void _x;
      return { ...d, [k]: rest };
    };
    expect(() => validateGameData(without('aircraft', 'a4b'))).toThrow(DataError);
    expect(() => validateGameData(without('weapons', 'bomb_mk82'))).toThrow(DataError);
    expect(() => validateGameData(without('airfields', 'rioGallegos'))).toThrow(DataError);
    expect(() => validateGameData(without('aircraft', 'a4b'))).toThrow(/a4b/);
  });

  it('scenario.gameplay.bombLoad: entero > 0', () => {
    const d = loadGameData();
    const bad = (bombLoad: unknown) =>
      expect(() => validateGameData({ ...d, scenario: { ...d.scenario, gameplay: { ...d.scenario.gameplay, bombLoad } } })).toThrow(DataError);
    expect(d.scenario.gameplay.bombLoad).toBeGreaterThan(0);
    bad(0); bad(-1); bad(2.5); bad('4'); bad(undefined);
  });

  it('refuel.precisionRadiusM es obligatorio y > 0', () => {
    const d = loadGameData();
    expect(d.refuel.precisionRadiusM).toBeGreaterThan(0);
    const { precisionRadiusM: _p, ...sin } = d.refuel;
    void _p;
    expect(() => validateGameData({ ...d, refuel: sin })).toThrow(DataError);
    expect(() => validateGameData({ ...d, refuel: { ...d.refuel, precisionRadiusM: 0 } })).toThrow(DataError);
  });

  it('incluye el Sea Dart como defensa naval provisional, montado en un buque del escenario', () => {
    const d = loadGameData();
    expect(d.defenses.sea_dart.kind).toBe('shipSam');
    expect(d.defenses.sea_dart.verified).toBe(false);
    expect(d.scenario.defenses.some(x => x.defenseId === 'sea_dart' && x.mount?.shipId === 'ship_b')).toBe(true);
  });

  it('mission.takeoff.rotateSpeedMs y scenario.gameplay.shipMarkerRangeM: obligatorios y > 0', () => {
    const d = loadGameData();
    expect(d.mission.takeoff.rotateSpeedMs).toBeGreaterThan(d.aircraft.a4b.stallSpeedMs);
    for (const v of [undefined, 0, -3]) {
      expect(() => validateGameData({ ...d, mission: { ...d.mission, takeoff: { ...d.mission.takeoff, rotateSpeedMs: v } } })).toThrow(DataError);
      expect(() => validateGameData({ ...d, scenario: { ...d.scenario, gameplay: { ...d.scenario.gameplay, shipMarkerRangeM: v } } })).toThrow(DataError);
    }
  });
});
