import { describe, it, expect } from 'vitest';
import { loadGameData } from '../../src/data/load';
import {
  createGame, tick, neutralInput, acknowledge, setPaused, skipToFlight, isAlarmActive, outcomeLine,
  FIXED_STEP_S, MAX_REAL_DT_S, MAX_STEPS_PER_TICK,
  bombsRemaining, type Game, type TickInput,
} from '../../src/game/loop';
import type { Controls } from '../../src/sim/flight';
import { currentStep } from '../../src/ui/scramble';
import { RIO_GALLEGOS_RUNWAY, heightAt, onRunway } from '../../src/world/terrain';

const data = loadGameData();
const SHIP_HP = data.scenario.gameplay.shipHp;
const BOMB_SHIP_DAMAGE = data.scenario.gameplay.bombShipDamage;
const DT = 1 / 60;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const inp = (controls: Controls = { pitch: 0, roll: 0, yaw: 0, throttle: 0.5 }, extra: Partial<TickInput> = {}): TickInput =>
  ({ ...neutralInput(), controls, ...extra });

/** Briefing acknowledged and scramble driven by its own steps until the takeoff phase. */
function toTakeoff(g0: Game): Game {
  let g = acknowledge(g0);
  g = tick(g, neutralInput(), DT);
  expect(g.mission.phase).toBe('alistamiento');
  for (let i = 0; i < 60 * 60 && g.mission.phase === 'alistamiento'; i++) {
    const step = currentStep(g.scramble);
    // press steps need a one-tick edge; hold steps need the key held
    g = tick(g, inp(undefined, { confirm: step?.kind === 'press', advance: step?.kind === 'hold' }), DT);
  }
  return g;
}

/** Generic scripted autopilot: heading, altitude (or glide gamma) and speed holds. */
function autopilot(g: Game, o: { heading: number; altitude?: number; gamma?: number; throttle?: number; speed?: number }): Controls {
  const f = g.world.flight;
  const err = wrap(o.heading - f.heading);
  const rollTarget = clamp(err * 2, -0.6, 0.6);
  const roll = clamp((rollTarget - f.roll) * 3, -1, 1);
  const gDes = o.gamma ?? clamp(((o.altitude ?? f.position.y) - f.position.y) * 0.01, -0.15, 0.15);
  const nLevel = Math.cos(f.gamma) / Math.max(0.3, Math.cos(f.roll));
  const pitch = clamp((nLevel - 1) / (data.aircraft.a4b.maxLoadFactor - 1) + 3 * (gDes - f.gamma), -1, 1);
  const throttle = o.throttle ?? clamp(((o.speed ?? 200) / data.aircraft.a4b.maxSpeedMs) ** 2 + 0.03 * ((o.speed ?? 200) - f.speed), 0, 1);
  return { pitch, roll, yaw: 0, throttle };
}

function runUntil(g: Game, pred: (g: Game) => boolean, ctl: (g: Game) => TickInput, maxTicks: number): Game {
  for (let i = 0; i < maxTicks && !pred(g); i++) g = tick(g, ctl(g), DT);
  return g;
}

/** Flight at 1x (phase 'ataque'), whatever the spot: the time-scale tests use 'approach' (ingreso, x20). */
const flight1x = (g: Game, spot: 'approach' | 'strait' = 'approach'): Game => {
  const s = skipToFlight(g, spot);
  return { ...s, mission: { ...s.mission, phase: 'ataque', timeScale: 1 } };
};

const teleport = (g: Game, x: number, y: number, z: number, heading: number, speed = 200): Game => ({
  ...g,
  world: { ...g.world, flight: { ...g.world.flight, position: { x, y, z }, prevPosition: undefined, heading, speed, gamma: 0, roll: 0 } },
});

describe('createGame', () => {
  it('jugador en la pista de Rio Gallegos, buques de data/ships.json con velocidad, defensas y reabastecedor', () => {
    const g = createGame(data);
    const p = g.world.flight.position;
    expect(onRunway(p.x, p.z)).toBe(true);
    expect(p.y).toBe(heightAt(p.x, p.z));
    expect(g.world.flight.speed).toBe(0);
    expect(g.mission.phase).toBe('briefing');
    expect(g.world.ships.map(s => s.id)).toEqual(Object.keys(data.missionShips));
    for (const s of g.world.ships) {
      expect(s.hp).toBe(SHIP_HP);
      expect(Math.hypot(s.velocity.x, s.velocity.z)).toBeGreaterThan(0);
      expect(heightAt(s.position.x, s.position.z)).toBeLessThanOrEqual(0); // en el mar
    }
    expect(g.world.defenses.length).toBeGreaterThan(0);
    expect(g.world.tanker?.position.y).toBe(data.refuel.tankerAltitudeM);
    expect(g.world.tanker!.position.x).toBeGreaterThan(RIO_GALLEGOS_RUNWAY.x); // sobre la derrota hacia el objetivo
    expect(g.world.flight.fuelKg).toBeLessThan(data.aircraft.a4b.fuelCapacityKg);
  });
});

