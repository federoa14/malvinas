import { loadGameData } from '../data/load';
import type { ScrambleStepSpec } from '../data/schema';
import type { MissionState } from '../mission/state';

/**
 * Secuencia de alistamiento (alerta, correr al avion, subir, puesta en marcha abreviada).
 * Pasos, textos y duraciones salen de data/scramble.json (verified:false): son PROVISIONALES.
 * Todo es logica pura: sin DOM ni audio.
 */
export interface ScrambleInput {
  /** Pulsacion (flanco) de confirmacion: avanza un paso de tipo 'press'. */
  confirm: boolean;
  /** Tecla mantenida: hace progresar un paso de tipo 'hold'. */
  advance: boolean;
}

export interface ScrambleState {
  steps: ScrambleStepSpec[];
  stepIndex: number;
  /** Progreso 0..1 dentro del paso actual. */
  progress: number;
  /** Segundos totales de secuencia con dt valido. */
  elapsedS: number;
  complete: boolean;
}

/** Lanza si no hay pasos: una secuencia vacia nunca debe contar como completada. */
export function startAlistamiento(steps: ScrambleStepSpec[] = loadGameData().scramble.steps): ScrambleState {
  if (steps.length === 0) throw new Error('alistamiento: la lista de pasos esta vacia');
  return { steps, stepIndex: 0, progress: 0, elapsedS: 0, complete: false };
}

export function currentStep(s: ScrambleState): ScrambleStepSpec | null {
  return s.complete ? null : s.steps[s.stepIndex] ?? null;
}

function next(s: ScrambleState): ScrambleState {
  const stepIndex = s.stepIndex + 1;
  return { ...s, stepIndex, progress: 0, complete: stepIndex >= s.steps.length };
}

/**
 * Avanza como mucho UN paso por llamada. `input.confirm` debe ser un flanco (una pulsacion): el
 * llamador lo activa solo en el frame del keydown (sin e.repeat), no mientras la tecla sigue pulsada.
 */
export function stepScramble(s: ScrambleState, input: ScrambleInput, dt: number): ScrambleState {
  if (s.complete || !Number.isFinite(dt) || dt <= 0) return s;
  const step = s.steps[s.stepIndex];
  if (!step) return s;
  const base = { ...s, elapsedS: s.elapsedS + dt };
  if (step.kind === 'press') return input.confirm ? next(base) : base;
  if (!input.advance) return base;
  const progress = Math.min(1, base.progress + dt / step.durationS);
  return progress >= 1 ? next(base) : { ...base, progress };
}

/** El despegue solo es posible con la secuencia completa. */
export const canTakeoff = (s: ScrambleState): boolean => s.complete;

/** La alarma suena mientras el paso actual lo indique. */
export const alarmActive = (s: ScrambleState): boolean => currentStep(s)?.alarm === true;

/** Traduce el estado final a la bandera de mision; no muta ni toca otra cosa. */
export function applyScrambleToMission(m: MissionState, s: ScrambleState): MissionState {
  return canTakeoff(s) && !m.scrambleDone ? { ...m, scrambleDone: true } : m;
}
