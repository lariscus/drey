// i18n: catalog
/**
 * The turn's line (req-848): in the chat look a run of the turn's own
 * work — its thinking, its steps (`tool.step`) and step folds (`fold.steps`) — is one quiet line before the
 * answer, *Thought for 9 s · 4 steps*, that opens on a click. While the turn runs the same line is the one working
 * indicator: the activity light, what she does right now (the running call, else the last line of her thought)
 * and a clock; a `working` notice right after the run is taken into it, and one that stands alone is drawn as that
 * line too. Pure: what to draw, never how.
 */
import type { TranscriptEntry, TranscriptTool } from '../../../shared/plugin-api/renderer';

type Entry = TranscriptEntry;
type Of<K extends Entry['kind']> = Extract<Entry, { kind: K }>;

/** One turn's line: the entries it folds and how it reads. */
export interface ActivityGroup {
  readonly kind: 'activity';
  /** `turn:<first member's key>`, or `turn:<notice key>` for a working line alone. */
  readonly key: string;
  readonly thoughts: readonly Of<'thinking'>[];
  /** The rows the line opens to, in order: the steps, a step fold's entries in its place. */
  readonly steps: readonly Entry[];
  /** The skills the answer was given, by name. */
  readonly skills: readonly string[];
  /** The turn runs: a thought is live, a call runs, or a working notice follows. */
  readonly live: boolean;
  /** The working notice the line took in (its text stands while nothing else is known). */
  readonly working?: Of<'notice'>;
  /** The first member's `at`, for the day labels. */
  readonly at?: string;
}

export type ShownEntry = Entry | ActivityGroup;

/** An entry that belongs to the turn's line. */
export function isActivity(entry: Entry): boolean {
  return entry.kind === 'thinking' || (entry.kind === 'tool' && entry.step === true) || (entry.kind === 'fold' && entry.steps === true);
}

const isWorking = (entry: Entry | undefined): entry is Of<'notice'> => entry?.kind === 'notice' && entry.tone === 'working';

const atOf = (entry: Entry): string | undefined => ('at' in entry ? entry.at : entry.kind === 'tool' ? entry.tool.at : undefined);

function groupOf(members: readonly Entry[], working: Of<'notice'> | undefined, answered: boolean): ActivityGroup {
  const thoughts = members.filter((entry): entry is Of<'thinking'> => entry.kind === 'thinking');
  const steps = members.flatMap((entry) => (entry.kind === 'fold' ? entry.entries : entry.kind === 'thinking' ? [] : [entry]));
  const runs = thoughts.some((thought) => thought.live === true) || steps.some((step) => step.kind === 'tool' && step.tool.state === 'running');
  // Once the answer writes, the line settles and states what happened; the text carries the working mark (board frame 3).
  const live = !answered && (working !== undefined || runs);
  const first = members[0] ?? working;
  const at = first === undefined ? undefined : atOf(first);
  return {
    kind: 'activity',
    key: `turn:${first?.key ?? ''}`,
    thoughts,
    steps,
    skills: members.flatMap((entry) => (entry.kind === 'fold' ? (entry.skills ?? []) : [])),
    live,
    ...(working !== undefined && live ? { working } : {}),
    ...(at !== undefined ? { at } : {}),
  };
}

/** A run of the turn's work and where it ended. */
interface Run {
  readonly members: Entry[];
  /** Its place in `out`. */
  readonly at: number;
}

/**
 * The entries as the chat look draws them: each run of the turn's work one line. A single step with no thought
 * stays its own row (it says as much as the line would). A working notice goes into the last run after the owner's
 * last message that no answer follows; with none it stands as the line alone; while an answer writes it is dropped.
 */
