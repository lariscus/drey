// i18n: catalog
/**
 * Blender as a conversation target (board open point 4): one segment beside
 * the Assistant's others. The plugin's main side owns the thread and Pia's
 * turn; this file maps its plain data onto the Assistant's thread.
 */
import type { ConversationMessage, ConversationTarget, ConversationThread } from '../../../shared/plugin-api/plugin-api';
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { TARGET_ID, type ThreadEntry, type ThreadState } from '../shared/thread';
import type { Bridge } from './dom';
import type { Translate } from './i18n';
import { PANEL_ICON } from './blender-panel';
import { mountPinned } from './pinned-strip';
import type { BridgeState } from './state';
import { takesTickets } from './ticket';

export function toMessage(api: DreyPluginApi, entry: ThreadEntry): ConversationMessage {
  const base = { id: entry.id, role: entry.role, at: entry.at } as const;
  if (entry.error !== undefined) {
    return { ...base, role: 'agent', text: '', error: entry.error };
  }
  if (entry.tool !== undefined) {
    const time = api.i18n.formatTime(new Date(entry.at));
    return { ...base, role: 'agent', text: `${entry.tool.name} ${entry.tool.summary}`.trim(), line: { time } };
  }
  if (entry.role === 'agent') {
    // req-724: the companion's name, as the owner set it.
    return { ...base, text: entry.text, author: api.i18n.t('blender_bridge.speaker.assistant') };
  }
  return { ...base, text: entry.text };
}

export function toThread(api: DreyPluginApi, state: ThreadState): ConversationThread {
  return {
    id: state.id,
    title: state.title,
    messages: state.entries.map((entry) => toMessage(api, entry)),
    ...(state.notice === null ? {} : { notice: state.notice }),
  };
}

export function registerTarget(api: DreyPluginApi, t: Translate, bridge: Bridge, state: BridgeState): () => void {
  const target: ConversationTarget = {
    id: TARGET_ID,
    label: t('blender_bridge.target.label'),
    icon: PANEL_ICON,
    thread: async () => toThread(api, await bridge.call('thread')),
    send: async (text, options) => {
      const thread = options?.conversation?.id ?? null; // D-293: the thread it was sent in; main refuses it in another one
      return toThread(api, await bridge.call('send', { text, ...(thread === null ? {} : { thread }), tickets: takesTickets(api) }));
    },
    act: async () => toThread(api, await bridge.call('thread')),
    newThread: async () => toThread(api, await bridge.call('newThread')),
    onThreadChange: (listener) => bridge.on('thread', () => listener()),
    pinned: (host) => mountPinned(api, t, bridge, state, host),
  };
  return api.conversations.registerTargets({
    targets: () => [target],
    onChange: () => () => undefined,
  });
}
