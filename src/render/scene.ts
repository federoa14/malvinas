import * as THREE from 'three';
import type { WorldState } from '../sim/world';
import { heightAt } from '../world/terrain';
import { buildShip, buildSkyhawk, shipKindFromId } from './models';
import { attitude, poseFor, type CameraMode } from './cameras';

const FOG_COLOR = 0xaab8c4;
const CHUNK = 4000;       // chunk edge, m
const RINGS = 3;          // chunks visible each side of the player
const SEA_SIZE = 120000;

function skyTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 4; c.height = 256;
  const ctx = c.getContext('2d');
  if (ctx) {
    const gr = ctx.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, '#2f5d8f');
    gr.addColorStop(0.55, '#7fa6c8');
    gr.addColorStop(1, '#c9d4dc');
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, 4, 256);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Height-tinted colour: steppe, scrub and bare ground; beach near sea level. */
function terrainColor(h: number, out: THREE.Color): THREE.Color {
  if (h < 3) return out.setHex(0x8d8468);
  if (h < 60) return out.setHex(0x6f7449).lerp(new THREE.Color(0x857a52), Math.min(1, h / 60));
  return out.setHex(0x857a52).lerp(new THREE.Color(0x6c675a), Math.min(1, (h - 60) / 300));
}

/** Terrain chunk sampled from heightAt; resolution drops with ring distance (LOD). */
export function buildTerrainChunk(cx: number, cz: number, size: number, segs: number): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const col = new THREE.Color();
  const x0 = cx * size + size / 2;
  const z0 = cz * size + size / 2;
  for (let i = 0; i < pos.count; i++) {
    const x = x0 + pos.getX(i);
    const z = z0 + pos.getZ(i);
    const h = heightAt(x, z);
    pos.setY(i, Math.max(h, -2));
    terrainColor(h, col);
    colors[i * 3] = col.r; colors[i * 3 + 1] = col.g; colors[i * 3 + 2] = col.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }));
  mesh.position.set(x0, 0, z0);
  mesh.name = `terrain_${cx}_${cz}`;
  return mesh;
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
  readonly cameraMode: CameraMode;
} {
  const scene = new THREE.Scene();
  scene.background = skyTexture();
  scene.fog = new THREE.Fog(FOG_COLOR, 6000, 22000);

  const camera = new THREE.PerspectiveCamera(65, 16 / 9, 1, 60000);

  scene.add(new THREE.HemisphereLight(0xcfe0f0, 0x6b6a55, 1.0));
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
  sun.position.set(-3000, 5000, 2000);
  scene.add(sun);

  // Sea with animated waves (vertex displacement, centred on the player).
  const seaGeo = new THREE.PlaneGeometry(SEA_SIZE, SEA_SIZE, 120, 120);
  seaGeo.rotateX(-Math.PI / 2);
  const sea = new THREE.Mesh(seaGeo, new THREE.MeshStandardMaterial({ color: 0x1d3f55, roughness: 0.35, metalness: 0.2, flatShading: true }));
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
  const bombMeshes = new Map<string, THREE.Mesh>();
  const bombGeo = new THREE.CapsuleGeometry(0.2, 0.9, 3, 8);
  const bombMat = new THREE.MeshStandardMaterial({ color: 0x8a7c58, roughness: 0.8 });
  let tankerMesh: THREE.Group | null = null;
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
        const mesh = buildTerrainChunk(cx, cz, CHUNK, segs);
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
    for (const [id, o] of map) if (!set.has(id)) { scene.remove(o); map.delete(id); }
  }

  function update(state: WorldState): void {
    const f = state.flight;
    updateTerrain(f.position.x, f.position.z);
    updateSea(state.time, f.position.x, f.position.z);

    aircraft.position.set(f.position.x, f.position.y, f.position.z);
    aircraft.quaternion.copy(attitude(f));
    aircraft.visible = mode === 'chase';

    sync(shipMeshes, state.ships.filter((s) => s.hp > 0).map((s) => s.id), (id) => buildShip(shipKindFromId(id)));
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
    } else if (tankerMesh) { scene.remove(tankerMesh); tankerMesh = null; }

    const pose = poseFor(mode, f);
    camera.position.copy(pose.position);
    camera.quaternion.copy(pose.quaternion);
  }

  return {
    scene, camera, update,
    setCameraMode(m) { mode = m; },
    toggleCamera() { mode = mode === 'cockpit' ? 'chase' : 'cockpit'; return mode; },
    get cameraMode() { return mode; },
  };
}
