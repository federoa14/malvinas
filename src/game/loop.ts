import type { GameData } from '../data/schema';
import type { Controls, FlightState, Vec3 } from '../sim/flight';
import { initialFlight, stepFlight } from '../sim/flight';
import { checkImpact } from '../sim/collision';
import { findShipHit, releaseBomb, resolveImpact, stepBombWithTerrain } from '../sim/weapons';
import { applyBombDamage, stepDefenses, DEFAULT_SEED } from '../sim/defenses';
import type { Bomb, DefenseState, Hit, ShipState, TankerState, WorldState } from '../sim/world';
import { advance, newMission, type MissionState, type Outcome, type Phase } from '../mission/state';
import { refuelComplete, stepRefuelWithTanker, stepTanker } from '../mission/refuel';
import { acknowledgeBriefing } from '../ui/briefing';
import { alarmActive, applyScrambleToMission, startAlistamiento, stepScramble, type ScrambleState } from '../ui/scramble';
import { heightAt, onRunway, RIO_GALLEGOS_RUNWAY } from '../world/terrain';

/*
 * Bucle de juego puro (sin DOM ni Three). Todas las constantes de abajo son de JUEGO, provisionales:
 * no representan datos historicos.
 */

/** Paso fijo de simulacion, s. */
export const FIXED_STEP_S = 1 / 60;
/** Tope del dt real por tick, s: una pausa larga de la pestana no acumula tiempo. */
export const MAX_REAL_DT_S = 0.1;
/** Tope de pasos fijos por tick (0.1 s a x20 = 120 pasos); evita congelar el cuadro con aceleracion. */
export const MAX_STEPS_PER_TICK = 120;
/** Combustible inicial (fraccion de la capacidad): obliga a reabastecer en vuelo. */
export const START_FUEL_FRACTION = 0.6;
/** El reabastecimiento se da por completo al llegar a esta fraccion de la capacidad. */
export const REFUEL_DONE_FRACTION = 0.95;
/** Salud inicial de un buque y dano por bomba que detona sobre el. */
export const SHIP_HP = 100;
export const BOMB_SHIP_DAMAGE = 50;
/** Frenado en tierra, m/s2: con acelerador cerrado (frenos) y rodadura normal. */
export const GROUND_BRAKE_MS2 = 4;
export const GROUND_ROLL_MS2 = 0.3;
/** Altura de las ruedas sobre la pista, m: evita que el contacto se re-detecte en cada paso. */
const WHEEL_HEIGHT_M = 0.05;
/** Distancia de reabastecedor delante del aeropuerto, m. */
const TANKER_AHEAD_M = 40000;

export interface TickInput {
  controls: Controls;
  actions: { release: boolean; toggleCamera: boolean; pause: boolean };
  /** Flanco de confirmacion (Enter) para pasos 'press' del alistamiento. */
  confirm?: boolean;
  /** Tecla de avance mantenida (Espacio) para pasos 'hold'. */
  advance?: boolean;
}

export interface GameStats { bombsDropped: number; detonations: number; duds: number; shipHits: number }

interface Mount { shipId: string; dx: number; dy: number; dz: number }

export interface Game {
  data: GameData;
  world: WorldState;
  mission: MissionState;
  scramble: ScrambleState;
  /** Estado del PRNG de las defensas, llevado entre pasos. */
  rngState: number;
  paused: boolean;
  /** Tiempo REAL pendiente de consumir en pasos fijos, s. */
  accS: number;
  nextBombId: number;
  stats: GameStats;
  /** Defensas montadas en buques: siguen al buque. */
  mounts: Record<string, Mount>;
}

export const neutralInput = (): TickInput => ({
  controls: { pitch: 0, roll: 0, yaw: 0, throttle: 0 },
  actions: { release: false, toggleCamera: false, pause: false },
});

const headingToward = (from: { x: number; z: number }, to: { x: number; z: number }): number => Math.atan2(to.x - from.x, -(to.z - from.z));
const velocityFrom = (heading: number, speed: number): Vec3 => ({ x: speed * Math.sin(heading), y: 0, z: -speed * Math.cos(heading) });

