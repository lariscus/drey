import { createDecisionCard } from '../../../../libs/cards/src/decision-card';
import { createQuestionCard } from '../../../../libs/cards/src/question-card';
import { i18n } from '../../../../shared/i18n';
import type { DreyPluginApi, TranscriptEntry } from '../../../../shared/plugin-api/renderer';

/**
 * A stand-in for the host's transcript in specs (the real one is Angular, in `src/app/transcript/`): it keeps
 * the entries of the last `update`, which is what a mapping spec reads.
 */
export function fakeTranscriptApi(): { readonly api: Pick<DreyPluginApi, 'ui' | 'settings'>; entries(): readonly TranscriptEntry[] } {
  let last: readonly TranscriptEntry[] = [];
  const api = {
    ui: {
      holdOverlay: () => () => undefined,
      icon: () => document.createElement('span'),
      createTranscript: () => ({
        element: document.createElement('div'),
        update: (entries: readonly TranscriptEntry[]) => {
          last = entries;
        },
        dispose: () => undefined,
      }),
      // req-899: the one question card, as the host draws it.
      createDecisionCard: (...[view, callbacks, begun]: Parameters<DreyPluginApi['ui']['createDecisionCard']>) =>
        createDecisionCard(view, { t: i18n.t.bind(i18n), icon: () => document.createElement('i') }, callbacks, begun),
      createQuestionCard: (view: Parameters<DreyPluginApi['ui']['createQuestionCard']>[0], callbacks?: Parameters<DreyPluginApi['ui']['createQuestionCard']>[1]) =>
        createQuestionCard(view, { t: i18n.t.bind(i18n) }, callbacks),
    },
    settings: { get: () => Promise.resolve(false), set: () => Promise.resolve() },
  } as unknown as Pick<DreyPluginApi, 'ui' | 'settings'>;
  return { api, entries: () => last };
}
