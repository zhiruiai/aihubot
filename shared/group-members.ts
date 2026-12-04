import type { BotAgent } from './types.js';

export const GROUP_MIN_MEMBERS = 2;

export function conversationAgents(
  agentIds: readonly string[] = [],
  agents: readonly BotAgent[] = [],
): BotAgent[] {
  return agentIds
    .map((id) => agents.find((agent) => agent.id === id))
    .filter((agent) => agent !== undefined);
}
