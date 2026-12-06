import { describe, it, expect, afterEach } from 'vitest';
import * as THREE from 'three';
import { disposeMarkers, projectMarker, renderMarkers } from '../../src/ui/markers';

afterEach(() => { disposeMarkers(); document.body.innerHTML = ''; });

function cam(): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera(65, 16 / 9, 1, 60000);
  c.position.set(0, 100, 0); // mira hacia -z
  c.updateMatrixWorld();
  return c;
}

describe('projectMarker', () => {
  it('un punto al frente, en el eje, cae en el centro de la pantalla', () => {
    const p = projectMarker({ x: 0, y: 100, z: -5000 }, cam(), 1280, 720);
    expect(p.onScreen).toBe(true);
    expect(p.x).toBeCloseTo(640, 0);
    expect(p.y).toBeCloseTo(360, 0);
  });
  it('un punto a la derecha queda a la derecha; fuera de pantalla se sujeta al borde con un angulo', () => {
    const r = projectMarker({ x: 800, y: 100, z: -5000 }, cam(), 1280, 720);
    expect(r.x).toBeGreaterThan(640);
    const off = projectMarker({ x: 90000, y: 100, z: -5000 }, cam(), 1280, 720);
    expect(off.onScreen).toBe(false);
    expect(off.x).toBeLessThanOrEqual(1280 - 28 + 1e-6);
    expect(Math.abs(off.angleRad)).toBeLessThan(0.3); // flecha hacia la derecha
  });
  it('un punto detras de la camara esta marcado behind y sujeto al borde', () => {
    const p = projectMarker({ x: 0, y: 100, z: 5000 }, cam(), 1280, 720);
    expect(p.behind).toBe(true);
    expect(p.onScreen).toBe(false);
    expect(p.x).toBeGreaterThanOrEqual(28 - 1e-6);
    expect(p.x).toBeLessThanOrEqual(1280 - 28 + 1e-6);
    expect(p.y).toBeLessThanOrEqual(720 - 28 + 1e-6);
  });
});

describe('renderMarkers', () => {
  it('crea un nodo por marcador, lo actualiza sin duplicar y retira los ausentes', () => {
    const c = cam();
    const item = (id: string) => ({ id, kind: 'ship' as const, label: id, position: { x: 0, y: 20, z: -3000 } });
    renderMarkers([item('a'), item('b')], c, 1280, 720);
    expect(document.querySelectorAll('#markers .mk').length).toBe(2);
    renderMarkers([item('a')], c, 1280, 720);
    expect(document.querySelectorAll('#markers .mk').length).toBe(1);
    renderMarkers([item('a')], c, 1280, 720);
    expect(document.querySelectorAll('#markers').length).toBe(1);
  });
  it('el aro de punteria fuera de pantalla se oculta; el SOLTAR lo marca verde', () => {
    const c = cam();
    renderMarkers([{ id: 'p', kind: 'pipper', label: '', position: { x: 0, y: 0, z: -3000 }, cue: 'soltar' }], c, 1280, 720);
    expect(document.querySelector('#markers .pipper.soltar')).toBeTruthy();
    renderMarkers([{ id: 'p', kind: 'pipper', label: '', position: { x: 0, y: 0, z: 3000 } }], c, 1280, 720);
    expect((document.querySelector('#markers .mk') as HTMLElement).style.display).toBe('none');
  });
});
