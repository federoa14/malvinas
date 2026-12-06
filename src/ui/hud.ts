import type { Game } from '../game/loop';
import { currentStep } from './scramble';
import type { Guidance } from '../game/guidance';

/** Texto de la linea de estado: fase y escala de tiempo (puro). */
export function hudText(g: Game): string {
  const phase = g.mission.spec.phases.find(p => p.id === g.mission.phase)?.name ?? (g.mission.phase === 'fin' ? 'Fin' : g.mission.phase);
  const scale = g.mission.timeScale > 1 ? ` · tiempo x${g.mission.timeScale}` : '';
  return `${phase}${scale}`;
}

/** Texto del paso de alistamiento actual, o '' fuera del alistamiento (puro). */
export function scrambleText(g: Game): string {
  if (g.mission.phase !== 'alistamiento') return '';
  const step = currentStep(g.scramble);
  if (!step) return '';
  const pct = step.kind === 'hold' ? ` (${Math.round(g.scramble.progress * 100)} %)` : '';
  return `${step.name}: ${step.text}${pct}`;
}

const STYLE = `
#hud{position:fixed;left:12px;top:10px;font:13px/1.4 ui-monospace,Menlo,Consolas,monospace;color:#d8dccf;z-index:12;pointer-events:none;max-width:60ch}
#hud .phase{background:rgba(20,24,20,.7);border:1px solid #5b6252;border-radius:4px;padding:3px 8px;display:inline-block}
#hud .step{margin-top:6px;background:rgba(20,24,20,.82);border:1px solid #5b6252;border-radius:4px;padding:6px 10px;color:#eef0e4}
#hud .step:empty{display:none}
#hud-guide{position:fixed;left:12px;right:12px;top:10px;margin:0 auto;max-width:620px;text-align:center;z-index:12;pointer-events:none}
#hud-guide .instr{background:rgba(20,24,20,.82);border:1px solid #7c836c;border-radius:6px;padding:8px 12px;color:#f4f1e2;font:15px/1.4 ui-monospace,Menlo,Consolas,monospace}
#hud-guide .instr:empty{display:none}
#hud-guide .ro{margin-top:4px;color:#d8dccf;font:12px/1.4 ui-monospace,Menlo,Consolas,monospace;text-shadow:0 0 3px #000,0 0 6px #000}
#hud-cue{position:fixed;left:0;right:0;top:26%;text-align:center;z-index:12;pointer-events:none;font:700 28px ui-monospace,Menlo,Consolas,monospace;letter-spacing:.14em;text-shadow:0 0 4px #000,0 0 10px #000}
#hud-cue.soltar{color:#7cff8a}#hud-cue.muybajo{color:#ffb347;font-size:20px}#hud-cue.apuntar{color:#f4f1e2;font-size:16px;letter-spacing:.04em}
#hud-log{position:fixed;left:12px;bottom:130px;z-index:12;pointer-events:none;font:13px/1.5 ui-monospace,Menlo,Consolas,monospace;color:#f4f1e2;text-shadow:0 0 3px #000,0 0 6px #000}
#hud-damage{position:fixed;right:12px;bottom:12px;z-index:12;pointer-events:none;font:10px ui-monospace,Menlo,Consolas,monospace;color:#c9d4dc;letter-spacing:.12em;text-align:right}
#hud-damage .bar{width:120px;height:8px;border:1px solid #7c836c;background:rgba(20,24,20,.7);margin-top:3px}
#hud-damage .fill{height:100%;background:#d8673a;width:0}
#helpcard{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:40;background:rgba(20,24,20,.94);border:1px solid #7c836c;border-radius:8px;
 padding:18px 22px;max-width:520px;color:#eef0e4;font:14px/1.6 ui-monospace,Menlo,Consolas,monospace}
#helpcard h2{margin:0 0 8px;font-size:17px;font-weight:normal;letter-spacing:.06em}
#helpcard ul{margin:0;padding-left:18px}#helpcard button{margin-top:12px;padding:6px 14px;background:#2b3227;color:#eef0e4;border:1px solid #7c836c;border-radius:4px;font:inherit;cursor:pointer}
#hud-pause{position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:rgba(10,12,10,.45);
 color:#eef0e4;font:18px ui-monospace,Menlo,Consolas,monospace;letter-spacing:.08em;z-index:50;pointer-events:none;text-align:center;padding:16px}
#hud-pause.on{display:flex}
#outcome{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(5,5,5,.88);
 color:#e8e4d8;font:400 clamp(18px,3vw,28px)/1.5 Georgia,'Times New Roman',serif;z-index:35;text-align:center;padding:24px}
`;

export const HELP_LINES = [
  'Motor: Shift sube, Ctrl baja. Para despegar, motor al máximo.',
  'Cabeceo: S o ↓ levanta el morro; W o ↑ lo baja.',
  'Alabeo: A / D (o ← / →). Guiñada: Q / E.',
  'Espacio: soltar bomba. C: cambiar cámara. P o Esc: pausa. H: esta ayuda.',
  'Seguí el texto de arriba: siempre dice qué hacer en cada fase.',
];

