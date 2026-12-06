import { loadGameData } from '../data/load';
import type { DefenseSpec } from '../data/schema';
import type { FlightState, Vec3 } from './flight';
import type { DefenseState, Hit } from './world';

/**
 * Enemy defenses. ALL numbers (range, cadence, probability, damage) come from data/defenses.json and are
 * PROVISIONAL placeholders (verified:false): they do not claim real weapon performance.
 *
 * Simplifications:
 * - Hit model: one Bernoulli draw per shot with p = base * rangeFactor * kindFactor (see hitProbability).
 * - Fighter (Sea Harrier patrol) is a defense-like entity that flies straight toward the player (3D) at
 *   pursuitSpeedMs without turn limits, and shoots with the same range/cooldown/probability rules.
 */

/** Default seed used when stepDefenses is called without an rng state (documented, fixed). */
export const DEFAULT_SEED = 0x4d414c56;

export interface Rng { next(): number; state(): number }

/** mulberry32 PRNG. The 32-bit state is carried explicitly so replays are deterministic. */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return {
    next() {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    state: () => a,
  };
}

export interface StepOptions {
  /** PRNG state returned by the previous call (default DEFAULT_SEED). */
  rngState?: number;
  /** Defense specs; defaults to the bundled data. */
  specs?: Record<string, DefenseSpec>;
  /** Simulation time stamped onto hits (default 0). */
  time?: number;
}

export interface StepResult { defenses: DefenseState[]; hits: Hit[]; rngState: number }

let defaultSpecs: Record<string, DefenseSpec> | null = null;
const bundledSpecs = () => (defaultSpecs ??= loadGameData().defenses);

const dist3 = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/**
 * Per-shot hit probability in [0,1], 0 outside range or above the ceiling.
 * p = hitProbability * (1 - distance/range); aaGun additionally scales by (1 - altitude/maxAltitudeM)
 * (effective low); missiles (shipSam/landSam/manpads) divide by (1 + speed/speedRefMs) when speedRefMs > 0.
 */
export function hitProbability(spec: DefenseSpec, distanceM: number, player: FlightState): number {
  if (distanceM > spec.rangeM || player.position.y > spec.maxAltitudeM) return 0;
  let p = spec.hitProbability * (1 - distanceM / spec.rangeM);
  if (spec.kind === 'aaGun') p *= Math.max(0, 1 - Math.max(0, player.position.y) / spec.maxAltitudeM);
  if (spec.speedRefMs > 0 && (spec.kind === 'shipSam' || spec.kind === 'landSam' || spec.kind === 'manpads')) {
    p /= 1 + player.speed / spec.speedRefMs;
  }
  return Math.min(1, Math.max(0, p));
}

/** Pure step: does not mutate inputs. Invalid dt (<= 0 or NaN) returns the input unchanged without hits. */
export function stepDefenses(
  d: DefenseState[],
  player: FlightState,
  dt: number,
  opts: StepOptions = {},
): StepResult {
  const rngState = opts.rngState ?? DEFAULT_SEED;
  if (!(dt > 0)) return { defenses: d, hits: [], rngState };
  const specs = opts.specs ?? bundledSpecs();
  const rng = mulberry32(rngState);
  const hits: Hit[] = [];
  const defenses = d.map(s => {
    const spec = specs[s.defenseId];
    if (!spec || s.hp <= 0) return s;
    let position = s.position;
    if (spec.kind === 'fighter' && spec.pursuitSpeedMs > 0) {
      const dd = dist3(position, player.position);
      if (dd > 1e-6) {
        const k = Math.min(spec.pursuitSpeedMs * dt, dd) / dd;
        position = {
          x: position.x + (player.position.x - position.x) * k,
          y: position.y + (player.position.y - position.y) * k,
          z: position.z + (player.position.z - position.z) * k,
        };
      }
    }
    let cooldownS = Math.max(0, s.cooldownS - dt);
    const distance = dist3(position, player.position);
    if (cooldownS <= 0 && distance <= spec.rangeM && player.position.y <= spec.maxAltitudeM) {
      cooldownS = spec.cooldownS;
      if (rng.next() < hitProbability(spec, distance, player)) {
        hits.push({ targetId: 'player', position: { ...player.position }, damage: spec.damage, time: opts.time ?? 0 });
      }
    }
    return { ...s, position, cooldownS };
  });
  return { defenses, hits, rngState: rng.state() };
}

/**
 * Pure helper for the attack phase: each live defense within blastRadiusM (3D) of the impact loses `damage` hp
 * (default 1, abstract scale; hp floors at 0).
 */
export function applyBombDamage(
  defenses: DefenseState[],
  impact: Vec3,
  blastRadiusM: number,
  damage = 1,
): DefenseState[] {
  return defenses.map(s =>
    s.hp > 0 && dist3(s.position, impact) <= blastRadiusM ? { ...s, hp: Math.max(0, s.hp - damage) } : s);
}
