// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  attachInput, readControls, consumeActions, resetInput, applyDeadzone, gamepadAxes,
  THROTTLE_RATE_PER_S,
} from '../../src/input/controls';

const key = (type: 'keydown' | 'keyup', code: string, extra: KeyboardEventInit = {}) =>
  window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true, ...extra }));

let dispose: () => void;
const setPads = (pads: unknown) => {
  Object.defineProperty(navigator, 'getGamepads', { value: pads, configurable: true, writable: true });
};

beforeEach(() => { resetInput(); setPads(undefined); dispose = attachInput(window); });
afterEach(() => { dispose(); });

describe('teclado', () => {
  it('test_teclado_mapea_a_controles', () => {
    key('keydown', 'ArrowRight'); key('keydown', 'KeyS'); key('keydown', 'KeyE');
    let c = readControls(0.1);
    expect(c.roll).toBe(1);   // roll > 0 = banco a la derecha
    expect(c.pitch).toBe(1);  // S = tirar de la palanca (nariz arriba)
    expect(c.yaw).toBe(1);
    key('keyup', 'ArrowRight'); key('keyup', 'KeyS'); key('keyup', 'KeyE'); key('keydown', 'KeyA'); key('keydown', 'ArrowUp'); key('keydown', 'KeyQ');
    c = readControls(0.1);
    expect(c.roll).toBe(-1);
    expect(c.pitch).toBe(-1);
    expect(c.yaw).toBe(-1);
  });

  it('teclas opuestas se cancelan', () => {
    key('keydown', 'KeyA'); key('keydown', 'KeyD');
    expect(readControls(0.1).roll).toBe(0);
  });

  it('el acelerador persiste y cambia gradualmente', () => {
    const t0 = readControls(0.1).throttle;
    key('keydown', 'ShiftLeft');
    const t1 = readControls(0.1).throttle;
    expect(t1).toBeCloseTo(t0 + THROTTLE_RATE_PER_S * 0.1, 6);
    expect(t1).toBeLessThan(1);
    key('keyup', 'ShiftLeft');
    expect(readControls(0.1).throttle).toBeCloseTo(t1, 6); // persiste
    key('keydown', 'ControlLeft');
    expect(readControls(0.1).throttle).toBeLessThan(t1);
    for (let i = 0; i < 100; i++) readControls(0.1);
    expect(readControls(0.1).throttle).toBe(0);
    key('keyup', 'ControlLeft'); key('keydown', 'ShiftLeft');
    for (let i = 0; i < 100; i++) readControls(0.1);
    expect(readControls(0.1).throttle).toBe(1);
  });

  it('blur limpia las teclas: ninguna se queda pegada', () => {
    key('keydown', 'ArrowLeft');
    expect(readControls(0.1).roll).toBe(-1);
    window.dispatchEvent(new Event('blur'));
    expect(readControls(0.1).roll).toBe(0);
  });

  it('blur pausa una sola vez', () => {
    window.dispatchEvent(new Event('blur'));
    expect(consumeActions().pause).toBe(true);
    expect(consumeActions().pause).toBe(false);
  });

  it('dispose descarta acciones pendientes', () => {
    key('keydown', 'Space');
    dispose();
    dispose = attachInput(window);
    expect(consumeActions().release).toBe(false);
  });

  it('dispose retira los listeners', () => {
    dispose();
    key('keydown', 'ArrowLeft');
    expect(readControls(0.1).roll).toBe(0);
    dispose = attachInput(window);
  });
});

describe('acciones por flanco', () => {
  it('consumeActions devuelve cada pulsacion una sola vez', () => {
    expect(consumeActions()).toEqual({ release: false, toggleCamera: false, pause: false });
    key('keydown', 'Space'); key('keydown', 'KeyC');
    expect(consumeActions()).toEqual({ release: true, toggleCamera: true, pause: false });
    expect(consumeActions()).toEqual({ release: false, toggleCamera: false, pause: false });
  });
  it('soltar y volver a pulsar dispara de nuevo', () => {
    key('keydown', 'Space');
    expect(consumeActions().release).toBe(true);
    key('keyup', 'Space');
    key('keydown', 'Space');
    expect(consumeActions().release).toBe(true);
  });
  it('mantener pulsado (auto-repeat) no repite la accion', () => {
    key('keydown', 'KeyP');
    key('keydown', 'KeyP', { repeat: true });
    expect(consumeActions().pause).toBe(true);
    key('keydown', 'KeyP', { repeat: true });
    expect(consumeActions().pause).toBe(false);
  });
});

