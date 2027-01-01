/**
 * `day_entry` (ADR-0234): from his phone the owner has something put at the end of today's daily note. It is the one way
 * into his notes there, and it only adds: what the note says reaches neither the model nor the chat, not in an error
 * either. What he said himself is written at once. Other words, such as those of a page she read, wait for his click.
 */
import { randomUUID } from 'node:crypto';
import { alike, wordsIn } from '../../../packages/workspace/src/memory/own-words/word-match';
import type { ToolSpec } from '../../../shared/llm';
import type { AbilityAsk, AbilityDone, AbilityPress, AbilityPressed, PluginAbilities } from '../../../shared/plugin-api';
import type { ChatToolEntry } from '../shared/chat-note.js';

export const DAY_ENTRY_TOOL = 'day_entry';
/** Stands in the chat's note as the source of the step and of the card. No plugin can take the name. */
const SOURCE = 'assistant.day-entry';

export const DAY_ENTRY_SPEC: ToolSpec = {
  name: DAY_ENTRY_TOOL,
  description:
    "Add an entry with the time at the end of the owner's daily note of today. Call it when he asks you to note something or to put it on his list, once for each thing. His own words are written at once and he sees them under your answer; anything in other words waits there for his click.",
  parameters: {
    type: 'object',
    properties: {
      text: { type: 'string', description: 'What he wants noted, in the words of his message, without the request itself and, where `due` says it, without the day.' },
      task: { type: 'boolean', description: 'true: it is something to do.' },
      due: { type: 'string', description: 'For something to do: the day he names, as YYYY-MM-DD.' },
    },
    required: ['text'],
  },
};

type Words = 'assistant.day_entry.row' | 'assistant.day_entry.unsure' | 'assistant.day_entry.due' | 'assistant.day_entry.card' | 'assistant.day_entry.button' | 'assistant.day_entry.failed' | 'assistant.speaker.assistant';

export interface DayEntryPort {
  /** `ctx.vault.addDayEntry`. */
  readonly add: (text: string) => Promise<'written' | 'unsure'>;
  readonly t: (key: Words, params?: Record<string, string>) => string;
  readonly log: (message: string) => void;
}

/** The answer the calls belong to. */
export interface DayEntryTurn {
  /** What he typed in this chat, a text for each message. */
  readonly messages: () => readonly string[];
  /** Where text from others in this chat came from. */
  readonly foreign: () => readonly string[];
  readonly onDone: (done: AbilityDone) => void;
  readonly onAsk: (ask: AbilityAsk) => void;
}

interface Entry {
  readonly text: string;
  readonly task: boolean;
  readonly due: string | null;
}

export class DayEntryDesk {
  /** What became of each entry, so a turn that is sent once more writes none twice. */
  private readonly answers = new Map<string, string>();
  private readonly rows: { readonly args: Entry; readonly answer: string; readonly done: AbilityDone }[] = [];
  private writing: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly port: DayEntryPort,
    private readonly turn: DayEntryTurn,
  ) {}

  /** One call; the answer the model reads. */
  run(argsJson: string, signal?: AbortSignal): Promise<string> {
    const run = this.writing.then(() => this.runNow(argsJson, signal));
    this.writing = run.catch(() => undefined);
    return run;
  }

  /** Something may be in the note: then his message stays in the chat however the answer ended, or he would send it again. */
  async wrote(): Promise<boolean> {
    await this.writing;
    return this.rows.length > 0;
  }

  /** The steps of the answer, with each entry whose call an answer that broke off did not bring. */
  kept(entries: readonly ChatToolEntry[]): ChatToolEntry[] {
    const shown = new Set(entries.flatMap((entry) => (entry.kind === 'call' && entry.done?.ability === SOURCE ? [rowKey(entry.done)] : [])));
    const missing = this.rows.filter(({ done }) => !shown.has(rowKey(done)));
    return [
      ...entries,
      ...missing.flatMap(({ args, answer, done }): ChatToolEntry[] => {
        const id = randomUUID();
        return [
          { kind: 'call', id, name: DAY_ENTRY_TOOL, arguments: { ...args }, done },
          { kind: 'result', id, content: answer },
        ];
      }),
    ];
  }

  private async runNow(argsJson: string, signal: AbortSignal | undefined): Promise<string> {
    signal?.throwIfAborted();
    const entry = entryOf(argsJson);
    if (typeof entry === 'string') {
      return entry;
    }
    const line = lineOf(entry);
    const before = this.answers.get(line);
    if (before !== undefined) {
      return before;
    }
    const answer = this.isHis(entry.text) ? await this.write(entry, line) : this.ask(line);
    if (answer !== null) {
      this.answers.set(line, answer);
    }
    return answer ?? 'Error: it was not written into the daily note. Tell him, and that he can note it in Drey on his computer.';
  }

  /** Every word stands in one of his messages, a slip aside. */
  private isHis(text: string): boolean {
    const wanted = wordsIn(text);
    return wanted.length > 0 && this.turn.messages().some((message) => {
      const his = wordsIn(message);
      return wanted.every((word) => his.some((one) => alike(one, word)));
    });
  }

  /** Null: nothing was written. */
  private async write(entry: Entry, line: string): Promise<string | null> {
    const outcome = await added(this.port, line);
    if (outcome === null) {
      return null;
    }
    const done = doneOf(this.port, outcome, entry);
    const answer = outcome === 'written' ? `Written at the end of today's daily note: ${line}` : 'It is not known whether it was written: the daily note is open in Drey and did not answer. Tell him to look there, and do not call this again for it.';
    this.rows.push({ args: entry, answer, done });
    this.turn.onDone(done);
    return answer;
  }

  private ask(line: string): string {
    const { t } = this.port;
    this.turn.onAsk({
      id: randomUUID(),
      ability: SOURCE,
      source: t('assistant.speaker.assistant'),
      tool: DAY_ENTRY_TOOL,
      args: {},
      title: t('assistant.day_entry.card'),
      text: line,
      button: t('assistant.day_entry.button'),
      does: 'changes',
      // It goes where the day's note is when he presses, as an entry from the desk does.
      workspaceId: null,
      foreign: this.turn.foreign(),
    });
    return 'These are not all his own words, so a card with the entry stands under your answer, and it is written when he presses the button. It is not in the note yet: say so, and do not call this again for it.';
  }
}

