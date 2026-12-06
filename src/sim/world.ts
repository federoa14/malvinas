import type { ShipKind } from '../data/schema';
import type { FlightState, Vec3 } from './flight';

export interface ShipState {
  id: string;
  kind: ShipKind;
  position: Vec3;
  velocity: Vec3;
  hp: number;
}

export interface Bomb {
  id: string;
  weaponId: string;
  position: Vec3;
  velocity: Vec3;
  armed: boolean;
  age: number;
}

export interface TankerState {
  position: Vec3;
  velocity: Vec3;
  fuelAvailableKg: number;
}

export interface DefenseState {
  id: string;
  defenseId: string;
  position: Vec3;
  hp: number;
  cooldownS: number;
}

export interface Hit {
  targetId: string;
  position: Vec3;
  damage: number;
  time: number;
}

export interface WorldState {
  time: number;
  flight: FlightState;
  ships: ShipState[];
  bombs: Bomb[];
  tanker: TankerState | null;
  defenses: DefenseState[];
  /** Hits of the CURRENT frame only (the mission state accumulates them); targetId 'player' marks damage to the aircraft. */
  hits?: Hit[];
}