describe('tick: tiempo', () => {
  it('un dt real de 5 s avanza como mucho 0.1 s de simulacion', () => {
    const g0 = flight1x(createGame(data));
    const g = tick(g0, inp(), 5);
    const adv = g.world.time - g0.world.time;
    expect(adv).toBeGreaterThan(0);
    expect(adv).toBeLessThanOrEqual(MAX_REAL_DT_S + 1e-9);
    // y el resto no se acumula para el siguiente tick
    const g2 = tick(g, inp(), 0.016);
    expect(g2.world.time - g.world.time).toBeLessThan(0.05);
  });

  it('un dt invalido (NaN, negativo) no avanza nada', () => {
    const g0 = flight1x(createGame(data));
    expect(tick(g0, inp(), NaN).world.time).toBe(g0.world.time);
    expect(tick(g0, inp(), -1).world.time).toBe(g0.world.time);
  });

  it('un juego en pausa no avanza el tiempo; la accion pausa alterna; setPaused no es un alternador', () => {
    let g = flight1x(createGame(data));
    g = setPaused(g, true);
    const before = g;
    for (let i = 0; i < 100; i++) g = tick(g, inp(), 0.1);
    expect(g.world.time).toBe(before.world.time);
    expect(g.world.flight).toEqual(before.world.flight);
    // pausar de nuevo (p. ej. blur estando en pausa) la deja en pausa
    expect(setPaused(g, true).paused).toBe(true);
    // la accion de pausa alterna: reanuda sin saltar el tiempo
    g = tick(g, inp(undefined, { actions: { release: false, toggleCamera: false, pause: true } }), 5);
    expect(g.paused).toBe(false);
    expect(g.world.time - before.world.time).toBeLessThanOrEqual(MAX_REAL_DT_S + 1e-9);
    g = tick(g, inp(undefined, { actions: { release: false, toggleCamera: false, pause: true } }), 1);
    expect(g.paused).toBe(true);
  });

  it('la aceleracion se hace con pasos fijos (x20 en ingreso)', () => {
    const g0 = skipToFlight(createGame(data), 'approach');
    expect(g0.mission.phase).toBe('ingreso');
    const g1 = tick(g0, inp(), 0.1); // la fase avanza a 20x: 0.1 s reales = 2 s simulados
    expect(g1.mission.timeScale).toBe(20);
    expect(g1.world.time - g0.world.time).toBeCloseTo(2, 1);
  });

  it('el numero de pasos por tick esta acotado aunque la escala sea enorme', () => {
    const wild = {
      ...data,
      mission: { ...data.mission, phases: data.mission.phases.map(p => (p.id === 'ingreso' ? { ...p, timeScale: 5000 } : p)) },
    };
    const g0 = skipToFlight(createGame(wild), 'approach');
    const g1 = tick(g0, inp(), 1);
    expect(g1.world.time - g0.world.time).toBeLessThanOrEqual(MAX_STEPS_PER_TICK * FIXED_STEP_S + 1e-9);
    expect(g1.accS).toBeLessThan(FIXED_STEP_S); // el atraso se descarta
  });

  it('cerca de una amenaza la escala vuelve a 1 dentro del mismo tick', () => {
    let g = skipToFlight(createGame(data), 'approach');
    g = teleport(g, -45000, 300, 0, Math.PI / 2, 250); // a 45 km del objetivo, a 36 km del caza: amenaza dentro de 40 km
    g = tick(g, inp(), 0.1);
    expect(g.mission.timeScale).toBe(1);
    expect(g.world.time).toBeLessThan(2); // no se simularon 2 s a x20
  });
});

describe('tick: briefing y alistamiento', () => {
  it('el avion permanece estacionado durante briefing y alistamiento; la alarma suena segun el paso', () => {
    let g = createGame(data);
    const parked = g.world.flight;
    for (let i = 0; i < 120; i++) g = tick(g, inp({ pitch: 1, roll: 1, yaw: 0, throttle: 1 }), DT);
    expect(g.mission.phase).toBe('briefing'); // espera el reconocimiento del briefing
    expect(g.world.flight).toEqual(parked);
    expect(isAlarmActive(g)).toBe(false);

    g = acknowledge(g);
    g = tick(g, inp({ pitch: 1, roll: 1, yaw: 0, throttle: 1 }), DT);
    expect(g.mission.phase).toBe('alistamiento');
    expect(isAlarmActive(g)).toBe(true); // paso 'alerta'
    expect(isAlarmActive(setPaused(g, true))).toBe(false); // en pausa, silencio
    for (let i = 0; i < 120; i++) g = tick(g, inp({ pitch: 1, roll: 1, yaw: 0, throttle: 1 }), DT);
    expect(g.world.flight).toEqual(parked);
    expect(g.mission.phase).toBe('alistamiento'); // sin Enter no avanza
  });

  it('el alistamiento completo libera el despegue y apaga la alarma', () => {
    const g = toTakeoff(createGame(data));
    expect(g.mission.scrambleDone).toBe(true);
    expect(g.mission.phase).toBe('despegue');
    expect(isAlarmActive(g)).toBe(false);
  });

  it('el Enter del briefing no se cuela en el primer paso del alistamiento', () => {
    let g = acknowledge(createGame(data));
    g = tick(g, inp(undefined, { confirm: false }), DT);
    expect(g.scramble.stepIndex).toBe(0);
  });
});

