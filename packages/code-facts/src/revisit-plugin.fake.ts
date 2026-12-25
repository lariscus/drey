/** A small plugin at five commits and the two changes that were confirmed for it, cut down from a real one: names, imports and calls are as they were. */
type Files = Readonly<Record<string, string>>;

const partsFile = (parts: string): Files => ({ 'docs/architecture/parts-of-code.yaml': `parts:\n${parts}` });
const MAIN = 'plugin/main/index.ts';
const PICK = 'plugin/shared/pick.ts';
const KEYS = "declare module 'keys' {\n  interface Extra { readonly a: true }\n}\nexport {};\n";
const HOST = 'export interface Host { handle(name: string, answer: (given: string) => unknown): void; get<T>(key: string): T | undefined; set(key: string, value: unknown): void }\n';

/** It counts words. */
export const COUNTING: Files = {
  ...partsFile('  window side: [plugin/renderer]\n  main side: [plugin/main]\n  counting: [plugin/shared]\n'),
  'plugin/main/host.ts': HOST,
  [MAIN]: "import { countNote } from '../shared/count';\nimport type { Host } from './host';\nconst plugin = {\n  activate(ctx: Host): void {\n    ctx.handle('countFile', (text) => countNote(text));\n  },\n};\nexport default plugin;\n",
  'plugin/renderer/index.ts': "import { countNote } from '../shared/count';\nimport '../shared/keys';\nconst plugin = {\n  activate(): number {\n    return countNote('a').words;\n  },\n};\nexport default plugin;\n",
  'plugin/shared/count.ts': 'export interface NoteCount { readonly words: number }\nexport function countNote(text: string): NoteCount {\n  return { words: text.length };\n}\n',
  'plugin/shared/keys.ts': KEYS,
};

const CHANNELS = `export interface RevisitNote { readonly id: string; readonly touched: number }
export interface RevisitToday { readonly day: string; readonly picks: readonly RevisitNote[] }
export interface RevisitSettings { readonly longDays: number }
export interface RevisitIdPayload { readonly id: string }
export interface RevisitChannels {
  today: { payload: undefined; result: RevisitToday };
  opened: { payload: RevisitIdPayload; result: RevisitToday };
  settings: { payload: undefined; result: RevisitSettings };
}
export const DEFAULT_LONG_DAYS = 30;
`;
const STATE = "export type PickAnswer = 'hidden' | { readonly putOffUntil: string };\nexport interface PickNote { readonly id: string; readonly touched: number }\n";
const HANDLE = 'export function handlePick(state: PickState, id: string): PickState {\n  return { ...state, handled: { ...state.handled, [id]: \'hidden\' } };\n}\n';
const pickFile = ({ top = '', state = '', input = '', order = 'input.notes.map(({ id }) => id)', stored = '' }: Readonly<Partial<Record<'top' | 'state' | 'input' | 'order' | 'stored', string>>>): string => `${top}${STATE}export interface PickState { readonly day: string; readonly picks: readonly string[]; readonly handled: Readonly<Record<string, PickAnswer>>${state} }
export interface PickInput { readonly notes: readonly PickNote[]; readonly today: string; readonly minDays: number; readonly state?: PickState | undefined${input} }
export interface PickResult { readonly picks: readonly string[]; readonly state: PickState }
${HANDLE}export function pickDaily(input: PickInput): PickResult {
  const picks = ${order};
  return { picks, state: { day: input.today, picks, handled: {}${stored} } };
}
`;
const mainFile = (imports: string, shown: string, stored: string): string => `import { DEFAULT_LONG_DAYS, type RevisitIdPayload, type RevisitNote, type RevisitSettings, type RevisitToday } from '../shared/channels';
import { type PickState, handlePick, pickDaily } from '../shared/pick';
${imports}import type { Host } from './host';
const plugin = {
  activate(ctx: Host): void {
    const notes: RevisitNote[] = [];
    const today = (change?: (state: PickState) => PickState): RevisitToday => {
      const state = ctx.get<PickState>('state');
      const result = pickDaily({ notes, today: 'day', minDays: DEFAULT_LONG_DAYS, state: state && change ? change(state) : state${shown} });
      ctx.set('state', result.state);
${stored}      return { day: 'day', picks: notes };
    };
    const idOf = (given: unknown): string => (given as RevisitIdPayload).id;
    ctx.handle('today', () => today());
    ctx.handle('dismiss', (given) => today((state) => handlePick(state, idOf(given))));
    ctx.handle('settings', (): RevisitSettings => ({ longDays: DEFAULT_LONG_DAYS }));
  },
};
export default plugin;
`;

/** The first order: it shows old notes instead. */
export const REVISIT: Files = {
  ...partsFile('  revisit panel and settings: [plugin/renderer]\n  main side: [plugin/main]\n  picking rules: [plugin/shared]\n'),
  'plugin/main/host.ts': HOST,
  [MAIN]: mainFile('', '', ''),
  'plugin/renderer/index.ts': "import type { RevisitChannels, RevisitNote, RevisitToday } from '../shared/channels';\nimport '../shared/keys';\nconst plugin = {\n  activate(invoke: (channel: keyof RevisitChannels) => RevisitToday): readonly RevisitNote[] {\n    return invoke('today').picks;\n  },\n};\nexport default plugin;\n",
  'plugin/shared/channels.ts': CHANNELS,
  'plugin/shared/keys.ts': KEYS,
  [PICK]: pickFile({}),
};

