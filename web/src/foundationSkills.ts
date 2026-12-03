import { foundation } from '../../shared/starter-skill-packs.json';

const foundationIds = new Set(foundation);

export function isFoundationSkill(id: string) {
  return foundationIds.has(id);
}
