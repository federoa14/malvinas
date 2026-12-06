/** Texto fijo de los créditos finales: homenaje. No modificar. */
export const CREDITS_TEXT =
  'Respeto, honor y gloria para cada uno de los 649 soldados argentinos que perdieron la vida en las islas, y para cada uno de quienes perdieron la vida después en el continente.';

const BASE_STYLE = `
#credits{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;
 background:#050505;color:#e8e4d8;z-index:40;padding:24px;box-sizing:border-box;text-align:center}
#credits .credits-text{max-width:34em;margin:0;font:400 clamp(20px,4.2vw,34px)/1.6 Georgia,'Times New Roman',serif;letter-spacing:.01em}
#credits button{margin-top:48px;padding:8px 20px;background:transparent;color:#bdb8a8;border:1px solid #5a574d;
 border-radius:3px;font:15px Georgia,'Times New Roman',serif;cursor:pointer}
#credits button:focus-visible{outline:2px solid #e8e4d8;outline-offset:3px}
`;
const FADE_STYLE = `
@keyframes credits-fade{from{opacity:0}to{opacity:1}}
#credits{animation:credits-fade 4s ease-in both}
`;

let active: (() => void) | null = null;

const prefersReducedMotion = (): boolean => {
  try { return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
};

/**
 * Pantalla de créditos finales: sobria, sin música ni sonido. Devuelve la función de cierre/limpieza.
 * Una segunda llamada reemplaza la anterior (sin apilar).
 */
export function renderCredits(container: HTMLElement = document.body, onClose?: () => void): () => void {
  if (active) active();
  const style = document.createElement('style');
  style.textContent = BASE_STYLE + (prefersReducedMotion() ? '' : FADE_STYLE);
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.id = 'credits';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Créditos');
  const p = document.createElement('p');
  p.className = 'credits-text';
  p.textContent = CREDITS_TEXT;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = 'Continuar (Enter)';
  root.append(p, btn);
  container.appendChild(root);
  btn.focus();

  let done = false;
  const dispose = () => {
    window.removeEventListener('keydown', onKey);
    root.remove();
    style.remove();
    if (active === dispose) active = null;
  };
  const close = () => {
    if (done) return;
    done = true;
    dispose();
    onClose?.();
  };
  function onKey(e: KeyboardEvent) {
    if (e.code !== 'Enter' && e.code !== 'Escape') return;
    e.preventDefault(); e.stopPropagation();
    if (!e.repeat) close();
  }
  btn.addEventListener('click', close);
  window.addEventListener('keydown', onKey);
  active = dispose;
  return dispose;
}