describe('joystick', () => {
  const pad = (axes: number[], connected = true, buttons: boolean[] = []) => ({
    connected, axes, buttons: buttons.map((p) => ({ pressed: p, value: p ? 1 : 0 })),
  });

  it('applyDeadzone anula lo pequeno y reescala el resto', () => {
    expect(applyDeadzone(0.1, 0.15)).toBe(0);
    expect(applyDeadzone(-0.1, 0.15)).toBe(0);
    expect(applyDeadzone(1, 0.15)).toBe(1);
    expect(applyDeadzone(-1, 0.15)).toBe(-1);
    expect(applyDeadzone(0.575, 0.15)).toBeCloseTo(0.5, 6);
    expect(applyDeadzone(NaN, 0.15)).toBe(0);
  });

  it('gamepadAxes mapea ejes y tolera ejes ausentes', () => {
    const a = gamepadAxes(pad([1, 1]) as unknown as Gamepad);
    expect(a.roll).toBe(1); expect(a.pitch).toBe(1); expect(a.yaw).toBe(0); expect(a.throttleRate).toBe(0);
    const b = gamepadAxes(pad([0, 0, 0, -1]) as unknown as Gamepad);
    expect(b.throttleRate).toBe(1);
  });

  it('el joystick se suma al teclado', () => {
    setPads(() => [pad([0.8, 0, 0, 1])]);
    key('keydown', 'KeyD');
    const c = readControls(0.1);
    expect(c.roll).toBe(1); // clamp
    setPads(() => [pad([-1, 0.5, 0, 1])]);
    const d = readControls(0.1);
    expect(d.pitch).toBeGreaterThan(0.3);
  });

  it('test_joystick_desconectado_no_rompe', () => {
    // sin API
    setPads(undefined);
    key('keydown', 'KeyD');
    expect(readControls(0.1).roll).toBe(1);
    // API sin pads / pad nulo / pad desconectado
    for (const list of [[], [null], [pad([1, 1, 1, 1], false)]]) {
      setPads(() => list);
      expect(readControls(0.1).roll).toBe(1);
    }
    // API que lanza
    setPads(() => { throw new Error('boom'); });
    expect(readControls(0.1).roll).toBe(1);
  });

  it('desconexion en pleno vuelo: el teclado sigue y el acelerador se conserva', () => {
    setPads(() => [pad([0, 0, 0, -1])]);
    const t = readControls(0.1).throttle;
    expect(t).toBeCloseTo(0.5 + THROTTLE_RATE_PER_S * 0.1, 6);
    setPads(() => [null]);
    key('keydown', 'ArrowLeft');
    const c = readControls(0.1);
    expect(c.roll).toBe(-1);
    expect(c.throttle).toBeCloseTo(t, 6);
  });

  it('el acelerador por teclado sigue funcionando con un mando conectado', () => {
    setPads(() => [pad([0, 0, 0, 0])]);
    const t0 = readControls(0.1).throttle;
    key('keydown', 'ShiftLeft');
    expect(readControls(0.1).throttle).toBeCloseTo(t0 + THROTTLE_RATE_PER_S * 0.1, 6);
  });

  it('conectar un mando con el eje de acelerador en reposo (0) no cambia el acelerador', () => {
    const t0 = readControls(0.1).throttle;
    setPads(() => [pad([0, 0, 0, 0])]);
    expect(readControls(0.1).throttle).toBe(t0);
    expect(readControls(0.1).throttle).toBe(t0);
  });

  it('el eje del mando cambia el acelerador al ritmo escalado por dt', () => {
    const t0 = readControls(0.1).throttle;
    setPads(() => [pad([0, 0, 0, -1])]); // adelante
    expect(readControls(0.1).throttle).toBeCloseTo(t0 + THROTTLE_RATE_PER_S * 0.1, 6);
    const t1 = readControls(0.2).throttle;
    expect(t1).toBeCloseTo(t0 + THROTTLE_RATE_PER_S * 0.3, 6);
    setPads(() => [pad([0, 0, 0, 1])]); // atras
    expect(readControls(0.2).throttle).toBeCloseTo(t1 - THROTTLE_RATE_PER_S * 0.2, 6);
  });

  it('botones del joystick disparan acciones', () => {
    setPads(() => [pad([0, 0], true, [false])]);
    readControls(0.1);
    setPads(() => [pad([0, 0], true, [true])]);
    readControls(0.1);
    expect(consumeActions().release).toBe(true);
    readControls(0.1); // sigue pulsado: sin flanco nuevo
    expect(consumeActions().release).toBe(false);
  });

  it('un boton ya pulsado al conectar el mando no dispara', () => {
    setPads(() => [pad([0, 0], true, [true])]);
    readControls(0.1);
    expect(consumeActions().release).toBe(false);
  });
});