describe('tick: armas', () => {
  const airborneOver = (g: Game, x: number, z: number, y: number, heading: number): Game => {
    const base = skipToFlight(g, 'strait');
    return { ...teleport({ ...base, mission: { ...base.mission, phase: 'ataque' } }, x, y, z, heading, 200), };
  };
  const release = (g: Game) =>
    tick(g, inp(undefined, { actions: { release: true, toggleCamera: false, pause: false } }), DT);

  /** Level pass at 200 m/s ending its ballistic range exactly over the ship. */
  function passAndRelease(altitude: number): Game {
    let g0 = createGame(data);
    g0 = { ...g0, world: { ...g0.world, defenses: [] } };
    const ship = g0.world.ships[2]; // ship_c (transporte)
    const range = 200 * Math.sqrt((2 * altitude) / 9.80665);
    let g = airborneOver(g0, ship.position.x - range, ship.position.z, altitude, Math.PI / 2);
    const fly = (s: Game) => inp(autopilot(s, { heading: Math.PI / 2, altitude, speed: 200 }));
    g = tick(g, { ...fly(g), actions: { release: true, toggleCamera: false, pause: false } }, DT);
    expect(g.stats.bombsDropped).toBe(1);
    expect(g.world.bombs).toHaveLength(1);
    return runUntil(g, s => s.world.bombs.length === 0, fly, 60 * 20);
  }

  it('una bomba armada que cae sobre un buque lo danna y cuenta en el area objetivo', () => {
    const g = passAndRelease(300);
    const ship = g.world.ships[2];
    expect(g.stats.detonations).toBe(1);
    expect(g.stats.shipHits).toBe(1);
    expect(ship.hp).toBe(SHIP_HP - BOMB_SHIP_DAMAGE);
    expect(g.world.ships.filter(s => s.id !== ship.id).every(s => s.hp === SHIP_HP)).toBe(true);
    expect(g.mission.bombsInTarget).toBe(1);
  });

  it('una bomba que cae antes de armarse es una falla (no danna)', () => {
    const g = passAndRelease(20); // cae en ~2 s < 2.5 s de armado
    expect(g.stats.duds).toBe(1);
    expect(g.stats.detonations).toBe(0);
    expect(g.world.ships.every(s => s.hp === SHIP_HP)).toBe(true);
  });

  it('en tierra (sin haber despegado) la accion soltar no hace nada', () => {
    let g = toTakeoff(createGame(data));
    g = release(g);
    expect(g.world.bombs).toHaveLength(0);
  });
});

describe('tick: defensas y dano', () => {
  it('los impactos de las defensas de cada paso se acumulan en el dano de la mision', () => {
    let g = skipToFlight(createGame(data), 'strait');
    g = { ...g, mission: { ...g.mission, phase: 'ataque' } };
    // sobre un buque, a baja altura y dentro del alcance de la artilleria y el misil
    const ship = g.world.ships[0];
    g = teleport(g, ship.position.x - 800, 60, ship.position.z, Math.PI / 2, 150);
    let seen = 0;
    for (let i = 0; i < 60 * 8 && g.mission.phase !== 'fin'; i++) {
      g = tick(g, inp(autopilot(g, { heading: Math.PI / 2, altitude: 60, speed: 150 })), DT);
      seen += (g.world.hits ?? []).filter(h => h.targetId === 'player').reduce((s, h) => s + h.damage, 0);
    }
    expect(seen).toBeGreaterThan(0);
    expect(g.mission.damage).toBeCloseTo(seen, 9);
  });

  it('el caza esta dormido lejos de la zona de amenaza: no persigue desde el inicio', () => {
    let g = skipToFlight(createGame(data), 'approach');
    const h0 = g.world.defenses.find(d => d.id === 'harrier_1')!.position;
    g = teleport(g, -300000, 1500, 0, Math.PI / 2, 200);
    for (let i = 0; i < 120; i++) g = tick(g, inp(autopilot(g, { heading: Math.PI / 2, altitude: 1500 })), DT);
    expect(g.world.defenses.find(d => d.id === 'harrier_1')!.position).toEqual(h0);
  });
});

