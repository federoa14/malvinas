import { loadGameData } from '../data/load';
import type { AircraftSpec, RefuelSpec } from '../data/schema';
import type { FlightState, Vec3 } from '../sim/flight';
import type { TankerState } from '../sim/world';

const DEFAULTS = loadGameData();

/** Aircraft velocity from speed/heading/gamma. Convention: x east, z south, heading 0 = -z. */
function velocityOf(s: FlightState): Vec3 {
  const h = s.speed * Math.cos(s.gamma);
  return { x: h * Math.sin(s.heading), y: s.speed * Math.sin(s.gamma), z: -h * Math.cos(s.heading) };
}

const dist = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** True when within rangeM and relative speed within maxRelativeSpeedMs. */
export function inContact(s: FlightState, tanker: TankerState, cfg: RefuelSpec): boolean {
  const v = velocityOf(s);
  const rel = Math.hypot(v.x - tanker.velocity.x, v.y - tanker.velocity.y, v.z - tanker.velocity.z);
  return dist(s.position, tanker.position) <= cfg.rangeM && rel <= cfg.maxRelativeSpeedMs;
}

/**
 * Pure refuel step that also returns the updated tanker (its available fuel decreases by what was
 * transferred). dt that is not a positive finite number changes nothing.
 */
export function stepRefuelWithTanker(
  s: FlightState,
  tanker: TankerState,
  dt: number,
  cfg: RefuelSpec = DEFAULTS.refuel,
  capacityKg: number = DEFAULTS.aircraft.a4b.fuelCapacityKg,
): { state: FlightState; tanker: TankerState; connected: boolean } {
  if (!(dt > 0) || !Number.isFinite(dt)) return { state: s, tanker, connected: false };
  if (!inContact(s, tanker, cfg)) return { state: s, tanker, connected: false };
  const room = Math.max(0, capacityKg - s.fuelKg);
  const given = Math.max(0, Math.min(cfg.transferRateKgPerS * dt, room, tanker.fuelAvailableKg));
  return {
    state: { ...s, fuelKg: s.fuelKg + given },
    tanker: { ...tanker, fuelAvailableKg: tanker.fuelAvailableKg - given },
    connected: true,
  };
}

/** Brief contract; data (range, speed limit, rate, capacity) come from the game data by default. */
export function stepRefuel(
  s: FlightState,
  tanker: TankerState,
  dt: number,
  cfg: RefuelSpec = DEFAULTS.refuel,
  capacityKg: number = DEFAULTS.aircraft.a4b.fuelCapacityKg,
): { state: FlightState; connected: boolean } {
  const r = stepRefuelWithTanker(s, tanker, dt, cfg, capacityKg);
  return { state: r.state, connected: r.connected };
}

/** True when fuel reaches thresholdFraction of capacity (for the mission layer's refuelDone). */
export function refuelComplete(s: FlightState, spec: AircraftSpec, thresholdFraction: number): boolean {
  return s.fuelKg >= spec.fuelCapacityKg * thresholdFraction;
}

/** Straight flight at constant velocity. */
export function stepTanker(t: TankerState, dt: number): TankerState {
  if (!(dt > 0) || !Number.isFinite(dt)) return t;
  return {
    ...t,
    position: { x: t.position.x + t.velocity.x * dt, y: t.position.y + t.velocity.y * dt, z: t.position.z + t.velocity.z * dt },
  };
}
