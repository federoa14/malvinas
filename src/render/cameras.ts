import * as THREE from 'three';
import type { FlightState } from '../sim/flight';

export type CameraMode = 'cockpit' | 'chase';
export interface Pose { position: THREE.Vector3; quaternion: THREE.Quaternion }

/** Aircraft attitude: heading 0 = -z, increasing toward +x; positive roll banks right. */
export function attitude(f: FlightState): THREE.Quaternion {
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(f.gamma, -f.heading, -f.roll, 'YXZ'));
}

/** Pilot eye: slightly above and ahead of the aircraft reference point. */
export function cockpitPose(f: FlightState): Pose {
  const q = attitude(f);
  const offset = new THREE.Vector3(0, 0.75, -1.8).applyQuaternion(q);
  return { position: new THREE.Vector3(f.position.x, f.position.y, f.position.z).add(offset), quaternion: q };
}

/** External chase: behind and above, following heading and pitch but only part of the roll. */
export function chasePose(f: FlightState, distance = 28, height = 7): Pose {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(f.gamma * 0.6, -f.heading, -f.roll * 0.35, 'YXZ'));
  const back = new THREE.Vector3(0, height, distance).applyQuaternion(q);
  const target = new THREE.Vector3(f.position.x, f.position.y, f.position.z);
  const position = target.clone().add(back);
  const m = new THREE.Matrix4().lookAt(position, target.clone().add(new THREE.Vector3(0, 1.5, 0)), new THREE.Vector3(0, 1, 0));
  return { position, quaternion: new THREE.Quaternion().setFromRotationMatrix(m) };
}

export function poseFor(mode: CameraMode, f: FlightState): Pose {
  return mode === 'cockpit' ? cockpitPose(f) : chasePose(f);
}
