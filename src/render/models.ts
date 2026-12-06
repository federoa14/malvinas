import * as THREE from 'three';
import { loadGameData } from '../data/load';
import type { ShipClassSpec, ShipKind } from '../data/schema';

/**
 * Procedural models. Forward is -z, up is +y, right is +x, units are metres.
 * Colours are plausible, not claimed as exact livery.
 */

const mat = (color: number, rough = 0.7, metal = 0.1) =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });

function part(name: string, geo: THREE.BufferGeometry, m: THREE.Material, pos: [number, number, number] = [0, 0, 0]): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, m);
  mesh.name = name;
  mesh.position.set(...pos);
  mesh.castShadow = false;
  return mesh;
}

/** Flat extruded polygon in the XZ plane, thickness along y. */
function slab(points: [number, number][], thickness: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  g.rotateX(-Math.PI / 2); // shape y -> -z... extrusion -> +y
  g.translate(0, -thickness / 2, 0);
  return g;
}

export function buildSkyhawk(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'skyhawk';
  const grey = mat(0xc4cad0, 0.55, 0.2); // pale underside grey
  const green = mat(0x4a5f35, 0.8); // dark olive upper camouflage
  const tan = mat(0xa8946a, 0.8); // sand upper camouflage
  const dark = mat(0x1d1f22, 0.9);
  const glass = new THREE.MeshStandardMaterial({ color: 0x2a3b4a, roughness: 0.1, metalness: 0.6, transparent: true, opacity: 0.75 });

  // Fuselage: lathe profile along -z (length ~12.2 m), short stubby A-4 nose.
  const prof = [
    [0.0, 0], [0.25, 0.4], [0.55, 1.4], [0.75, 3.5], [0.8, 6], [0.7, 8.6], [0.5, 10.6], [0.38, 12.2],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const fusGeo = new THREE.LatheGeometry(prof, 20);
  fusGeo.rotateX(Math.PI / 2); // lathe axis +y -> +z; nose (y=0) ends up at the front after the shift
  fusGeo.translate(0, 0, -6);
  const fus = part('fuselage', fusGeo, green);
  fus.scale.set(1, 1.05, 1);
  g.add(fus);

  // Probe on nose
  const probe = part('probe', new THREE.CylinderGeometry(0.03, 0.05, 1.6, 6), dark, [0, 0.05, -6.7]);
  probe.rotation.x = Math.PI / 2;
  g.add(probe);

  // Delta wing (low, swept leading edge), two halves.
  const halfWing: [number, number][] = [[0, -2.4], [4.2, 0.9], [4.2, 1.9], [0, 2.6]];
  const wingL = part('wing_left', slab(halfWing.map(([x, z]) => [-x, z] as [number, number]), 0.18), green, [0, -0.1, 0.2]);
  const wingR = part('wing_right', slab(halfWing, 0.18), green, [0, -0.1, 0.2]);
  g.add(wingL, wingR);
  // Sand camouflage patches on the upper wing surfaces, wing-tip stripes of sky blue
  for (const s of [-1, 1]) {
    const patch = part('camo_patch', slab([[0.6 * s, -1.0], [3.0 * s, 0.4], [3.4 * s, 1.3], [1.0 * s, 1.6]], 0.02), tan, [0, -0.0, 0.2]);
    g.add(patch);
  }
  // Light underside colouring
  for (const s of [-1, 1]) {
    const under = part('wing_underside', slab([[0, -2.3], [s * 4.0, 0.9], [s * 4.0, 1.8], [0, 2.5]], 0.05), mat(0xb7bcc2, 0.7), [0, -0.2, 0.2]);
    g.add(under);
  }

  // Intakes: two side lips beside the cockpit.
  for (const s of [-1, 1]) {
    const intake = part('intake', new THREE.CylinderGeometry(0.34, 0.4, 1.3, 14, 1, true), dark, [s * 0.78, 0.05, -1.2]);
    intake.rotation.x = Math.PI / 2;
    g.add(intake);
    const lip = part('intake_lip', new THREE.TorusGeometry(0.37, 0.05, 6, 16), grey, [s * 0.78, 0.05, -1.85]);
    g.add(lip);
  }

  // Canopy
  const canopy = part('canopy', new THREE.SphereGeometry(0.5, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), glass, [0, 0.62, -1.7]);
  canopy.scale.set(0.8, 0.8, 2.4);
  g.add(canopy);

  // Vertical fin + rudder
  const finShape = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(2.2, 0), new THREE.Vector2(2.9, 2.1), new THREE.Vector2(2.2, 2.4), new THREE.Vector2(0.4, 2.4)]);
  const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.14, bevelEnabled: false });
  finGeo.translate(0, 0, -0.07);
  finGeo.rotateY(-Math.PI / 2); // chord along z
  const finMesh = part('fin', finGeo, green, [0, 0.55, 3.4]);
  g.add(finMesh);

  // Tailplanes
  const tp: [number, number][] = [[0, -0.6], [2.0, 0.5], [2.0, 1.1], [0, 1.2]];
  g.add(
    part('tailplane_left', slab(tp.map(([x, z]) => [-x, z] as [number, number]), 0.09), grey, [0, 0.05, 5.1]),
    part('tailplane_right', slab(tp, 0.09), grey, [0, 0.05, 5.1]),
  );

  // Exhaust
  const nozzle = part('nozzle', new THREE.CylinderGeometry(0.34, 0.3, 0.7, 14, 1, true), dark, [0, 0, 6.35]);
  nozzle.rotation.x = Math.PI / 2;
  g.add(nozzle);

  // Pylons with bombs / tank
  const pylonX = [-1.6, 1.6, -2.9, 2.9];
  pylonX.forEach((x, i) => {
    g.add(part('pylon', new THREE.BoxGeometry(0.12, 0.28, 1.0), grey, [x, -0.32, 0.6]));
    if (i < 2) {
      const bomb = part('store', new THREE.CapsuleGeometry(0.17, 1.1, 4, 10), tan, [x, -0.62, 0.6]);
      bomb.rotation.x = Math.PI / 2;
      g.add(bomb);
    }
  });
  g.add(part('pylon', new THREE.BoxGeometry(0.14, 0.3, 1.2), grey, [0, -0.72, -0.2]));
  const tank = part('store_tank', new THREE.CapsuleGeometry(0.28, 1.7, 4, 10), grey, [0, -0.98, -0.2]);
  tank.rotation.x = Math.PI / 2;
  g.add(tank);

  // Roundels (sky blue / white / sky blue) on both upper wings and both fuselage sides, stripe on the fin.
  const blue = new THREE.MeshBasicMaterial({ color: 0x75aadb });
  const white = new THREE.MeshBasicMaterial({ color: 0xf4f6f8 });
  const roundel = (x: number, y: number, z: number, rx: number, ry: number): void => {
    const grp = new THREE.Group();
    grp.name = 'roundel';
    grp.position.set(x, y, z);
    grp.rotation.set(rx, ry, 0);
    const rings: [number, THREE.Material, number][] = [[0.62, blue, 0], [0.42, white, 0.004], [0.2, blue, 0.008]];
    for (const [r, m, dz] of rings) {
      const d = new THREE.Mesh(new THREE.CircleGeometry(r, 24), m);
      d.position.z = dz;
      grp.add(d);
    }
    g.add(grp);
  };
  for (const s of [-1, 1]) {
    roundel(s * 2.7, 0.012, 0.9, -Math.PI / 2, 0); // lies flat on the upper wing
    roundel(s * 0.84, 0.08, 1.6, 0, s * Math.PI / 2); // fuselage side
  }
  const stripe = part('fin_stripe', new THREE.BoxGeometry(0.16, 0.5, 1.5), blue, [0, 2.2, 4.4]);
  g.add(stripe);
  // Dark wing-root walkways / intake shadow keep the silhouette readable from above.
  g.add(part('spine', new THREE.BoxGeometry(0.28, 0.12, 4.2), dark, [0, 0.82, 2.4]));
  return g;
}

