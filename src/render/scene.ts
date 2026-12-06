import * as THREE from 'three';
import type { ShipKind } from '../data/schema';
import type { WorldState } from '../sim/world';
import { heightAt } from '../world/terrain';
import { buildShip, buildSkyhawk, disposeObject } from './models';
import { attitude, poseFor, type CameraMode } from './cameras';

const FOG_COLOR = 0xaab8c4;
const CHUNK = 4000;       // chunk edge, m
const RINGS = 3;          // chunks visible each side of the player
const SEA_SIZE = 120000;
const SKIRT_M = 80;       // skirt depth hiding LOD cracks between chunks
const SKY_RADIUS = 40000;
export const SEABED_Y = -8;
/** Ship markers appear beyond this camera distance, m. */
export const MARKER_MIN_DIST_M = 2500;
/** Guaranteed terrain extent around the player (worst case: player on a chunk edge). */
export const TERRAIN_EXTENT_M = RINGS * CHUNK;
/** Fog is fully opaque before the terrain edge, so the edge is never visible. */
export const FOG_FAR_M = TERRAIN_EXTENT_M - 1000;
export const FOG_NEAR_M = 3000;

/** Sky dome: BackSide sphere with a vertex-colour zenith-to-horizon gradient. DOM-free. */
export function buildSkyDome(): THREE.Mesh {
  const geo = new THREE.SphereGeometry(SKY_RADIUS, 24, 16);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const zenith = new THREE.Color(0x2f5d8f), mid = new THREE.Color(0x7fa6c8), horizon = new THREE.Color(0xc9d4dc);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const t = Math.max(0, pos.getY(i) / SKY_RADIUS); // 0 at horizon and below, 1 at zenith
    if (t < 0.35) c.copy(horizon).lerp(mid, t / 0.35); else c.copy(mid).lerp(zenith, (t - 0.35) / 0.65);
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  mesh.name = 'sky';
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  return mesh;
}

/** Height-tinted colour: steppe, scrub and bare ground; beach near sea level. */
function terrainColor(h: number, out: THREE.Color): THREE.Color {
  if (h < 3) return out.setHex(0x8d8468);
  if (h < 60) return out.setHex(0x6f7449).lerp(new THREE.Color(0x857a52), Math.min(1, h / 60));
  return out.setHex(0x857a52).lerp(new THREE.Color(0x6c675a), Math.min(1, (h - 60) / 300));
}

/**
 * Terrain chunk geometry sampled from heightAt, local coordinates centred on the chunk.
 * A skirt (vertical strip dropping SKIRT_M) runs round the border so that neighbouring
 * chunks with different segment counts show no cracks.
 */
