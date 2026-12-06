// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { loadGameData } from '../../src/data/load';
import {
  startAlistamiento, stepScramble, canTakeoff, alarmActive, currentStep, applyScrambleToMission,
  type ScrambleInput,
} from '../../src/ui/scramble';
import { newMission } from '../../src/mission/state';
import { createAlarm } from '../../src/ui/alarm';
import { buildBriefing, acknowledgeBriefing, renderBriefing, disposeBriefing } from '../../src/ui/briefing';

const NONE: ScrambleInput = { confirm: false, advance: false };
const CONFIRM: ScrambleInput = { confirm: true, advance: false };
const HOLD: ScrambleInput = { confirm: false, advance: true };

/** Completa la secuencia con la entrada adecuada a cada paso. */
function complete(s = startAlistamiento()) {
  for (let i = 0; i < 1000 && !s.complete; i++) {
    s = stepScramble(s, currentStep(s)!.kind === 'hold' ? HOLD : CONFIRM, 0.5);
  }
  return s;
}

describe('secuencia de alistamiento', () => {
  it('test_no_se_puede_despegar_sin_completar_secuencia', () => {
    let s = startAlistamiento();
    expect(canTakeoff(s)).toBe(false);
    // sin entrada nunca avanza, por mucho tiempo que pase
    for (let i = 0; i < 100; i++) s = stepScramble(s, NONE, 1);
    expect(s.stepIndex).toBe(0);
    expect(canTakeoff(s)).toBe(false);
    // confirmar no salta pasos de tecla mantenida
    s = stepScramble(s, CONFIRM, 0.1); // acusa alerta
    expect(currentStep(s)!.kind).toBe('hold');
    for (let i = 0; i < 50; i++) s = stepScramble(s, CONFIRM, 1);
    expect(currentStep(s)!.id).toBe('correr');
    // a mitad de secuencia aun no se puede
    s = complete(s);
    s = { ...s, complete: false, stepIndex: s.steps.length - 1 };
    expect(canTakeoff(s)).toBe(false);
    // la mision no recibe el flag
    const m = newMission(loadGameData().mission);
    expect(applyScrambleToMission(m, s).scrambleDone).toBe(false);
  });

  it('test_secuencia_completa_termina_en_despegue', () => {
    const s = complete();
    expect(s.complete).toBe(true);
    expect(canTakeoff(s)).toBe(true);
    expect(currentStep(s)).toBeNull();
    const m = newMission(loadGameData().mission);
    const m2 = applyScrambleToMission(m, s);
    expect(m2.scrambleDone).toBe(true);
    expect(m.scrambleDone).toBe(false); // sin mutar
    // pegajoso: nada la revierte
    expect(stepScramble(s, NONE, 1)).toEqual(s);
    expect(stepScramble(s, HOLD, 1).complete).toBe(true);
  });

  it('tecla mantenida: progreso proporcional y se pausa al soltar', () => {
    let s = stepScramble(startAlistamiento(), CONFIRM, 0.1);
    const dur = currentStep(s)!.durationS;
    s = stepScramble(s, HOLD, dur / 2);
    expect(s.progress).toBeCloseTo(0.5, 6);
    s = stepScramble(s, NONE, 10);
    expect(s.progress).toBeCloseTo(0.5, 6);
    s = stepScramble(s, HOLD, dur);
    expect(currentStep(s)!.id).not.toBe('correr');
    expect(s.progress).toBe(0);
  });

  it('dt no positivo o NaN no cambia nada; funcion pura', () => {
    const s = startAlistamiento();
    for (const dt of [0, -1, NaN, Infinity]) expect(stepScramble(s, CONFIRM, dt)).toEqual(s);
    const before = JSON.stringify(s);
    stepScramble(s, CONFIRM, 1);
    expect(JSON.stringify(s)).toBe(before);
  });

  it('la alarma suena solo en los pasos con alarm y no tras completar', () => {
    let s = startAlistamiento();
    expect(alarmActive(s)).toBe(true);
    expect(alarmActive(complete(s))).toBe(false);
    s = complete(s);
    expect(alarmActive(s)).toBe(false);
  });
});

describe('alarma', () => {
  it('test_alarma_segura_sin_audiocontext', () => {
    const a = createAlarm(() => null);
    expect(() => a.start()).not.toThrow();
    expect(a.isPlaying()).toBe(true); // estado logico, silencioso
    expect(() => a.stop()).not.toThrow();
    expect(a.isPlaying()).toBe(false);
    expect(() => createAlarm().start()).not.toThrow(); // jsdom sin AudioContext
  });
  it('maquina de estados start/stop/mute e idempotencia', () => {
    const a = createAlarm(() => null);
    a.start(); a.start();
    expect(a.isPlaying()).toBe(true);
    a.setMuted(true);
    expect(a.isMuted()).toBe(true);
    expect(a.isPlaying()).toBe(true);
    a.stop(); a.stop();
    expect(a.isPlaying()).toBe(false);
  });
  it('un contexto que falla no rompe el juego', () => {
    const a = createAlarm(() => { throw new Error('boom'); });
    expect(() => a.start()).not.toThrow();
    expect(() => a.stop()).not.toThrow();
  });
});

describe('briefing', () => {
  beforeEach(() => { disposeBriefing(); document.body.innerHTML = ''; });
  it('modelo puro: titulo, objetivo, aviso de mision compuesta y controles', () => {
    const c = buildBriefing(loadGameData());
    expect(c.title.length).toBeGreaterThan(0);
    expect(c.objective.length).toBeGreaterThan(0);
    expect(c.compositeNotice).toMatch(/ficticia/i);
    expect(c.provisionalNotice).toBe('Procedimiento provisional — pendiente de verificación histórica');
    expect(c.controls.length).toBeGreaterThan(0);
  });
  it('se construye una vez y el reconocimiento llama al callback', () => {
    const c = buildBriefing(loadGameData());
    let n = 0;
    renderBriefing(c, () => n++);
    const root = document.getElementById('briefing')!;
    const count = root.querySelectorAll('*').length;
    renderBriefing(c, () => n++);
    expect(document.querySelectorAll('#briefing').length).toBe(1);
    expect(document.getElementById('briefing')!.querySelectorAll('*').length).toBe(count);
    (document.querySelector('#briefing button') as HTMLButtonElement).click();
    expect(n).toBe(1);
  });
  it('reconocer el briefing pone briefingDone sin mutar', () => {
    const m = newMission(loadGameData().mission);
    expect(acknowledgeBriefing(m).briefingDone).toBe(true);
    expect(m.briefingDone).toBe(false);
  });
});