interface Refs {
  root: HTMLElement; pause: HTMLElement; phase: HTMLElement; step: HTMLElement; style: HTMLStyleElement;
  guide: HTMLElement; instr: HTMLElement; ro: HTMLElement; cue: HTMLElement; log: HTMLElement; damage: HTMLElement; fill: HTMLElement;
  help: HTMLElement;
}
let helpShownOnce = false;
let helpOpen = false;
/** Messages younger than this many simulated seconds stay on screen. */
export const MESSAGE_TTL_S = 8;

export function toggleHelp(force?: boolean): void {
  helpOpen = force ?? !helpOpen;
  helpShownOnce = true;
  if (refs) refs.help.style.display = helpOpen ? '' : 'none';
}
export const isHelpOpen = (): boolean => helpOpen;
let refs: Refs | null = null;

const setText = (el: HTMLElement, v: string) => { if (el.textContent !== v) el.textContent = v; };

/** Crea el HUD una vez; luego solo actualiza texto. Muestra el aviso de pausa. */
export function renderHud(g: Game, gd?: Guidance): void {
  if (!refs || !refs.root.isConnected) {
    refs?.style.remove();
    const style = document.createElement('style');
    style.textContent = STYLE;
    document.head.appendChild(style);
    const root = document.createElement('div');
    root.id = 'hud';
    root.innerHTML = '<div class="phase"></div><div class="step"></div>';
    const pause = document.createElement('div');
    pause.id = 'hud-pause';
    pause.textContent = 'PAUSA — pulse P para continuar';
    const guide = document.createElement('div');
    guide.id = 'hud-guide';
    guide.innerHTML = '<div class="instr"></div><div class="ro"></div>';
    const cue = document.createElement('div'); cue.id = 'hud-cue';
    const log = document.createElement('div'); log.id = 'hud-log'; log.setAttribute('role', 'status');
    const damage = document.createElement('div'); damage.id = 'hud-damage';
    damage.innerHTML = 'DAÑO<div class="bar"><div class="fill"></div></div>';
    const help = document.createElement('div'); help.id = 'helpcard'; help.setAttribute('role', 'dialog');
    help.innerHTML = `<h2>Cómo se maneja</h2><ul>${HELP_LINES.map(l => `<li>${l}</li>`).join('')}</ul><button type="button">Entendido (H)</button>`;
    (help.querySelector('button') as HTMLElement).addEventListener('click', () => toggleHelp(false));
    help.style.display = helpOpen ? '' : 'none';
    document.body.append(root, guide, cue, log, damage, help, pause);
    refs = {
      root, pause, phase: root.querySelector('.phase') as HTMLElement, step: root.querySelector('.step') as HTMLElement, style,
      guide, instr: guide.querySelector('.instr') as HTMLElement, ro: guide.querySelector('.ro') as HTMLElement, cue, log, damage,
      fill: damage.querySelector('.fill') as HTMLElement, help,
    };
  }
  setText(refs.phase, hudText(g));
  setText(refs.step, scrambleText(g));
  refs.pause.classList.toggle('on', g.paused);
  // The control card opens by itself once, when the takeoff starts; H or its button closes/reopens it.
  if (g.mission.phase === 'despegue' && !helpShownOnce) toggleHelp(true);
  const inFlight = g.mission.phase !== 'briefing' && g.mission.phase !== 'fin';
  setText(refs.instr, gd ? gd.instruction : '');
  setText(refs.ro, gd ? gd.readouts.join('  ·  ') : '');
  const bomb = gd?.bomb;
  const cue = bomb && bomb.cue && bomb.cue !== 'sin-bombas' ? bomb.cue : null;
  setText(refs.cue, cue ? bomb!.text : bomb?.cue === 'sin-bombas' && g.mission.phase === 'ataque' ? bomb.text : '');
  refs.cue.className = cue ? (cue === 'muy-bajo' ? 'muybajo' : cue) : '';
  const recent = g.events.filter(e => g.world.time - e.t <= MESSAGE_TTL_S).slice(-4).map(e => e.text).join('\n');
  if (refs.log.textContent !== recent) { refs.log.textContent = recent; refs.log.style.whiteSpace = 'pre-line'; }
  refs.damage.style.display = inFlight ? '' : 'none';
  refs.fill.style.width = `${Math.min(100, Math.round((g.mission.damage / g.mission.spec.lethalDamage) * 100))}%`;
}

export function disposeHud(): void {
  if (!refs) return;
  refs.root.remove(); refs.pause.remove(); refs.style.remove();
  for (const n of [refs.guide, refs.cue, refs.log, refs.damage, refs.help]) n.remove();
  refs = null;
}

/** Linea sobria de resultado; devuelve una funcion de cierre. Se cierra sola tras ms y con Enter/Escape. */
export function showOutcome(text: string, onDone: () => void, ms = 5000): () => void {
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.appendChild(style);
  const el = document.createElement('div');
  el.id = 'outcome';
  el.setAttribute('role', 'status');
  el.textContent = text;
  document.body.appendChild(el);
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    window.removeEventListener('keydown', onKey);
    el.remove(); style.remove();
    onDone();
  };
  const onKey = (e: KeyboardEvent) => { if (e.code === 'Enter' || e.code === 'Escape') { e.preventDefault(); finish(); } };
  const timer = setTimeout(finish, ms);
  window.addEventListener('keydown', onKey);
  return finish;
}