function runwayStart(): { position: Vec3; heading: number } {
  const r = RIO_GALLEGOS_RUNWAY;
  const a = (r.headingDeg * Math.PI) / 180;
  const along = -r.lengthM / 2 + 150;
  return {
    position: { x: r.x + along * Math.sin(a), y: heightAt(r.x, r.z), z: r.z - along * Math.cos(a) },
    heading: a,
  };
}

/** Estado inicial: jugador estacionado en la pista de Rio Gallegos, buques y defensas en San Carlos. */
export function createGame(data: GameData): Game {
  const spec = data.aircraft.a4b;
  const start = runwayStart();
  const flight = initialFlight(spec, {
    speed: 0, heading: start.heading, position: start.position, fuelKg: spec.fuelCapacityKg * START_FUEL_FRACTION,
  });

  // Buques del Estrecho (posiciones y rumbos ficticios; viran al llegar a tierra).
  const ship = (id: string, x: number, z: number, vx: number, vz: number): ShipState => ({
    id, kind: data.missionShips[id].kind, position: { x, y: 0, z }, velocity: { x: vx, y: 0, z: vz }, hp: SHIP_HP,
  });
  const ships = [
    ship('ship_a', -3000, -2500, 0, 3),
    ship('ship_b', -5500, 1500, 0, -2.5),
    ship('ship_c', -2000, 3000, 0, 1.5),
  ];

  const def = (id: string, defenseId: string, x: number, y: number, z: number): DefenseState =>
    ({ id, defenseId, position: { x, y, z }, hp: 1, cooldownS: 0 });
  const defenses = [
    def('sw_a', 'sea_wolf', -3000, 12, -2500),
    def('sw_b', 'sea_wolf', -5500, 14, 1500),
    def('gun_a', 'aa_gun', -3000, 10, -2500),
    def('gun_c', 'aa_gun', -2000, 10, 3000),
    def('rapier_1', 'rapier', 3200, 40, -1800),
    def('blowpipe_1', 'blowpipe', 3000, 40, 2600),
    def('harrier_1', 'sea_harrier_patrol', -9000, 2500, -1000),
  ];
  const mounts: Record<string, Mount> = {
    sw_a: { shipId: 'ship_a', dx: 0, dy: 12, dz: 0 },
    gun_a: { shipId: 'ship_a', dx: 0, dy: 10, dz: 20 },
    sw_b: { shipId: 'ship_b', dx: 0, dy: 14, dz: 0 },
    gun_c: { shipId: 'ship_c', dx: 0, dy: 10, dz: 0 },
  };

  // Reabastecedor sobre la derrota Rio Gallegos -> objetivo, delante del aeropuerto.
  const T = data.mission.target;
  const route = headingToward(start.position, T);
  const tanker: TankerState = {
    position: {
      x: start.position.x + TANKER_AHEAD_M * Math.sin(route),
      y: data.refuel.tankerAltitudeM,
      z: start.position.z - TANKER_AHEAD_M * Math.cos(route),
    },
    velocity: velocityFrom(route, data.refuel.tankerSpeedMs),
    fuelAvailableKg: spec.fuelCapacityKg,
  };

  return {
    data,
    world: { time: 0, flight, ships, bombs: [], tanker, defenses, hits: [] },
    mission: newMission(data.mission),
    scramble: startAlistamiento(data.scramble.steps),
    rngState: DEFAULT_SEED,
    paused: false,
    accS: 0,
    nextBombId: 1,
    stats: { bombsDropped: 0, detonations: 0, duds: 0, shipHits: 0 },
    mounts,
  };
}

/** Marca el briefing como reconocido (la transicion a alistamiento la hace el siguiente tick). */
export const acknowledge = (g: Game): Game => ({ ...g, mission: acknowledgeBriefing(g.mission) });

export const setPaused = (g: Game, paused: boolean): Game => (g.paused === paused ? g : { ...g, paused });

/** La alarma suena solo durante el alistamiento, en los pasos que lo indican. */
export const isAlarmActive = (g: Game): boolean =>
  !g.paused && g.mission.phase === 'alistamiento' && alarmActive(g.scramble);

const isParked = (p: Phase): boolean => p === 'briefing' || p === 'alistamiento';

