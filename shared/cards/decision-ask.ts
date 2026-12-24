/**
 * The form of a question that waits for the owner, and the one function that checks it (ADR-0148). Whoever asks goes
 * through it: an agent of a plugin, an assistant, a script. What reaches the check is a draft, read from whatever the
 * asker wrote; the check names every fault at once, so one return is enough for an asker that listens.
 *
 * The check sees what is missing or in the wrong place. It cannot tell whether a text is understandable.
 *
 * Pure data and pure functions: no model, no file, nothing of the asker. What only the caller can know (which paths
 * exist and may be read, what its ids look like) comes in as facts.
 */

export type AskLevel = 'low' | 'medium' | 'high';
export type AskEffort = 'small' | 'medium' | 'large';

export const ASK_LEVELS: readonly AskLevel[] = ['low', 'medium', 'high'];
export const ASK_EFFORTS: readonly AskEffort[] = ['small', 'medium', 'large'];

/** The limits of the form, in characters. */
export const ASK_LIMITS = {
  title: 80,
  aboutMin: 80,
  aboutMax: 700,
  ifNothing: 240,
  question: 300,
  optionsMin: 2,
  optionsMax: 4,
  label: 120,
  reason: 240,
} as const;

/** One answer to pick, and why somebody would. */
export interface DecisionOption {
  readonly label: string;
  readonly reason: string;
  readonly effort?: AskEffort;
}

/** A complete question. */
export interface DecisionAsk {
  /** The question in one line, in words of somebody who does not know the work. */
  readonly title: string;
  /** What it is about. */
  readonly about: string;
  /** What happens without an answer. */
  readonly ifNothing: string;
  /** The exact question. */
  readonly question: string;
  readonly options: readonly DecisionOption[];
  /** The recommended option, by its index in `options`. Its reason says why. */
  readonly recommended: number;
  readonly stakes?: { readonly level: AskLevel; readonly why?: string };
  /** The day it is wanted by (`2026-12-28`). */
  readonly until?: { readonly date: string; readonly why?: string };
  /** Files to look at, as the asker wrote them (`src/snow-source.ts:41`). */
  readonly show?: readonly string[];
}

/** What was read from the asker's words: any part can be missing or wrong. */
export interface DecisionDraft {
  readonly title?: string;
  readonly about?: string;
  readonly ifNothing?: string;
  readonly question?: string;
  readonly options?: readonly { readonly label: string; readonly reason?: string; readonly effort?: string }[];
  readonly recommended?: number;
  readonly stakes?: { readonly level: string; readonly why?: string };
  readonly until?: { readonly date: string; readonly why?: string };
  readonly show?: readonly string[];
}

export type AskFaultCode =
  | 'title_missing'
  | 'title_long'
  | 'title_no_question'
  | 'title_id'
  | 'title_path'
  | 'about_missing'
  | 'about_short'
  | 'about_long'
  | 'if_nothing_missing'
  | 'if_nothing_long'
  | 'question_missing'
  | 'question_long'
  | 'question_no_mark'
  | 'options_few'
  | 'options_many'
  | 'options_same'
  | 'option_long'
  | 'reason_missing'
  | 'reason_short'
  | 'reason_long'
  | 'recommendation_missing'
  | 'stakes_unknown'
  | 'effort_unknown'
  | 'until_unknown'
  | 'show_unreadable'
  | 'several_questions';

/** One fault. `what` is the option's label or the path it is about. */
export interface AskFault {
  readonly code: AskFaultCode;
  readonly what?: string;
}

/** What only the caller knows. */
export interface AskFacts {
  /** The paths of `show` that do not exist or that the asker may not read. */
  readonly unreadable?: readonly string[];
  /** What an id of the caller's work looks like: a title carries none. */
  readonly ids?: RegExp;
}

/** A path, or a file name with an ending of code or text. `Node.js` is a name, `and/or` a word. */
const PATH = /[\w.-]*[\\/][\w.\\/-]*\.\w{1,5}\b|\b[\w-]+\.(?:tsx?|mjs|cjs|css|html|json|md|ya?ml|cs|py|java|kt|go|rs|ps1|sh)\b/i;

