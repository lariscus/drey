/** Which values of a call its card's title says already. */
const escaped = (words: string): string => words.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');

/** `t-1` and `T-0001` are one number to the owner; any other value counts only as it is written. */
function patternOf(value: string): RegExp {
  const number = /^(\p{L}+)-0*(\d+)$/u.exec(value);
  const words = number === null ? escaped(value) : `${number[1]!}-0*${number[2]!}`;
  return new RegExp(`(?<![\\p{L}\\p{N}_/\\\\.-])${words}(?![\\p{L}\\p{N}_/\\\\-]|\\.[\\p{L}\\p{N}])`, number === null ? 'u' : 'iu');
}

/** The names of `args` whose value `title` does not say, as whole words. Each place in the title speaks for one of them. */
export function unnamedIn(title: string, args: Readonly<Record<string, unknown>>): string[] {
  let left = title;
  const named = new Set<string>();
  const values = Object.entries(args).flatMap(([name, value]) => (typeof value === 'string' || typeof value === 'number' ? [{ name, value: String(value) }] : []));
  for (const { name, value } of values.sort((a, b) => b.value.length - a.value.length)) {
    if (value.trim() !== '' && !value.includes('\n') && patternOf(value).test(left)) {
      left = left.replace(patternOf(value), '\n');
      named.add(name);
    }
  }
  return Object.keys(args).filter((name) => !named.has(name));
}
