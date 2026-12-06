import type { MissionSpec } from '../data/schema';
import { checkImpact } from '../sim/collision';
import type { WorldState } from '../sim/world';
import { loadGameData } from '../data/load';
import { heightAt, onRunway, RIO_GALLEGOS_RUNWAY } from '../world/terrain';

let precisionRadius: number | undefined;
/** Tanker precision radius from the bundled game data (refuel.json), parsed once. */
const refuelPrecisionRadiusM = (): number => (precisionRadius ??= loadGameData().refuel.precisionRadiusM);

export type Phase =
  | 'briefing' | 'alistamiento' | 'despegue' | 'reabastecimiento'
  | 'ingreso' | 'ataque' | 'egreso' | 'aterrizaje' | 'fin';
export type Outcome = 'exito' | 'fracaso' | 'derribado';

/** Hit.targetId that denotes damage to the player's aircraft. */
export const PLAYER_ID = 'player';

export interface MissionState {
  spec: MissionSpec;
  phase: Phase;
  /** Set externally by the briefing UI. */
  briefingDone: boolean;
  /** Set externally by the scramble/alistamiento module. */
  scrambleDone: boolean;
  /** Set externally when the tanker hookup is complete. */
  refuelDone: boolean;
  /** True once the takeoff phase has been completed. */
  airborne: boolean;
  /** Ids of bombs already seen (each one is classified once, at release). */
  seenBombIds: string[];
  /** Bombs released inside the target area. */
  bombsInTarget: number;
  /** Player damage accumulated over all frames (world.hits are per-frame). */
  damage: number;
  /** Time multiplier for the game loop (from per-phase data; 1 near threats). */
  timeScale: number;
  result: Outcome | null;
}

export function newMission(spec: MissionSpec): MissionState {
  return {
    spec, phase: 'briefing', briefingDone: false, scrambleDone: false, refuelDone: false,
    airborne: false, seenBombIds: [], bombsInTarget: 0, damage: 0, timeScale: phaseScale(spec, 'briefing'),
    result: null,
  };
}

export const outcome = (m: MissionState): Outcome | null => m.result;

function phaseScale(spec: MissionSpec, p: Phase): number {
  return spec.phases.find(x => x.id === p)?.timeScale ?? 1;
}

function finish(m: MissionState, result: Outcome): MissionState {
  return { ...m, phase: 'fin', result, timeScale: 1 };
}

/**
 * Phase change plus the time scale for the next steps. The data scale (>1) only applies away from threats:
 * never within threatRadiusM of a live defense; in 'egreso' only beyond the egreso radius from the target;
 * in 'aterrizaje' only beyond the egreso radius from the target AND farther than slowdownRadiusM from the
 * Rio Gallegos runway (so the final approach and the target area run at 1x). In 'reabastecimiento' it is 1x within
 * refuel.precisionRadiusM (3D) of the tanker and within slowdownRadiusM of the runway (climb-out).
 */
function withPhase(m: MissionState, w: WorldState, phase: Phase): MissionState {
  const { x, z } = w.flight.position;
  const threat = w.defenses.some(d =>
    d.hp > 0 && Math.hypot(d.position.x - x, d.position.z - z) <= m.spec.threatRadiusM);
  let scale = phaseScale(m.spec, phase);
  if (scale > 1) {
    const nearRunwayAscent = Math.hypot(x - RIO_GALLEGOS_RUNWAY.x, z - RIO_GALLEGOS_RUNWAY.z) <= m.spec.slowdownRadiusM;
    const tk = w.tanker;
    const nearTanker = !!tk && Math.hypot(x - tk.position.x, w.flight.position.y - tk.position.y, z - tk.position.z)
      <= refuelPrecisionRadiusM();
    if (phase === 'reabastecimiento' && (nearRunwayAscent || nearTanker)) scale = 1;
    const T = m.spec.target;
    const nearTarget = Math.hypot(x - T.x, z - T.z) <= T.egresoRadiusM;
    const nearRunway = Math.hypot(x - RIO_GALLEGOS_RUNWAY.x, z - RIO_GALLEGOS_RUNWAY.z) <= m.spec.slowdownRadiusM;
    if (threat) scale = 1;
    else if (phase === 'egreso' && nearTarget) scale = 1;
    else if (phase === 'aterrizaje' && (nearTarget || nearRunway)) scale = 1;
  }
  return { ...m, phase, timeScale: scale };
}

