/**
 * What a notification of Drey Service opens, on its way from the service window process to Drey: one argument of
 * Drey's command line, `--drey-open=<part>:<word>`. Whoever can start Drey can write it, so it is read as data: a part
 * of the service by its name, and a word that only the plugin of that part understands.
 */

/** The longest word a part may give. One that is longer is refused, never cut: it would name something else. */
export const OPEN_WORD_LIMIT = 200;

export interface ServiceOpenTarget {
  /** The id of the part of Drey Service; the plugin that brought it is asked. */
  readonly part: string;
  readonly open: string;
}

const FLAG = '--drey-open=';
const PART = /^[a-z][a-z0-9-]{0,63}$/;

/** The rule for the id of a part of Drey Service: small letters, digits and hyphens, a letter first, at most 64 characters. */
export const isServicePartId = (value: unknown): value is string => typeof value === 'string' && PART.test(value);

/** `encodeURIComponent` makes at most nine characters of one. */
const ENCODED = /^[\w.!~*'()%-]{1,1800}$/;
const CONTROL = /\p{Cc}/u;

/** Whether `value` can be passed on as the word that says what to open. */
export function isOpenWord(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && value.length <= OPEN_WORD_LIMIT && !CONTROL.test(value) && !/\p{Cs}/u.test(value);
}

/** The argument for Drey's command line; null for a target it would not take. */
export function openArgument({ part, open }: ServiceOpenTarget): string | null {
  return isServicePartId(part) && isOpenWord(open) ? `${FLAG}${part}:${encodeURIComponent(open)}` : null;
}

const isOpenArgument = (arg: string): boolean => arg.startsWith(FLAG);

/** What the command line asks to open; null when it says nothing, says it twice, or anything about it is not as written here. */
export function openTargetOf(argv: readonly string[]): ServiceOpenTarget | null {
  const [arg, second] = argv.filter(isOpenArgument);
  if (arg === undefined || second !== undefined) {
    return null;
  }
  const [part = '', word = '', more] = arg.slice(FLAG.length).split(':');
  if (more !== undefined || !isServicePartId(part) || !ENCODED.test(word)) {
    return null;
  }
  try {
    const open = decodeURIComponent(word);
    return isOpenWord(open) ? { part, open } : null;
  } catch {
    return null;
  }
}

/** The command line without it, for a Drey that starts itself again: a notification is opened once. */
export function withoutOpenTarget(argv: readonly string[]): string[] {
  return argv.filter((arg) => !isOpenArgument(arg));
}