describe('mision completa', () => {
  it('guion: despega, omite el reabastecimiento, ataca, regresa y aterriza (exito)', () => {
    let g = toTakeoff(createGame(data));
    g = { ...g, world: { ...g.world, defenses: [] } }; // este guion prueba la logica de fases, no la dureza de las defensas

    // 1) despegue real desde la pista
    const rwy = (RIO_GALLEGOS_RUNWAY.headingDeg * Math.PI) / 180;
    g = runUntil(g, s => s.mission.phase !== 'despegue', s => {
      const f = s.world.flight;
      const alt = f.speed < 85 ? f.position.y : f.position.y + 100;
      const c = autopilot(s, { heading: rwy, altitude: alt, throttle: 1 });
      return inp(f.speed < 85 ? { ...c, pitch: 0, roll: 0 } : c);
    }, 60 * 120);
    expect(g.mission.phase).toBe('reabastecimiento');
    expect(g.mission.airborne).toBe(true);
    expect(g.world.flight.fuelKg).toBeGreaterThan(0);

    // 2) la derrota hasta San Carlos se salta por edicion directa del estado (660 km a velocidad real tardaria
    //    una hora de simulacion); el reabastecimiento es opcional y se omite: llegar al radio de ingreso lo salta
    g = teleport(g, -28000, 600, 0, Math.PI / 2, 200);
    g = runUntil(g, s => s.mission.phase === 'ataque', s => inp(autopilot(s, { heading: Math.PI / 2, altitude: 600 })), 60 * 20);
    expect(g.mission.phase).toBe('ataque');
    expect(g.mission.refuelDone).toBe(false);

    // 3) pasada de ataque: baja al nivel del mar y suelta sobre el buque mas cercano con adelanto balistico
    g = teleport(g, -12000, 120, 0, Math.PI / 2, 200);
    let dropped = false;
    g = runUntil(g, s => dropped && s.world.bombs.length === 0, s => {
      const f = s.world.flight;
      const target = s.world.ships[2];
      const hdg = Math.atan2(target.position.x - f.position.x, -(target.position.z - f.position.z));
      const c = autopilot(s, { heading: hdg, altitude: 120, speed: 200 });
      const fall = Math.sqrt((2 * (f.position.y - 0)) / 9.80665);
      const range = f.speed * fall;
      const dist = Math.hypot(target.position.x - f.position.x, target.position.z - f.position.z);
      if (!dropped && dist <= range + 0) {
        dropped = true;
        return inp(c, { actions: { release: true, toggleCamera: false, pause: false } });
      }
      return inp(c);
    }, 60 * 120);
    expect(dropped).toBe(true);
    expect(g.stats.detonations).toBe(1);
    expect(g.stats.shipHits).toBe(1);
    expect(g.mission.bombsInTarget).toBe(1);
    expect(g.mission.phase).not.toBe('fin');

    // 4) egreso: sube y vuela al oeste hasta salir del radio de egreso
    g = runUntil(g, s => s.mission.phase === 'aterrizaje', s => inp(autopilot(s, { heading: -Math.PI / 2, altitude: 700, speed: 200 })), 60 * 600);
    expect(g.mission.phase).toBe('aterrizaje');

    // 5) aproximacion final real a la pista (tambien se coloca por edicion en la final) y toma
    const along = -RIO_GALLEGOS_RUNWAY.lengthM / 2 - 3500;
    const gx = RIO_GALLEGOS_RUNWAY.x + along * Math.sin(rwy);
    const gz = RIO_GALLEGOS_RUNWAY.z - along * Math.cos(rwy);
    g = teleport(g, gx, 20 + 3800 * 0.035, gz, rwy, 90);
    g = {
      ...g,
      world: { ...g.world, flight: { ...g.world.flight, fuelKg: 900, engineOn: true } },
    };
    g = runUntil(g, s => s.mission.phase === 'fin', s => {
      const f = s.world.flight;
      const agl = f.position.y - heightAt(f.position.x, f.position.z);
      if (agl <= 2) return inp({ pitch: 0, roll: 0, yaw: 0, throttle: 0 }); // en tierra: motor al ralenti y frenos
      return inp(autopilot(s, { heading: rwy, gamma: -0.035, speed: 80 }));
    }, 60 * 120);
    expect(g.mission.phase).toBe('fin');
    expect(g.mission.result).toBe('exito');
  }, 120_000);

  it('fracaso: sale del radio de egreso sin haber soltado bombas', () => {
    let g = skipToFlight(createGame(data), 'strait');
    g = { ...g, world: { ...g.world, defenses: [] }, mission: { ...g.mission, phase: 'ataque' } };
    g = teleport(g, -50000, 800, 0, -Math.PI / 2, 200);
    g = runUntil(g, s => s.mission.phase === 'fin', s => inp(autopilot(s, { heading: -Math.PI / 2, altitude: 800 })), 60 * 300);
    expect(g.mission.result).toBe('fracaso');
    expect(outcomeLine('fracaso')).toMatch(/no cumplida/i);
  });

  it('sin combustible lejos de la pista: planea (no termina de golpe) y el impacto decide', () => {
    let g = skipToFlight(createGame(data), 'approach');
    g = { ...g, world: { ...g.world, defenses: [], flight: { ...g.world.flight, fuelKg: 0.05, engineOn: true } } };
    // sin motor el piloto automatico de altitud compensaria con velocidad: se pica suave (planeo)
    const ctl = (s: Game) => s.world.flight.fuelKg <= 0
      ? inp({ pitch: -0.02, roll: 0, yaw: 0, throttle: 0 })
      : inp(autopilot(s, { heading: Math.PI / 2, altitude: 1500, throttle: 1 }));
    g = runUntil(g, s => s.world.flight.fuelKg <= 0, ctl, 60 * 30);
    expect(g.world.flight.fuelKg).toBe(0);
    expect(g.world.flight.engineOn).toBe(false);
    const y0 = g.world.flight.position.y;
    for (let i = 0; i < 30; i++) g = tick(g, ctl(g), DT); // 30 ticks en ingreso (x20) = 10 s simulados
    expect(g.world.time).toBeGreaterThan(0);
    expect(g.mission.phase).not.toBe('fin'); // sigue en vuelo planeando
    expect(g.world.flight.position.y).toBeLessThan(y0);
    g = runUntil(g, s => s.mission.phase === 'fin', ctl, 60 * 900);
    expect(g.mission.result).toBe('derribado'); // el planeo termina contra el mar o el terreno
  });

  it('bombLoad: solo se pueden soltar tantas bombas como lleva; el resto de pulsaciones no hace nada', () => {
    let g = flight1x(createGame(data));
    g = { ...g, world: { ...g.world, defenses: [] } };
    const load = data.scenario.gameplay.bombLoad;
    expect(load).toBeGreaterThan(0);
    for (let i = 0; i < load + 3; i++) {
      g = tick(g, inp(autopilot(g, { heading: Math.PI / 2, altitude: 1500 }), { actions: REL }), DT);
      g = tick(g, inp(autopilot(g, { heading: Math.PI / 2, altitude: 1500 })), DT);
    }
    expect(g.stats.bombsDropped).toBe(load);
    expect(bombsRemaining(g)).toBe(0);
  });

  it('derribado: choque contra el mar', () => {
    let g = skipToFlight(createGame(data), 'strait');
    g = { ...g, world: { ...g.world, defenses: [] } };
    g = runUntil(g, s => s.mission.phase === 'fin', () => inp({ pitch: -1, roll: 0, yaw: 0, throttle: 0.5 }), 60 * 60);
    expect(g.mission.result).toBe('derribado');
    expect(outcomeLine('derribado')).toBeTruthy();
  });

  it('derribado: dano acumulado por las defensas', () => {
    let g = skipToFlight(createGame(data), 'strait');
    g = { ...g, mission: { ...g.mission, phase: 'ataque' } };
    const ship = g.world.ships[0];
    g = teleport(g, ship.position.x - 500, 40, ship.position.z, Math.PI / 2, 60);
    g = { ...g, world: { ...g.world, flight: { ...g.world.flight, speed: 60 } } };
    // circula lento dentro del alcance de todas las defensas hasta que lo derriben
    g = runUntil(g, s => s.mission.phase === 'fin', s => inp(autopilot(s, { heading: Math.PI / 2, altitude: 40, speed: 60 })), 60 * 600);
    expect(g.mission.result).toBe('derribado');
  });

  it('un juego terminado ya no avanza', () => {
    let g = skipToFlight(createGame(data), 'strait');
    g = runUntil(g, s => s.mission.phase === 'fin', () => inp({ pitch: -1, roll: 0, yaw: 0, throttle: 0.5 }), 60 * 60);
    const t = g.world.time;
    expect(tick(g, inp(), 0.1).world.time).toBe(t);
  });
});

