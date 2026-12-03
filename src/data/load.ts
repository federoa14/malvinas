import aircraft from '../../data/aircraft.json';
import weapons from '../../data/weapons.json';
import defenses from '../../data/defenses.json';
import airfields from '../../data/airfields.json';
import mission from '../../data/mission.json';
import { validateGameData, type GameData } from './schema';

export function loadGameData(): GameData {
  return validateGameData({ aircraft, weapons, defenses, airfields, mission });
}
