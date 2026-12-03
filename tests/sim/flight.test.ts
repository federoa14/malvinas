import { describe, it, expect } from 'vitest';
import { stepFlight, initialFlight, type Controls, type FlightState } from '../../src/sim/flight';
import { loadGameData } from '../../src/data/load';

const spec = loadGameData().aircraft.a4b;
const G = 9.80665;
const none: Controls = { pitch: 0, roll: 0, yaw: 0, throttle: 0 };

function run(s: FlightState, c: Controls, secs: number, dt = 0.05): FlightState {
  for (let t = 0; t < secs; t += dt) s = stepFlight(s, c, spec, dt);
  return s;
}

describe('stepFlight', () => {
  it('test_velocidad_maxima_respetada', () => {
    const s = run(initialFlight(spec, { speed: 200, altitude: 3000 }), { ...none, throttle: 1 }, 120);
    expect(s.speed).toBeLessThanOrEqual(spec.maxSpeedMs + 1e-6);
    expect(s.speed).toBeGreaterThan(spec.maxSpeedMs * 0.9);
  });

  it('test_perdida_por_baja_velocidad', () => {
    const s0 = initialFlight(spec, { speed: spec.stallSpeedMs * 0.8, altitude: 3000 });
    const s = run(s0, { ...none, throttle: 0 }, 3);
    expect(s.stalled).toBe(true);
    expect(s.gamma).toBeLessThan(s0.gamma);
    expect(s.position.y).toBeLessThan(s0.position.y);
  });

  it('test_combustible_cero_apaga_motor_y_planea', () => {
    let s = initialFlight(spec, { speed: 200, altitude: 3000, fuelKg: 0.5 });
    s = run(s, { ...none, throttle: 1 }, 5);
    expect(s.fuelKg).toBe(0);
    expect(s.engineOn).toBe(false);
    const y0 = s.position.y;
    s = run(s, { ...none, pitch: -0.1, throttle: 1 }, 5);
    expect(s.fuelKg).toBe(0);
    expect(s.position.y).toBeLessThan(y0);
    expect(s.speed).toBeGreaterThan(0);
    expect(s.thrustN).toBe(0);
  });

  it('test_giro_limitado_por_factor_de_carga', () => {
    const s0 = { ...initialFlight(spec, { speed: 250, altitude: 3000 }), roll: Math.PI / 2 };
    const dt = 0.05;
    const s = stepFlight(s0, { ...none, pitch: 1, throttle: 1 }, spec, dt);
    let dh = s.heading - s0.heading;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    const maxRate = (G * spec.maxLoadFactor) / s0.speed;
    expect(Math.abs(dh) / dt).toBeLessThanOrEqual(maxRate + 1e-6);
    expect(s.loadFactor).toBeLessThanOrEqual(spec.maxLoadFactor + 1e-6);
    expect(Math.abs(dh)).toBeGreaterThan(0);
  });
});
