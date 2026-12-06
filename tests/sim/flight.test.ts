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
    // pitch=0 is a trimmed hold: the sink must come from losing speed, not from stick input.
    const y0 = s.position.y;
    const v0 = s.speed;
    const s1 = run(s, { ...none, throttle: 1 }, 5);
    expect(s1.thrustN).toBe(0);
    expect(s1.fuelKg).toBe(0);
    expect(s1.speed).toBeLessThan(v0 - 5); // drag bleeds speed with no thrust
    const end = run(s, { ...none, throttle: 1 }, 200);
    expect(end.fuelKg).toBe(0);
    expect(end.gamma).toBeLessThan(0); // speed bled to ~stall, so lift can no longer hold level
    expect(end.position.y).toBeLessThan(y0 - 100);
  });

  it('test_giro_limitado_por_factor_de_carga', () => {
    // At 100 m/s lift capacity (~2.4 g) binds well below maxLoadFactor.
    const speed = 100;
    const nAvail = (speed / spec.stallSpeedMs) ** 2;
    expect(nAvail).toBeLessThan(spec.maxLoadFactor);
    const s0 = { ...initialFlight(spec, { speed, altitude: 3000 }), roll: Math.PI / 2 };
    const dt = 0.05;
    const s = stepFlight(s0, { ...none, pitch: 1, throttle: 1 }, spec, dt);
    let dh = s.heading - s0.heading;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    expect(Math.abs(dh) / dt).toBeLessThanOrEqual((G * nAvail) / speed + 1e-6);
    expect(s.loadFactor).toBeLessThanOrEqual(nAvail + 1e-6);
    expect(Math.abs(dh)).toBeGreaterThan(0);
  });
});