/** Depuracion: salta a vuelo en el aire (sin briefing ni alistamiento). */
export type Spot = 'approach' | 'strait' | 'ships';
export function skipToFlight(g: Game, spot: Spot = 'approach'): Game {
  const spec = g.data.aircraft.a4b;
  const at = spot === 'ships' ? { x: -5200, y: 90, z: -2500 }
    : spot === 'strait' ? { x: -11000, y: 120, z: 0 } : { x: -60000, y: 1500, z: 0 };
  const flight: FlightState = {
    ...initialFlight(spec, { speed: 200, heading: Math.PI / 2, position: at, fuelKg: spec.fuelCapacityKg * 0.8 }),
  };
  const mission: MissionState = {
    ...g.mission, briefingDone: true, scrambleDone: true, airborne: true, refuelDone: true, phase: 'ingreso',
    timeScale: g.mission.spec.phases.find(p => p.id === 'ingreso')?.timeScale ?? 1,
  };
  // 'ships' es una escena de captura: sin defensas, para que la imagen no dependa de que el avion sobreviva.
  const defenses = spot === 'ships' ? [] : g.world.defenses;
  return { ...g, world: { ...g.world, flight, defenses }, mission };
}

/** Linea sobria segun el resultado de la mision. */
export function outcomeLine(o: Outcome): string {
  switch (o) {
    case 'exito': return 'Misión cumplida. El avión regresó a Río Gallegos.';
    case 'fracaso': return 'Misión no cumplida.';
    case 'derribado': return 'El avión se perdió.';
  }
}

function moveShips(ships: ShipState[], h: number): ShipState[] {
  return ships.map(s => {
    if (s.hp <= 0) return s;
    let v = s.velocity;
    const nx = s.position.x + v.x * h, nz = s.position.z + v.z * h;
    if (heightAt(nx, nz) > 0) v = { x: -v.x, y: 0, z: -v.z }; // tierra a la vista: invierte el rumbo
    return { ...s, velocity: v, position: { x: s.position.x + v.x * h, y: 0, z: s.position.z + v.z * h } };
  });
}

/** Ground contact on the runway: keeps the aircraft on the surface (clamp, no bounce) and brakes it. */
function groundContact(f: FlightState, c: Controls, h: number): FlightState {
  const p = f.position;
  if (!onRunway(p.x, p.z)) return f;
  const ground = heightAt(p.x, p.z);
  // En el aire (o despegando con gamma > 0), o impacto real: lo resuelve la mision.
  const onWheels = p.y <= ground + WHEEL_HEIGHT_M + 1e-6 && (f.gamma <= 1e-9 || p.y <= ground);
  if (!onWheels || checkImpact(f) !== 'none') return f;
  const decel = (c.throttle <= 0.05 ? GROUND_BRAKE_MS2 : GROUND_ROLL_MS2) * h;
  return {
    ...f, position: { ...p, y: ground + WHEEL_HEIGHT_M }, gamma: Math.max(0, f.gamma), roll: 0,
    speed: Math.max(0, f.speed - decel), stalled: false,
  };
}