const REL = { release: true, toggleCamera: false, pause: false };

describe('acciones por flanco con cuadros cortos (144 y 240 Hz)', () => {
  for (const hz of [144, 240]) {
    it(`soltar bomba a ${hz} Hz tiene efecto exactamente una vez, aunque el cuadro no corra ningun paso`, () => {
      let g = flight1x(createGame(data));
      g = { ...g, world: { ...g.world, defenses: [] } };
      const dt = 1 / hz;
      // el primer tick acumula menos de un paso fijo: sin el latch la pulsacion se perderia
      const g1 = tick(g, inp(undefined, { actions: REL }), dt);
      expect(g1.world.time).toBe(g.world.time); // no corrio ningun paso
      let cur = g1;
      for (let i = 0; i < hz; i++) cur = tick(cur, inp(), dt);
      expect(cur.stats.bombsDropped).toBe(1);
      expect(cur.world.bombs.length + cur.stats.detonations + cur.stats.duds).toBe(1);
    });

    it(`soltar bomba pulsada en cada cuadro (${hz} Hz) cuenta cada pulsacion una vez`, () => {
      let g = flight1x(createGame({ ...data, scenario: { ...data.scenario, gameplay: { ...data.scenario.gameplay, bombLoad: 20 } } }));
      g = { ...g, world: { ...g.world, defenses: [] } };
      const dt = 1 / hz;
      let presses = 0;
      for (let i = 0; i < hz / 2; i++) {
        const press = i % 17 === 0;
        if (press) presses++;
        g = tick(g, inp(undefined, { actions: { ...REL, release: press } }), dt);
      }
      for (let i = 0; i < 10; i++) g = tick(g, inp(), dt);
      expect(g.stats.bombsDropped).toBe(presses);
    });

    it(`la confirmacion del alistamiento a ${hz} Hz avanza exactamente un paso`, () => {
      let g = tick(acknowledge(createGame(data)), neutralInput(), 1 / 60);
      expect(g.mission.phase).toBe('alistamiento');
      const before = g.scramble.stepIndex;
      const dt = 1 / hz;
      const g1 = tick(g, inp(undefined, { confirm: true }), dt);
      expect(g1.scramble.stepIndex).toBe(before); // el cuadro no corrio paso: aun pendiente
      g = g1;
      for (let i = 0; i < hz / 4; i++) g = tick(g, inp(), dt);
      expect(g.scramble.stepIndex).toBe(before + 1);
    });
  }

  it('pausar descarta lo pendiente de forma coherente: en pausa no se latchean acciones', () => {
    let g = setPaused(flight1x(createGame(data)), true);
    g = tick(g, inp(undefined, { actions: REL }), 1 / 144);
    expect(g.pending.release).toBe(false);
  });
});