const FINER = '  revisit panel and settings: [plugin/renderer]\n  main side: [plugin/main]\n  picking rules: [plugin/shared/pick.ts]\n  channel types: [plugin/shared/channels.ts, plugin/shared/keys.ts]\n';
/** The second order begins here. */
export const REVISIT_FINER: Files = { ...REVISIT, ...partsFile(FINER) };

const LOG = `export type ShownLog = Readonly<Record<string, string>>;
export const SHOWN_KEEP_DAYS = 30;
export function recordShown(log: ShownLog, ids: readonly string[], day: string): ShownLog {
  return { ...log, ...Object.fromEntries(ids.map((id) => [id, day])) };
}
export function lastShown(log: ShownLog, id: string): string | undefined {
  return log[id];
}
export function pruneShown(log: ShownLog): ShownLog {
  return log;
}
`;
/** It put the log into the picking rules and left the main side as it was. */
export const LOG_IN_THE_RULES: Files = {
  ...REVISIT_FINER,
  ...partsFile(`${FINER}  shown log: [plugin/shared/pick.ts]\n`),
  [PICK]: pickFile({ top: LOG, state: '; readonly shown?: ShownLog | undefined', order: "input.notes.map(({ id }) => lastShown(input.state?.shown ?? {}, id) ?? id)", stored: ', shown: pruneShown(recordShown({}, picks, input.today))' }),
};
/** Repaired: the log stands in its own file. */
export const LOG_OF_ITS_OWN: Files = {
  ...REVISIT_FINER,
  ...partsFile(`${FINER}  shown log: [plugin/shared/shown.ts]\n`),
  [MAIN]: mainFile("import { type ShownLog, pruneShown, recordShown } from '../shared/shown';\n", ', shown', "      ctx.set('shown', pruneShown(recordShown(shown, result.picks, 'day')));\n").replace('      const result =', "      const shown = ctx.get<ShownLog>('shown') ?? {};\n      const result ="),
  [PICK]: pickFile({ top: "import { lastShown, type ShownLog } from './shown';\n", input: '; readonly shown?: ShownLog | undefined', order: 'input.notes.map(({ id }) => lastShown(input.shown ?? {}, id) ?? id)' }),
  'plugin/shared/shown.ts': LOG,
};

/** What was confirmed for the first order, in its own words, without most of the page. */
export const FIRST_CHANGE = `### Architecture change

- verdict: changes
- why: The plugin stops counting words and becomes a daily reminder of old notes.
- asks: component; missing: "The picking rules decide which notes are shown today and are pure."
- new: pickDaily in plugin/shared; decides: which notes are shown today, from last-touch times, the days that count as long and the owner's put-off and hide choices; not: where the notes come from or where the state is stored
- edge: plugin -> pickDaily: pickDaily
- change: plugin in plugin/main/index.ts: lists the vault, leaves out private notes, applies pickDaily and stores the state in the plugin config
- change: plugin in plugin/renderer/index.ts: draws the day's three notes with their buttons instead of the word count
- gone: countNote: the plugin no longer counts words

<!-- page: docs/architecture/README.md; was: # Word count: architecture -->

\`\`\`\`markdown
# Revisit: architecture

**The picking is pure.** \`pickDaily\` takes the notes, the state, the days that count as long and the date, and gives the picks.
\`\`\`\`

<!-- end of pages -->
`;
/** The sentence of the whole plan that stands outside of the chapter. */
export const FIRST_PLAN = `# Revisit\n\nThe main side provides what \`RevisitChannels\` lists. The window asks it.\n\n${FIRST_CHANGE}`;

/** What was confirmed for the second order: its list and its diagram have no connection from the picking rules to the log. */
export const SECOND_CHANGE = `### Architecture change

- verdict: changes
- why: A new block remembers when each note was last shown, and the picking rules now use it, so the daily choice follows a different rule than the page describes.
- asks: component; missing: "The shown log is its own block that remembers for each note the day it was last shown."
- asks: interface; missing: "The picking rules take the shown log as an optional input beside the notes and the day."
- new: ShownLog in plugin/shared/shown.ts; decides: on which day each note was last shown, and which entries are old enough to forget; not: which notes are picked, and where the log is stored
- edge: plugin -> ShownLog: recordShown
- edge: plugin -> pickDaily: shown
- change: pickDaily: new picks are ordered by last shown day, never shown first, then by hash
- change: plugin in plugin/main/index.ts: stores the log in the plugin config under \`shown\` and updates it after each pick

<!-- page: docs/architecture/README.md; was: ## Building block view -->

\`\`\`\`markdown
## Building block view

| Block | Folder | Decides |
|---|---|---|
| Shown log | \`plugin/shared/shown.ts\` | On which day each note was last shown (\`recordShown\`, \`lastShown\`), and which entries are old enough to forget (\`pruneShown\`) |
\`\`\`\`

<!-- end of pages -->
`;
