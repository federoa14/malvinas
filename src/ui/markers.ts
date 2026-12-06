import * as THREE from 'three';
import type { Vec3 } from '../sim/flight';

/** On-screen markers (waypoints, ships, bomb pipper) projected from world positions. DOM only; no WebGL needed. */

export interface Projected { x: number; y: number; onScreen: boolean; behind: boolean; angleRad: number }

/**
 * Projects a world position to pixel coordinates. Off-screen or behind-the-camera points are clamped to the
 * screen edge (margin px) and angleRad gives the arrow direction from the screen centre.
 */
export function projectMarker(pos: Vec3, camera: THREE.Camera, w: number, h: number, margin = 28): Projected {
  camera.updateMatrixWorld();
  const v = new THREE.Vector3(pos.x, pos.y, pos.z);
  const cam = v.clone().applyMatrix4(camera.matrixWorldInverse);
  const behind = cam.z > 0; // camera looks down -z in its own space
  v.project(camera);
  let nx = v.x, ny = v.y;
  if (behind) { nx = -nx; ny = -ny; }
  let px = (nx * 0.5 + 0.5) * w, py = (-ny * 0.5 + 0.5) * h;
  const onScreen = !behind && px >= margin && px <= w - margin && py >= margin && py <= h - margin;
  const cx = w / 2, cy = h / 2;
  const angleRad = Math.atan2(py - cy, px - cx);
  if (!onScreen) {
    const dx = px - cx, dy = py - cy;
    const k = Math.min((w / 2 - margin) / Math.max(1e-6, Math.abs(dx)), (h / 2 - margin) / Math.max(1e-6, Math.abs(dy)));
    px = cx + dx * k; py = cy + dy * k;
  }
  return { x: px, y: py, onScreen, behind, angleRad };
}

export type MarkerKind = 'waypoint' | 'ship' | 'pipper';
export interface MarkerItem { id: string; kind: MarkerKind; label: string; position: Vec3; cue?: 'soltar' | 'muy-bajo' | 'apuntar' | null }

const STYLE = `
#markers{position:fixed;inset:0;pointer-events:none;z-index:9;overflow:hidden;font:12px ui-monospace,Menlo,Consolas,monospace;color:#f4f1e2}
#markers .mk{position:absolute;transform:translate(-50%,-50%);text-align:center;white-space:nowrap;text-shadow:0 0 3px #000,0 0 6px #000}
#markers .mk .sym{display:block;margin:0 auto 2px;width:16px;height:16px;box-sizing:border-box}
#markers .waypoint .sym{border:2px solid #ffd24a;transform:rotate(45deg)}
#markers .ship .sym{border:2px solid #ff9a6a;border-radius:2px}
#markers .pipper .sym{width:34px;height:34px;border:2px solid #f4f1e2;border-radius:50%;box-shadow:0 0 4px #000}
#markers .pipper.soltar .sym{border-color:#7cff8a;box-shadow:0 0 10px #7cff8a}
#markers .pipper.muybajo .sym{border-color:#ffb347}
#markers .edge .sym{border-radius:0;border:0;width:0;height:0;border-left:9px solid transparent;border-right:9px solid transparent;border-bottom:16px solid #ffd24a;transform:none}
`;

let root: HTMLElement | null = null;
let styleEl: HTMLStyleElement | null = null;
const nodes = new Map<string, HTMLElement>();

function ensure(): HTMLElement {
  if (!root || !root.isConnected) {
    styleEl?.remove();
    styleEl = document.createElement('style');
    styleEl.textContent = STYLE;
    document.head.appendChild(styleEl);
    root = document.createElement('div');
    root.id = 'markers';
    root.setAttribute('aria-hidden', 'true');
    document.body.appendChild(root);
    nodes.clear();
  }
  return root;
}

/** Creates/updates one DOM node per marker id and removes the ones no longer listed. */
export function renderMarkers(items: MarkerItem[], camera: THREE.Camera, w: number, h: number): void {
  const r = ensure();
  const live = new Set<string>();
  for (const it of items) {
    live.add(it.id);
    let n = nodes.get(it.id);
    if (!n) {
      n = document.createElement('div');
      n.innerHTML = '<span class="sym"></span><span class="txt"></span>';
      r.appendChild(n);
      nodes.set(it.id, n);
    }
    const p = projectMarker(it.position, camera, w, h, it.kind === 'pipper' ? 20 : 40);
    const edge = !p.onScreen && it.kind !== 'pipper';
    if (it.kind === 'pipper' && !p.onScreen) { n.style.display = 'none'; continue; }
    n.style.display = '';
    const cue = it.cue === 'muy-bajo' ? ' muybajo' : it.cue === 'soltar' ? ' soltar' : '';
    n.className = `mk ${it.kind}${cue}${edge ? ' edge' : ''}`;
    n.style.left = `${p.x}px`;
    n.style.top = `${p.y}px`;
    const sym = n.firstElementChild as HTMLElement;
    sym.style.transform = edge ? `rotate(${(p.angleRad * 180) / Math.PI + 90}deg)` : '';
    const txt = n.lastElementChild as HTMLElement;
    if (txt.textContent !== it.label) txt.textContent = it.label;
  }
  for (const [id, n] of nodes) if (!live.has(id)) { n.remove(); nodes.delete(id); }
}

export function disposeMarkers(): void {
  root?.remove(); styleEl?.remove();
  root = null; styleEl = null; nodes.clear();
}
