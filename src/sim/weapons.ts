import type { ShipClassSpec, WeaponSpec } from '../data/schema';
import { DataError } from '../data/schema';
import { loadGameData } from '../data/load';
import { heightAt, SEA_LEVEL } from '../world/terrain';
import type { FlightState, Vec3 } from './flight';
import type { Bomb, ShipState } from './world';

const G = 9.80665;
/** Largest integration substep, s (keeps the ballistic integration stable for large dt). */
const MAX_SUBSTEP = 0.05;
/** Sweep resolution along each substep segment, metres. */
const SWEEP_STEP_M = 20;

export type BombSurface = 'terrain' | 'sea';

export interface BombImpact {
  position: Vec3;
  surface: BombSurface;
  /** The bomb at the instant of impact (age/armed up to that moment), to feed resolveImpact. */
  bomb: Bomb;
}

let nextId = 1;
let cachedData: ReturnType<typeof loadGameData> | undefined;
const gameData = () => (cachedData ??= loadGameData());

/**
 * Releases a bomb inheriting the aircraft velocity vector (heading 0 = -z, y up).
 * `id` makes the result fully deterministic; when omitted, a module counter generates `bomb_N`.
 */
export function releaseBomb(s: FlightState, w: WeaponSpec, id?: string): Bomb {
  const c = Math.cos(s.gamma);
  return {
    id: id ?? `bomb_${nextId++}`,
    weaponId: w.id,
    position: { ...s.position },
    velocity: { x: s.speed * Math.sin(s.heading) * c, y: s.speed * Math.sin(s.gamma), z: -s.speed * Math.cos(s.heading) * c },
    armed: false,
    age: 0,
  };
}

function armingTime(b: Bomb): number {
  const w = gameData().weapons[b.weaponId];
  if (!w) throw new DataError(`arma desconocida '${b.weaponId}'`);
  return w.armingTimeS;
}

/** One exact ballistic substep (gravity only); pure. */
function substep(b: Bomb, h: number, arming: number, age: number): Bomb {
  const v = b.velocity;
  return {
    ...b,
    position: {
      x: b.position.x + v.x * h,
      y: b.position.y + v.y * h - 0.5 * G * h * h,
      z: b.position.z + v.z * h,
    },
    velocity: { x: v.x, y: v.y - G * h, z: v.z },
    age,
    armed: b.armed || age >= arming,
  };
}

/** Ballistic step without ground checks; a non-positive or NaN dt returns the bomb unchanged. */
export function stepBomb(b: Bomb, dt: number): Bomb {
  if (!(dt > 0) || !Number.isFinite(dt)) return b;
  const arming = armingTime(b);
  const n = Math.ceil(dt / MAX_SUBSTEP);
  const h = dt / n;
  let cur = b;
  for (let i = 0; i < n; i++) {
    // Age from the original value (not by accumulating h) so a step of exactly armingTimeS arms exactly.
    const age = i === n - 1 ? b.age + dt : b.age + h * (i + 1);
    cur = substep(cur, h, arming, age);
  }
  return cur;
}

/** Surface hit within the segment a -> b, as the fraction t in (0, 1], or null. */
function sweepSegment(a: Vec3, b: Vec3): { t: number; surface: BombSurface } | null {
  const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  const n = Math.max(1, Math.ceil(len / SWEEP_STEP_M));
  let prevT = 0;
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
    const y = a.y + (b.y - a.y) * t;
    const h = heightAt(x, z);
    if (y <= h) {
      // Refine inside the sample interval by bisection.
      let lo = prevT, hi = t;
      for (let k = 0; k < 20; k++) {
        const m = (lo + hi) / 2;
        const mx = a.x + (b.x - a.x) * m, mz = a.z + (b.z - a.z) * m;
        if (a.y + (b.y - a.y) * m <= heightAt(mx, mz)) hi = m; else lo = m;
      }
      const ix = a.x + (b.x - a.x) * hi, iz = a.z + (b.z - a.z) * hi;
      return { t: hi, surface: heightAt(ix, iz) <= SEA_LEVEL ? 'sea' : 'terrain' };
    }
    prevT = t;
  }
  return null;
}

/**
 * Steps the bomb sweeping every substep segment against the terrain/sea, so large dt cannot tunnel.
 * On impact, `bomb` is the bomb at the surface (partial age) and `impact` is set.
 */
