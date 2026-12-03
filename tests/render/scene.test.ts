import { describe, it, expect } from 'vitest';
import { createGameScene } from '../../src/render/scene';
import { initialFlight } from '../../src/sim/flight';
import { loadGameData } from '../../src/data/load';
import type { WorldState } from '../../src/sim/world';

describe('createGameScene', () => {
  it('update crea terreno, buques y mueve la camara sin WebGL', () => {
    const spec = Object.values(loadGameData().aircraft)[0];
    const gs = createGameScene();
    const flight = initialFlight(spec, { altitude: 800 });
    const w: WorldState = {
      time: 1, flight, bombs: [], tanker: null, defenses: [],
      ships: [{ id: 'destroyer-1', position: { x: 500, y: 0, z: -3000 }, velocity: { x: 5, y: 0, z: 0 }, hp: 100 }],
    };
    gs.update(w);
    expect(gs.scene.getObjectByName('terrain')!.children.length).toBeGreaterThan(20);
    expect(gs.scene.getObjectByName('ship_destroyer')).toBeTruthy();
    expect(gs.camera.position.y).toBeGreaterThan(800);
    const before = gs.camera.position.clone();
    gs.toggleCamera();
    gs.update(w);
    expect(gs.camera.position.distanceTo(before)).toBeGreaterThan(10);
  });
});
