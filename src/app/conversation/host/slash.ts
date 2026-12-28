import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import type { EditorView } from '@codemirror/view';
import type { ComposerContext, SlashItem, SlashSection, SlashSource } from '../../../../shared/plugin-api/renderer';
import { foldText } from '../../../../shared/section-search';
import { INSERTED } from './typed-words';

/**
 * The composer's `/` menu (req-537): `/` at the start of the composer lists what the registered slash sources offer
 * (req-881, SDK 1.164, `api.conversations.registerSlashSource`), in the same completion popup the `@` menu uses.
 * The host registers the active chat's commands (req-784; a pick runs it, the `/word` goes and nothing is inserted),
 * the Assistant its prompts folder (req-537; a pick fills the composer with the prompt's body, nothing is sent).
 * Each group stands under its head while more than one lists rows; Escape closes and leaves what was typed.
 */

/** req-784: one command of the menu — its row and what choosing it does. */
export interface SlashCommand {
  readonly label: string;
  readonly description?: string;
  run(): void;
}

/** The base host's commands source (the Assistant's is `assistant.commands`; only one host runs at a time). */
export const COMMANDS_SLASH_SOURCE = 'conversation.commands';

const SLASH_TOKEN = /\/[^\s/]*/;

/** req-784: the commands a `/word` lists — all for an empty word, else those whose name or detail holds it. */
export function commandsForQuery(commands: readonly SlashCommand[], query: string): readonly SlashCommand[] {
  const q = foldText(query);
  return commands.filter((command) => q === '' || foldText(command.label).includes(q) || foldText(command.description ?? '').includes(q));
}

/** The commands of the chat the menu asks about (req-784) as a slash source; `commands` reads them for that context. */
export function commandsSlashSource(label: string, commands: (context: ComposerContext) => readonly SlashCommand[]): SlashSource {
  return {
    id: COMMANDS_SLASH_SOURCE,
    label,
    order: 10,
    items: (query, context) => commandsForQuery(commands(context), query).map((command) => ({ label: command.label, ...(command.description === undefined ? {} : { description: command.description }), run: () => command.run() })),
  };
}

/** The base's `/` menu for a word; a source that answers late comes through `onLate` with the whole list. */
export type SlashMenu = (query: string, onLate: (sections: readonly SlashSection[]) => void) => Promise<readonly SlashSection[]>;

/**
 * The completion source over the base's `/` menu: only on a `/word` that starts the composer. A source that answers
 * after the menu opened is added: the list for the same word is kept and `reopen` asks the popup again, which then
 * reads it instead of asking the base anew.
 */
export function slashCompletionSource(menu: SlashMenu, reopen: (context: CompletionContext) => void = () => undefined): (context: CompletionContext) => Promise<CompletionResult | null> {
  let late: { readonly query: string; readonly sections: readonly SlashSection[] } | null = null;
  return async (context) => {
    const token = context.matchBefore(SLASH_TOKEN);
    if (token === null || token.from !== 0) {
      return null;
    }
    const query = token.text.slice(1);
    let sections: readonly SlashSection[];
    if (late !== null && late.query === query) {
      sections = late.sections;
      late = null;
    } else {
      late = null;
      sections = await menu(query, (fuller) => {
        late = { query, sections: fuller };
        reopen(context);
      });
    }
    const headed = sections.length > 1;
    const options = sections.flatMap((section) => section.items.map((item) => optionOf(item, headed ? section.label : undefined)));
    return options.length === 0 ? null : { from: token.from, options, filter: false };
  };
}

/** One row: a command removes the `/word` and runs; a text replaces it; a quiet row does nothing. */
function optionOf(item: SlashItem, section: string | undefined): Completion {
  const base = { label: item.label, ...(item.description === undefined || item.description === '' ? {} : { detail: item.description }), ...(section === undefined ? {} : { section }) };
  if (item.run !== undefined) {
    const run = item.run.bind(item);
    return {
      ...base,
      type: 'command',
      apply: (view: EditorView, _completion: Completion, from: number, to: number): void => {
        view.dispatch({ changes: { from, to, insert: '' }, selection: { anchor: from } });
        run();
      },
    };
  }
  const insert = item.insert;
  if (insert === undefined) {
    return { ...base, type: 'prompt-empty', apply: () => undefined };
  }
  return {
    ...base,
    type: 'prompt',
    apply: (view: EditorView, _completion: Completion, from: number, to: number): void => {
      view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, userEvent: INSERTED });
    },
  };
}
