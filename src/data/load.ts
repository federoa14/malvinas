import aircraft from '../../data/aircraft.json';
import weapons from '../../data/weapons.json';
import defenses from '../../data/defenses.json';
import airfields from '../../data/airfields.json';
import ships from '../../data/ships.json';
import refuel from '../../data/refuel.json';
import mission from '../../data/mission.json';
import scramble from '../../data/scramble.json';
import scenario from '../../data/scenario.json';
import { validateGameData, type GameData } from './schema';

export function loadGameData(): GameData {
  return validateGameData({ aircraft, weapons, defenses, airfields, mission, refuel, scramble, scenario, ...ships });
}
