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
 * Bucle de juego puro (sin DOM ni Three). Los valores de juego (combustible inicial, salud de buques, frenado,
 * ubicaciones, etc.) viven en data/scenario.json (verified:false); aqui solo hay mecanica.
 */

/** Paso fijo de simulacion, s. */
export const FIXED_STEP_S = 1 / 60;
/** Tope del dt real por tick, s: una pausa larga de la pestana no acumula tiempo. */
export const MAX_REAL_DT_S = 0.1;
/** Tope de pasos fijos por tick (0.1 s a x20 = 120 pasos); evita congelar el cuadro con aceleracion. */
export const MAX_STEPS_PER_TICK = 120;
/** Altura de las ruedas sobre la pista, m: evita que el contacto se re-detecte en cada paso. */
const WHEEL_HEIGHT_M = 0.05;

export interface TickInput {
  controls: Controls;
  actions: { release: boolean; toggleCamera: boolean; pause: boolean };
  /** Flanco de confirmacion (Enter) para pasos 'press' del alistamiento. */
  confirm?: boolean;
  /** Tecla de avance mantenida (Espacio) para pasos 'hold'. */
  advance?: boolean;
}

export interface GameStats { bombsDropped: number; detonations: number; duds: number; shipHits: number }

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
  /** Defensas montadas en buques: siguen al buque y dejan de disparar si se hunde (id de defensa -> montaje). */
  mounts: Record<string, { shipId: string; dx: number; dy: number; dz: number }>;
  /** Acciones por flanco aun no consumidas por un paso fijo (un cuadro corto puede no correr ningun paso). */
  pending: { release: boolean; confirm: boolean };
  /** Contacto con el reabastecedor en el paso anterior (para registrar conexion/perdida). */
  linked: boolean;
  /** Ultimos mensajes sobrios de la mision (maximo MAX_EVENTS), con la hora de simulacion. */
  events: GameEvent[];
}

export interface GameEvent { t: number; text: string }
export const MAX_EVENTS = 6;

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
  const sc = data.scenario;
  const start = runwayStart();
  const flight = initialFlight(spec, {
    speed: 0, heading: start.heading, position: start.position, fuelKg: spec.fuelCapacityKg * sc.gameplay.startFuelFraction,
  });

  const ships: ShipState[] = sc.ships.map(s => ({
    id: s.id, kind: data.missionShips[s.id].kind, position: { x: s.x, y: 0, z: s.z },
    velocity: { x: s.vx, y: 0, z: s.vz }, hp: sc.gameplay.shipHp,
  }));
  const defenses: DefenseState[] = sc.defenses.map(d => ({
    id: d.id, defenseId: d.defenseId, position: { x: d.x, y: d.y, z: d.z }, hp: d.hp, cooldownS: 0,
  }));
  const mounts: Game['mounts'] = {};
  for (const d of sc.defenses) if (d.mount) mounts[d.id] = { ...d.mount };

  // Reabastecedor sobre la derrota Rio Gallegos -> objetivo, delante del aeropuerto.
  const T = data.mission.target;
  const route = headingToward(start.position, T);
  const tanker: TankerState = {
    position: {
      x: start.position.x + sc.tanker.aheadM * Math.sin(route),
      y: data.refuel.tankerAltitudeM,
      z: start.position.z - sc.tanker.aheadM * Math.cos(route),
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
    pending: { release: false, confirm: false },
    linked: false,
    events: [],
  };
}

/** Bombas que aun lleva el avion (bombLoad de los datos menos las soltadas). */
export const bombsRemaining = (g: Game): number => Math.max(0, g.data.scenario.gameplay.bombLoad - g.stats.bombsDropped);

/** Marca el briefing como reconocido (la transicion a alistamiento la hace el siguiente tick). */
export const acknowledge = (g: Game): Game => ({ ...g, mission: acknowledgeBriefing(g.mission) });

export const setPaused = (g: Game, paused: boolean): Game => (g.paused === paused ? g : { ...g, paused });

/** La alarma suena solo durante el alistamiento, en los pasos que lo indican. */
export const isAlarmActive = (g: Game): boolean =>
  !g.paused && g.mission.phase === 'alistamiento' && alarmActive(g.scramble);

const isParked = (p: Phase): boolean => p === 'briefing' || p === 'alistamiento';

