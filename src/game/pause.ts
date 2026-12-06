import { isAlarmActive, setPaused, type Game } from './loop';

export interface AlarmLike { start(): void; stop(): void }

/**
 * Cableado pausa <-> alarma, sin DOM ni WebGL (testable). autoPause (blur, pestana oculta, cambio de tamano)
 * pausa de forma explicita (nunca alterna) y detiene la alarma AL INSTANTE: en una pestana oculta
 * requestAnimationFrame no corre, asi que no se puede esperar al siguiente cuadro. syncAlarm, llamado en cada
 * cuadro (tambien tras la accion de pausa), arranca la alarma solo si corresponde y la detiene si no.
 */
export function createPauseWiring(deps: {
  get(): Game;
  set(g: Game): void;
  alarm: AlarmLike;
  /** Descarta marcas de entrada pendientes (p. ej. el "alternar pausa" que deja el blur en attachInput). */
  clearInput?: () => void;
}): { autoPause(): void; syncAlarm(): void } {
  return {
    autoPause() {
      deps.clearInput?.();
      deps.set(setPaused(deps.get(), true));
      deps.alarm.stop();
    },
    syncAlarm() {
      if (isAlarmActive(deps.get())) deps.alarm.start(); else deps.alarm.stop();
    },
  };
}
