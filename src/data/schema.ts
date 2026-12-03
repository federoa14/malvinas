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
}

export interface MissionSpec {
  id: string;
  name: string;
  phases: MissionPhase[];
  verified: boolean;
}

export interface GameData {
  aircraft: Record<string, AircraftSpec>;
  weapons: Record<string, WeaponSpec>;
  defenses: Record<string, DefenseSpec>;
  airfields: Record<string, AirfieldSpec>;
  mission: MissionSpec;
}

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

export function validateGameData(raw: unknown): GameData {
  if (!isRec(raw)) throw new DataError('datos: se esperaba un objeto');
  checkRecord('aircraft', raw.aircraft,
    ['maxSpeedMs', 'stallSpeedMs', 'fuelCapacityKg', 'thrustN', 'emptyMassKg', 'maxLoadFactor', 'fuelBurnKgPerS',
      'maxLandingSinkMs', 'maxLandingSpeedMs'], []);
  checkRecord('weapons', raw.weapons, ['massKg', 'armingTimeS', 'blastRadiusM'], []);
  checkRecord('defenses', raw.defenses, ['rangeM'], ['kind']);
  checkRecord('airfields', raw.airfields,
    ['x', 'z', 'headingDeg', 'lengthM', 'widthM', 'elevationM'], []);
  checkEntry('mission', raw.mission, [], ['id', 'name']);
  const phases = (raw.mission as Rec).phases;
  if (!Array.isArray(phases) || phases.length === 0) {
    throw new DataError('mission.phases: se esperaba una lista no vacía');
  }
  phases.forEach((p, i) => {
    if (!isRec(p) || typeof p.id !== 'string' || typeof p.name !== 'string') {
      throw new DataError(`mission.phases[${i}]: requiere id y name`);
    }
  });
  return raw as unknown as GameData;
}
