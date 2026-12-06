// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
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

const stepsOf = () => loadGameData().scramble.steps;
const inputFor = (kind: string): ScrambleInput => (kind === 'hold' ? HOLD : CONFIRM);

/** Completa la secuencia con la entrada adecuada a cada paso; registra los ids visitados. */
function run(s = startAlistamiento(), visited: string[] = []) {
  for (let i = 0; i < 1000 && !s.complete; i++) {
    const st = currentStep(s)!;
    if (visited[visited.length - 1] !== st.id) visited.push(st.id);
    s = stepScramble(s, inputFor(st.kind), 0.5);
  }
  return s;
}

describe('secuencia de alistamiento', () => {
  it('test_no_se_puede_despegar_sin_completar_secuencia', () => {
    let s = startAlistamiento();
    expect(canTakeoff(s)).toBe(false);
    for (let i = 0; i < 100; i++) s = stepScramble(s, NONE, 1);
    expect(s.stepIndex).toBe(0);
    // en cada paso intermedio, derivado de avanzar de verdad, no se puede despegar
    const n = stepsOf().length;
    s = startAlistamiento();
    for (let k = 0; k < n; k++) {
      expect(canTakeoff(s)).toBe(false);
      expect(applyScrambleToMission(newMission(loadGameData().mission), s).scrambleDone).toBe(false);
      s = stepScramble(s, inputFor(currentStep(s)!.kind), 1000);
    }
    expect(canTakeoff(s)).toBe(true);
  });

  it('test_secuencia_completa_termina_en_despegue', () => {
    const visited: string[] = [];
    const s = run(startAlistamiento(), visited);
    expect(visited).toEqual(stepsOf().map(x => x.id)); // todos los pasos, en orden
    expect(s.complete).toBe(true);
    expect(canTakeoff(s)).toBe(true);
    expect(currentStep(s)).toBeNull();
    const m = newMission(loadGameData().mission);
    expect(applyScrambleToMission(m, s).scrambleDone).toBe(true);
    expect(m.scrambleDone).toBe(false);
    expect(stepScramble(s, NONE, 1)).toEqual(s);
    expect(stepScramble(s, HOLD, 1).complete).toBe(true);
  });

  it('en CADA paso: sin entrada nunca avanza; la entrada del otro tipo tampoco', () => {
    const steps = stepsOf();
    expect(steps.some(x => x.kind === 'press') && steps.some(x => x.kind === 'hold')).toBe(true);
    let s = startAlistamiento();
    for (let k = 0; k < steps.length; k++) {
      const st = currentStep(s)!;
      expect(st.id).toBe(steps[k].id);
      const wrong = st.kind === 'press' ? HOLD : CONFIRM;
      for (let i = 0; i < 20; i++) {
        const t = stepScramble(stepScramble(s, NONE, 100), wrong, 100);
        expect(t.stepIndex).toBe(s.stepIndex);
        expect(t.complete).toBe(false);
        expect(t.progress).toBe(0);
      }
      s = stepScramble(s, inputFor(st.kind), 1000);
    }
    expect(s.complete).toBe(true);
  });

  it('un dt enorme avanza exactamente un paso por llamada', () => {
    let s = startAlistamiento();
    for (let k = 1; k < stepsOf().length; k++) {
      s = stepScramble(s, inputFor(currentStep(s)!.kind), 1000);
      expect(s.stepIndex).toBe(k);
      expect(s.complete).toBe(false);
    }
  });

  it('progreso siempre en [0,1] en una corrida aleatoria', () => {
    let seed = 12345;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
    let s = startAlistamiento();
    let prevIdx = 0;
    for (let i = 0; i < 5000 && !s.complete; i++) {
      s = stepScramble(s, { confirm: rnd() < 0.2, advance: rnd() < 0.5 }, rnd() * 0.7 - 0.1);
      expect(s.progress).toBeGreaterThanOrEqual(0);
      expect(s.progress).toBeLessThanOrEqual(1);
      expect(s.stepIndex - prevIdx).toBeLessThanOrEqual(1);
      prevIdx = s.stepIndex;
    }
    expect(s.complete).toBe(true);
  });

  it('confirm es un flanco: un solo confirm avanza un solo paso aunque sea un dt largo', () => {
    let s = startAlistamiento();
    s = stepScramble(s, CONFIRM, 1000);
    expect(s.stepIndex).toBe(1);
  });

  it('lista de pasos vacia lanza (fail-safe)', () => {
    expect(() => startAlistamiento([])).toThrow();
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
    const s = startAlistamiento();
    expect(alarmActive(s)).toBe(true);
    expect(alarmActive(run(s))).toBe(false);
  });
});

function fakeCtx(opts: { resume?: () => Promise<void>; state?: string } = {}) {
  const log = { oscs: [] as any[], gains: [] as any[], resume: 0 };
  const ctx: any = {
    state: opts.state ?? 'running',
    destination: {},
    resume() { log.resume++; return opts.resume ? opts.resume() : Promise.resolve(); },
    createOscillator() {
      const o: any = { type: '', frequency: { value: 0 }, started: 0, stopped: 0, disconnected: 0,
        connect() {}, start() { o.started++; }, stop() { o.stopped++; }, disconnect() { o.disconnected++; } };
      log.oscs.push(o); return o;
    },
    createGain() {
      const g: any = { gain: { value: -1 }, disconnected: 0, connect() {}, disconnect() { g.disconnected++; } };
      log.gains.push(g); return g;
    },
  };
  return { ctx: ctx as AudioContext, log };
}

