import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { buildSkyhawk, buildShip, SHIP_KINDS } from '../../src/render/models';
import { cockpitPose, chasePose } from '../../src/render/cameras';
import { initialFlight } from '../../src/sim/flight';
import { loadGameData } from '../../src/data/load';

const names = (g: THREE.Object3D) => {
  const out: string[] = [];
  g.traverse((o) => out.push(o.name));
  return out;
};
const meshCount = (g: THREE.Object3D) => {
  let n = 0;
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) n++; });
  return n;
};

describe('modelos', () => {
  it('test_skyhawk_tiene_partes_esperadas', () => {
    const n = names(buildSkyhawk());
    for (const part of ['fuselage', 'wing', 'fin', 'tailplane', 'intake', 'canopy', 'pylon']) {
      expect(n.some((x) => x.startsWith(part)), part).toBe(true);
    }
    expect(n.filter((x) => x.startsWith('wing')).length).toBeGreaterThanOrEqual(2);
  });

  it('test_buques_distintos_por_clase', () => {
    expect(SHIP_KINDS.length).toBeGreaterThanOrEqual(3);
    const sizes = SHIP_KINDS.map((k) => {
      const g = buildShip(k);
      expect(meshCount(g)).toBeGreaterThan(3);
      const n = names(g);
      for (const part of ['hull', 'superstructure', 'mast', 'funnel']) {
        expect(n.some((x) => x.startsWith(part)), `${k}:${part}`).toBe(true);
      }
      const b = new THREE.Box3().setFromObject(g).getSize(new THREE.Vector3());
      return `${b.x.toFixed(1)}x${b.y.toFixed(1)}x${b.z.toFixed(1)}:${meshCount(g)}`;
    });
    expect(new Set(sizes).size).toBe(SHIP_KINDS.length);
  });
});

describe('camaras', () => {
  const spec = loadGameData().aircraft[Object.keys(loadGameData().aircraft)[0]];
  it('cabina esta en la posicion del avion y mira al rumbo', () => {
    const f = initialFlight(spec, { heading: Math.PI / 2, altitude: 500 });
    const p = cockpitPose(f);
    expect(p.position.y).toBeGreaterThan(500);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(p.quaternion);
    expect(fwd.x).toBeGreaterThan(0.99);
  });
  it('externa queda detras y encima', () => {
    const f = initialFlight(spec, { heading: 0, altitude: 500 });
    const p = chasePose(f);
    expect(p.position.z).toBeGreaterThan(f.position.z);
    expect(p.position.y).toBeGreaterThan(500);
  });
});