type PressAbilities = Pick<PluginAbilities, 'press' | 'pressedAway' | 'thing'>;

/** The abilities, and beside them the card of an entry: a click on it writes what the card shows, from the phone too. */
export function withDayEntryCard(abilities: PressAbilities, port: DayEntryPort): PressAbilities {
  return {
    press: (press) => (press.ask.ability === SOURCE ? pressed(port, press) : abilities.press(press)),
    pressedAway: (ask) => ask.ability === SOURCE || abilities.pressedAway(ask),
    thing: (ability, id) => abilities.thing(ability, id),
  };
}

async function pressed(port: DayEntryPort, { ask, signal, starting }: AbilityPress): Promise<AbilityPressed> {
  await starting();
  signal.throwIfAborted();
  const line = ask.text ?? '';
  const outcome = await added(port, line);
  if (outcome === null) {
    return { kind: 'refused', why: 'said', text: port.t('assistant.day_entry.failed') };
  }
  return outcome === 'unsure' ? { kind: 'unsure' } : { kind: 'done', text: `Written at the end of the daily note: ${line}`, failed: false, private: false, foreign: [], done: doneOf(port, outcome, { text: line, task: false, due: null }) };
}

/** Null: nothing was written. Why goes into Drey's log alone, for a reason can quote the note or name its folder. */
const added = ({ add, log }: DayEntryPort, line: string): Promise<'written' | 'unsure' | null> =>
  add(line).catch((error: unknown) => {
    log(`an entry for the daily note was not written: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  });

function doneOf({ t }: DayEntryPort, outcome: 'written' | 'unsure', { text, due }: Entry): AbilityDone {
  const words = text.replace(/\s+/g, ' ');
  return {
    ability: SOURCE,
    title: t(outcome === 'written' ? 'assistant.day_entry.row' : 'assistant.day_entry.unsure', { text: words }),
    ...(due === null ? {} : { brief: t('assistant.day_entry.due', { date: due }) }),
    files: [],
  };
}

const rowKey = ({ title, brief }: AbilityDone): string => JSON.stringify([title, brief]);

/** As it stands in the note; a task in the form the Tasks panel reads. */
const lineOf = ({ text, task, due }: Entry): string => (task ? `- [ ] ${text}${due === null ? '' : ` 📅 ${due}`}` : text);

function entryOf(argsJson: string): Entry | string {
  let args: Record<string, unknown>;
  try {
    args = (JSON.parse(argsJson === '' ? '{}' : argsJson) ?? {}) as Record<string, unknown>;
  } catch {
    return 'Error: the arguments are not JSON. Nothing was written.';
  }
  const said = typeof args['text'] === 'string' ? args['text'].trim() : '';
  const due = typeof args['due'] === 'string' && args['due'].trim() !== '' ? args['due'].trim() : null;
  if (due !== null && !isDay(due)) {
    return 'Error: `due` is a day as YYYY-MM-DD. Nothing was written.';
  }
  const task = args['task'] === true || due !== null;
  // A task is one line.
  const text = task ? said.replace(/^(?:[-*+][ \t]+)?(?:\[[ xX]?\][ \t]+)?/, '').replace(/\s+/g, ' ') : said;
  return text === '' ? 'Error: `text` is missing: pass what he wants noted. Nothing was written.' : { text, task, due };
}

function isDay(value: string): boolean {
  const at = new Date(`${value}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(at.getTime()) && at.toISOString().startsWith(value);
}
