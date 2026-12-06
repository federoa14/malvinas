/**
 * Alarma sobria sintetizada con Web Audio (sin recursos externos).
 * Segura sin AudioContext (jsdom, navegadores sin audio): el estado logico se mantiene y no suena nada.
 */
export interface Alarm {
  start(): void;
  stop(): void;
  setMuted(muted: boolean): void;
  isPlaying(): boolean;
  isMuted(): boolean;
}

type CtxFactory = () => AudioContext | null;

const defaultCtx: CtxFactory = () => {
  const C = (globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext });
  const Ctor = C.AudioContext ?? C.webkitAudioContext;
  return Ctor ? new Ctor() : null;
};

const LOW_HZ = 620;
const HIGH_HZ = 820;
const PERIOD_S = 0.9;
const VOLUME = 0.12;

export function createAlarm(getCtx: CtxFactory = defaultCtx): Alarm {
  let playing = false;
  let muted = false;
  let ctx: AudioContext | null = null;
  let osc: OscillatorNode | null = null;
  let gain: GainNode | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  const level = () => { if (gain) gain.gain.value = muted ? 0 : VOLUME; };

  function teardown(): void {
    if (timer !== null) { clearInterval(timer); timer = null; }
    try { osc?.stop(); } catch { /* ya detenido */ }
    try { osc?.disconnect(); } catch { /* ya desconectado */ }
    try { gain?.disconnect(); } catch { /* ya desconectado */ }
    osc = null; gain = null;
  }

  /** Reanuda un contexto suspendido (politica de autoplay); un rechazo se ignora y queda en silencio. */
  function resume(): void {
    try {
      if (!ctx || (ctx.state && ctx.state !== 'suspended' && ctx.state !== 'interrupted')) return;
      const p = ctx.resume?.();
      if (p && typeof p.catch === 'function') p.catch(() => { /* silencioso */ });
    } catch { /* silencioso */ }
  }

  return {
    start() {
      if (playing) { resume(); return; }
      playing = true;
      try {
        ctx ??= getCtx();
        if (!ctx) return;
        resume();
        osc = ctx.createOscillator();
        gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = LOW_HZ;
        osc.connect(gain);
        gain.connect(ctx.destination);
        level();
        osc.start();
        let high = false;
        timer = setInterval(() => {
          high = !high;
          if (osc) osc.frequency.value = high ? HIGH_HZ : LOW_HZ;
        }, (PERIOD_S / 2) * 1000);
      } catch { teardown(); /* el juego sigue en silencio */ }
    },
    stop() {
      if (!playing) return;
      playing = false;
      teardown();
    },
    setMuted(m) { muted = m; level(); },
    isPlaying: () => playing,
    isMuted: () => muted,
  };
}