/** Depuracion: salta a vuelo en el aire (sin briefing ni alistamiento). */
export type Spot = 'approach' | 'strait' | 'ships' | 'close';
export function skipToFlight(g: Game, spot: Spot = 'approach'): Game {
  const spec = g.data.aircraft.a4b;
  const at = spot === 'close' ? { x: -3900, y: 60, z: -2500 }
    : spot === 'ships' ? { x: -5200, y: 90, z: -2500 }
    : spot === 'strait' ? { x: -11000, y: 120, z: 0 } : { x: -60000, y: 1500, z: 0 };
  const flight: FlightState = {
    ...initialFlight(spec, { speed: 200, heading: Math.PI / 2, position: at, fuelKg: spec.fuelCapacityKg * 0.8 }),
  };
  const mission: MissionState = {
    ...g.mission, briefingDone: true, scrambleDone: true, airborne: true, refuelDone: true, phase: 'ingreso',
    timeScale: g.mission.spec.phases.find(p => p.id === 'ingreso')?.timeScale ?? 1,
  };
  // 'ships' y 'close' son escenas de captura: sin defensas, para que la imagen no dependa de que el avion sobreviva.
  const defenses = spot === 'ships' || spot === 'close' ? [] : g.world.defenses;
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
function groundContact(f: FlightState, c: Controls, h: number, gp: GameData['scenario']['gameplay']): FlightState {
  const p = f.position;
  if (!onRunway(p.x, p.z)) return f;
  const ground = heightAt(p.x, p.z);
  // En el aire (o despegando con gamma > 0), o impacto real: lo resuelve la mision.
  const onWheels = p.y <= ground + WHEEL_HEIGHT_M + 1e-6 && (f.gamma <= 1e-9 || p.y <= ground);
  if (!onWheels || checkImpact(f) !== 'none') return f;
  const decel = (c.throttle <= 0.05 ? gp.groundBrakeMs2 : gp.groundRollMs2) * h;
  return {
    ...f, position: { ...p, y: ground + WHEEL_HEIGHT_M }, gamma: Math.max(0, f.gamma), roll: 0,
    speed: Math.max(0, f.speed - decel), stalled: false,
  };
}

/** One fixed simulation step (h seconds). */
function simStep(g: Game, input: TickInput, h: number, confirm: boolean, release: boolean): Game {
  let { world, mission, scramble, rngState, nextBombId, stats } = g;
  const ev: string[] = [];
  const time = world.time + h;
  const ships = moveShips(world.ships, h);
  const shipById = new Map(ships.map(s => [s.id, s]));
  let defenses = world.defenses.map(d => {
    const m = g.mounts[d.id];
    const s = m && shipById.get(m.shipId);
    if (!s) return d;
    // montada en un buque hundido: queda fuera de combate
    return { ...d, hp: s.hp <= 0 ? 0 : d.hp, position: { x: s.position.x + m.dx, y: m.dy, z: s.position.z + m.dz } };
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
  let flight = groundContact(stepFlight(world.flight, input.controls, spec, h), input.controls, h, g.data.scenario.gameplay);

  // Reabastecedor: vuela recto; transfiere combustible solo en la fase de reabastecimiento.
  let tanker = world.tanker ? stepTanker(world.tanker, h) : null;
  let linkedNow = false;
  if (tanker && mission.phase === 'reabastecimiento') {
    const r = stepRefuelWithTanker(flight, tanker, h, g.data.refuel, spec.fuelCapacityKg);
    flight = r.state; tanker = r.tanker; linkedNow = r.connected;
    if (r.connected && refuelComplete(flight, spec, g.data.scenario.gameplay.refuelDoneFraction)) mission = { ...mission, refuelDone: true };
  }

  // Bombas: liberacion (flanco) e impactos con espoleta.
  let bombs: Bomb[] = world.bombs;
  if (release && mission.airborne && stats.bombsDropped < g.data.scenario.gameplay.bombLoad) {
    bombs = [...bombs, releaseBomb(flight, g.data.weapons.bomb_mk82, `bomb_${nextBombId++}`)];
    stats = { ...stats, bombsDropped: stats.bombsDropped + 1 };
    ev.push(`Bomba soltada (quedan ${g.data.scenario.gameplay.bombLoad - stats.bombsDropped})`);
  } else if (release && mission.airborne) {
    ev.push('Sin bombas');
  }
  const weapon = g.data.weapons.bomb_mk82;
  const kept: Bomb[] = [];
  let shipsNow = ships;
  for (const b of bombs) {
    const r = stepBombWithTerrain(b, h);
    if (!r.impact) { kept.push(r.bomb); continue; }
    if (resolveImpact(r.impact.bomb) === 'falla') {
      stats = { ...stats, duds: stats.duds + 1 };
      ev.push('Bomba sin armar: se soltó demasiado baja');
      continue;
    }
    stats = { ...stats, detonations: stats.detonations + 1 };
    defenses = applyBombDamage(defenses, r.impact.position, weapon.blastRadiusM);
    const hit = findShipHit(r.impact, shipsNow, weapon.blastRadiusM, g.data.shipClasses);
    if (hit) {
      stats = { ...stats, shipHits: stats.shipHits + 1 };
      shipsNow = shipsNow.map(s => (s.id === hit.id ? { ...s, hp: Math.max(0, s.hp - g.data.scenario.gameplay.bombShipDamage) } : s));
      ev.push(`Impacto en ${g.data.missionShips[hit.id]?.name ?? hit.id}`);
    } else {
      ev.push(r.impact.surface === 'sea' ? 'Bomba al agua: fuera del blanco' : 'Bomba sobre tierra: sin blancos');
    }
  }

  // Defensas: los cazas dormidos (fuera de la zona de amenaza) no persiguen desde el inicio.
  const threatR = mission.spec.threatRadiusM;
  const dormant = (d: DefenseState) => g.data.defenses[d.defenseId]?.kind === 'fighter'
    && Math.hypot(d.position.x - flight.position.x, d.position.z - flight.position.z) > threatR;
  const active = defenses.filter(d => !dormant(d));
  const dres = stepDefenses(active, flight, h, { rngState, time, specs: g.data.defenses });
  rngState = dres.rngState;
  const byId = new Map(dres.defenses.map(d => [d.id, d]));
  defenses = defenses.map(d => byId.get(d.id) ?? d);
  const hits: Hit[] = dres.hits;

  if (linkedNow && !g.linked) ev.push('Contacto con el reabastecedor');
  if (!linkedNow && g.linked) ev.push('Contacto perdido');
  if (hits.length > 0) ev.push('Impacto recibido en el avión');

  world = { time, flight, ships: shipsNow, bombs: kept, tanker, defenses, hits };
  // Sobrio y breve: se descarta un mensaje identico al ultimo si ocurrio hace menos de 2 s de simulacion.
  let events = g.events;
  for (const text of ev) {
    const last = events[events.length - 1];
    if (last && last.text === text && time - last.t < 2) continue;
    events = [...events, { t: time, text }].slice(-MAX_EVENTS);
  }
  return { ...g, world, mission: advance(mission, world), scramble, rngState, nextBombId, stats, linked: linkedNow, events };
}

/**
 * One game update from a real frame time. The real dt is clamped to MAX_REAL_DT_S and consumed in fixed
 * steps of FIXED_STEP_S / timeScale of real time each (the mission time scale is re-read every step, so
 * leaving an accelerated phase or meeting a threat stops the acceleration immediately), at most
 * MAX_STEPS_PER_TICK steps (the backlog beyond it is dropped). Edge actions (release, confirm) are latched in game.pending until a step consumes them. Pause action toggles; a paused game, or
 * one that is over ('fin'), advances nothing.
 */
export function tick(game: Game, input: TickInput, realDtS: number): Game {
  let g = game;
  if (input.actions.pause) g = { ...g, paused: !g.paused };
  if (g.paused || g.mission.phase === 'fin') return g;
  // Edge actions are latched until a fixed step consumes them: a short frame may run no step at all.
  g = {
    ...g,
    pending: {
      release: g.pending.release || input.actions.release,
      confirm: g.pending.confirm || (!!input.confirm && g.mission.phase === 'alistamiento'),
    },
  };
  const dt = Number.isFinite(realDtS) ? Math.min(Math.max(realDtS, 0), MAX_REAL_DT_S) : 0;
  if (dt <= 0) return g;

  let acc = g.accS + dt;
  let steps = 0;
  while (steps < MAX_STEPS_PER_TICK && g.mission.phase !== 'fin') {
    const cost = FIXED_STEP_S / Math.max(1, g.mission.timeScale);
    if (acc + 1e-12 < cost) break;
    acc -= cost;
    const { release, confirm } = g.pending;
    g = simStep(g, input, FIXED_STEP_S, confirm, release);
    g = { ...g, pending: { release: false, confirm: false } };
    steps++;
  }
  if (steps >= MAX_STEPS_PER_TICK) acc = 0;
  return { ...g, accS: acc };
}
