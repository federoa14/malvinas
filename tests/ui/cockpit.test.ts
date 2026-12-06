// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import {
  formatAltitude, formatSpeed, formatFuel, formatHeading, headingDegrees, renderCockpit, disposeCockpit,
} from '../../src/ui/cockpit';
import type { FlightState } from '../../src/sim/flight';

const state = (o: Partial<FlightState> = {}): FlightState => ({
  position: { x: 0, y: 1000, z: 0 }, speed: 200, heading: 0, gamma: 0, roll: 0,
  fuelKg: 1234.4, engineOn: true, thrustN: 0, loadFactor: 1, stalled: false, ...o,
});

describe('formatos puros', () => {
  it('altitud en m y ft', () => {
    expect(formatAltitude(1000)).toEqual({ m: '1000', ft: '3281' });
    expect(formatAltitude(-3).m).toBe('0');
  });
  it('velocidad en km/h y nudos', () => {
    expect(formatSpeed(100)).toEqual({ kmh: '360', kt: '194' });
  });
  it('combustible en kg', () => {
    expect(formatFuel(1234.4)).toBe('1234');
    expect(formatFuel(-1)).toBe('0');
  });
  it('rumbo 0-360 desde radianes (0 = norte, +x = este)', () => {
    expect(headingDegrees(0)).toBe(0);
    expect(headingDegrees(Math.PI / 2)).toBeCloseTo(90, 6);
    expect(headingDegrees(-Math.PI / 2)).toBeCloseTo(270, 6);
    expect(headingDegrees(Math.PI)).toBeCloseTo(180, 6);
    expect(headingDegrees(-1e-12)).toBeLessThan(360);
    expect(formatHeading(-Math.PI / 2)).toBe('270');
    expect(formatHeading(0)).toBe('000');
  });
});

describe('renderCockpit', () => {
  beforeEach(() => { disposeCockpit(); document.body.innerHTML = ''; });

  it('crea el DOM una vez y solo actualiza texto despues', () => {
    renderCockpit(state());
    const root = document.getElementById('cockpit')!;
    expect(root).toBeTruthy();
    const count = root.querySelectorAll('*').length;
    const nodes = Array.from(root.querySelectorAll('*'));
    renderCockpit(state({ speed: 250, heading: 1, position: { x: 0, y: 2000, z: 0 }, fuelKg: 900 }));
    expect(root.querySelectorAll('*').length).toBe(count);
    const after = Array.from(root.querySelectorAll('*'));
    nodes.forEach((n, i) => expect(after[i]).toBe(n));
    expect(document.querySelectorAll('#cockpit').length).toBe(1);
    expect(root.textContent).toContain('2000');
    expect(root.textContent).toContain('900');
    expect(root.querySelector('[data-k="hdg"]')!.textContent).toBe('057');
  });

  it('muestra aviso de perdida y ayuda de teclas', () => {
    renderCockpit(state({ stalled: true }));
    expect(document.querySelector('[data-k="warn"]')!.textContent).toMatch(/PERDIDA/);
    expect(document.getElementById('cockpit')!.textContent).toMatch(/Shift/);
  });
});

describe('bombas restantes', () => {
  beforeEach(() => disposeCockpit());
  it('muestra las bombas restantes cuando se informan', () => {
    renderCockpit(state(), 3);
    expect(document.getElementById('cockpit')!.textContent).toMatch(/BOMBAS\s*3/);
    renderCockpit(state(), 0);
    expect(document.getElementById('cockpit')!.textContent).toMatch(/BOMBAS\s*0/);
    expect(document.querySelectorAll('#cockpit').length).toBe(1);
  });
});
