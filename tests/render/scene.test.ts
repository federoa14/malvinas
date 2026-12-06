import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  createGameScene, buildTerrainGeometry, buildSkyDome, lodSegments,
  FOG_FAR_M, TERRAIN_EXTENT_M, MARKER_MIN_DIST_M,
} from '../../src/render/scene';
import { initialFlight } from '../../src/sim/flight';
import { loadGameData } from '../../src/data/load';
import type { WorldState } from '../../src/sim/world';

const world = (extra: Partial<WorldState> = {}): WorldState => ({
  time: 1,
  flight: initialFlight(Object.values(loadGameData().aircraft)[0], { altitude: 800 }),
  bombs: [], tanker: null, defenses: [], ships: [], ...extra,
});

describe('buildTerrainGeometry', () => {
  it('el lecho marino queda por debajo del mar (el terreno no tapa las olas)', () => {
    const cx = -2, cz = -1; // chunk del Estrecho (mar abierto)
    const geo = buildTerrainGeometry(cx, cz, 4000, 16);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const grid = geo.userData.gridVertices as number;
    let sea = 0;
    for (let k = 0; k < grid; k++) {
      if (pos.getY(k) < 0) { sea++; expect(pos.getY(k)).toBeLessThan(-3); }
    }
    expect(sea).toBeGreaterThan(0);
  });
});

describe('createGameScene', () => {
  it('modelo de buque segun kind (ids sin pistas) y orientado por la velocidad', () => {
    const gs = createGameScene();
    gs.update(world({
      ships: [
        { id: 'x1', kind: 'transport', position: { x: 500, y: 0, z: -3000 }, velocity: { x: 5, y: 0, z: 0 }, hp: 100 },
        { id: 'x2', kind: 'destroyer', position: { x: -500, y: 0, z: -3000 }, velocity: { x: 0, y: 0, z: 5 }, hp: 100 },
      ],
    }));
    const t = gs.scene.getObjectByName('ship_transport')!;
    const d = gs.scene.getObjectByName('ship_destroyer')!;
    expect(t).toBeTruthy();
    expect(d).toBeTruthy();
    expect(gs.scene.getObjectByName('ship_frigate')).toBeUndefined();
    const fwd = (o: THREE.Object3D) => new THREE.Vector3(0, 0, -1).transformDirection(o.matrixWorld.copy(o.matrix));
    t.updateMatrix(); d.updateMatrix();
    expect(fwd(t).x).toBeCloseTo(1, 5);  // moving +x -> bow toward +x
    expect(fwd(d).z).toBeCloseTo(1, 5);  // moving +z (south) -> bow toward +z
    gs.dispose();
  });

  it('terreno alrededor del jugador, camara por modo y buque eliminado se retira', () => {
    const gs = createGameScene();
    const w = world({ ships: [{ id: 'q', kind: 'frigate', position: { x: 0, y: 0, z: -3000 }, velocity: { x: 0, y: 0, z: 0 }, hp: 100 }] });
    gs.update(w);
    expect(gs.scene.getObjectByName('terrain')!.children.length).toBe(49);
    expect(gs.camera.position.y).toBeGreaterThan(800);
    const before = gs.camera.position.clone();
    gs.toggleCamera();
    gs.update(w);
    expect(gs.camera.position.distanceTo(before)).toBeGreaterThan(10);
    w.ships[0].hp = 0;
    gs.update(w);
    expect(gs.scene.getObjectByName('ship_frigate')).toBeUndefined();
    gs.dispose();
  });

  it('el cielo sigue a la camara, sin niebla ni escritura de profundidad', () => {
    const gs = createGameScene();
    gs.update(world());
    const sky = gs.scene.getObjectByName('sky') as THREE.Mesh;
    expect(sky.position.distanceTo(gs.camera.position)).toBeCloseTo(0, 5);
    const m = sky.material as THREE.MeshBasicMaterial;
    expect(m.fog).toBe(false);
    expect(m.depthWrite).toBe(false);
    expect(m.side).toBe(THREE.BackSide);
    expect(gs.scene.background).not.toBeInstanceOf(THREE.Texture);
    gs.dispose();
  });
});

describe('cielo y terreno', () => {
  it('el domo es mas claro en el horizonte que en el cenit', () => {
    const geo = buildSkyDome().geometry;
    const pos = geo.attributes.position, col = geo.attributes.color;
    let topR = 0, horR = 0, ty = -Infinity, hy = Infinity;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y > ty) { ty = y; topR = col.getX(i); }
      if (Math.abs(y) < hy) { hy = Math.abs(y); horR = col.getX(i); }
    }
    expect(horR).toBeGreaterThan(topR + 0.2); // paler (more red) at the horizon than the blue zenith
  });

  it('cada chunk lleva falda (skirt) bajo el borde', () => {
    for (const segs of [12, 24]) {
      const g = buildTerrainGeometry(0, 0, 4000, segs);
      const grid = (segs + 1) ** 2;
      expect(g.userData.skirtVertices).toBe(4 * segs);
      expect(g.attributes.position.count).toBe(grid + 4 * segs);
      const p = g.attributes.position;
      // each skirt vertex sits directly below a border vertex
      for (let i = 0; i < segs; i++) expect(p.getY(grid + i)).toBeLessThan(p.getY(i) - 50);
    }
    expect(lodSegments(0)).not.toBe(lodSegments(3));
  });

  it('niebla opaca antes del borde del terreno', () => {
    expect(FOG_FAR_M).toBeLessThanOrEqual(TERRAIN_EXTENT_M);
    const gs = createGameScene();
    expect((gs.scene.fog as THREE.Fog).far).toBeLessThanOrEqual(TERRAIN_EXTENT_M);
    gs.dispose();
  });

  it('los buques lejanos llevan un marcador de tamano fijo en pantalla; cerca se oculta; un buque hundido lo pierde', () => {
    const gs = createGameScene();
    const ship = (z: number, hp = 100) => ({ id: 'm1', kind: 'frigate' as const, position: { x: 0, y: 0, z }, velocity: { x: 0, y: 0, z: 0 }, hp });
    const flightAt = world().flight;
    gs.update(world({ flight: { ...flightAt, position: { x: 0, y: 100, z: 0 } }, ships: [ship(-(MARKER_MIN_DIST_M + 3000))] }));
    const mk = gs.scene.getObjectByName('marker_m1') as THREE.Sprite;
    expect(mk).toBeTruthy();
    expect(mk.visible).toBe(true);
    expect((mk.material as THREE.SpriteMaterial).sizeAttenuation).toBe(false);
    gs.update(world({ flight: { ...flightAt, position: { x: 0, y: 100, z: 0 } }, ships: [ship(-800)] }));
    expect(gs.scene.getObjectByName('marker_m1')!.visible).toBe(false);
    gs.update(world({ flight: { ...flightAt, position: { x: 0, y: 100, z: 0 } }, ships: [ship(-8000, 0)] }));
    expect(gs.scene.getObjectByName('marker_m1')).toBeUndefined();
    gs.dispose();
  });
});
