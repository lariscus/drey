/**
 * The `@` completion of a composer (SDK 1.169, req-944): it opens on a bare `@` — in a one-line composer the popup is
 * the affordance — and lists the rows of the mention sources that stand in the conversation (`api.conversations
 * .mentions`). A pick removes the `@word` and attaches the row's attachment to the message instead of inserting text.
 * Moved from the Assistant's composer (`atFileSource`), whose vault files are now its mention source.
 */
import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import type { EditorView } from '@codemirror/view';
import { foldedRange, foldText } from '../../../../shared/section-search';
import type { ComposerContext, MentionItem, TurnAttachment } from '../../../../shared/plugin-api/renderer';
import type { ConversationPanelApi } from '../panel-api';

/** The CodeMirror source for the `@` rows; `attach` takes a pick. */
export function mentionCompletion(
  api: Pick<ConversationPanelApi, 'conversations'>,
  context: () => ComposerContext,
  attach: (attachment: TurnAttachment) => void,
  more: (query: string) => Promise<readonly MentionItem[]> = () => Promise.resolve([]),
): (completion: CompletionContext) => Promise<CompletionResult | null> {
  return async (completion) => {
    const token = completion.matchBefore(/@[^\s@]*/);
    if (token === null) {
      return null;
    }
    const query = token.text.slice(1);
    const items = (await Promise.all([api.conversations.mentions(query, context()), more(query).catch(() => [])])).flat();
    if (items.length === 0) {
      return null;
    }
    return {
      from: token.from,
      options: items.map((item, index) => ({
        label: item.label,
        ...(item.detail === undefined ? {} : { detail: item.detail }),
        // The sources' order stands: the earlier row first.
        boost: -index / items.length,
        apply: (view: EditorView, _completion: Completion, from: number, to: number): void => {
          view.dispatch({ changes: { from, to, insert: '' } });
          attach(item.attachment);
        },
      })),
      // The sources narrowed the rows already; CodeMirror would look for the `@` in the names and drop every one.
      filter: false,
      getMatch: (option: Completion) => foldedRange(option.label, foldText(query)) ?? [],
    };
  };
}
