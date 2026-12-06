import { describe, it, expect } from 'vitest';
import { loadGameData } from '../../src/data/load';
import { initialFlight } from '../../src/sim/flight';
import type { TankerState } from '../../src/sim/world';
import { stepRefuel, stepRefuelWithTanker, refuelComplete, stepTanker } from '../../src/mission/refuel';

const data = loadGameData();
const spec = data.aircraft.a4b;
const R = data.refuel;

const tanker = (over: Partial<TankerState> = {}): TankerState =>
  ({ position: { x: 0, y: 6000, z: 0 }, velocity: { x: 0, y: 0, z: -200 }, fuelAvailableKg: 5000, ...over });
// heading 0 = -z, so speed 200 at heading 0 matches the tanker velocity
const plane = (dx: number, dz: number, fuelKg: number, speed = 200) =>
  ({ ...initialFlight(spec, { position: { x: dx, y: 6000, z: dz }, speed }), fuelKg });

describe('refuel', () => {
  it('test_conecta_dentro_de_rango', () => {
    const r = stepRefuel(plane(0, R.rangeM - 5, 1000), tanker(), 1, R, spec.fuelCapacityKg);
    expect(r.connected).toBe(true);
    expect(r.state.fuelKg).toBeCloseTo(1000 + R.transferRateKgPerS, 6);
  });

  it('test_no_conecta_fuera_de_rango', () => {
    const far = stepRefuel(plane(0, R.rangeM + 5, 1000), tanker(), 1, R, spec.fuelCapacityKg);
    expect(far.connected).toBe(false);
    expect(far.state.fuelKg).toBe(1000);
    const fast = stepRefuel(plane(0, 5, 1000, 200 + R.maxRelativeSpeedMs + 5), tanker(), 1, R, spec.fuelCapacityKg);
    expect(fast.connected).toBe(false);
    expect(fast.state.fuelKg).toBe(1000);
  });

  it('test_combustible_no_supera_el_maximo', () => {
    const r = stepRefuel(plane(0, 5, spec.fuelCapacityKg - 3), tanker(), 10, R, spec.fuelCapacityKg);
    expect(r.state.fuelKg).toBe(spec.fuelCapacityKg);
  });

  it('usa los datos por defecto con la firma del brief', () => {
    const r = stepRefuel(plane(0, 5, 1000), tanker(), 1);
    expect(r.connected).toBe(true);
    expect(r.state.fuelKg).toBeGreaterThan(1000);
  });

  it('descuenta del tanquero y se limita a su combustible', () => {
    const t = tanker({ fuelAvailableKg: 10 });
    const r = stepRefuelWithTanker(plane(0, 5, 1000), t, 5, R, spec.fuelCapacityKg);
    expect(r.state.fuelKg).toBe(1010);
    expect(r.tanker.fuelAvailableKg).toBe(0);
    expect(t.fuelAvailableKg).toBe(10);
  });

  it('dt no positivo o NaN no cambia nada y no muta', () => {
    const s = plane(0, 5, 1000);
    const t = tanker();
    for (const dt of [0, -1, NaN]) {
      const r = stepRefuelWithTanker(s, t, dt, R, spec.fuelCapacityKg);
      expect(r.state.fuelKg).toBe(1000);
      expect(r.tanker.fuelAvailableKg).toBe(5000);
    }
    expect(s.fuelKg).toBe(1000);
  });

  it('refuelComplete según fracción', () => {
    expect(refuelComplete(plane(0, 0, 2300), spec, 0.9)).toBe(true);
    expect(refuelComplete(plane(0, 0, 1000), spec, 0.9)).toBe(false);
  });

  it('stepTanker vuela recto a velocidad constante sin mutar', () => {
    const t = tanker();
    const n = stepTanker(t, 2);
    expect(n.position).toEqual({ x: 0, y: 6000, z: -400 });
    expect(n.velocity).toEqual(t.velocity);
    expect(t.position.z).toBe(0);
    expect(stepTanker(t, NaN).position).toEqual(t.position);
  });
});
