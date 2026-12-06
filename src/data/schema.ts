export class DataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DataError';
  }
}

export interface AircraftSpec {
  id: string;
  name: string;
  maxSpeedMs: number;
  stallSpeedMs: number;
  fuelCapacityKg: number;
  thrustN: number;
  emptyMassKg: number;
  maxLoadFactor: number;
  fuelBurnKgPerS: number;
  maxLandingSinkMs: number;   // max vertical speed at touchdown on a runway, m/s
  maxLandingSpeedMs: number;  // max airspeed at touchdown on a runway, m/s
  verified: boolean;
}

export interface WeaponSpec {
  id: string;
  name: string;
  massKg: number;
  armingTimeS: number;
  blastRadiusM: number;
  verified: boolean;
}

export interface DefenseSpec {
  id: string;
  name: string;
  kind: 'aaGun' | 'shipSam' | 'landSam' | 'manpads' | 'fighter';
  rangeM: number;
  /** Seconds between shots/launches. PLACEHOLDER (verified:false). */
  cooldownS: number;
  /** Base hit probability per shot in [0,1] at point-blank, before range/altitude/speed factors. PLACEHOLDER. */
  hitProbability: number;
  /** Damage per hit on the player's abstract scale (mission lethalDamage = total to destroy). PLACEHOLDER. */
  damage: number;
  /** Ceiling (m, world y) above which the defense cannot engage. PLACEHOLDER. */
  maxAltitudeM: number;
  /** Missiles: probability divided by (1 + speed/speedRefMs); 0 disables the factor. PLACEHOLDER. */
  speedRefMs: number;
  /** Fighter only: pursuit speed in m/s; 0 = static emplacement. PLACEHOLDER. */
  pursuitSpeedMs: number;
  verified: boolean;
}

export interface AirfieldSpec {
  id: string;
  name: string;
  x: number;
  z: number;
  headingDeg: number;
  lengthM: number;
  widthM: number;
  elevationM: number;
  verified: boolean;
}

export interface MissionPhase {
  id: string;
  name: string;
  /** Simulation time multiplier while in this phase and no threat is near (1 = real time). */
  timeScale: number;
}

export interface MissionSpec {
  id: string;
  name: string;
  phases: MissionPhase[];
  /** Target area (San Carlos strait centre) and trigger radii, metres; x east, z south. */
  target: { x: number; z: number; areaRadiusM: number; ingresoRadiusM: number; egresoRadiusM: number };
  /** Takeoff counts as complete beyond distanceM from the runway centre and above altitudeAglM. */
  takeoff: { altitudeAglM: number; distanceM: number; rotateSpeedMs: number };
  /** Safe landing: on the runway, below maxSpeedMs and within maxAglM of the ground. */
  landing: { maxSpeedMs: number; maxAglM: number };
  /** Time acceleration is disabled when a defense is within this distance of the aircraft. */
  threatRadiusM: number;
  /** Accumulated damage to the player at or above this value is lethal. */
  lethalDamage: number;
  /**
   * Return-leg acceleration is cancelled within this distance of the Rio Gallegos runway (final approach).
   * PLACEHOLDER (verified:false).
   */
  slowdownRadiusM: number;
  verified: boolean;
}

export type ShipKind = 'frigate' | 'destroyer' | 'transport';

export interface ShipClassSpec {
  id: string;
  name: string;
  kind: ShipKind;
  lengthM: number;
  beamM: number;
  freeboardM: number;
  draftM: number;
  superLenM: number;
  superHeightM: number;
  superZM: number;
  mastHeightM: number;
  funnels: number;
  gunMounts: number;
  cargoDeckM: number;   // length of the cargo deck block, 0 = none
  verified: boolean;
}

export interface MissionShipSpec {
  id: string;
  name: string;
  kind: ShipKind;
  verified: boolean;
}

