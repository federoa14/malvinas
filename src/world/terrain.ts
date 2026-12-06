/**
 * Terrain and sea height model.
 *
 * PLACEHOLDER: this is a coarse, deterministic APPROXIMATION of the geography
 * of the Falkland/Malvinas Sound around San Carlos plus the Patagonian coast
 * near Rio Gallegos. Coastlines, hill heights and the runway are NOT real
 * survey data and must not be read as exact fact. Replace with real elevation
 * data (e.g. a DEM) later; keep the exported API stable.
 *
 * Coordinate convention (metres):
 *   x: east (+) / west (-), origin at San Carlos Water (approximate).
 *   z: SOUTH (+) / NORTH (-)  (so north is -z, matching Three.js "forward").
 *   y: up, 0 = sea level.
 * Approximate layout: East Falkland lies east of x ~ +2.5 km, West Falkland
 * west of x ~ -20 km (the Sound is between), open Atlantic far east, and the
 * Patagonian mainland west of x ~ -655 km with Rio Gallegos near x ~ -712 km.
 */

import { loadGameData } from '../data/load';

export const SEA_LEVEL = 0;

/**
 * Runway at Rio Gallegos, read from data/airfields.json (verified: false,
 * placeholder values). headingDeg: 0 = north (-z), 90 = east (+x).
 */
const AIRFIELD = loadGameData().airfields['rioGallegos'];
export const RIO_GALLEGOS_RUNWAY = {
  x: AIRFIELD.x,
  z: AIRFIELD.z,
  headingDeg: AIRFIELD.headingDeg,
  lengthM: AIRFIELD.lengthM,
  widthM: AIRFIELD.widthM,
};

/** Flat elevation of the runway (m above sea level), from the data file. */
const RUNWAY_ELEVATION_M = AIRFIELD.elevationM;
/** Distance over which terrain blends from runway flat to natural relief. */
const RUNWAY_BLEND_M = 800;

function hash2(ix: number, iz: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth value noise in [0,1], deterministic. */
function noise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx);
  const sz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}

function fbm(x: number, z: number, octaves: number): number {
  let sum = 0;
  let amp = 0.5;
  let f = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise(x * f, z * f);
    amp *= 0.5;
    f *= 2;
  }
  return sum; // roughly [0, 1)
}

/** Natural relief (ignores the runway). */
function naturalHeight(x: number, z: number): number {
  const wobble = (fbm(z / 15_000 + 11, x / 15_000 + 5, 3) - 0.4) * 8_000;

  // East Falkland: land east of a wobbly coast near x = +2.5 km.
  const eastCoast = 2_500 + wobble;
  // West Falkland: land west of x = -20 km, out to about -90 km.
  const westA = -20_000 + wobble;
  const westB = -90_000 + wobble;
  // Patagonian mainland: land west of x = -655 km.
  const mainCoast = -655_000 + wobble * 3;

  let depth = -Infinity; // metres inland (> 0 means land)
  if (x > eastCoast && x < 150_000) depth = Math.min(x - eastCoast, 150_000 - x);
  else if (x < westA && x > westB) depth = Math.min(westA - x, x - westB);
  else if (x < mainCoast) depth = mainCoast - x;
  if (depth <= 0) return SEA_LEVEL;

  const coastal = Math.min(1, depth / 3_000); // ramp up from the shoreline
  const rolling = 20 + 140 * fbm(x / 6_000, z / 6_000, 4);
  // Approximate hill ranges (placeholder shapes, not real summits).
  const ridge = 220 * Math.exp(-(((x - 12_000) / 5_000) ** 2 + ((z - 6_000) / 9_000) ** 2));
  const mainland = x < mainCoast ? 0.5 : 1; // Patagonian plain is flatter
  return Math.max(0.5, (rolling + ridge) * coastal * mainland);
}

function runwayLocal(x: number, z: number): { along: number; across: number } {
  const r = RIO_GALLEGOS_RUNWAY;
  const a = (r.headingDeg * Math.PI) / 180;
  const dx = x - r.x;
  const dz = z - r.z;
  // Unit along-runway vector is (sin a, -cos a) in (x, z).
  return {
    along: dx * Math.sin(a) - dz * Math.cos(a),
    across: dx * Math.cos(a) + dz * Math.sin(a),
  };
}

export function onRunway(x: number, z: number): boolean {
  const { along, across } = runwayLocal(x, z);
  const r = RIO_GALLEGOS_RUNWAY;
  return Math.abs(along) <= r.lengthM / 2 && Math.abs(across) <= r.widthM / 2;
}

/** Terrain height in metres above sea level (0 over the sea). */
export function heightAt(x: number, z: number): number {
  const r = RIO_GALLEGOS_RUNWAY;
  const { along, across } = runwayLocal(x, z);
  const ex = Math.max(0, Math.abs(along) - r.lengthM / 2);
  const ez = Math.max(0, Math.abs(across) - r.widthM / 2);
  const dist = Math.hypot(ex, ez);
  if (dist === 0) return RUNWAY_ELEVATION_M;
  const natural = naturalHeight(x, z);
  if (dist >= RUNWAY_BLEND_M) return natural;
  const t = dist / RUNWAY_BLEND_M;
  const s = t * t * (3 - 2 * t);
  return RUNWAY_ELEVATION_M + (natural - RUNWAY_ELEVATION_M) * s;
}

export function isSea(x: number, z: number): boolean {
  return heightAt(x, z) <= SEA_LEVEL;
}
