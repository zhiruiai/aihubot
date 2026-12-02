import catalog from './system-bots.json' with { type: 'json' };

export type SystemBotId = keyof typeof catalog | 'skill-creator';

export function canonicalSystemBot(id: SystemBotId): keyof typeof catalog {
  return id === 'skill-creator' ? 'skill-finder' : id;
}
