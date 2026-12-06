import type { Controls } from '../sim/flight';

/**
 * Teclado (por defecto):
 *   Cabeceo   W / ArrowUp = picar (nariz abajo, pitch -1); S / ArrowDown = tirar (nariz arriba, pitch +1)
 *   Alabeo    A / ArrowLeft = izquierda (roll -1); D / ArrowRight = derecha (roll +1)
 *   Guinada   Q = izquierda, E = derecha
 *   Motor     Shift / R = sube; Ctrl / F = baja (gradual, el valor persiste)
 *   Acciones  Space = soltar bomba, C = cambiar camara, P = pausa
 * Joystick (Gamepad API, opcional): ejes 0 alabeo, 1 cabeceo (atras = +), 2 guinada,
 * 3 acelerador (adelante = sube, atras = baja; como velocidad de cambio, igual que las teclas); boton 0 = soltar, 1 = camara, 9 = pausa.
 */
export const HELP_TEXT =
  'W/S cabeceo · A/D alabeo · Q/E guinada · Shift/Ctrl motor · Espacio soltar · C camara · P pausa';

export const THROTTLE_RATE_PER_S = 0.5;
export const GAMEPAD_DEADZONE = 0.15;

export interface Actions { release: boolean; toggleCamera: boolean; pause: boolean }

const KEY_ACTIONS: Record<string, keyof Actions> = { Space: 'release', KeyC: 'toggleCamera', KeyP: 'pause' };
const BUTTON_ACTIONS: Record<number, keyof Actions> = { 0: 'release', 1: 'toggleCamera', 9: 'pause' };
const PREVENT = new Set([
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space',
  'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight',
]);

const pressed = new Set<string>();
let throttle = 0.5;
let pending: Actions = { release: false, toggleCamera: false, pause: false };
const padButtonsDown = new Set<number>();
let padWasPresent = false;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function resetInput(): void {
  pressed.clear();
  padButtonsDown.clear();
  padWasPresent = false;
  throttle = 0.5;
  pending = { release: false, toggleCamera: false, pause: false };
}

/** Zona muerta con reescalado: [-dz, dz] -> 0, +-1 -> +-1. */
export function applyDeadzone(v: number, dz: number): number {
  if (!Number.isFinite(v)) return 0;
  const a = Math.abs(v);
  if (a <= dz) return 0;
  return Math.sign(v) * Math.min(1, (a - dz) / (1 - dz));
}

/** throttleRate: -1..1 (adelante = +1), velocidad de cambio del acelerador, no valor absoluto. */
export interface PadAxes { roll: number; pitch: number; yaw: number; throttleRate: number }

/** Mapeo puro de un Gamepad a ejes de vuelo. throttleRate es 0 si el mando no tiene eje 3. */
export function gamepadAxes(pad: Gamepad): PadAxes {
  const ax = (i: number) => (i < pad.axes.length ? applyDeadzone(pad.axes[i], GAMEPAD_DEADZONE) : 0);
  return { roll: ax(0), pitch: ax(1), yaw: ax(2), throttleRate: 0 - ax(3) };
}

function activePad(): Gamepad | null {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return null;
    const pads = navigator.getGamepads();
    for (const p of Array.from(pads ?? [])) if (p && p.connected) return p;
  } catch { /* mando no disponible: seguimos con teclado */ }
  return null;
}

const axis = (neg: string[], pos: string[]) =>
  (pos.some((k) => pressed.has(k)) ? 1 : 0) - (neg.some((k) => pressed.has(k)) ? 1 : 0);

/** Lee teclado y joystick. dt (s) gobierna la rampa del acelerador. */
export function readControls(dt = 1 / 60): Controls {
  let pitch = axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']);
  let roll = axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']);
  let yaw = axis(['KeyQ'], ['KeyE']);
  let throttleInput = axis(['ControlLeft', 'ControlRight', 'KeyF'], ['ShiftLeft', 'ShiftRight', 'KeyR']);

  const pad = activePad();
  if (pad) {
    const a = gamepadAxes(pad);
    roll = clamp(roll + a.roll, -1, 1);
    pitch = clamp(pitch + a.pitch, -1, 1);
    yaw = clamp(yaw + a.yaw, -1, 1);
    throttleInput = clamp(throttleInput + a.throttleRate, -1, 1);
    for (const [i, act] of Object.entries(BUTTON_ACTIONS)) {
      const down = !!pad.buttons[Number(i)]?.pressed;
      // Al aparecer el mando, un boton ya pulsado no dispara: solo se siembra el estado.
      if (down && padWasPresent && !padButtonsDown.has(Number(i))) pending[act] = true;
      if (down) padButtonsDown.add(Number(i)); else padButtonsDown.delete(Number(i));
    }
  } else {
    padButtonsDown.clear();
  }
  padWasPresent = pad !== null;
  throttle = clamp(throttle + throttleInput * THROTTLE_RATE_PER_S * dt, 0, 1);
  return { pitch, roll, yaw, throttle };
}

/** Acciones por flanco: cada pulsacion se devuelve una sola vez. */
export function consumeActions(): Actions {
  const out = pending;
  pending = { release: false, toggleCamera: false, pause: false };
  return out;
}

/** Engancha listeners de teclado y blur; devuelve la funcion que los retira. */
export function attachInput(target: Window | HTMLElement = window): () => void {
  const onDown = (e: Event) => {
    const k = e as KeyboardEvent;
    if (PREVENT.has(k.code)) k.preventDefault();
    const act = KEY_ACTIONS[k.code];
    if (act && !k.repeat && !pressed.has(k.code)) pending[act] = true;
    pressed.add(k.code);
  };
  const onUp = (e: Event) => { pressed.delete((e as KeyboardEvent).code); };
  const onBlur = () => { pressed.clear(); pending.pause = true; }; // perder el foco pausa
  target.addEventListener('keydown', onDown);
  target.addEventListener('keyup', onUp);
  window.addEventListener('blur', onBlur);
  return () => {
    target.removeEventListener('keydown', onDown);
    target.removeEventListener('keyup', onUp);
    window.removeEventListener('blur', onBlur);
    pressed.clear();
    pending = { release: false, toggleCamera: false, pause: false };
  };
}
