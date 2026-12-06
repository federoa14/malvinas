import type { Vec3 } from '../sim/flight';
import { findShipHit, predictImpact, type BombSurface } from '../sim/weapons';
import { inContact } from '../mission/refuel';
import { heightAt, RIO_GALLEGOS_RUNWAY } from '../world/terrain';
import { bombsRemaining, type Game } from './loop';

/**
 * Guia al jugador (pura, sin DOM): que hacer ahora segun el estado real, hacia donde ir y como apuntar la bomba.
 * Las cifras salen de los datos (velocidad de rotacion, alcance de marcadores, carga de bombas, radios de la mision).
 * Controles segun src/input/controls.ts: S / flecha abajo tira del morro hacia arriba; W / flecha arriba pica.
 */

export const kmh = (ms: number): number => Math.round(ms * 3.6);
const km = (m: number): string => (m >= 10000 ? `${Math.round(m / 1000)} km` : m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);
const wrapDeg = (d: number): number => ((((d + 180) % 360) + 360) % 360) - 180;
const compass = (rad: number): number => (((rad * 180) / Math.PI) % 360 + 360) % 360;
const three = (deg: number): string => `${String(Math.round(deg) % 360).padStart(3, '0')}°`;

export type WaypointId = 'tanker' | 'target' | 'runway';
export type BombCue = 'soltar' | 'muy-bajo' | 'apuntar' | 'sin-bombas' | null;

export interface BombAid {
  impact: Vec3;
  surface: BombSurface;
  armed: boolean;
  timeS: number;
  /** Ship the bomb would hit if released now (ignoring the fuze), or null. */
  shipId: string | null;
  cue: BombCue;
  text: string;
}

export interface Guidance {
  instruction: string;
  readouts: string[];
  waypoint: { id: WaypointId; label: string; position: Vec3 } | null;
  nav: { distanceM: number; bearingDeg: number; relativeDeg: number } | null;
  bomb: BombAid | null;
  shipMarkers: { id: string; name: string; position: Vec3; distanceM: number }[];
}

function navTo(g: Game, p: Vec3, threeD = false): NonNullable<Guidance['nav']> {
  const f = g.world.flight;
  const dx = p.x - f.position.x, dz = p.z - f.position.z;
  const dy = threeD ? p.y - f.position.y : 0;
  const bearing = compass(Math.atan2(dx, -dz));
  return { distanceM: Math.hypot(dx, dy, dz), bearingDeg: bearing, relativeDeg: wrapDeg(bearing - compass(f.heading)) };
}

function bombAid(g: Game): BombAid | null {
  const m = g.mission;
  if (!m.airborne || m.phase === 'despegue' || m.phase === 'fin') return null;
  const f = g.world.flight;
  const w = g.data.weapons.bomb_mk82;
  const range = g.data.scenario.gameplay.shipMarkerRangeM;
  const live = g.world.ships.filter(s => s.hp > 0);
  const pred = predictImpact(f, w);
  if (!pred) return null;
  // Ships move while the bomb falls: compare with their positions at the time of impact.
  const moved = live.map(s => ({ ...s, position: { x: s.position.x + s.velocity.x * pred.timeS, y: 0, z: s.position.z + s.velocity.z * pred.timeS } }));
  const hit = findShipHit(pred, moved, w.blastRadiusM, g.data.shipClasses);
  const nearest = live.reduce((d, s) => Math.min(d, Math.hypot(s.position.x - f.position.x, s.position.z - f.position.z)), Infinity);
  const base = { impact: pred.position, surface: pred.surface, armed: pred.armed, timeS: pred.timeS, shipId: hit?.id ?? null };
  if (bombsRemaining(g) <= 0) return { ...base, cue: 'sin-bombas', text: 'Sin bombas' };
  if (hit && pred.armed) return { ...base, cue: 'soltar', text: 'SOLTAR (Espacio)' };
  if (hit) return { ...base, cue: 'muy-bajo', text: 'Muy bajo: la bomba no armaría; subí un poco' };
  if (nearest <= range) return { ...base, cue: 'apuntar', text: 'Llevá el círculo sobre el buque' };
  return { ...base, cue: null, text: '' };
}

