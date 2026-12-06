import type { Game } from '../game/loop';
import { currentStep } from './scramble';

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
#hud-pause{position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:rgba(10,12,10,.45);
 color:#eef0e4;font:18px ui-monospace,Menlo,Consolas,monospace;letter-spacing:.08em;z-index:50;pointer-events:none;text-align:center;padding:16px}
#hud-pause.on{display:flex}
#outcome{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(5,5,5,.88);
 color:#e8e4d8;font:400 clamp(18px,3vw,28px)/1.5 Georgia,'Times New Roman',serif;z-index:35;text-align:center;padding:24px}
`;

interface Refs { root: HTMLElement; pause: HTMLElement; phase: HTMLElement; step: HTMLElement; style: HTMLStyleElement }
let refs: Refs | null = null;

const setText = (el: HTMLElement, v: string) => { if (el.textContent !== v) el.textContent = v; };

/** Crea el HUD una vez; luego solo actualiza texto. Muestra el aviso de pausa. */
export function renderHud(g: Game): void {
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
    document.body.append(root, pause);
    refs = { root, pause, phase: root.querySelector('.phase') as HTMLElement, step: root.querySelector('.step') as HTMLElement, style };
  }
  setText(refs.phase, hudText(g));
  setText(refs.step, scrambleText(g));
  refs.pause.classList.toggle('on', g.paused);
}

export function disposeHud(): void {
  if (!refs) return;
  refs.root.remove(); refs.pause.remove(); refs.style.remove();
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
