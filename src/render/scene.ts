import * as THREE from 'three';
import type { ShipKind } from '../data/schema';
import type { WorldState } from '../sim/world';
import { heightAt } from '../world/terrain';
import { buildAirfieldBuildings, buildCoastFeatures, buildRunway } from './landmarks';
import { buildShip, buildSkyhawk, disposeObject } from './models';
import { attitude, poseFor, type CameraMode } from './cameras';

const FOG_COLOR = 0xaab8c4;
const CHUNK = 4000;       // chunk edge, m
const RINGS = 3;          // chunks visible each side of the player
const SEA_SIZE = 120000;
const SKIRT_M = 80;       // skirt depth hiding LOD cracks between chunks
const SKY_RADIUS = 40000;
export const SEABED_Y = -8;
/** The Skyhawk is drawn a bit larger than life so it reads clearly from the chase camera. */
export const AIRCRAFT_VISUAL_SCALE = 1.5;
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
  const zenith = new THREE.Color(0x2f5d8f), mid = new THREE.Color(0x7fa6c8), horizon = new THREE.Color(0xe3d6c0); // warm haze at the horizon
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

/** Soft cloud puff texture built from value noise in a DataTexture (no canvas, so it also works headless). */
function cloudTexture(): THREE.DataTexture {
  const N = 64, data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x / (N - 1)) * 2 - 1, v = (y / (N - 1)) * 2 - 1;
    const r = Math.sqrt(u * u + v * v);
    const n = 0.6 * vnoise(x / 9, y / 9) + 0.4 * vnoise(x / 4, y / 4);
    const a = Math.max(0, 1 - r) ** 1.4 * (0.45 + n * 0.9);
    const shade = 255 - Math.round((1 - (v * 0.5 + 0.5)) * 50); // darker underside
    const i = (y * N + x) * 4;
    data[i] = shade; data[i + 1] = shade; data[i + 2] = Math.min(255, shade + 4); data[i + 3] = Math.round(Math.min(1, a) * 230);
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

/** Two layers of billboard cloud puffs in clusters around the player; the group follows the camera in x/z. */
export function buildClouds(): THREE.Group {
  const grp = new THREE.Group();
  grp.name = 'clouds';
  const tex = cloudTexture();
  const mat = new THREE.SpriteMaterial({ map: tex, fog: false, transparent: true, depthWrite: false });
  let seed = 7;
  const rnd = (): number => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return ((seed >>> 0) / 4294967296); };
  const layers: [number, number, number][] = [[1800, 14, 1500], [3200, 10, 2600]]; // altitude, clusters, size
  for (const [alt, count, size] of layers) {
    for (let c = 0; c < count; c++) {
      const ang = rnd() * Math.PI * 2, dist = 6000 + rnd() * 24000;
      const cx = Math.cos(ang) * dist, cz = Math.sin(ang) * dist;
      for (let k = 0; k < 6; k++) {
        const sp = new THREE.Sprite(mat);
        const sc = size * (0.6 + rnd() * 0.8);
        sp.scale.set(sc * 1.6, sc, 1);
        sp.position.set(cx + (rnd() - 0.5) * size * 1.6, alt + (rnd() - 0.5) * size * 0.25, cz + (rnd() - 0.5) * size * 1.2);
        sp.renderOrder = -0.5;
        grp.add(sp);
      }
    }
  }
  return grp;
}

