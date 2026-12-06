import * as THREE from 'three';
import { heightAt, RIO_GALLEGOS_RUNWAY } from '../world/terrain';

/**
 * Cheap procedural landmarks (no textures, no canvas): runway with markings and a few generic buildings at
 * Rio Gallegos, plus a lighthouse and a small cluster of houses on the Sound coast. All generic shapes, not
 * claims about real structures.
 */

const flat = (color: number) => new THREE.MeshStandardMaterial({
  color, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
});

/** Runway slab with centre dashes and threshold bars, positioned and oriented from the airfield data. */
export function buildRunway(): THREE.Group {
  const r = RIO_GALLEGOS_RUNWAY;
  const g = new THREE.Group();
  g.name = 'runway';
  const y = heightAt(r.x, r.z) + 0.12;
  g.position.set(r.x, y, r.z);
  // Local +x runs along the runway toward heading; rotate about y so local +x points (sin a, -cos a).
  g.rotation.y = -((r.headingDeg * Math.PI) / 180) + Math.PI / 2;
  const asphalt = new THREE.Mesh(new THREE.BoxGeometry(r.lengthM, 0.1, r.widthM), flat(0x3a3d40));
  asphalt.name = 'runway_surface';
  g.add(asphalt);
  const white = flat(0xe8e8e0);
  const dash = new THREE.BoxGeometry(30, 0.12, 1.2);
  for (let a = -r.lengthM / 2 + 90; a < r.lengthM / 2 - 60; a += 60) {
    const m = new THREE.Mesh(dash, white);
    m.position.set(a, 0.03, 0);
    m.name = 'runway_dash';
    g.add(m);
  }
  const bar = new THREE.BoxGeometry(24, 0.12, 1.6);
  for (const end of [-1, 1]) {
    for (let k = -3; k <= 3; k++) {
      if (k === 0) continue;
      const m = new THREE.Mesh(bar, white);
      m.position.set(end * (r.lengthM / 2 - 18), 0.03, k * (r.widthM / 9));
      m.name = 'runway_threshold';
      g.add(m);
    }
  }
  return g;
}

function box(w: number, h: number, d: number, color: number, x: number, y: number, z: number, name: string): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.9 }));
  m.position.set(x, y + h / 2, z);
  m.name = name;
  return m;
}

/** Hangars and a tower beside the runway (airport buildings, generic). */
export function buildAirfieldBuildings(): THREE.Group {
  const r = RIO_GALLEGOS_RUNWAY;
  const g = new THREE.Group();
  g.name = 'airfield_buildings';
  const a = (r.headingDeg * Math.PI) / 180;
  const at = (along: number, across: number) => ({
    x: r.x + along * Math.sin(a) + across * Math.cos(a),
    z: r.z - along * Math.cos(a) + across * Math.sin(a),
  });
  const spots: [number, number, number, number, number, number, string][] = [
    [-500, 140, 40, 12, 22, 0x9aa0a4, 'hangar_1'],
    [-420, 140, 40, 12, 22, 0xa8aeb2, 'hangar_2'],
    [-340, 140, 40, 12, 22, 0x9aa0a4, 'hangar_3'],
    [-150, 170, 6, 22, 6, 0xd8d4c8, 'tower'],
  ];
  for (const [along, across, w, h, d, color, name] of spots) {
    const p = at(along, across);
    const m = box(w, h, d, color, p.x, heightAt(p.x, p.z), p.z, name);
    m.rotation.y = -a + Math.PI / 2;
    g.add(m);
  }
  return g;
}

/** First land point scanning east from startX along z (null if none within 30 km). */
export function findCoastEast(z: number, startX = -5000): number | null {
  for (let x = startX; x < startX + 30000; x += 100) if (heightAt(x, z) > 2) return x;
  return null;
}

/** A lighthouse and a small cluster of houses on the east coast of the Sound (generic). */
export function buildCoastFeatures(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'coast_features';
  const fx = findCoastEast(-5200);
  if (fx !== null) {
    const x = fx + 150, z = -5200;
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(2, 3, 26, 10), new THREE.MeshStandardMaterial({ color: 0xf0eee6, roughness: 0.8 }));
    tower.position.set(x, heightAt(x, z) + 13, z);
    tower.name = 'lighthouse';
    g.add(tower);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(2.6, 3, 10), new THREE.MeshStandardMaterial({ color: 0xa04030, roughness: 0.8 }));
    cap.position.set(x, heightAt(x, z) + 27.5, z);
    g.add(cap);
  }
  const hx = findCoastEast(1400);
  if (hx !== null) {
    const roofs = [0xa04030, 0x5a6a78, 0x8a5a3a];
    for (let i = 0; i < 6; i++) {
      const x = hx + 250 + (i % 3) * 55, z = 1400 + Math.floor(i / 3) * 60;
      g.add(box(14, 5, 10, 0xe0dccc, x, heightAt(x, z), z, `house_${i}`));
      g.add(box(15, 1.5, 11, roofs[i % 3], x, heightAt(x, z) + 5, z, `roof_${i}`));
    }
  }
  return g;
}
