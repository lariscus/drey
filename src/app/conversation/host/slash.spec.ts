import { describe, expect, it } from 'vitest';
import type { CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import type { SlashItem, SlashSection, SlashSource } from '../../../../shared/plugin-api/renderer';
import { commandsForQuery, commandsSlashSource, slashCompletionSource, type SlashCommand } from './slash';

/** The composer's `/` menu (req-537, req-881), from the Assistant's `prompt-slash.spec.ts` (req-940). */

const PROMPTS: readonly SlashItem[] = [
  { label: 'Review', description: 'Check the note', insert: 'Body of Review' },
  { label: 'Summarize', insert: 'Body of Summarize' },
];

/** A context over `doc` with the caret at its end. */
function contextOf(doc: string): CompletionContext {
  return {
    matchBefore: (re: RegExp) => {
      const tail = new RegExp(`(?:${re.source})$`).exec(doc);
      return tail === null ? null : { from: tail.index, to: doc.length, text: tail[0] };
    },
  } as unknown as CompletionContext;
}

/** The base's `/` menu over these sources, as `api.conversations.slash` reads it: by order, the empty ones left out. */
const menuOf =
  (sources: readonly SlashSource[]) =>
  async (query: string): Promise<readonly SlashSection[]> => {
    const ctx = { responderId: 'assistant', conversation: { id: null } };
    const sorted = [...sources].sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
    const listed = await Promise.all(sorted.map(async (s) => ({ source: s.id, label: s.label, items: await s.items(query, ctx) })));
    return listed.filter((section) => section.items.length > 0);
  };

/** A source whose rows fill the composer, as the prompts folder's do. */
const promptsOf = (items: readonly SlashItem[]): SlashSource => ({ id: 'p.prompts', label: 'Prompts', order: 50, items: (query) => Promise.resolve(items.filter((one) => one.label.toLowerCase().includes(query))) });

const source = (items: readonly SlashItem[]) => slashCompletionSource(menuOf([promptsOf(items)]));

const labels = (result: CompletionResult | null): string[] => (result?.options ?? []).map((option) => option.label);

describe('the slash completion', () => {
  it('opens on a slash that starts the composer, and stays shut later in the text or on no match', async () => {
    expect(labels(await source(PROMPTS)(contextOf('/')))).toEqual(['Review', 'Summarize']);
    expect(labels(await source(PROMPTS)(contextOf('/summ')))).toEqual(['Summarize']);
    expect(await source(PROMPTS)(contextOf('see a/b'))).toBeNull();
    expect(await source(PROMPTS)(contextOf('text /summ'))).toBeNull();
    expect(await source(PROMPTS)(contextOf('/xyz'))).toBeNull();
  });

  it('carries the description as the detail and replaces the /word with the text; a row with neither text nor action does nothing', async () => {
    const option = (await source(PROMPTS)(contextOf('/rev')))?.options[0];
    expect(option?.detail).toBe('Check the note');
    const dispatched: unknown[] = [];
    const view = { dispatch: (spec: unknown) => dispatched.push(spec) };
    (option?.apply as (v: unknown, c: unknown, from: number, to: number) => void)(view, option, 0, 4);
    expect(dispatched).toEqual([{ changes: { from: 0, to: 4, insert: 'Body of Review' }, selection: { anchor: 'Body of Review'.length }, userEvent: 'input.insert' }]);
    const quiet = (await source([{ label: 'No prompts' }])(contextOf('/')))?.options[0];
    (quiet?.apply as (v: unknown) => void)(view);
    expect(dispatched).toHaveLength(1);
  });
});

/** req-784 (SDK 1.134): the chat on screen's commands above the prompts, each group under its head. */
describe('the commands in the slash menu', () => {
  const ran: string[] = [];
  const fresh: SlashCommand = { label: 'Start a fresh session', run: () => ran.push('fresh') };
  // Registered prompts first: the order puts the commands above them all the same.
  const withCommands = (prompts: readonly SlashItem[], commands: readonly SlashCommand[]) =>
    slashCompletionSource(menuOf([promptsOf(prompts), commandsSlashSource('Commands', () => commands)]));

  it('lists the commands first, under their own head, and the prompts under theirs', async () => {
    const result = await withCommands(PROMPTS, [fresh])(contextOf('/'));
    expect(labels(result)).toEqual(['Start a fresh session', 'Review', 'Summarize']);
    expect(result?.options.map((option: { type?: string; section?: unknown }) => [option.type, option.section])).toEqual([
      ['command', 'Commands'],
      ['prompt', 'Prompts'],
      ['prompt', 'Prompts'],
    ]);
  });

  it('filters the commands by the typed word, and shows no heads while one group lists rows', async () => {
    expect(labels(await withCommands(PROMPTS, [fresh])(contextOf('/fresh')))).toEqual(['Start a fresh session']);
    expect(commandsForQuery([fresh], 'rev')).toEqual([]);
    const plain = await withCommands(PROMPTS, [])(contextOf('/'));
    expect(plain?.options.map((option: { section?: unknown }) => option.section)).toEqual([undefined, undefined]);
    expect((await withCommands(PROMPTS, [fresh])(contextOf('/fresh')))?.options[0]?.section).toBeUndefined();
  });

  it('choosing a command removes the /word, inserts nothing and runs it', async () => {
    const result = await withCommands(PROMPTS, [fresh])(contextOf('/fre'));
    const option = result!.options[0]!;
    const dispatched: unknown[] = [];
    const view = { dispatch: (spec: unknown) => dispatched.push(spec) };
    (option.apply as (v: unknown, c: unknown, from: number, to: number) => void)(view, option, 0, 4);
    expect(dispatched).toEqual([{ changes: { from: 0, to: 4, insert: '' }, selection: { anchor: 0 } }]);
    expect(ran).toEqual(['fresh']);
  });
});

describe('a source that answers after the menu opened (req-881 review)', () => {
  it('is added: the popup is asked again and reads the fuller list for the same word', async () => {
    let late: (sections: readonly SlashSection[]) => void = () => undefined;
    let asks = 0;
    const reopened: unknown[] = [];
    const completion = slashCompletionSource(
      (_query, onLate) => {
        asks += 1;
        late = onLate;
        return Promise.resolve([{ source: 'quick', label: 'Quick', items: [{ label: 'quick' }] }]);
      },
      (context) => reopened.push(context),
    );
    expect(labels(await completion(contextOf('/')))).toEqual(['quick']);
    late([
      { source: 'slow', label: 'Slow', items: [{ label: 'slow' }] },
      { source: 'quick', label: 'Quick', items: [{ label: 'quick' }] },
    ]);
    expect(reopened).toHaveLength(1);
    const again = await completion(contextOf('/'));
    expect(labels(again)).toEqual(['slow', 'quick']);
    expect(again?.options.map((option: { section?: unknown }) => option.section)).toEqual(['Slow', 'Quick']);
    expect(asks).toBe(1);
  });
});

describe('the commands source reads the conversation it is asked about (req-881 review)', () => {
  it('lists the commands of the context, none for another', async () => {
    const run = (): void => undefined;
    const commands = commandsSlashSource('Commands', (context) => (context.conversation.id === 'r1' ? [{ label: 'Start a fresh session', run }] : []));
    expect((await commands.items('', { responderId: 't.mc', conversation: { id: 'r1' } })).map((i) => i.label)).toEqual(['Start a fresh session']);
    expect(await commands.items('', { responderId: 't.mc', conversation: { id: 'r2' } })).toEqual([]);
  });
});
