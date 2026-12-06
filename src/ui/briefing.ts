import type { GameData } from '../data/schema';
import { HELP_TEXT } from '../input/controls';
import type { MissionState } from '../mission/state';

/** Marca el briefing como reconocido (puro, sin mutar). */
export const acknowledgeBriefing = (m: MissionState): MissionState =>
  m.briefingDone ? m : { ...m, briefingDone: true };

export const PROVISIONAL_NOTICE = 'Procedimiento provisional — pendiente de verificación histórica';

export interface BriefingContent {
  title: string;
  objective: string;
  compositeNotice: string;
  provisionalNotice: string;
  controls: string;
  acknowledgeLabel: string;
  /** 'Cómo jugar': the mission sequence and keys, numbers from the data. */
  howTo: string[];
}

/** Modelo puro del briefing a partir de los datos. */
export function buildBriefing(data: GameData): BriefingContent {
  const b = data.scramble.briefing;
  return {
    title: b.title,
    objective: b.objective,
    compositeNotice: b.notice,
    provisionalNotice: data.scramble.verified ? '' : PROVISIONAL_NOTICE,
    controls: HELP_TEXT,
    acknowledgeLabel: 'Entendido (Enter)',
    howTo: [
      'Alistamiento: seguí los pasos en pantalla (Enter y Espacio mantenido).',
      `Despegue: motor al máximo (Shift) hasta ${Math.round(data.mission.takeoff.rotateSpeedMs * 3.6)} km/h, levantá el morro con S y subí.`,
      'Reabastecimiento (opcional): acercate al reabastecedor, rombo amarillo, y igualá su velocidad.',
      'Ingreso: seguí la flecha y el rumbo hacia San Carlos; bajá cerca del mar.',
      'Ataque: llevá el círculo sobre un buque; con SOLTAR en pantalla, Espacio.',
      'Regreso: volvé a Río Gallegos, tocá la pista despacio y frená con Ctrl.',
    ],
  };
}

const STYLE = `
#briefing{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(10,12,10,.92);
 color:#d8dccf;font:14px/1.5 ui-monospace,Menlo,Consolas,monospace;z-index:30}
#briefing .panel{max-width:560px;padding:24px 28px;border:1px solid #5b6252;background:#1a1e19;border-radius:6px}
#briefing h1{font-size:20px;margin:0 0 12px;color:#eef0e4;font-weight:normal;letter-spacing:.06em}
#briefing h2.how{font-size:14px;margin:12px 0 4px;color:#eef0e4;font-weight:normal;letter-spacing:.06em}
#briefing ol{margin:0;padding-left:20px;font-size:13px;color:#d8dccf}
#briefing .panel{max-height:92vh;overflow:auto}
#briefing .note{color:#9aa08c;font-size:12px;margin-top:10px}
#briefing .prov{color:#c9a86a;font-size:12px;margin-top:6px}
#briefing button{margin-top:16px;padding:6px 14px;background:#2b3227;color:#eef0e4;border:1px solid #5b6252;border-radius:4px;font:inherit;cursor:pointer}
`;

interface Refs {
  root: HTMLElement; style: HTMLStyleElement; onKey: (e: KeyboardEvent) => void;
  onAck: () => void;
}
let refs: Refs | null = null;

function build(c: BriefingContent): Refs {
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.appendChild(style);
  const root = document.createElement('div');
  root.id = 'briefing';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', c.title);
  const panel = document.createElement('div');
  panel.className = 'panel';
  const add = (tag: string, cls: string, text: string) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    el.textContent = text;
    panel.appendChild(el);
    return el;
  };
  add('h1', '', c.title);
  add('p', '', c.objective);
  add('p', 'note', c.compositeNotice);
  add('h2', 'how', 'Cómo jugar');
  const ol = document.createElement('ol');
  for (const line of c.howTo) { const li = document.createElement('li'); li.textContent = line; ol.appendChild(li); }
  panel.appendChild(ol);
  add('p', 'note', c.controls);
  if (c.provisionalNotice) add('p', 'prov', c.provisionalNotice);
  const btn = add('button', '', c.acknowledgeLabel) as HTMLButtonElement;
  btn.type = 'button';
  root.appendChild(panel);
  document.body.appendChild(root);
  btn.focus();
  const r: Refs = {
    root, style, onAck: () => {},
    // Enter solo cuenta una vez por pulsacion; el llamador debe llamar a disposeBriefing() al reconocer,
    // antes de empezar el alistamiento, para que este Enter no llegue a la secuencia.
    onKey: (e) => {
      if (e.code !== 'Enter') return;
      e.preventDefault(); e.stopPropagation();
      if (!e.repeat) r.onAck();
    },
  };
  btn.addEventListener('click', () => r.onAck());
  window.addEventListener('keydown', r.onKey);
  return r;
}

/** Construye el briefing una vez; llamadas posteriores solo actualizan el callback. */
export function renderBriefing(content: BriefingContent, onAcknowledge: () => void): void {
  if (!refs || !refs.root.isConnected) { disposeBriefing(); refs = build(content); }
  refs.onAck = onAcknowledge;
}

export function disposeBriefing(): void {
  if (!refs) return;
  window.removeEventListener('keydown', refs.onKey);
  refs.root.remove();
  refs.style.remove();
  refs = null;
}