function vhash(ix: number, iz: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Smooth value noise in [0,1]. */
export function vnoise(x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = vhash(ix, iz), b = vhash(ix + 1, iz), c = vhash(ix, iz + 1), d = vhash(ix + 1, iz + 1);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}

const C_BEACH = new THREE.Color(0xb3a47a), C_STEPPE = new THREE.Color(0x7d8a4c), C_GRASS = new THREE.Color(0x667a3c);
const C_SCRUB = new THREE.Color(0x5a5636), C_SAND = new THREE.Color(0xa59468), C_ROCK = new THREE.Color(0x7c776a);
const _tmp = new THREE.Color();

/**
 * Terrain colour: patches of steppe grass, dry sand, dark scrub and, with height, bare rock, so the ground has
 * visible variation (speed and altitude read against it). Deterministic in world x,z.
 */
export function terrainColor(h: number, out: THREE.Color, x = 0, z = 0): THREE.Color {
  const patch = vnoise(x / 700, z / 700);
  const fine = vnoise(x / 120, z / 120);
  if (h < 3) return out.copy(C_BEACH).lerp(C_SAND, fine * 0.5);
  out.copy(C_GRASS).lerp(C_STEPPE, patch);
  out.lerp(_tmp.copy(C_SAND), Math.max(0, vnoise(x / 1500 + 9, z / 1500 + 4) - 0.55) * 2.2);
  out.lerp(_tmp.copy(C_SCRUB), Math.max(0, fine - 0.55) * 1.8);
  out.lerp(_tmp.copy(C_ROCK), Math.min(1, Math.max(0, (h - 80) / 220)));
  return out;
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
      terrainColor(h, col, x0 + lx, z0 + lz);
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
  const clouds = buildClouds();
  scene.add(clouds);
  const terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, side: THREE.DoubleSide });
  // Fine procedural detail in the fragment shader (value noise at 4/20/90 m) so the ground has texture at low altitude.
  terrainMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWorldPos;
        float th(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float tn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(th(i), th(i+vec2(1,0)), f.x), mix(th(i+vec2(0,1)), th(i+vec2(1,1)), f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float terrainDetail = 0.55 * tn(vWorldPos.xz / 4.0) + 0.3 * tn(vWorldPos.xz / 20.0) + 0.15 * tn(vWorldPos.xz / 90.0);
        diffuseColor.rgb *= 0.72 + 0.5 * terrainDetail;`);
  };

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
       // Sun glitter: sparkle where the wave normal mirrors the sun towards the eye.
       vec3 sunDir = normalize((viewMatrix * vec4(-0.45, 0.75, 0.3, 0.0)).xyz);
       float glint = pow(max(dot(reflect(-sunDir, normalize(normal)), normalize(vViewPosition)), 0.0), 60.0);
       outgoingLight += vec3(1.0, 0.93, 0.78) * glint * 0.9;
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
  aircraft.scale.setScalar(AIRCRAFT_VISUAL_SCALE);
  scene.add(aircraft);
  // Fake ground shadow under the aircraft: a dark ellipse on the surface helps judge height and speed.
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1, 20),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
  );
  shadow.name = 'aircraft_shadow';
  shadow.rotation.x = -Math.PI / 2;
  scene.add(shadow);
  scene.add(buildRunway(), buildAirfieldBuildings(), buildCoastFeatures());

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
  let mode: CameraMode = 'chase'; // external view by default: the aircraft must be visible (C toggles the cockpit)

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
    const ground = Math.max(heightAt(f.position.x, f.position.z), 0);
    const agl = f.position.y - ground;
    shadow.visible = agl < 3000;
    shadow.position.set(f.position.x, ground + 0.4, f.position.z);
    shadow.rotation.z = f.heading;
    shadow.scale.set(5 + agl * 0.01, 9 + agl * 0.02, 1);
    (shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.08, 0.38 - agl / 4000);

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
    clouds.position.set(camera.position.x, 0, camera.position.z);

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
      clouds.traverse((o) => { if (o instanceof THREE.Sprite) o.geometry; });
      (clouds.children[0] as THREE.Sprite | undefined)?.material.map?.dispose(); (clouds.children[0] as THREE.Sprite | undefined)?.material.dispose();
      sky.geometry.dispose(); (sky.material as THREE.Material).dispose();
      bombGeo.dispose(); bombMat.dispose(); markerMat.dispose(); markers.clear();
      for (const o of [aircraft, tankerMesh, ...shipMeshes.values()]) if (o) disposeObject(o);
      shipMeshes.clear(); bombMeshes.clear(); tankerMesh = null;
    },
  };
}