/** Aerial refuelling parameters. All values are PLACEHOLDERS (verified:false), not real procedures. */
export interface RefuelSpec {
  id: string;
  name: string;
  rangeM: number;              // max distance aircraft-tanker for the connection, m
  maxRelativeSpeedMs: number;  // max relative speed for the connection, m/s
  transferRateKgPerS: number;
  tankerSpeedMs: number;       // placeholder tanker cruise speed
  tankerAltitudeM: number;     // placeholder tanker altitude
  /** Within this 3D distance of the tanker the time scale is forced to 1 (precision flying). */
  precisionRadiusM: number;
  verified: boolean;
}

export type ScrambleStepKind = 'press' | 'hold';

/** Paso del alistamiento. Nombres, textos y duraciones son PROVISIONALES (verified:false). */
export interface ScrambleStepSpec {
  id: string;
  name: string;
  text: string;
  kind: ScrambleStepKind;
  /** Segundos de tecla mantenida (kind 'hold'); informativo en 'press'. */
  durationS: number;
  /** Suena la alarma durante este paso. */
  alarm: boolean;
}

export interface ScrambleSpec {
  id: string;
  name: string;
  briefing: { title: string; objective: string; notice: string };
  steps: ScrambleStepSpec[];
  verified: boolean;
}

/** Game-balance and placement values of the composite mission. ALL PLACEHOLDERS (verified:false). */
export interface ScenarioSpec {
  id: string;
  name: string;
  verified: boolean;
  gameplay: {
    startFuelFraction: number;
    refuelDoneFraction: number;
    shipHp: number;
    bombShipDamage: number;
    groundBrakeMs2: number;
    groundRollMs2: number;
    /** Bombs carried (integer > 0). PLACEHOLDER. */
    bombLoad: number;
    /** Ships closer than this get an on-screen marker and bombing aid becomes active, m. PLACEHOLDER. */
    shipMarkerRangeM: number;
  };
  tanker: { aheadM: number };
  ships: { id: string; x: number; z: number; vx: number; vz: number }[];
  defenses: {
    id: string; defenseId: string; x: number; y: number; z: number; hp: number;
    /** Ship-mounted: follows the ship (offset in metres); stops firing when the ship is sunk (hp 0). */
    mount?: { shipId: string; dx: number; dy: number; dz: number };
  }[];
}

export interface GameData {
  scenario: ScenarioSpec;
  scramble: ScrambleSpec;
  refuel: RefuelSpec;
  shipClasses: Record<string, ShipClassSpec>;
  missionShips: Record<string, MissionShipSpec>;
  aircraft: Record<string, AircraftSpec>;
  weapons: Record<string, WeaponSpec>;
  defenses: Record<string, DefenseSpec>;
  airfields: Record<string, AirfieldSpec>;
  mission: MissionSpec;
}

const PHASE_IDS = ['briefing', 'alistamiento', 'despegue', 'reabastecimiento', 'ingreso', 'ataque', 'egreso',
  'aterrizaje'];
const SHIP_KIND_LIST: ShipKind[] = ['frigate', 'destroyer', 'transport'];

type Rec = Record<string, unknown>;