function instructionFor(g: Game, nav: Guidance['nav'], throttle: number | undefined): string {
  const f = g.world.flight;
  const m = g.mission;
  const spec = g.data.aircraft.a4b;
  const rot = g.data.mission.takeoff.rotateSpeedMs;
  switch (m.phase) {
    case 'alistamiento': return 'Seguí los pasos del alistamiento que se muestran arriba.';
    case 'despegue': {
      if (f.speed < rot) {
        const thr = throttle !== undefined && throttle < 0.95 ? ' Mantené Shift (motor al máximo).' : ' Motor al máximo.';
        return `Acelerá por la pista con Shift hasta ${kmh(rot)} km/h.${thr}`;
      }
      return `Ya tenés ${kmh(f.speed)} km/h: levantá el morro con S (o ↓) y subí a ${g.data.mission.takeoff.altitudeAglM} m sobre el suelo.`;
    }
    case 'reabastecimiento': {
      const tk = g.world.tanker;
      if (!m.refuelDone && tk && nav) {
        return `Alcanzá al reabastecedor (rombo amarillo): a menos de ${g.data.refuel.rangeM} m y con ±${g.data.refuel.maxRelativeSpeedMs} m/s de su velocidad. Es opcional: podés ir directo al objetivo.`;
      }
      return `Seguí rumbo al objetivo (${nav ? three(nav.bearingDeg) : ''}).`;
    }
    case 'ingreso':
      return `Rumbo ${nav ? three(nav.bearingDeg) : ''} a San Carlos, ${nav ? km(nav.distanceM) : ''}. Bajá a baja altura sobre el mar (menos de 150 m) al acercarte.`;
    case 'ataque':
      return 'Pasá sobre los buques a baja altura. Cuando aparezca SOLTAR, apretá Espacio. Evitá volar demasiado bajo: la bomba necesita caer unos segundos para armarse.';
    case 'egreso':
      return `Alejate del área y volvé a Río Gallegos: rumbo ${nav ? three(nav.bearingDeg) : ''}.`;
    case 'aterrizaje':
      return `Rumbo ${nav ? three(nav.bearingDeg) : ''} a la pista, ${nav ? km(nav.distanceM) : ''}. Tocá a menos de ${kmh(spec.maxLandingSpeedMs)} km/h con descenso suave y frená (Ctrl) hasta detenerte.`;
    default: return '';
  }
}

export function guide(g: Game, throttle?: number): Guidance {
  const m = g.mission;
  const f = g.world.flight;
  const T = g.data.mission.target;
  let waypoint: Guidance['waypoint'] = null;
  let nav: Guidance['nav'] = null;
  const readouts: string[] = [];

  if (m.airborne && m.phase !== 'fin') {
    const tk = g.world.tanker;
    if (m.phase === 'reabastecimiento' && tk && !m.refuelDone) {
      waypoint = { id: 'tanker', label: 'Reabastecedor', position: tk.position };
    } else if (m.phase === 'reabastecimiento' || m.phase === 'ingreso' || m.phase === 'ataque') {
      waypoint = { id: 'target', label: 'San Carlos', position: { x: T.x, y: 0, z: T.z } };
    } else if (m.phase === 'egreso' || m.phase === 'aterrizaje') {
      const R = RIO_GALLEGOS_RUNWAY;
      waypoint = { id: 'runway', label: 'Pista Río Gallegos', position: { x: R.x, y: heightAt(R.x, R.z), z: R.z } };
    }
    if (waypoint) nav = navTo(g, waypoint.position, waypoint.id === 'tanker');
  }

  if (waypoint?.id === 'tanker' && nav && g.world.tanker) {
    const tk = g.world.tanker;
    const dx = tk.position.x - f.position.x, dy = tk.position.y - f.position.y, dz = tk.position.z - f.position.z;
    const d = Math.max(1e-6, Math.hypot(dx, dy, dz));
    const vx = f.speed * Math.cos(f.gamma) * Math.sin(f.heading), vy = f.speed * Math.sin(f.gamma), vz = -f.speed * Math.cos(f.gamma) * Math.cos(f.heading);
    const closing = ((vx - tk.velocity.x) * dx + (vy - tk.velocity.y) * dy + (vz - tk.velocity.z) * dz) / d;
    const rel = Math.hypot(vx - tk.velocity.x, vy - tk.velocity.y, vz - tk.velocity.z);
    readouts.push(`Reabastecedor: ${km(nav.distanceM)} · cierre ${Math.round(closing)} m/s · vel. relativa ${Math.round(rel)} m/s`);
    readouts.push(inContact(f, tk, g.data.refuel) ? 'CONECTADO: transfiriendo combustible' : 'Sin contacto');
    readouts.push(`Combustible: ${Math.round((f.fuelKg / g.data.aircraft.a4b.fuelCapacityKg) * 100)} %`);
  } else if (nav && waypoint) {
    readouts.push(`${waypoint.label}: ${km(nav.distanceM)} · rumbo ${three(nav.bearingDeg)}`);
  }
  if (m.airborne && m.phase !== 'fin') readouts.push(`Altura sobre el suelo: ${Math.max(0, Math.round(f.position.y - heightAt(f.position.x, f.position.z)))} m`);

  const bomb = bombAid(g);
  const range = g.data.scenario.gameplay.shipMarkerRangeM;
  const shipMarkers = m.airborne && m.phase !== 'fin'
    ? g.world.ships.filter(s => s.hp > 0).map(s => ({
      id: s.id, name: g.data.missionShips[s.id]?.name ?? s.id, position: s.position,
      distanceM: Math.hypot(s.position.x - f.position.x, s.position.z - f.position.z),
    })).filter(s => s.distanceM <= range)
    : [];

  return { instruction: instructionFor(g, nav, throttle), readouts, waypoint, nav, bomb, shipMarkers };
}
