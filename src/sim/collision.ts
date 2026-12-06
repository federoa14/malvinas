import type { AircraftSpec } from '../data/schema';
import { loadGameData } from '../data/load';
import { heightAt, onRunway, SEA_LEVEL } from '../world/terrain';
import type { FlightState, Vec3 } from './flight';

export type Impact = 'none' | 'terrain' | 'sea';

/** Sweep resolution along the travelled segment, metres. */
const SWEEP_STEP_M = 20;
const MAX_SAMPLES = 4000;

let cachedSpec: AircraftSpec | undefined;
/** Default spec, parsed once (loadGameData validates on every call). */
const defaultSpec = (): AircraftSpec => (cachedSpec ??= loadGameData().aircraft.a4b);

/**
 * Gentle contact on the runway: not a crash. There is no lower speed bound, so
 * takeoff starts, taxi and rollout (below stall speed) are fine; only an excessive
 * sink rate or touchdown speed counts as a crash.
 */
function softTouchdown(s: FlightState, spec: AircraftSpec): boolean {
  const sink = -s.speed * Math.sin(s.gamma);
  return sink <= spec.maxLandingSinkMs && s.speed <= spec.maxLandingSpeedMs;
}

/**
 * Checks whether the aircraft hit the surface during its last step, sweeping the
 * segment prevPosition -> position so large time steps cannot tunnel through.
 */
export function checkImpact(s: FlightState, spec: AircraftSpec = defaultSpec()): Impact {
  const a: Vec3 = s.prevPosition ?? s.position;
  const b = s.position;
  const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  const n = Math.min(MAX_SAMPLES, Math.max(1, Math.ceil(len / SWEEP_STEP_M)));
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    const z = a.z + (b.z - a.z) * t;
    const h = heightAt(x, z);
    if (y > h) continue;
    if (h <= SEA_LEVEL) return 'sea';
    if (onRunway(x, z) && softTouchdown(s, spec)) return 'none';
    return 'terrain';
  }
  return 'none';
}