export function stepBombWithTerrain(b: Bomb, dt: number): { bomb: Bomb; impact: BombImpact | null } {
  if (!(dt > 0) || !Number.isFinite(dt)) return { bomb: b, impact: null };
  const arming = armingTime(b);
  const n = Math.ceil(dt / MAX_SUBSTEP);
  const h = dt / n;
  let cur = b;
  for (let i = 0; i < n; i++) {
    if (cur.position.y <= heightAt(cur.position.x, cur.position.z)) {
      // Already at or below the surface when the step starts.
      const surface: BombSurface = heightAt(cur.position.x, cur.position.z) <= SEA_LEVEL ? 'sea' : 'terrain';
      return { bomb: cur, impact: { position: { ...cur.position }, surface, bomb: cur } };
    }
    const age = i === n - 1 ? b.age + dt : b.age + h * (i + 1);
    const next = substep(cur, h, arming, age);
    const hit = sweepSegment(cur.position, next.position);
    if (hit) {
      const hh = h * hit.t;
      const at = substep(cur, hh, arming, cur.age + hh);
      const impactBomb: Bomb = { ...at, velocity: { ...at.velocity } };
      return { bomb: impactBomb, impact: { position: { ...impactBomb.position }, surface: hit.surface, bomb: impactBomb } };
    }
    cur = next;
  }
  return { bomb: cur, impact: null };
}

/** Impact of the bomb during the next dt seconds, or null if it stays in the air. */
export function bombImpactPoint(b: Bomb, dt: number): BombImpact | null {
  return stepBombWithTerrain(b, dt).impact;
}

/**
 * Fuze rule: the bomb detonates only if it armed (age >= armingTimeS, taken from WeaponSpec data,
 * placeholder values, verified:false). Impact before arming is a dud ('falla').
 * It never throws: a bomb that has not hit anything is simply reported as not armed/armed per its age,
 * and an unknown weapon id counts as a dud.
 */
export function resolveImpact(b: Bomb): 'detona' | 'falla' {
  const spec = gameData().weapons[b.weaponId];
  const armed = b.armed || (spec !== undefined && b.age >= spec.armingTimeS);
  return armed ? 'detona' : 'falla';
}

/**
 * Ship hit test for a SEA impact: the impact must fall inside the ship's footprint (class length x beam,
 * oriented along its velocity; a stationary ship has no heading, so its axis is assumed along z) widened by hitRadiusM. Returns the closest ship or null.
 */
export function findShipHit(
  impact: Pick<BombImpact, 'position' | 'surface'>,
  ships: ShipState[],
  hitRadiusM: number,
  classes: Record<string, ShipClassSpec> = gameData().shipClasses,
): ShipState | null {
  if (impact.surface !== 'sea') return null;
  let best: ShipState | null = null;
  let bestD = Infinity;
  for (const s of ships) {
    const cls = classes[s.kind];
    if (!cls) continue;
    const sp = Math.hypot(s.velocity.x, s.velocity.z);
    const ax = sp > 1e-6 ? s.velocity.x / sp : 0;
    const az = sp > 1e-6 ? s.velocity.z / sp : 1;
    const dx = impact.position.x - s.position.x, dz = impact.position.z - s.position.z;
    const along = dx * ax + dz * az;
    const across = -dx * az + dz * ax;
    if (Math.abs(along) <= cls.lengthM / 2 + hitRadiusM && Math.abs(across) <= cls.beamM / 2 + hitRadiusM) {
      const d = Math.hypot(dx, dz);
      if (d < bestD) { bestD = d; best = s; }
    }
  }
  return best;
}

/**
 * Where a bomb released NOW (same ballistics as a real release, no wind) would hit: the impact, its time of
 * fall and whether the fuze would have armed. Null if nothing is hit within horizonS. Used for the aiming aid.
 */
export function predictImpact(
  s: FlightState,
  w: WeaponSpec,
  horizonS = 90,
): (BombImpact & { timeS: number; armed: boolean }) | null {
  let b = releaseBomb(s, w, 'predict');
  const dt = 0.1;
  for (let t = 0; t < horizonS; t += dt) {
    const r = stepBombWithTerrain(b, dt);
    if (r.impact) {
      return { ...r.impact, timeS: t + (r.impact.bomb.age - b.age), armed: resolveImpact(r.impact.bomb) === 'detona' };
    }
    b = r.bomb;
  }
  return null;
}