describe('reabastecimiento real (sin teletransporte del avion tras colocarlo)', () => {
  function behindTanker(): Game {
    let g = flight1x(createGame(data), 'approach');
    const tk = g.world.tanker!;
    const heading = Math.PI / 2;
    const tanker = { ...tk, position: { x: -60000 + 15, y: 1500, z: 0 }, velocity: { x: 200, y: 0, z: 0 } };
    g = { ...g, mission: { ...g.mission, phase: 'reabastecimiento', refuelDone: false, airborne: true },
      world: { ...g.world, tanker, defenses: [] } };
    return teleport(g, -60000, 1500, 0, heading, 200);
  }
  const hold = (s: Game) => {
    const t = s.world.tanker!;
    const gap = t.position.x - s.world.flight.position.x; // objetivo: 15 m detras
    const c = autopilot(s, { heading: Math.PI / 2, altitude: t.position.y, speed: 200 + 0.4 * (gap - 15) });
    return inp(c);
  };

  it('en rango y a velocidad relativa baja: sube el combustible, baja el del reabastecedor y refuelDone se activa', () => {
    let g = behindTanker();
    const f0 = g.world.flight.fuelKg;
    const t0 = g.world.tanker!.fuelAvailableKg;
    g = runUntil(g, s => s.world.flight.fuelKg > f0 + 100, hold, 60 * 20);
    expect(g.world.flight.fuelKg).toBeGreaterThan(f0 + 100);
    expect(g.world.tanker!.fuelAvailableKg).toBeLessThan(t0);
    expect(g.mission.refuelDone).toBe(false);
    g = runUntil(g, s => s.mission.refuelDone, hold, 60 * 90);
    expect(g.mission.refuelDone).toBe(true);
    expect(g.world.flight.fuelKg).toBeGreaterThanOrEqual(data.aircraft.a4b.fuelCapacityKg * data.scenario.gameplay.refuelDoneFraction);
    expect(g.mission.phase).toBe('ingreso'); // el reabastecimiento terminado libera la fase siguiente
  });

  it('fuera de rango (60 m) no transfiere nada', () => {
    let g = behindTanker();
    g = teleport(g, -60000 - 45, 1500, 0, Math.PI / 2, 200);
    const f0 = g.world.flight.fuelKg;
    for (let i = 0; i < 120; i++) g = tick(g, hold(g), DT);
    expect(g.world.tanker!.fuelAvailableKg).toBe(data.aircraft.a4b.fuelCapacityKg);
    expect(g.world.flight.fuelKg).toBeLessThanOrEqual(f0);
  });
});

/** data con todas las defensas con probabilidad 1 y el dano indicado, para volver el resultado determinista. */
const withDefenseDamage = (hitProbability: number, damage: number, cooldownS = 1) => ({
  ...data,
  defenses: Object.fromEntries(Object.entries(data.defenses).map(([k, d]) => [k, { ...d, hitProbability, damage, cooldownS }])),
});

