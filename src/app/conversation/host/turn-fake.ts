/**
 * Specs' stand-in for the base's `conversations.startTurn` (SDK 1.160, req-878): a turn on a conversation target runs
 * through the same adapter the base uses (`shared/conversation/target-responder.ts`), so a fake API need only list its
 * targets. A turn on an id no target has ends with an error, as the base answers a responder nobody registered.
 */
import type { ConversationTarget, DreyPluginApi, TurnHandle, TurnRequest } from '../../../../shared/plugin-api/renderer';
import { runTargetTurn } from '../../../../shared/conversation';

export function targetTurns(targets: () => readonly ConversationTarget[]): (responderId: string, turn: TurnRequest) => TurnHandle {
  return (responderId, turn) => {
    const controller = new AbortController();
    const target = targets().find((entry) => entry.id === responderId);
    const result = target === undefined ? Promise.resolve({ text: '', error: `no responder "${responderId}"` }) : runTargetTurn(target, turn, controller.signal);
    return { result, cancel: () => controller.abort() };
  };
}

/**
 * Specs' stand-in for the base's `turnVaults` (SDK 1.185): every vault of the fake's `vault.listVaults`, none when the
 * registry fails — as the base resolves it.
 */
export function turnVaultsFake(api: () => Pick<DreyPluginApi, 'vault'> | undefined): { turnVaults: () => Promise<readonly string[]> } {
  return {
    turnVaults: async () => {
      try {
        return ((await api()?.vault.listVaults()) ?? []).map((entry) => entry.id);
      } catch {
        return [];
      }
    },
  };
}