function isRec(v: unknown): v is Rec {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function checkEntry(where: string, v: unknown, numbers: string[], strings: string[]): void {
  if (!isRec(v)) throw new DataError(`${where}: se esperaba un objeto`);
  if (typeof v.verified !== 'boolean') {
    throw new DataError(`${where}: falta el campo booleano 'verified'`);
  }
  for (const k of strings) {
    if (typeof v[k] !== 'string') throw new DataError(`${where}: campo '${k}' debe ser string`);
  }
  for (const k of numbers) {
    if (typeof v[k] !== 'number' || !Number.isFinite(v[k])) {
      throw new DataError(`${where}: campo '${k}' debe ser numérico`);
    }
  }
}

function checkRecord(
  name: string,
  v: unknown,
  numbers: string[],
  strings: string[],
): void {
  if (!isRec(v)) throw new DataError(`${name}: se esperaba un objeto`);
  for (const [key, entry] of Object.entries(v)) {
    checkEntry(`${name}.${key}`, entry, numbers, ['id', 'name', ...strings]);
  }
}

/** The code looks these entries up by id; a missing one must fail loudly at load time. */
function requireId(group: string, v: unknown, id: string): void {
  if (!isRec(v) || !isRec(v[id])) throw new DataError(`${group}.${id}: entrada obligatoria ausente`);
}

export function validateGameData(raw: unknown): GameData {
  if (!isRec(raw)) throw new DataError('datos: se esperaba un objeto');
  checkRecord('aircraft', raw.aircraft,
    ['maxSpeedMs', 'stallSpeedMs', 'fuelCapacityKg', 'thrustN', 'emptyMassKg', 'maxLoadFactor', 'fuelBurnKgPerS',
      'maxLandingSinkMs', 'maxLandingSpeedMs'], []);
  requireId('aircraft', raw.aircraft, 'a4b');
  checkEntry('refuel', raw.refuel,
    ['rangeM', 'maxRelativeSpeedMs', 'transferRateKgPerS', 'tankerSpeedMs', 'tankerAltitudeM', 'precisionRadiusM'], ['id', 'name']);
  const rf = raw.refuel as Rec as unknown as RefuelSpec;
  if (!(rf.rangeM > 0 && rf.maxRelativeSpeedMs >= 0 && rf.transferRateKgPerS > 0 && rf.precisionRadiusM > 0)) {
    throw new DataError('refuel: se requiere rangeM > 0, maxRelativeSpeedMs >= 0, transferRateKgPerS > 0 y precisionRadiusM > 0');
  }
  checkRecord('weapons', raw.weapons, ['massKg', 'armingTimeS', 'blastRadiusM'], []);
  requireId('weapons', raw.weapons, 'bomb_mk82');
  for (const [key, e] of Object.entries(raw.weapons as Rec)) {
    const w = e as Rec as unknown as WeaponSpec;
    if (!(w.massKg > 0 && w.armingTimeS >= 0 && w.blastRadiusM > 0)) {
      throw new DataError(`weapons.${key}: se requiere massKg > 0, armingTimeS >= 0 y blastRadiusM > 0`);
    }
  }
  checkRecord('defenses', raw.defenses,
    ['rangeM', 'cooldownS', 'hitProbability', 'damage', 'maxAltitudeM', 'speedRefMs', 'pursuitSpeedMs'], ['kind']);
  for (const [key, e] of Object.entries(raw.defenses as Rec)) {
    const f = e as Rec as unknown as DefenseSpec;
    if (!['aaGun', 'shipSam', 'landSam', 'manpads', 'fighter'].includes(f.kind)) {
      throw new DataError(`defenses.${key}: 'kind' desconocido`);
    }
    if (!(f.rangeM > 0 && f.cooldownS > 0 && f.damage > 0 && f.maxAltitudeM > 0 &&
      f.hitProbability >= 0 && f.hitProbability <= 1 && f.speedRefMs >= 0 && f.pursuitSpeedMs >= 0)) {
      throw new DataError(`defenses.${key}: se requiere rangeM, cooldownS, damage, maxAltitudeM > 0, ` +
        '0 <= hitProbability <= 1, speedRefMs >= 0 y pursuitSpeedMs >= 0');
    }
  }
  checkRecord('airfields', raw.airfields,
    ['x', 'z', 'headingDeg', 'lengthM', 'widthM', 'elevationM'], []);
  requireId('airfields', raw.airfields, 'rioGallegos');
  checkRecord('shipClasses', raw.shipClasses,
    ['lengthM', 'beamM', 'freeboardM', 'draftM', 'superLenM', 'superHeightM', 'superZM', 'mastHeightM',
      'funnels', 'gunMounts', 'cargoDeckM'], ['kind']);
  checkRecord('missionShips', raw.missionShips, [], ['kind']);
  for (const group of ['shipClasses', 'missionShips'] as const) {
    for (const [key, e] of Object.entries(raw[group] as Rec)) {
      if (!SHIP_KIND_LIST.includes((e as Rec).kind as ShipKind)) {
        throw new DataError(`${group}.${key}: 'kind' desconocido`);
      }
    }
  }
  checkEntry('mission', raw.mission, ['threatRadiusM', 'lethalDamage', 'slowdownRadiusM'], ['id', 'name']);
  if (!((raw.mission as Rec).slowdownRadiusM as number > 0)) throw new DataError('mission: slowdownRadiusM debe ser > 0');
  const mi = raw.mission as Rec;
  for (const [k, nums] of Object.entries({
    target: ['x', 'z', 'areaRadiusM', 'ingresoRadiusM', 'egresoRadiusM'],
    takeoff: ['altitudeAglM', 'distanceM', 'rotateSpeedMs'],
    landing: ['maxSpeedMs', 'maxAglM'],
  })) {
    const o = mi[k];
    if (!isRec(o)) throw new DataError(`mission.${k}: se esperaba un objeto`);
    for (const n of nums) {
      if (typeof o[n] !== 'number' || !Number.isFinite(o[n])) {
        throw new DataError(`mission.${k}: campo '${n}' debe ser numérico`);
      }
    }
  }
  if (!((mi.takeoff as Rec).rotateSpeedMs as number > 0)) throw new DataError('mission.takeoff: rotateSpeedMs debe ser > 0');
  const tg = mi.target as Rec as { areaRadiusM: number; ingresoRadiusM: number; egresoRadiusM: number };
  if (!(tg.areaRadiusM > 0 && tg.areaRadiusM < tg.ingresoRadiusM && tg.ingresoRadiusM < tg.egresoRadiusM)) {
    throw new DataError('mission.target: se requiere 0 < areaRadiusM < ingresoRadiusM < egresoRadiusM');
  }
  const phases = (raw.mission as Rec).phases;
  if (!Array.isArray(phases) || phases.length === 0) {
    throw new DataError('mission.phases: se esperaba una lista no vacía');
  }
  phases.forEach((p, i) => {
    if (!isRec(p) || typeof p.id !== 'string' || typeof p.name !== 'string') {
      throw new DataError(`mission.phases[${i}]: requiere id y name`);
    }
    if (phases.slice(0, i).some(q => (q as Rec).id === p.id)) {
      throw new DataError(`mission.phases[${i}]: id de fase duplicado '${p.id}'`);
    }
    if (!PHASE_IDS.includes(p.id as string)) throw new DataError(`mission.phases[${i}]: id de fase desconocido '${p.id}'`);
    if (typeof p.timeScale !== 'number' || !Number.isFinite(p.timeScale) || p.timeScale < 1) {
      throw new DataError(`mission.phases[${i}]: 'timeScale' debe ser numérico >= 1`);
    }
  });
  checkEntry('scramble', raw.scramble, [], ['id', 'name']);
  const sc = raw.scramble as Rec;
  const br = sc.briefing;
  if (!isRec(br) || ['title', 'objective', 'notice'].some(k => typeof br[k] !== 'string')) {
    throw new DataError('scramble.briefing: requiere title, objective y notice (texto)');
  }
  if (!Array.isArray(sc.steps) || sc.steps.length === 0) {
    throw new DataError('scramble.steps: se esperaba una lista no vacía');
  }
  sc.steps.forEach((st, i) => {
    if (!isRec(st) || typeof st.id !== 'string' || typeof st.name !== 'string' || typeof st.text !== 'string') {
      throw new DataError(`scramble.steps[${i}]: requiere id, name y text`);
    }
    if (st.kind !== 'press' && st.kind !== 'hold') throw new DataError(`scramble.steps[${i}]: 'kind' desconocido`);
    if (typeof st.durationS !== 'number' || !Number.isFinite(st.durationS) || st.durationS <= 0) {
      throw new DataError(`scramble.steps[${i}]: 'durationS' debe ser > 0`);
    }
    if (typeof st.alarm !== 'boolean') throw new DataError(`scramble.steps[${i}]: 'alarm' debe ser booleano`);
  });
  validateScenario(raw);
  return raw as unknown as GameData;
}

function validateScenario(raw: Rec): void {
  checkEntry('scenario', raw.scenario, [], ['id', 'name']);
  const sc = raw.scenario as Rec;
  const num = (where: string, o: unknown, keys: string[]) => {
    if (!isRec(o)) throw new DataError(`${where}: se esperaba un objeto`);
    for (const k of keys) {
      if (typeof o[k] !== 'number' || !Number.isFinite(o[k])) throw new DataError(`${where}: campo '${k}' debe ser numérico`);
    }
    return o;
  };
  const gp = num('scenario.gameplay', sc.gameplay,
    ['startFuelFraction', 'refuelDoneFraction', 'shipHp', 'bombShipDamage', 'groundBrakeMs2', 'groundRollMs2', 'bombLoad', 'shipMarkerRangeM']) as
    ScenarioSpec['gameplay'];
  if (!(gp.startFuelFraction > 0 && gp.startFuelFraction <= 1 && gp.refuelDoneFraction > 0 && gp.refuelDoneFraction <= 1 &&
    gp.shipHp > 0 && gp.bombShipDamage > 0 && gp.groundBrakeMs2 >= 0 && gp.groundRollMs2 >= 0 &&
    Number.isInteger(gp.bombLoad) && gp.bombLoad > 0 && gp.shipMarkerRangeM > 0)) {
    throw new DataError('scenario.gameplay: fracciones en (0,1], shipHp y bombShipDamage > 0, frenado >= 0, bombLoad entero > 0, shipMarkerRangeM > 0');
  }
  const tk = num('scenario.tanker', sc.tanker, ['aheadM']);
  if (!((tk.aheadM as number) >= 0)) throw new DataError('scenario.tanker: aheadM debe ser >= 0');
  const missionShips = raw.missionShips as Rec;
  const defenses = raw.defenses as Rec;
  if (!Array.isArray(sc.ships) || sc.ships.length === 0) throw new DataError('scenario.ships: se esperaba una lista no vacía');
  const shipIds = new Set<string>();
  sc.ships.forEach((s, i) => {
    num(`scenario.ships[${i}]`, s, ['x', 'z', 'vx', 'vz']);
    const id = (s as Rec).id;
    if (typeof id !== 'string' || !(id in missionShips)) throw new DataError(`scenario.ships[${i}]: id desconocido en missionShips`);
    if (shipIds.has(id)) throw new DataError(`scenario.ships[${i}]: id duplicado '${id}'`);
    shipIds.add(id);
  });
  if (!Array.isArray(sc.defenses)) throw new DataError('scenario.defenses: se esperaba una lista');
  const defIds = new Set<string>();
  sc.defenses.forEach((d, i) => {
    const o = num(`scenario.defenses[${i}]`, d, ['x', 'y', 'z', 'hp']);
    if (typeof o.id !== 'string' || defIds.has(o.id)) throw new DataError(`scenario.defenses[${i}]: id ausente o duplicado`);
    defIds.add(o.id);
    if (typeof o.defenseId !== 'string' || !(o.defenseId in defenses)) {
      throw new DataError(`scenario.defenses[${i}]: defenseId desconocido`);
    }
    if (!((o.hp as number) > 0)) throw new DataError(`scenario.defenses[${i}]: hp debe ser > 0`);
    if (o.mount !== undefined) {
      const m = num(`scenario.defenses[${i}].mount`, o.mount, ['dx', 'dy', 'dz']);
      if (typeof m.shipId !== 'string' || !shipIds.has(m.shipId)) {
        throw new DataError(`scenario.defenses[${i}].mount: shipId desconocido en scenario.ships`);
      }
    }
  });
}
