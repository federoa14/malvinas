import type { AircraftSpec } from '../data/schema';

export interface Vec3 { x: number; y: number; z: number }

/** Point-mass flight state. y is up; heading 0 points to -z, increasing toward +x. */
export interface FlightState {
  position: Vec3;
  /** Position before the last stepFlight call; lets collision sweep the travelled segment. */
  prevPosition?: Vec3;
  speed: number;     // true airspeed, m/s
  heading: number;   // rad
  gamma: number;     // flight path angle, rad (+ climbing)
  roll: number;      // bank angle, rad
  fuelKg: number;
  engineOn: boolean;
  thrustN: number;
  loadFactor: number;
  stalled: boolean;
}

export interface Controls { pitch: number; roll: number; yaw: number; throttle: number }

const G = 9.80665;
const ROLL_RATE = 3;   // rad/s at full roll input
const YAW_RATE = 0.15; // rad/s at full yaw input (heading trim)
const MAX_SUBSTEP = 0.05;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function initialFlight(
  spec: AircraftSpec,
  opts: { speed?: number; altitude?: number; heading?: number; fuelKg?: number; position?: Vec3 } = {},
): FlightState {
  const fuelKg = clamp(opts.fuelKg ?? spec.fuelCapacityKg, 0, spec.fuelCapacityKg);
  return {
    position: opts.position ?? { x: 0, y: opts.altitude ?? 1000, z: 0 },
    speed: opts.speed ?? spec.stallSpeedMs * 2,
    heading: opts.heading ?? 0,
    gamma: 0,
    roll: 0,
    fuelKg,
    engineOn: fuelKg > 0,
    thrustN: 0,
    loadFactor: 1,
    stalled: false,
  };
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

function step(s: FlightState, c: Controls, spec: AircraftSpec, dt: number): FlightState {
  const throttle = clamp(c.throttle, 0, 1);
  const fuelKg = Math.max(0, s.fuelKg - (s.engineOn ? spec.fuelBurnKgPerS * throttle * dt : 0));
  const engineOn = fuelKg > 0;
  const thrustN = engineOn ? spec.thrustN * throttle : 0;
  const mass = spec.emptyMassKg + fuelKg;

  // Drag calibrated so full thrust balances drag at maxSpeedMs in level flight.
  const dragN = (spec.thrustN / (spec.maxSpeedMs * spec.maxSpeedMs)) * s.speed * s.speed;

  // Lift capacity (in g) scales with v^2; equals 1 g at stall speed.
  const nAvail = Math.min(spec.maxLoadFactor, (s.speed / spec.stallSpeedMs) ** 2);
  const stalled = s.speed < spec.stallSpeedMs;
  const nCmd = 1 + clamp(c.pitch, -1, 1) * (spec.maxLoadFactor - 1);
  const n = clamp(Math.min(nCmd, nAvail), -spec.maxLoadFactor / 3, spec.maxLoadFactor);

  const roll = clamp(s.roll + clamp(c.roll, -1, 1) * ROLL_RATE * dt, -Math.PI, Math.PI);
  const v = Math.max(s.speed, 1);
  const cosG = Math.cos(s.gamma);
  const gammaDot = (G * (n * Math.cos(roll) - cosG)) / v;
  const headingDot = (G * n * Math.sin(roll)) / (v * Math.max(cosG, 0.1)) + clamp(c.yaw, -1, 1) * YAW_RATE;

  const speedDot = (thrustN - dragN) / mass - G * Math.sin(s.gamma);
  const speed = clamp(s.speed + speedDot * dt, 0, spec.maxSpeedMs);
  const gamma = clamp(s.gamma + gammaDot * dt, -Math.PI / 2, Math.PI / 2);
  const heading = wrap(s.heading + headingDot * dt);

  const cg = Math.cos(gamma);
  return {
    position: {
      x: s.position.x + speed * cg * Math.sin(heading) * dt,
      y: s.position.y + speed * Math.sin(gamma) * dt,
      z: s.position.z - speed * cg * Math.cos(heading) * dt,
    },
    speed, heading, gamma, roll, fuelKg, engineOn, thrustN, loadFactor: n, stalled,
  };
}

export function stepFlight(s: FlightState, c: Controls, spec: AircraftSpec, dt: number): FlightState {
  if (!(dt > 0) || !Number.isFinite(dt)) return s;
  const parts = Math.max(1, Math.ceil(dt / MAX_SUBSTEP));
  let out = s;
  for (let i = 0; i < parts; i++) out = step(out, c, spec, dt / parts);
  return { ...out, prevPosition: s.position };
}