export function groupActivity(entries: readonly Entry[]): ShownEntry[] {
  const lastUser = entries.reduce((found, entry, i) => (entry.kind === 'user' ? i : found), -1);
  const working = entries.find((entry, i) => i > lastUser && isWorking(entry)) as Of<'notice'> | undefined;
  const answeredAfter = (i: number): boolean => entries.some((entry, k) => k > i && entry.kind === 'reply');
  const kept = entries.filter((entry) => entry !== working);
  const runs: Run[] = [];
  const out: (Entry | Run)[] = [];
  let run: Entry[] = [];
  const flush = (): void => {
    if (run.length > 0) {
      const item: Run = { members: run, at: out.length };
      runs.push(item);
      out.push(item);
    }
    run = [];
  };
  kept.forEach((entry) => {
    if (isActivity(entry)) {
      run.push(entry);
    } else {
      flush();
      out.push(entry);
    }
  });
  flush();
  const lastRun = runs[runs.length - 1];
  const lastRunIndex = lastRun === undefined ? -1 : entries.indexOf(lastRun.members[lastRun.members.length - 1]!);
  const takesWorking = working !== undefined && lastRun !== undefined && lastRunIndex > lastUser && !answeredAfter(lastRunIndex);
  const shown: ShownEntry[] = out.map((item) => {
    if (!('members' in item)) {
      return item;
    }
    const end = entries.indexOf(item.members[item.members.length - 1]!);
    const notice = takesWorking && item === lastRun ? working : undefined;
    if (item.members.length === 1 && item.members[0]!.kind === 'tool' && notice === undefined) {
      return item.members[0]!;
    }
    return groupOf(item.members, notice, answeredAfter(end));
  });
  // An answer that writes carries the working mark itself; otherwise the line stands alone (her turn after his click).
  const writing = entries.some((entry) => entry.kind === 'reply' && entry.live === true);
  if (working !== undefined && !takesWorking && !writing) {
    shown.push(groupOf([], working, false));
  }
  return shown;
}

/** The tools of the line's steps, nested folds' included. */
function toolsOf(group: ActivityGroup): TranscriptTool[] {
  return group.steps.flatMap((step) => (step.kind === 'tool' ? [step.tool] : []));
}

/** How many steps the line counts: its rows (a step's own block counts too). */
export function stepCount(group: ActivityGroup): number {
  return group.steps.length;
}

/** `Read concepts/chestnut.md`: a call as the live line names it. */
export function callLabel(tool: TranscriptTool): string {
  return tool.target === undefined || tool.target === '' ? tool.name : `${tool.name} ${tool.target}`;
}

/** The longest stretch of a thought the live line shows before CSS cuts it. */
const THOUGHT_LINE_MAX = 140;

/**
 * The last line of a thought the live line shows: a bold heading of her own (`**Reading the concept**`) when the
 * thought has one, else its last sentence. Empty for an empty thought.
 */
export function thoughtLine(text: string): string {
  const headings = [...text.matchAll(/\*\*([^*\n]{3,120})\*\*/g)].map((match) => match[1]!.trim());
  const heading = headings[headings.length - 1];
  if (heading !== undefined && heading !== '') {
    return heading;
  }
  const flat = text.replace(/\s+/g, ' ').trim();
  const sentences = flat.split(/(?<=[.!?:])\s+/).filter((sentence) => sentence.length > 2);
  const last = sentences[sentences.length - 1] ?? flat;
  return last.length > THOUGHT_LINE_MAX ? `${last.slice(0, THOUGHT_LINE_MAX - 1)}…` : last;
}

/** What the live line says the turn does right now; null when only the clock is known. */
export function liveDoing(group: ActivityGroup): string | null {
  const tools = toolsOf(group);
  const running = [...tools].reverse().find((tool) => tool.state === 'running');
  if (running !== undefined) {
    return callLabel(running);
  }
  const thinking = group.thoughts[group.thoughts.length - 1];
  if (thinking !== undefined && thinking.live === true && thinking.text.trim() !== '') {
    return thoughtLine(thinking.text);
  }
  const last = tools[tools.length - 1];
  if (last !== undefined) {
    return callLabel(last);
  }
  return group.working !== undefined && group.working.text.trim() !== '' ? group.working.text : null;
}

/** How long the line's thinking took (`9s`): the first duration a thought carries. */
export function thoughtDuration(group: ActivityGroup): string | undefined {
  return group.thoughts.find((thought) => thought.duration !== undefined && thought.duration !== '')?.duration;
}