/** One fixed simulation step (h seconds). */
function simStep(g: Game, input: TickInput, h: number, confirm: boolean): Game {
  let { world, mission, scramble, rngState, nextBombId, stats } = g;
  const time = world.time + h;
  const ships = moveShips(world.ships, h);
  const shipById = new Map(ships.map(s => [s.id, s]));
  let defenses = world.defenses.map(d => {
    const m = g.mounts[d.id];
    const s = m && shipById.get(m.shipId);
    return s ? { ...d, position: { x: s.position.x + m.dx, y: m.dy, z: s.position.z + m.dz } } : d;
  });

  if (isParked(mission.phase)) {
    if (mission.phase === 'alistamiento') {
      scramble = stepScramble(scramble, { confirm, advance: !!input.advance }, h);
      mission = applyScrambleToMission(mission, scramble);
    }
    world = { ...world, time, ships, defenses, hits: [] };
    return { ...g, world, mission: advance(mission, world), scramble };
  }

  const spec = g.data.aircraft.a4b;
  let flight = groundContact(stepFlight(world.flight, input.controls, spec, h), input.controls, h);

  // Reabastecedor: vuela recto; transfiere combustible solo en la fase de reabastecimiento.
  let tanker = world.tanker ? stepTanker(world.tanker, h) : null;
  if (tanker && mission.phase === 'reabastecimiento') {
    const r = stepRefuelWithTanker(flight, tanker, h, g.data.refuel, spec.fuelCapacityKg);
    flight = r.state; tanker = r.tanker;
    if (r.connected && refuelComplete(flight, spec, REFUEL_DONE_FRACTION)) mission = { ...mission, refuelDone: true };
  }

  // Bombas: liberacion (flanco) e impactos con espoleta.
  let bombs: Bomb[] = world.bombs;
  if (input.actions.release && mission.airborne) {
    bombs = [...bombs, releaseBomb(flight, g.data.weapons.bomb_mk82, `bomb_${nextBombId++}`)];
    stats = { ...stats, bombsDropped: stats.bombsDropped + 1 };
  }
  const weapon = g.data.weapons.bomb_mk82;
  const kept: Bomb[] = [];
  let shipsNow = ships;
  for (const b of bombs) {
    const r = stepBombWithTerrain(b, h);
    if (!r.impact) { kept.push(r.bomb); continue; }
    if (resolveImpact(r.impact.bomb) === 'falla') { stats = { ...stats, duds: stats.duds + 1 }; continue; }
    stats = { ...stats, detonations: stats.detonations + 1 };
    defenses = applyBombDamage(defenses, r.impact.position, weapon.blastRadiusM);
    const hit = findShipHit(r.impact, shipsNow, weapon.blastRadiusM, g.data.shipClasses);
    if (hit) {
      stats = { ...stats, shipHits: stats.shipHits + 1 };
      shipsNow = shipsNow.map(s => (s.id === hit.id ? { ...s, hp: Math.max(0, s.hp - BOMB_SHIP_DAMAGE) } : s));
    }
  }

  // Defensas: los cazas dormidos (fuera de la zona de amenaza) no persiguen desde el inicio.
  const threatR = mission.spec.threatRadiusM;
  const dormant = (d: DefenseState) => g.data.defenses[d.defenseId]?.kind === 'fighter'
    && Math.hypot(d.position.x - flight.position.x, d.position.z - flight.position.z) > threatR;
  const active = defenses.filter(d => !dormant(d));
  const dres = stepDefenses(active, flight, h, { rngState, time });
  rngState = dres.rngState;
  const byId = new Map(dres.defenses.map(d => [d.id, d]));
  defenses = defenses.map(d => byId.get(d.id) ?? d);
  const hits: Hit[] = dres.hits;

  world = { time, flight, ships: shipsNow, bombs: kept, tanker, defenses, hits };
  return { ...g, world, mission: advance(mission, world), scramble, rngState, nextBombId, stats };
}

/**
 * One game update from a real frame time. The real dt is clamped to MAX_REAL_DT_S and consumed in fixed
 * steps of FIXED_STEP_S / timeScale of real time each (the mission time scale is re-read every step, so
 * leaving an accelerated phase or meeting a threat stops the acceleration immediately), at most
 * MAX_STEPS_PER_TICK steps (the backlog beyond it is dropped). Pause action toggles; a paused game, or
 * one that is over ('fin'), advances nothing.
 */
export function tick(game: Game, input: TickInput, realDtS: number): Game {
  let g = game;
  if (input.actions.pause) g = { ...g, paused: !g.paused };
  if (g.paused || g.mission.phase === 'fin') return g;
  const dt = Number.isFinite(realDtS) ? Math.min(Math.max(realDtS, 0), MAX_REAL_DT_S) : 0;
  if (dt <= 0) return g;

  let acc = g.accS + dt;
  let confirm = !!input.confirm;
  let steps = 0;
  while (steps < MAX_STEPS_PER_TICK && g.mission.phase !== 'fin') {
    const cost = FIXED_STEP_S / Math.max(1, g.mission.timeScale);
    if (acc + 1e-12 < cost) break;
    acc -= cost;
    // one-shot edge actions apply to the first step only
    g = simStep(g, steps === 0 ? input : { ...input, actions: { ...input.actions, release: false } }, FIXED_STEP_S, confirm);
    confirm = false;
    steps++;
  }
  if (steps >= MAX_STEPS_PER_TICK) acc = 0;
  return { ...g, accS: acc };
}