export const SHIP_KINDS: readonly ShipKind[] = ['frigate', 'destroyer', 'transport'];

const COLORS: Record<ShipKind, { hull: number; sup: number }> = {
  frigate: { hull: 0x7d858c, sup: 0x8b9298 },
  destroyer: { hull: 0x747c84, sup: 0x848b92 },
  transport: { hull: 0x4d5a52, sup: 0xb0b4b6 },
};

let shipClasses: Record<string, ShipClassSpec> | null = null;
function classSpec(kind: ShipKind): ShipClassSpec {
  shipClasses ??= loadGameData().shipClasses;
  const c = Object.values(shipClasses).find((s) => s.kind === kind);
  if (!c) throw new Error(`clase de buque desconocida: ${kind}`);
  return c;
}

/** Ship model for a class kind; dimensions come from data/ships.json. Origin at waterline, bow at -z. */
export function buildShip(kind: ShipKind): THREE.Group {
  const c = classSpec(kind);
  const k = c.kind;
  const g = new THREE.Group();
  g.name = `ship_${k}`;
  const hullM = mat(COLORS[k].hull, 0.8, 0.15);
  const supM = mat(COLORS[k].sup, 0.8, 0.1);
  const dark = mat(0x2b2e31, 0.9);
  const freeboard = c.freeboardM;
  const H = c.freeboardM + c.draftM;
  const supH = c.superHeightM, supLen = c.superLenM, supZ = c.superZM;

  const hw = c.beamM / 2;
  const L = c.lengthM / 2;
  const outline = new THREE.Shape([
    new THREE.Vector2(-hw, L), new THREE.Vector2(hw, L), new THREE.Vector2(hw, -L * 0.45),
    new THREE.Vector2(hw * 0.55, -L * 0.85), new THREE.Vector2(0, -L),
    new THREE.Vector2(-hw * 0.55, -L * 0.85), new THREE.Vector2(-hw, -L * 0.45),
  ]);
  const hullGeo = new THREE.ExtrudeGeometry(outline, { depth: H, bevelEnabled: false });
  hullGeo.rotateX(Math.PI / 2); // extrusion goes down, outline y -> z
  hullGeo.translate(0, freeboard, 0);
  g.add(part('hull', hullGeo, hullM));
  g.add(part('hull_boot', new THREE.BoxGeometry(c.beamM + 0.1, 0.8, c.lengthM * 0.8), mat(0x7a2e25, 0.9), [0, 0.2, 0]));

  g.add(part('superstructure', new THREE.BoxGeometry(c.beamM * 0.62, supH, supLen), supM, [0, freeboard + supH / 2, supZ]));
  g.add(part('superstructure_bridge', new THREE.BoxGeometry(c.beamM * 0.7, 2.6, supLen * 0.28), dark, [0, freeboard + supH - 1.8, supZ - supLen * 0.3]));

  const mz = supZ - supLen * 0.1;
  g.add(part('mast', new THREE.CylinderGeometry(0.25, 0.4, c.mastHeightM, 6), dark, [0, freeboard + supH + c.mastHeightM / 2, mz]));
  g.add(part('mast_yard', new THREE.BoxGeometry(5, 0.2, 0.2), dark, [0, freeboard + supH + c.mastHeightM * 0.7, mz]));

  for (let i = 0; i < c.funnels; i++) {
    const z = supZ + supLen * 0.2 + i * 12;
    g.add(part('funnel', new THREE.CylinderGeometry(1.7, 2.1, 6, 12), mat(0x3a3f44, 0.8), [0, freeboard + supH + 3, z]));
    g.add(part('funnel_cap', new THREE.CylinderGeometry(1.75, 1.75, 0.5, 12), dark, [0, freeboard + supH + 6.2, z]));
  }

  for (let i = 0; i < c.gunMounts; i++) {
    const z = -L * 0.55 + i * 6;
    g.add(part('gun_mount', new THREE.CylinderGeometry(1.5, 1.8, 1.6, 10), hullM, [0, freeboard + 0.8, z]));
    const barrel = part('gun_barrel', new THREE.CylinderGeometry(0.15, 0.2, 4.5, 8), dark, [0, freeboard + 1.7, z - 2.4]);
    barrel.rotation.x = Math.PI / 2;
    g.add(barrel);
  }
  if (c.cargoDeckM > 0) {
    g.add(part('deck_cargo', new THREE.BoxGeometry(c.beamM * 0.8, 1.2, c.cargoDeckM), mat(0x6b6a5c, 0.9), [0, freeboard + 0.6, -L * 0.35]));
    g.add(part('deck_crane', new THREE.BoxGeometry(0.6, 9, 0.6), dark, [c.beamM * 0.3, freeboard + 4.5, -L * 0.1]));
    g.add(part('deck_helipad', new THREE.CylinderGeometry(7, 7, 0.2, 20), mat(0x55585a, 0.9), [0, freeboard + 0.1, L * 0.82]));
  }
  return g;
}

/** Release geometries and materials of a model built here. */
export function disposeObject(o: THREE.Object3D): void {
  o.traverse((n) => {
    const m = n as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry.dispose();
    for (const mt of Array.isArray(m.material) ? m.material : [m.material]) mt.dispose();
  });
}