export function buildTerrainGeometry(cx: number, cz: number, size: number, segs: number): THREE.BufferGeometry {
  const n = segs + 1;
  const x0 = cx * size + size / 2;
  const z0 = cz * size + size / 2;
  const grid = n * n;
  const border: number[] = []; // grid indices around the perimeter, in loop order
  for (let i = 0; i < segs; i++) border.push(i);                       // top row
  for (let j = 0; j < segs; j++) border.push(j * n + segs);            // right column
  for (let i = segs; i > 0; i--) border.push(segs * n + i);            // bottom row (reversed)
  for (let j = segs; j > 0; j--) border.push(j * n);                   // left column (reversed)
  const total = grid + border.length;
  const positions = new Float32Array(total * 3);
  const colors = new Float32Array(total * 3);
  const col = new THREE.Color();
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const lx = (i / segs - 0.5) * size, lz = (j / segs - 0.5) * size;
      const h = heightAt(x0 + lx, z0 + lz);
      // Over the sea heightAt is 0: sink the seabed below the wave troughs (sea plane at -0.3, waves +-2.4),
      // otherwise the terrain floor at y=0 hides the sea.
      positions.set([lx, h > 0 ? h : SEABED_Y, lz], k * 3);
      terrainColor(h, col);
      colors.set([col.r, col.g, col.b], k * 3);
    }
  }
  border.forEach((src, b) => {
    const k = grid + b;
    positions.set([positions[src * 3], positions[src * 3 + 1] - SKIRT_M, positions[src * 3 + 2]], k * 3);
    colors.set([colors[src * 3], colors[src * 3 + 1], colors[src * 3 + 2]], k * 3);
  });
  const idx: number[] = [];
  for (let j = 0; j < segs; j++) {
    for (let i = 0; i < segs; i++) {
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  for (let b = 0; b < border.length; b++) {
    const s0 = border[b], s1 = border[(b + 1) % border.length];
    const k0 = grid + b, k1 = grid + ((b + 1) % border.length);
    idx.push(s0, k0, s1, s1, k0, k1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.userData.gridVertices = grid;
  geo.userData.skirtVertices = border.length;
  return geo;
}

export function lodSegments(ring: number): number {
  return ring <= 0 ? 64 : ring === 1 ? 40 : ring === 2 ? 24 : 12;
}

export function createGameScene(): {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  update(state: WorldState): void;
  setCameraMode(mode: CameraMode): void;
  toggleCamera(): CameraMode;
  dispose(): void;
  readonly cameraMode: CameraMode;
} {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(FOG_COLOR);
  scene.fog = new THREE.Fog(FOG_COLOR, FOG_NEAR_M, FOG_FAR_M);
  const sky = buildSkyDome();
  scene.add(sky);
  const terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, side: THREE.DoubleSide });

  const camera = new THREE.PerspectiveCamera(65, 16 / 9, 1, 60000);

  scene.add(new THREE.HemisphereLight(0xcfe0f0, 0x6b6a55, 1.0));
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
  sun.position.set(-3000, 5000, 2000);
  scene.add(sun);

  // Sea with animated waves (vertex displacement, centred on the player).
  const seaGeo = new THREE.PlaneGeometry(SEA_SIZE, SEA_SIZE, 120, 120);
  seaGeo.rotateX(-Math.PI / 2);
  const seaMat = new THREE.MeshStandardMaterial({ color: 0x2e7389, roughness: 0.28, metalness: 0.1, flatShading: true });
  // Fresnel: at grazing angles the sea reflects the pale horizon sky, so it no longer reads as a flat dark plane.
  seaMat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float seaFres = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 3.0);
       outgoingLight = mix(outgoingLight, vec3(0.62, 0.75, 0.84), clamp(seaFres * 0.75, 0.0, 0.75));
       #include <opaque_fragment>`);
  };
  const sea = new THREE.Mesh(seaGeo, seaMat);
  sea.name = 'sea';
  sea.position.y = -0.3;
  scene.add(sea);
  const seaBase = Float32Array.from((seaGeo.attributes.position as THREE.BufferAttribute).array);

  const terrain = new THREE.Group();
  terrain.name = 'terrain';
  scene.add(terrain);
  const chunks = new Map<string, { mesh: THREE.Mesh; segs: number }>();

  const aircraft = buildSkyhawk();
  scene.add(aircraft);

  const shipMeshes = new Map<string, THREE.Group>();
  // Distant markers: a ship is ~120 m long, a few pixels beyond a couple of km (and inside fog); a fixed-size
  // screen-space sprite keeps it findable. Hidden when close, where the model itself is visible.
  const markers = new Map<string, THREE.Sprite>();
  const markerMat = new THREE.SpriteMaterial({ color: 0xf2efe2, sizeAttenuation: false, fog: false, depthTest: false, transparent: true, opacity: 0.9 });
  const bombMeshes = new Map<string, THREE.Mesh>();
  const bombGeo = new THREE.CapsuleGeometry(0.2, 0.9, 3, 8);
  const bombMat = new THREE.MeshStandardMaterial({ color: 0x8a7c58, roughness: 0.8 });
  let tankerMesh: THREE.Group | null = null;
  const kindOf = new Map<string, ShipKind>();
  let mode: CameraMode = 'cockpit';

  function updateTerrain(px: number, pz: number) {
    const ccx = Math.floor(px / CHUNK);
    const ccz = Math.floor(pz / CHUNK);
    const wanted = new Set<string>();
    for (let dx = -RINGS; dx <= RINGS; dx++) {
      for (let dz = -RINGS; dz <= RINGS; dz++) {
        const cx = ccx + dx, cz = ccz + dz;
        const key = `${cx},${cz}`;
        wanted.add(key);
        const segs = lodSegments(Math.max(Math.abs(dx), Math.abs(dz)));
        const cur = chunks.get(key);
        if (cur && cur.segs === segs) continue;
        if (cur) { terrain.remove(cur.mesh); cur.mesh.geometry.dispose(); }
        const mesh = new THREE.Mesh(buildTerrainGeometry(cx, cz, CHUNK, segs), terrainMat);
        mesh.position.set(cx * CHUNK + CHUNK / 2, 0, cz * CHUNK + CHUNK / 2);
        mesh.name = `terrain_${cx}_${cz}`;
        terrain.add(mesh);
        chunks.set(key, { mesh, segs });
      }
    }
    for (const [key, c] of chunks) {
      if (!wanted.has(key)) { terrain.remove(c.mesh); c.mesh.geometry.dispose(); chunks.delete(key); }
    }
  }

  function updateSea(t: number, px: number, pz: number) {
    sea.position.x = Math.round(px / 1000) * 1000; // snap so waves do not swim
    sea.position.z = Math.round(pz / 1000) * 1000;
    const arr = (seaGeo.attributes.position as THREE.BufferAttribute);
    for (let i = 0; i < arr.count; i++) {
      const x = seaBase[i * 3] + sea.position.x;
      const z = seaBase[i * 3 + 2] + sea.position.z;
      arr.setY(i, Math.sin(x * 0.004 + t * 0.8) * 1.1 + Math.cos(z * 0.006 - t * 0.6) * 0.9 + Math.sin((x + z) * 0.013 + t * 1.4) * 0.4);
    }
    arr.needsUpdate = true;
    seaGeo.computeVertexNormals();
  }

  function sync<T extends THREE.Object3D>(map: Map<string, T>, ids: string[], make: (id: string) => T) {
    const set = new Set(ids);
    for (const id of ids) if (!map.has(id)) { const o = make(id); map.set(id, o); scene.add(o); }
    for (const [id, o] of map) if (!set.has(id)) { scene.remove(o); disposeObject(o); map.delete(id); }
  }

  function update(state: WorldState): void {
    const f = state.flight;
    updateTerrain(f.position.x, f.position.z);
    updateSea(state.time, f.position.x, f.position.z);

    aircraft.position.set(f.position.x, f.position.y, f.position.z);
    aircraft.quaternion.copy(attitude(f));
    aircraft.visible = mode === 'chase';

    for (const s of state.ships) kindOf.set(s.id, s.kind);
    sync(shipMeshes, state.ships.filter((s) => s.hp > 0).map((s) => s.id), (id) => buildShip(kindOf.get(id) ?? 'frigate'));
    for (const s of state.ships) {
      const m = shipMeshes.get(s.id);
      if (!m) continue;
      m.position.set(s.position.x, 0, s.position.z);
      if (Math.hypot(s.velocity.x, s.velocity.z) > 0.1) m.rotation.y = Math.atan2(-s.velocity.x, -s.velocity.z);
    }

    sync(bombMeshes, state.bombs.map((b) => b.id), () => new THREE.Mesh(bombGeo, bombMat));
    for (const b of state.bombs) {
      const m = bombMeshes.get(b.id);
      if (!m) continue;
      m.position.set(b.position.x, b.position.y, b.position.z);
      const v = new THREE.Vector3(b.velocity.x, b.velocity.y, b.velocity.z);
      if (v.lengthSq() > 1e-6) m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize());
    }

    if (state.tanker) {
      if (!tankerMesh) { tankerMesh = buildSkyhawk(); tankerMesh.scale.setScalar(2.2); scene.add(tankerMesh); }
      tankerMesh.position.set(state.tanker.position.x, state.tanker.position.y, state.tanker.position.z);
      const v = state.tanker.velocity;
      tankerMesh.rotation.y = Math.atan2(-v.x, -v.z);
    } else if (tankerMesh) { scene.remove(tankerMesh); disposeObject(tankerMesh); tankerMesh = null; }

    const pose = poseFor(mode, f);
    camera.position.copy(pose.position);
    camera.quaternion.copy(pose.quaternion);
    sky.position.copy(camera.position);

    const live = new Set(state.ships.filter((s) => s.hp > 0).map((s) => s.id));
    for (const s of state.ships) {
      if (!live.has(s.id)) continue;
      let mk = markers.get(s.id);
      if (!mk) { mk = new THREE.Sprite(markerMat); mk.scale.set(0.012, 0.012, 1); mk.name = `marker_${s.id}`; markers.set(s.id, mk); scene.add(mk); }
      mk.position.set(s.position.x, 25, s.position.z);
      mk.visible = camera.position.distanceTo(mk.position) > MARKER_MIN_DIST_M;
    }
    for (const [id, mk] of markers) if (!live.has(id)) { scene.remove(mk); markers.delete(id); }
  }

  return {
    scene, camera, update,
    setCameraMode(m) { mode = m; },
    toggleCamera() { mode = mode === 'cockpit' ? 'chase' : 'cockpit'; return mode; },
    get cameraMode() { return mode; },
    dispose() {
      for (const c of chunks.values()) c.mesh.geometry.dispose();
      chunks.clear();
      terrainMat.dispose();
      seaGeo.dispose(); (sea.material as THREE.Material).dispose();
      sky.geometry.dispose(); (sky.material as THREE.Material).dispose();
      bombGeo.dispose(); bombMat.dispose(); markerMat.dispose(); markers.clear();
      for (const o of [aircraft, tankerMesh, ...shipMeshes.values()]) if (o) disposeObject(o);
      shipMeshes.clear(); bombMeshes.clear(); tankerMesh = null;
    },
  };
}