describe('alarma', () => {
  it('test_alarma_segura_sin_audiocontext', () => {
    const a = createAlarm(() => null);
    expect(() => a.start()).not.toThrow();
    expect(a.isPlaying()).toBe(true);
    expect(() => a.stop()).not.toThrow();
    expect(a.isPlaying()).toBe(false);
    expect(() => createAlarm().start()).not.toThrow();
  });
  it('maquina de estados start/stop/mute e idempotencia', () => {
    const a = createAlarm(() => null);
    a.start(); a.start();
    expect(a.isPlaying()).toBe(true);
    a.setMuted(true);
    expect(a.isMuted()).toBe(true);
    a.stop(); a.stop();
    expect(a.isPlaying()).toBe(false);
  });
  it('un constructor que lanza deja el juego en silencio', () => {
    const a = createAlarm(() => { throw new Error('boom'); });
    expect(() => a.start()).not.toThrow();
    expect(a.isPlaying()).toBe(true);
    expect(() => a.stop()).not.toThrow();
  });

  describe('con AudioContext simulado', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    it('start dos veces crea un solo oscilador y llama a resume', () => {
      const { ctx, log } = fakeCtx({ state: 'suspended' });
      const a = createAlarm(() => ctx);
      a.start(); a.start();
      expect(log.oscs.length).toBe(1);
      expect(log.oscs[0].started).toBe(1);
      expect(log.resume).toBeGreaterThanOrEqual(1);
    });
    it('stop detiene y desconecta oscilador y ganancia y limpia el intervalo', () => {
      const { ctx, log } = fakeCtx();
      const a = createAlarm(() => ctx);
      a.start();
      expect(vi.getTimerCount()).toBe(1);
      a.stop();
      expect(log.oscs[0].stopped).toBe(1);
      expect(log.oscs[0].disconnected).toBe(1);
      expect(log.gains[0].disconnected).toBe(1);
      expect(vi.getTimerCount()).toBe(0);
    });
    it('ciclo stop/start crea un oscilador nuevo y alterna la frecuencia', () => {
      const { ctx, log } = fakeCtx();
      const a = createAlarm(() => ctx);
      a.start();
      const f0 = log.oscs[0].frequency.value;
      vi.advanceTimersByTime(500);
      expect(log.oscs[0].frequency.value).not.toBe(f0);
      a.stop(); a.start();
      expect(log.oscs.length).toBe(2);
      expect(log.oscs[1].started).toBe(1);
      a.stop();
    });
    it('mute pone la ganancia a 0 y unmute la restaura', () => {
      const { ctx, log } = fakeCtx();
      const a = createAlarm(() => ctx);
      a.start();
      const vol = log.gains[0].gain.value;
      expect(vol).toBeGreaterThan(0);
      a.setMuted(true);
      expect(log.gains[0].gain.value).toBe(0);
      a.setMuted(false);
      expect(log.gains[0].gain.value).toBe(vol);
      a.stop();
      a.setMuted(true); // sin ganancia: no lanza
    });
    it('arrancar muteado crea la ganancia en 0', () => {
      const { ctx, log } = fakeCtx();
      const a = createAlarm(() => ctx);
      a.setMuted(true); a.start();
      expect(log.gains[0].gain.value).toBe(0);
    });
    it('resume rechazado se captura (sin promesa sin manejar) y sigue en modo silencioso', async () => {
      const rejected = Promise.reject(new Error('no'));
      const catchSpy = vi.spyOn(rejected, 'catch');
      const { ctx } = fakeCtx({ state: 'suspended', resume: () => rejected });
      const a = createAlarm(() => ctx);
      expect(() => a.start()).not.toThrow();
      expect(catchSpy).toHaveBeenCalledTimes(1);
      await rejected.catch(() => {}); // vacia la cola; si start no hubiera capturado, vitest reportaria el rechazo
      expect(a.isPlaying()).toBe(true);
    });
    it('reintenta resume en el siguiente start si sigue suspendido', () => {
      const { ctx, log } = fakeCtx({ state: 'suspended' });
      const a = createAlarm(() => ctx);
      a.start();
      const n = log.resume;
      a.stop(); a.start();
      expect(log.resume).toBeGreaterThan(n);
      const m = log.resume;
      a.start(); // ya sonando pero aun suspendido: reintenta
      expect(log.resume).toBeGreaterThan(m);
    });
    it('no llama a resume si el contexto ya esta en marcha', () => {
      const { ctx, log } = fakeCtx({ state: 'running' });
      createAlarm(() => ctx).start();
      expect(log.resume).toBe(0);
    });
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
  it('es un dialogo modal con foco en el boton y Enter se ignora al repetir', () => {
    let n = 0;
    renderBriefing(buildBriefing(loadGameData()), () => n++);
    const root = document.getElementById('briefing')!;
    expect(root.getAttribute('role')).toBe('dialog');
    expect(root.getAttribute('aria-modal')).toBe('true');
    expect(document.activeElement).toBe(root.querySelector('button'));
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', repeat: true }));
    expect(n).toBe(0);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter' }));
    expect(n).toBe(1);
  });
  it('reconocer el briefing pone briefingDone sin mutar', () => {
    const m = newMission(loadGameData().mission);
    expect(acknowledgeBriefing(m).briefingDone).toBe(true);
    expect(m.briefingDone).toBe(false);
  });
});