describe('defensas reales a traves de tick()', () => {
  const nearAA = (d: typeof data): Game => {
    let g = flight1x(createGame(d), 'strait');
    const sw = g.world.defenses.find(x => x.id === 'sw_a')!;
    g = { ...g, world: { ...g.world, defenses: g.world.defenses.filter(x => x.id === 'sw_a'), ships: g.world.ships } };
    return teleport(g, sw.position.x - 600, 60, sw.position.z, Math.PI / 2, 150);
  };

  it('un impacto de una defensa llega a MissionState.damage y al llegar al dano letal termina como derribado', () => {
    const d = withDefenseDamage(1, 0.5, 1);
    let g = nearAA(d);
    const ctl = (s: Game) => inp(autopilot(s, { heading: Math.PI / 2, altitude: 60, speed: 150 }));
    g = runUntil(g, s => s.mission.damage > 0, ctl, 60 * 10);
    expect(g.mission.damage).toBeCloseTo(0.5, 9);
    expect(g.mission.phase).not.toBe('fin');
    g = runUntil(g, s => s.mission.phase === 'fin', ctl, 60 * 10);
    expect(g.mission.result).toBe('derribado');
    expect(g.mission.damage).toBeGreaterThanOrEqual(data.mission.lethalDamage);
  });

  it('las defensas usan los specs de los datos del juego (no los empaquetados)', () => {
    let g = nearAA(withDefenseDamage(0, 0.5, 1)); // probabilidad 0: jamas impacta
    for (let i = 0; i < 60 * 5; i++) g = tick(g, inp(autopilot(g, { heading: Math.PI / 2, altitude: 60, speed: 150 })), DT);
    expect(g.mission.damage).toBe(0);
  });

  it('una defensa montada en un buque hundido (hp 0) deja de disparar y la montada en uno sano sigue', () => {
    const d = withDefenseDamage(1, 0.05, 0.5);
    let g = nearAA(d);
    const ship = g.mounts.sw_a.shipId;
    g = { ...g, world: { ...g.world, ships: g.world.ships.map(s => (s.id === ship ? { ...s, hp: 0 } : s)) } };
    const ctl = (s: Game) => inp(autopilot(s, { heading: Math.PI / 2, altitude: 60, speed: 150 }));
    for (let i = 0; i < 60 * 4; i++) g = tick(g, ctl(g), DT);
    expect(g.mission.damage).toBe(0);
    expect(g.world.defenses[0].hp).toBe(0);
  });
});

describe('mision completa con defensas vivas', () => {
  it('con las defensas activas en el ataque (dano no letal), el guion llega a exito y acumula dano', () => {
    // Todas las defensas de los datos siguen en juego (cadencia, alcance, probabilidad); solo se reduce el dano
    // por impacto para que el guion no dependa de esquivarlas.
    const d = withDefenseDamage(1, 0.001, 0.5);
    let g = toTakeoff(createGame(d));
    expect(g.world.defenses.length).toBe(data.scenario.defenses.length);
    const rwy = (RIO_GALLEGOS_RUNWAY.headingDeg * Math.PI) / 180;
    g = runUntil(g, s => s.mission.phase !== 'despegue', s => {
      const f = s.world.flight;
      const c = autopilot(s, { heading: rwy, altitude: f.speed < 85 ? f.position.y : f.position.y + 100, throttle: 1 });
      return inp(f.speed < 85 ? { ...c, pitch: 0, roll: 0 } : c);
    }, 60 * 120);
    g = teleport(g, -28000, 600, 0, Math.PI / 2, 200);
    g = runUntil(g, s => s.mission.phase === 'ataque', s => inp(autopilot(s, { heading: Math.PI / 2, altitude: 600 })), 60 * 40);
    expect(g.mission.phase).toBe('ataque');
    g = teleport(g, -12000, 120, 0, Math.PI / 2, 200);
    let dropped = false;
    g = runUntil(g, s => dropped && s.world.bombs.length === 0, s => {
      const f = s.world.flight;
      const target = s.world.ships[2];
      const hdg = Math.atan2(target.position.x - f.position.x, -(target.position.z - f.position.z));
      const c = autopilot(s, { heading: hdg, altitude: 120, speed: 200 });
      const range = f.speed * Math.sqrt((2 * f.position.y) / 9.80665);
      const dist = Math.hypot(target.position.x - f.position.x, target.position.z - f.position.z);
      if (!dropped && dist <= range) { dropped = true; return inp(c, { actions: REL }); }
      return inp(c);
    }, 60 * 120);
    expect(dropped).toBe(true);
    expect(g.mission.phase).not.toBe('fin');
    expect(g.stats.shipHits).toBe(1);
    expect(g.mission.damage).toBeGreaterThan(0); // las defensas vivas dispararon durante el ataque
    expect(g.mission.damage).toBeLessThan(data.mission.lethalDamage);
    // regreso: el tramo lejano va acelerado (x20) sin amenazas
    g = runUntil(g, s => s.mission.phase === 'aterrizaje', s => inp(autopilot(s, { heading: -Math.PI / 2, altitude: 700, speed: 200 })), 60 * 900);
    expect(g.mission.phase).toBe('aterrizaje');
    // el caza (sin limite de giro) sigue persiguiendo y cuenta como amenaza: se retira para ver el tramo libre
    g = { ...g, world: { ...g.world, defenses: [] } };
    g = tick(g, inp(autopilot(g, { heading: -Math.PI / 2, altitude: 700, speed: 200 })), DT);
    expect(g.mission.timeScale).toBe(20);
    const t0 = g.world.time;
    g = tick(g, inp(autopilot(g, { heading: -Math.PI / 2, altitude: 700, speed: 200 })), 0.1);
    expect(g.world.time - t0).toBeGreaterThan(1.9); // 0.1 s reales = 2 s simulados
  }, 180_000);
});