const words = (text: string | undefined): string => (text ?? '').trim();
const isDay = (date: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(date) && new Date(`${date}T00:00:00Z`).toJSON()?.slice(0, 10) === date;

/** A field that must be there and has a ceiling. */
function textFaults(text: string, max: number, missing: AskFaultCode, long: AskFaultCode): AskFault[] {
  return text === '' ? [{ code: missing }] : text.length > max ? [{ code: long }] : [];
}

function titleFaults(title: string, facts: AskFacts): AskFault[] {
  const faults = textFaults(title, ASK_LIMITS.title, 'title_missing', 'title_long');
  if (title === '') {
    return faults;
  }
  if (!title.endsWith('?')) {
    faults.push({ code: 'title_no_question' });
  }
  const id = facts.ids?.exec(title)?.[0];
  if (id !== undefined) {
    faults.push({ code: 'title_id', what: id });
  }
  const path = PATH.exec(title)?.[0];
  if (path !== undefined) {
    faults.push({ code: 'title_path', what: path });
  }
  return faults;
}

function optionFaults(draft: DecisionDraft): AskFault[] {
  const options = draft.options ?? [];
  if (options.length < ASK_LIMITS.optionsMin) {
    return [{ code: 'options_few' }];
  }
  const faults: AskFault[] = options.length > ASK_LIMITS.optionsMax ? [{ code: 'options_many' }] : [];
  if (new Set(options.map((option) => words(option.label).toLowerCase())).size < options.length) {
    faults.push({ code: 'options_same' });
  }
  for (const option of options) {
    const what = words(option.label);
    const reason = words(option.reason);
    const of = (code: AskFaultCode): AskFault => ({ code, what });
    if (what.length > ASK_LIMITS.label) {
      faults.push(of('option_long'));
    }
    if (reason === '') {
      faults.push(of('reason_missing'));
    } else if (!/\s/.test(reason)) {
      faults.push(of('reason_short'));
    } else if (reason.length > ASK_LIMITS.reason) {
      faults.push(of('reason_long'));
    }
    if (option.effort !== undefined && !ASK_EFFORTS.includes(option.effort as AskEffort)) {
      faults.push(of('effort_unknown'));
    }
  }
  const at = draft.recommended;
  return at !== undefined && Number.isInteger(at) && at >= 0 && at < options.length ? faults : [...faults, { code: 'recommendation_missing' }];
}

/** Everything that is wrong with a draft, in the order of the form; empty = complete. */
export function askFaultsOf(draft: DecisionDraft, facts: AskFacts = {}): AskFault[] {
  const about = words(draft.about);
  const question = words(draft.question);
  const faults = [
    ...titleFaults(words(draft.title), facts),
    ...(about !== '' && about.length < ASK_LIMITS.aboutMin ? [{ code: 'about_short' as const }] : textFaults(about, ASK_LIMITS.aboutMax, 'about_missing', 'about_long')),
    ...textFaults(words(draft.ifNothing), ASK_LIMITS.ifNothing, 'if_nothing_missing', 'if_nothing_long'),
    ...textFaults(question, ASK_LIMITS.question, 'question_missing', 'question_long'),
    ...(question !== '' && !question.endsWith('?') ? [{ code: 'question_no_mark' as const }] : []),
    ...optionFaults(draft),
  ];
  if (draft.stakes !== undefined && !ASK_LEVELS.includes(draft.stakes.level as AskLevel)) {
    faults.push({ code: 'stakes_unknown' });
  }
  if (draft.until !== undefined && !isDay(draft.until.date)) {
    faults.push({ code: 'until_unknown' });
  }
  const unreadable = (draft.show ?? []).filter((path) => facts.unreadable?.includes(path) === true);
  return [...faults, ...unreadable.map((what): AskFault => ({ code: 'show_unreadable', what }))];
}

/** The draft as a complete question; null while the check finds a fault. */
export function completeAsk(draft: DecisionDraft, facts: AskFacts = {}): DecisionAsk | null {
  return askFaultsOf(draft, facts).length === 0 ? (draft as DecisionAsk) : null;
}

/** What to put right, said to a model or a developer. The owner reads the card's own words. */
const REPAIR: Readonly<Record<AskFaultCode, string>> = {
  'title_missing': 'The title is missing: the question in one line.',
  'title_long': `The title is longer than ${ASK_LIMITS.title} characters.`,
  'title_no_question': 'The title is not a question: end it with a question mark.',
  'title_id': 'The title names an id. Say in words what it is.',
  'title_path': 'The title names a file. Say in words what it is.',
  'about_missing': '"About" is missing: what this is about, for somebody who does not know the work.',
  'about_short': `"About" is shorter than ${ASK_LIMITS.aboutMin} characters. Explain it for somebody who does not know the work.`,
  'about_long': `"About" is longer than ${ASK_LIMITS.aboutMax} characters.`,
  'if_nothing_missing': '"If nothing" is missing: what happens without an answer.',
  'if_nothing_long': `"If nothing" is longer than ${ASK_LIMITS.ifNothing} characters.`,
  'question_missing': '"Question" is missing: the exact question.',
  'question_long': `"Question" is longer than ${ASK_LIMITS.question} characters.`,
  'question_no_mark': '"Question" does not end with a question mark.',
  'options_few': `There are fewer than ${ASK_LIMITS.optionsMin} numbered options.`,
  'options_many': `There are more than ${ASK_LIMITS.optionsMax} options.`,
  'options_same': 'Two options say the same.',
  'option_long': `An option is longer than ${ASK_LIMITS.label} characters. Move the detail into its reason.`,
  'reason_missing': 'An option has no reason.',
  'reason_short': 'The reason of an option is a single word.',
  'reason_long': `The reason of an option is longer than ${ASK_LIMITS.reason} characters.`,
  'recommendation_missing': '"Recommendation" does not name one of the options by its number. If you are unsure, recommend what is easiest to undo and say so in its reason.',
  'stakes_unknown': `"Stakes" does not begin with ${ASK_LEVELS.join(', ')}.`,
  'effort_unknown': `The effort of an option is none of ${ASK_EFFORTS.join(', ')}.`,
  'until_unknown': '"Until" does not begin with a date like 2026-12-28.',
  'show_unreadable': '"Show" names a file that does not exist or that you may not read.',
  'several_questions': 'There is more than one question. Ask one now and the next after its answer.',
};

/** One fault in English, for the asker. */
export function repairText(fault: AskFault): string {
  return fault.what === undefined ? REPAIR[fault.code] : `${REPAIR[fault.code]} (${fault.what})`;
}
