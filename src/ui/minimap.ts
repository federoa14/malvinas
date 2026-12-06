import type { Game } from '../game/loop';
import type { Guidance } from '../game/guidance';
import { RIO_GALLEGOS_RUNWAY, heightAt } from '../world/terrain';

/** Minimap (north up, centred on the player). The model is pure; rendering is a small SVG. */

export interface MapPoint { id: string; kind: 'tanker' | 'target' | 'runway' | 'ship'; rx: number; ry: number; inside: boolean }
export interface MapModel { radiusM: number; headingRad: number; points: MapPoint[] }

export const MAP_MIN_RADIUS_M = 3000;
export const MAP_MAX_RADIUS_M = 800000;

/** Points are in [-1, 1] (x right = east, y down = south); outside the radius they are clamped to the edge. */
export function minimapModel(g: Game, gd: Guidance): MapModel {
  const f = g.world.flight;
  const dWp = gd.nav ? gd.nav.distanceM : 0;
  const radiusM = Math.min(MAP_MAX_RADIUS_M, Math.max(MAP_MIN_RADIUS_M, dWp * 1.2));
  const pt = (id: string, kind: MapPoint['kind'], x: number, z: number): MapPoint => {
    let rx = (x - f.position.x) / radiusM, ry = (z - f.position.z) / radiusM;
    const m = Math.hypot(rx, ry);
    const inside = m <= 1;
    if (!inside) { rx /= m; ry /= m; }
    return { id, kind, rx, ry, inside };
  };
  const T = g.data.mission.target;
  const points: MapPoint[] = [
    pt('target', 'target', T.x, T.z),
    pt('runway', 'runway', RIO_GALLEGOS_RUNWAY.x, RIO_GALLEGOS_RUNWAY.z),
  ];
  if (g.world.tanker && !g.mission.refuelDone) points.push(pt('tanker', 'tanker', g.world.tanker.position.x, g.world.tanker.position.z));
  // ships only when the scale lets them be told apart from the target dot
  if (radiusM <= 3 * g.data.scenario.gameplay.shipMarkerRangeM) for (const s of g.world.ships) if (s.hp > 0) points.push(pt(s.id, 'ship', s.position.x, s.position.z));
  // ships outside the radius would pile up on the edge: keep only the ones actually inside
  return { radiusM, headingRad: f.heading, points: points.filter(p => p.kind !== 'ship' || p.inside) };
}

/** Land cells (true = land) of an n x n grid covering [-radius, radius] around (cx, cz). Row-major, row 0 = north. */
export function landGrid(cx: number, cz: number, radiusM: number, n: number): boolean[] {
  const out: boolean[] = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = cx + ((i + 0.5) / n * 2 - 1) * radiusM;
      const z = cz + ((j + 0.5) / n * 2 - 1) * radiusM;
      out.push(heightAt(x, z) > 0);
    }
  }
  return out;
}

const SIZE = 140;
const GRID = 28;
const NS = 'http://www.w3.org/2000/svg';
const STYLE = `
#minimap{position:fixed;left:12px;top:44px;width:${SIZE}px;height:${SIZE}px;border:1px solid #5b6252;border-radius:50%;background:rgba(18,40,52,.78);
 overflow:hidden;z-index:11;pointer-events:none}
#minimap svg{display:block}
@media (max-width:640px){#minimap{width:96px;height:96px}}
`;

let el: HTMLElement | null = null;
let styleEl: HTMLStyleElement | null = null;
let landPath: SVGPathElement | null = null;
let dots: SVGGElement | null = null;
let player: SVGPolygonElement | null = null;
let ring: SVGTextElement | null = null;
let lastLandKey = '';
let lastLandAt = 0;

function build(): void {
  styleEl = document.createElement('style');
  styleEl.textContent = STYLE;
  document.head.appendChild(styleEl);
  el = document.createElement('div');
  el.id = 'minimap';
  el.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `-1 -1 2 2`);
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');
  landPath = document.createElementNS(NS, 'path');
  landPath.setAttribute('fill', '#6e7a45');
  dots = document.createElementNS(NS, 'g');
  player = document.createElementNS(NS, 'polygon');
  player.setAttribute('points', '0,-0.09 0.06,0.07 0,0.04 -0.06,0.07');
  player.setAttribute('fill', '#f4f1e2');
  player.setAttribute('stroke', '#000');
  player.setAttribute('stroke-width', '0.015');
  ring = document.createElementNS(NS, 'text');
  ring.setAttribute('x', '0'); ring.setAttribute('y', '-0.88');
  ring.setAttribute('font-size', '0.18'); ring.setAttribute('fill', '#c9d4dc'); ring.setAttribute('text-anchor', 'middle');
  ring.textContent = 'N';
  svg.append(landPath, dots, player, ring);
  el.appendChild(svg);
  document.body.appendChild(el);
  lastLandKey = '';
}

const COLORS: Record<MapPoint['kind'], string> = { tanker: '#ffd24a', target: '#ff7a5a', runway: '#8fd3ff', ship: '#ff9a6a' };

/** Draws the minimap; the land layer is refreshed at most every 0.5 s of wall clock (grid sampling). */
export function renderMinimap(g: Game, gd: Guidance, nowMs: number = Date.now()): void {
  if (!el || !el.isConnected) { styleEl?.remove(); build(); }
  const m = minimapModel(g, gd);
  const f = g.world.flight;
  const key = `${Math.round(f.position.x / (m.radiusM / 20))},${Math.round(f.position.z / (m.radiusM / 20))},${Math.round(m.radiusM)}`;
  if (landPath && (key !== lastLandKey && nowMs - lastLandAt > 500 || lastLandKey === '')) {
    lastLandKey = key; lastLandAt = nowMs;
    const grid = landGrid(f.position.x, f.position.z, m.radiusM, GRID);
    const s = 2 / GRID;
    let d = '';
    grid.forEach((land, k) => {
      if (land) d += `M${(-1 + (k % GRID) * s).toFixed(3)} ${(-1 + Math.floor(k / GRID) * s).toFixed(3)}h${(s + 0.004).toFixed(3)}v${(s + 0.004).toFixed(3)}h-${(s + 0.004).toFixed(3)}z`;
    });
    landPath.setAttribute('d', d);
  }
  if (dots) {
    dots.replaceChildren();
    for (const p of m.points) {
      const c = document.createElementNS(NS, 'circle');
      c.setAttribute('cx', (p.rx * 0.92).toFixed(3));
      c.setAttribute('cy', (p.ry * 0.92).toFixed(3));
      c.setAttribute('r', p.kind === 'ship' ? '0.05' : '0.075');
      c.setAttribute('fill', p.inside ? COLORS[p.kind] : 'none');
      c.setAttribute('stroke', COLORS[p.kind]);
      c.setAttribute('stroke-width', '0.03');
      c.setAttribute('data-kind', p.kind);
      dots.appendChild(c);
    }
  }
  player?.setAttribute('transform', `rotate(${((m.headingRad * 180) / Math.PI).toFixed(1)})`);
}

export function disposeMinimap(): void {
  el?.remove(); styleEl?.remove();
  el = null; styleEl = null; landPath = null; dots = null; player = null; ring = null; lastLandKey = '';
}
