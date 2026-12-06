import type { FlightState } from '../sim/flight';
import { HELP_TEXT } from '../input/controls';

const M_TO_FT = 3.28084;
const MS_TO_KMH = 3.6;
const MS_TO_KT = 1.943844;

export function formatAltitude(m: number): { m: string; ft: string } {
  const a = Math.max(0, m);
  return { m: String(Math.round(a)), ft: String(Math.round(a * M_TO_FT)) };
}
export function formatSpeed(ms: number): { kmh: string; kt: string } {
  const v = Math.max(0, ms);
  return { kmh: String(Math.round(v * MS_TO_KMH)), kt: String(Math.round(v * MS_TO_KT)) };
}
export function formatFuel(kg: number): string { return String(Math.round(Math.max(0, kg))); }
/** Rumbo en grados [0, 360): 0 = norte (-z), 90 = este (+x). */
export function headingDegrees(rad: number): number {
  const d = ((rad * 180) / Math.PI) % 360;
  const r = d < 0 ? d + 360 : d;
  return r >= 360 ? 0 : r;
}
export function formatHeading(rad: number): string {
  return String(Math.round(headingDegrees(rad)) % 360).padStart(3, '0');
}

const STYLE = `
#cockpit{position:fixed;left:0;right:0;margin:0 auto;width:fit-content;bottom:12px;display:flex;gap:10px;align-items:stretch;
 font:12px/1.2 ui-monospace,Menlo,Consolas,monospace;color:#d8dccf;pointer-events:none;z-index:10}
#cockpit .inst{background:rgba(20,24,20,.78);border:1px solid #5b6252;border-radius:6px;padding:6px 10px;min-width:92px;text-align:center}
#cockpit .lbl{font-size:10px;letter-spacing:.12em;color:#9aa08c}
#cockpit .val{font-size:22px;color:#eef0e4}
#cockpit .sub{font-size:11px;color:#9aa08c}
#cockpit svg{display:block;margin:2px auto}
#cockpit .warn{color:#ff8a5c;min-height:14px;font-weight:bold}
#cockpit .help{position:fixed;right:12px;top:10px;left:auto;bottom:auto;max-width:260px;background:rgba(20,24,20,.6);padding:4px 8px;border-radius:4px;font-size:10px;line-height:1.4;color:#b4baa6}
#cockpit{flex-wrap:wrap;justify-content:center;max-width:calc(100vw - 16px)}
@media (max-width:640px){#cockpit .help{display:none}#cockpit .inst{min-width:70px;padding:4px 6px}#cockpit .val{font-size:18px}}
`;

interface Refs {
  root: HTMLElement; style: HTMLStyleElement;
  altM: HTMLElement; altFt: HTMLElement; spdKmh: HTMLElement; spdKt: HTMLElement;
  fuel: HTMLElement; bombs: HTMLElement; hdg: HTMLElement; needle: SVGElement; warn: HTMLElement;
}
let refs: Refs | null = null;

function inst(label: string, key: string, sub?: string): string {
  return `<div class="inst"><div class="lbl">${label}</div><div class="val" data-k="${key}">-</div>` +
    (sub ? `<div class="sub" data-k="${sub}">-</div>` : '') + '</div>';
}

function build(): Refs {
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.appendChild(style);
  const root = document.createElement('div');
  root.id = 'cockpit';
  root.innerHTML =
    inst('ALTITUD m', 'altM', 'altFt') + inst('VELOCIDAD km/h', 'kmh', 'kt') +
    `<div class="inst"><div class="lbl">RUMBO</div>
     <svg width="56" height="56" viewBox="-28 -28 56 56" aria-hidden="true">
       <circle r="26" fill="none" stroke="#5b6252" stroke-width="2"/>
       <text y="-15" font-size="8" fill="#9aa08c" text-anchor="middle">N</text>
       <line data-k="needle" x1="0" y1="4" x2="0" y2="-20" stroke="#eef0e4" stroke-width="2.5" stroke-linecap="round"/>
     </svg><div class="val" data-k="hdg">-</div></div>` +
    inst('COMBUSTIBLE kg', 'fuel') + inst('BOMBAS', 'bombs') +
    `<div class="warn" data-k="warn"></div><div class="help">${HELP_TEXT}</div>`;
  document.body.appendChild(root);
  const q = <T extends Element>(k: string) => root.querySelector(`[data-k="${k}"]`) as unknown as T;
  return {
    root, style, altM: q('altM'), altFt: q('altFt'), spdKmh: q('kmh'), spdKt: q('kt'),
    fuel: q('fuel'), bombs: q('bombs'), hdg: q('hdg'), needle: q('needle'), warn: q('warn'),
  };
}

const setText = (el: HTMLElement, v: string) => { if (el.textContent !== v) el.textContent = v; };

/** Crea la cabina una vez; despues solo actualiza texto y atributos (sin nodos nuevos por frame). */
export function renderCockpit(state: FlightState, bombsLeft?: number): void {
  if (!refs || !refs.root.isConnected) { refs?.style.remove(); refs = build(); }
  const alt = formatAltitude(state.position.y);
  const spd = formatSpeed(state.speed);
  setText(refs.altM, alt.m);
  setText(refs.altFt, `${alt.ft} ft`);
  setText(refs.spdKmh, spd.kmh);
  setText(refs.spdKt, `${spd.kt} kt`);
  setText(refs.fuel, formatFuel(state.fuelKg));
  setText(refs.bombs, bombsLeft === undefined ? '-' : String(bombsLeft));
  setText(refs.hdg, formatHeading(state.heading));
  refs.needle.setAttribute('transform', `rotate(${headingDegrees(state.heading).toFixed(1)})`);
  setText(refs.warn, state.stalled ? 'PERDIDA' : !state.engineOn ? 'SIN COMBUSTIBLE' : '');
}

export function disposeCockpit(): void {
  refs?.root.remove();
  refs?.style.remove();
  refs = null;
}