/** On the runway, slow and on the ground: a safe landing (or rollout). */
function landed(m: MissionState, w: WorldState): boolean {
  return onRunwayGround(m, w) && w.flight.speed <= m.spec.landing.maxSpeedMs
    && checkImpact(w.flight) === 'none';
}

/** Over the runway footprint and within the landing AGL limit (speed unconstrained). */
function onRunwayGround(m: MissionState, w: WorldState): boolean {
  const p = w.flight.position;
  return onRunway(p.x, p.z) && p.y - heightAt(p.x, p.z) <= m.spec.landing.maxAglM;
}

export function advance(m: MissionState, w: WorldState): MissionState {
  if (m.phase === 'fin') return m;
  const spec = m.spec;
  const { x, z } = w.flight.position;
  const T = spec.target;
  const dTarget = Math.hypot(x - T.x, z - T.z);

  // Bookkeeping: classify new bombs once, by where they were released.
  const seen = new Set(m.seenBombIds);
  let bombs = m.bombsInTarget;
  for (const b of w.bombs) {
    if (seen.has(b.id)) continue;
    seen.add(b.id);
    if (Math.hypot(b.position.x - T.x, b.position.z - T.z) <= T.areaRadiusM) bombs++;
  }
  m = { ...m, seenBombIds: [...seen], bombsInTarget: bombs };

  if (m.phase === 'briefing') return withPhase(m, w, m.briefingDone ? 'alistamiento' : m.phase);
  if (m.phase === 'alistamiento') return withPhase(m, w, m.scrambleDone ? 'despegue' : m.phase);

  // Flight phases: fatal conditions first.
  const frameDamage = (w.hits ?? []).filter(h => h.targetId === PLAYER_ID).reduce((s, h) => s + h.damage, 0);
  m = { ...m, damage: m.damage + frameDamage };
  if (checkImpact(w.flight) !== 'none' || m.damage >= spec.lethalDamage) return finish(m, 'derribado');
  const safe = landed(m, w);
  // No instant flame-out rule: without fuel the aircraft glides and the impact/landing rules decide.
  if (m.airborne && safe && m.phase !== 'aterrizaje') {
    // back on the ground before the landing phase: mission abandoned
    return finish(m, m.bombsInTarget > 0 ? 'exito' : 'fracaso');
  }
  // A stopped, fuel-less aircraft on the runway cannot hang the game (a completed landing, handled below, wins).
  if (w.flight.fuelKg <= 0 && w.flight.speed < 1 && onRunwayGround(m, w) && !(m.airborne && safe)) {
    return finish(m, 'fracaso');
  }

  let phase: Phase = m.phase;
  switch (m.phase) {
    case 'despegue': {
      const R = RIO_GALLEGOS_RUNWAY;
      const far = Math.hypot(x - R.x, z - R.z) >= spec.takeoff.distanceM;
      const high = w.flight.position.y - heightAt(x, z) >= spec.takeoff.altitudeAglM;
      if (far && high) { phase = 'reabastecimiento'; m = { ...m, airborne: true }; }
      break;
    }
    case 'reabastecimiento':
      // refuel is optional: reaching the ingress radius skips it
      if (m.refuelDone || dTarget <= T.ingresoRadiusM) phase = 'ingreso';
      break;
    case 'ingreso':
      if (dTarget <= T.ingresoRadiusM) phase = 'ataque';
      break;
    case 'ataque':
      if (m.bombsInTarget > 0 && dTarget > T.areaRadiusM) phase = 'egreso';
      else if (m.bombsInTarget === 0 && dTarget > T.egresoRadiusM) return finish(m, 'fracaso');
      break;
    case 'egreso':
      if (dTarget > T.egresoRadiusM) phase = 'aterrizaje';
      break;
    case 'aterrizaje':
      if (safe) return finish(m, m.bombsInTarget > 0 ? 'exito' : 'fracaso');
      break;
  }
  return withPhase(m, w, phase);
}
