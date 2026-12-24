// i18n: catalog
import type { MessageKey } from '../../../shared/i18n';
import type { DefaultPromptRow, DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { nameKeyOf, sourceKeyOf, type DefaultPromptSourceKey, type DefaultPromptState } from '../shared/default-prompts';

/** The source line's key per composition (a table, so every key stands written out for the catalog check). */
const SOURCE_KEYS: Readonly<Record<DefaultPromptSourceKey, MessageKey>> = {
  default: 'assistant.default_prompts.source.default',
  default_personal: 'assistant.default_prompts.source.default_personal',
  default_workspace: 'assistant.default_prompts.source.default_workspace',
  default_both: 'assistant.default_prompts.source.default_both',
  replaced_personal: 'assistant.default_prompts.source.replaced_personal',
  replaced_personal_workspace: 'assistant.default_prompts.source.replaced_personal_workspace',
  replaced_workspace: 'assistant.default_prompts.source.replaced_workspace',
};

/** One shipped default as a row of the *Default prompts* card (req-847, board frame A). */
export function defaultPromptRowOf(api: DreyPluginApi, state: DefaultPromptState): DefaultPromptRow {
  const words = api.i18n;
  const nameKey = nameKeyOf(state.id);
  const label = nameKey === null ? state.id : words.t(nameKey);
  const changed = state.changed;
  return {
    key: state.id,
    label,
    source: words.t(SOURCE_KEYS[sourceKeyOf(state.layers)], { workspace: state.workspace ?? '' }),
    kind: 'prompt',
    ...(changed === null
      ? {}
      : {
          difference: {
            title: words.t('assistant.default_prompts.difference_title', { name: label }),
            path: changed.path,
            before: changed.text,
            after: state.shippedText,
            beforeLabel: changed.replaced > 0 ? words.t('assistant.default_prompts.your_text_version', { version: changed.replaced }) : words.t('assistant.default_prompts.your_text'),
            afterLabel: words.t('assistant.default_prompts.default_version', { version: state.version }),
          },
        }),
    open: () => void openLayer(api, state.id),
  };
}

async function openLayer(api: DreyPluginApi, id: string): Promise<void> {
  const path = (await api.backend.invoke('prompts:open', { id })) as string | null;
  if (typeof path === 'string') {
    await api.documents.openFile(path);
  }
}

/** req-847: the Assistant's shipped defaults as rows of Settings → Assistant's *Default prompts* card. */
export function registerDefaultPrompts(api: DreyPluginApi): void {
  api.ui.registerDefaultPromptSource({
    id: 'assistant',
    rows: async () => {
      const states = (await api.backend.invoke('prompts:defaults')) as readonly DefaultPromptState[] | null;
      return (states ?? []).map((state) => defaultPromptRowOf(api, state));
    },
  });
}
