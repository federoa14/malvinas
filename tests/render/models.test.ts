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

describe('orientacion de modelos (adelante -z, arriba +y, derecha +x)', () => {
  const center = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
  const find = (g: THREE.Object3D, prefix: string) => {
    const out: THREE.Object3D[] = [];
    g.traverse((o) => { if (o.name.startsWith(prefix)) out.push(o); });
    return out;
  };

  it('Skyhawk: morro hacia -z, deriva arriba y atras', () => {
    const g = buildSkyhawk();
    const box = new THREE.Box3().setFromObject(g);
    const fus = new THREE.Box3().setFromObject(find(g, 'fuselage')[0]);
    expect(fus.min.z).toBeLessThan(-5);        // nose
    expect(fus.max.z).toBeGreaterThan(5);      // tail
    expect(Math.abs(fus.min.z)).toBeLessThan(fus.max.z + 1);
    const fin = center(find(g, 'fin')[0]);
    expect(fin.z).toBeGreaterThan(2);          // aft
    expect(fin.y).toBeGreaterThan(center(find(g, 'fuselage')[0]).y + 0.5); // above
    expect(box.max.y).toBeCloseTo(new THREE.Box3().setFromObject(find(g, 'fin')[0]).max.y, 5); // fin is the tallest part
    expect(center(find(g, 'canopy')[0]).z).toBeLessThan(0);               // canopy forward of centre
    expect(center(find(g, 'tailplane_left')[0]).x).toBeLessThan(0);
    expect(center(find(g, 'tailplane_right')[0]).x).toBeGreaterThan(0);
    expect(center(find(g, 'pylon')[0]).y).toBeLessThan(0);                // pylons below
  });

  it('buques: proa en -z (mastil y superestructura hacia popa de la proa)', () => {
    for (const k of SHIP_KINDS) {
      const g = buildShip(k);
      const hull = new THREE.Box3().setFromObject(find(g, 'hull')[0]);
      expect(hull.max.y).toBeGreaterThan(0);
      expect(hull.min.y).toBeLessThan(0);
      const bow = hull.min.z, stern = hull.max.z;
      expect(-bow).toBeCloseTo(stern, 0);
      // the hull is narrower at the bow end than at the stern
      const pos = (find(g, 'hull')[0] as THREE.Mesh).geometry.attributes.position;
      let wBow = 0, wStern = 0;
      for (let i = 0; i < pos.count; i++) {
        if (Math.abs(pos.getZ(i) - bow) < 1) wBow = Math.max(wBow, Math.abs(pos.getX(i)));
        if (Math.abs(pos.getZ(i) - stern) < 1) wStern = Math.max(wStern, Math.abs(pos.getX(i)));
      }
      expect(wBow).toBeLessThan(wStern);
    }
  });
});

describe('camaras', () => {
  const spec = Object.values(loadGameData().aircraft)[0];
  const fwd = (q: THREE.Quaternion) => new THREE.Vector3(0, 0, -1).applyQuaternion(q);
  const right = (q: THREE.Quaternion) => new THREE.Vector3(1, 0, 0).applyQuaternion(q);
  const at = (o: object) => initialFlight(spec, { position: { x: 100, y: 500, z: -200 }, ...o });

  it('cabina: posicion exacta con rumbo 0 (adelante -z)', () => {
    const p = cockpitPose(at({ heading: 0 }));
    expect(p.position.x).toBeCloseTo(100, 5);
    expect(p.position.y).toBeCloseTo(500.75, 5);
    expect(p.position.z).toBeCloseTo(-201.8, 5);
  });

  it('cabina: rumbo pi/2 mira a +x y el ojo se adelanta a +x', () => {
    const p = cockpitPose(at({ heading: Math.PI / 2 }));
    expect(fwd(p.quaternion).x).toBeCloseTo(1, 5);
    expect(p.position.x).toBeCloseTo(101.8, 5);
    expect(p.position.z).toBeCloseTo(-200, 5);
  });

  it('cabina: gamma > 0 levanta el morro', () => {
    const f = at({ heading: 0 });
    f.gamma = 0.3;
    const p = cockpitPose(f);
    expect(fwd(p.quaternion).y).toBeCloseTo(Math.sin(0.3), 5);
    expect(fwd(p.quaternion).z).toBeLessThan(0);
  });

  // flight.ts: roll > 0 increases heading (turn toward +x when heading 0), i.e. a right bank.
  it('cabina: roll > 0 (viraje a la derecha) baja el ala derecha', () => {
    const f = at({ heading: 0 });
    f.roll = 0.5;
    const r = right(cockpitPose(f).quaternion);
    expect(r.y).toBeCloseTo(-Math.sin(0.5), 5);
    expect(r.x).toBeCloseTo(Math.cos(0.5), 5);
  });

  it('cabina: heading, gamma y roll combinados', () => {
    const f = at({ heading: Math.PI / 2 });
    f.gamma = 0.2; f.roll = -0.4;
    const q = cockpitPose(f).quaternion;
    expect(fwd(q).x).toBeCloseTo(Math.cos(0.2), 5);
    expect(fwd(q).y).toBeCloseTo(Math.sin(0.2), 5);
    expect(right(q).y).toBeGreaterThan(0); // left bank: right wing up
  });

  it('externa: detras del avion con rumbo pi/2 (queda en -x) y mirandolo', () => {
    const f = at({ heading: Math.PI / 2 });
    const p = chasePose(f);
    expect(p.position.x).toBeLessThan(f.position.x - 20);
    expect(Math.abs(p.position.z - f.position.z)).toBeLessThan(1e-6);
    expect(p.position.y).toBeGreaterThan(f.position.y);
    const toPlane = new THREE.Vector3(f.position.x, f.position.y, f.position.z).sub(p.position).normalize();
    expect(fwd(p.quaternion).dot(toPlane)).toBeGreaterThan(0.99);
  });

  it('externa: con gamma > 0 la camara queda mas baja que el avion en la cola', () => {
    const lvl = chasePose(at({ heading: 0 }));
    const f = at({ heading: 0 });
    f.gamma = 0.5;
    const climb = chasePose(f);
    expect(climb.position.y).toBeLessThan(lvl.position.y);
    expect(climb.position.z).toBeGreaterThan(f.position.z);
  });
});