describe('mensajes de la mision (registro de eventos)', () => {
  const last = (g: Game) => g.events.map(e => e.text).join(' | ');
  const REL2 = { release: true, toggleCamera: false, pause: false };

  it('soltar, sin armar, impacto en buque y bomba al agua quedan registrados con tono sobrio', () => {
    // impacto en buque
    let g = flight1x(createGame(data), 'strait');
    g = { ...g, world: { ...g.world, defenses: [] } };
    const ship = g.world.ships[2];
    const range = 200 * Math.sqrt((2 * 300) / 9.80665);
    g = teleport(g, ship.position.x - range, 300, ship.position.z, Math.PI / 2, 200);
    const fly = (s: Game) => inp(autopilot(s, { heading: Math.PI / 2, altitude: 300, speed: 200 }));
    g = tick(g, { ...fly(g), actions: REL2 }, DT);
    expect(last(g)).toMatch(/Bomba soltada/);
    g = runUntil(g, s => s.world.bombs.length === 0, fly, 60 * 20);
    expect(last(g)).toMatch(/Impacto en Buque C/);
    // sin armar
    let d = flight1x(createGame(data), 'strait');
    d = { ...d, world: { ...d.world, defenses: [] } };
    const r20 = 200 * Math.sqrt((2 * 20) / 9.80665);
    d = teleport(d, ship.position.x - r20, 20, ship.position.z, Math.PI / 2, 200);
    const fly20 = (s: Game) => inp(autopilot(s, { heading: Math.PI / 2, altitude: 20, speed: 200 }));
    d = tick(d, { ...fly20(d), actions: REL2 }, DT);
    d = runUntil(d, s => s.world.bombs.length === 0, fly20, 60 * 20);
    expect(last(d)).toMatch(/sin armar/i);
    // al agua (lejos de buques)
    let w = flight1x(createGame(data), 'strait');
    w = { ...w, world: { ...w.world, defenses: [] } };
    w = teleport(w, -20000 + 3000, 300, 9000, Math.PI / 2, 200);
    const flyW = (s: Game) => inp(autopilot(s, { heading: Math.PI / 2, altitude: 300, speed: 200 }));
    w = tick(w, { ...flyW(w), actions: REL2 }, DT);
    w = runUntil(w, s => s.world.bombs.length === 0, flyW, 60 * 20);
    expect(last(w)).toMatch(/al agua|sobre tierra/i);
  });

  it('los mensajes son pocos (maximo 6) y llevan la hora de simulacion', () => {
    let g = flight1x(createGame(data));
    g = { ...g, world: { ...g.world, defenses: [] } };
    for (let i = 0; i < 4; i++) {
      g = tick(g, inp(autopilot(g, { heading: Math.PI / 2, altitude: 1500 }), { actions: REL2 }), DT);
      g = tick(g, inp(autopilot(g, { heading: Math.PI / 2, altitude: 1500 })), DT);
    }
    expect(g.events.length).toBeLessThanOrEqual(6);
    expect(g.events.every(e => Number.isFinite(e.t))).toBe(true);
  });

  it('contacto con el reabastecedor y su perdida quedan registrados', () => {
    let g = flight1x(createGame(data), 'approach');
    const tk = g.world.tanker!;
    g = { ...g, mission: { ...g.mission, phase: 'reabastecimiento', refuelDone: false, airborne: true },
      world: { ...g.world, tanker: { ...tk, position: { x: -60000 + 15, y: 1500, z: 0 }, velocity: { x: 200, y: 0, z: 0 } }, defenses: [] } };
    g = teleport(g, -60000, 1500, 0, Math.PI / 2, 200);
    g = tick(g, inp(autopilot(g, { heading: Math.PI / 2, altitude: 1500, speed: 200 })), DT);
    expect(g.linked).toBe(true);
    expect(last(g)).toMatch(/Contacto con el reabastecedor/);
    g = teleport(g, -60000 - 500, 1500, 0, Math.PI / 2, 200);
    g = tick(g, inp(autopilot(g, { heading: Math.PI / 2, altitude: 1500, speed: 200 })), DT);
    expect(g.linked).toBe(false);
    expect(last(g)).toMatch(/Contacto perdido/);
  });
});
