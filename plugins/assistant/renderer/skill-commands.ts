/**
 * The two presses in the window that begin a chat about a skill (ADR-0181): *New skill* in Settings, and *Try in a new
 * chat* above an open one. The base runs them by their ids. Neither writes or puts anything into use.
 */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { ChatTarget } from './chat-target.js';
import type { AssistantState } from './state.js';

export interface SkillCommandDeps {
  readonly api: DreyPluginApi;
  readonly state: AssistantState;
  readonly chat: ChatTarget;
}

interface SkillAt {
  readonly vaultId: string;
  readonly path: string;
}

function placeIn(data: unknown): SkillAt | null {
  const { vaultId, path } = (data ?? {}) as { vaultId?: unknown; path?: unknown };
  return typeof vaultId === 'string' && typeof path === 'string' ? { vaultId, path } : null;
}

export function registerSkillCommands({ api, state, chat }: SkillCommandDeps): void {
  const busy = (): void => {
    api.ui.toast({ text: api.i18n.t('assistant.skill.busy') });
  };
  const startNew = async (): Promise<void> => {
    if (await chat.startFresh()) {
      chat.giveBack(`${api.i18n.t('assistant.skill.new_opening')} `);
    } else {
      busy();
    }
  };
  const tryDraft = async ({ vaultId, path }: SkillAt): Promise<void> => {
    if (await chat.startFresh()) {
      state.parts.skills.tryHere({ vaultId, path, name: api.documents.get(path, { vaultId })?.name ?? path, draft: true });
    } else {
      busy();
    }
  };
  api.commands.register({
    id: 'assistant.newSkill',
    label: api.i18n.t('assistant.skill.new'),
    run: () => void startNew(),
  });
  api.commands.register({
    id: 'assistant.trySkill',
    label: api.i18n.t('assistant.skill.try'),
    hidden: true, // it needs the skill it is about, which only the line above an open one names
    run: (payload) => {
      const at = placeIn(payload);
      if (at !== null) {
        void tryDraft(at);
      }
    },
  });
  // The draft main has just made stands open beside the chat.
  api.backend.on('chat:skillMade', (data) => {
    const at = placeIn(data);
    if (at !== null) {
      void api.documents.open(at.path, undefined, { vaultId: at.vaultId });
    }
  });
}
