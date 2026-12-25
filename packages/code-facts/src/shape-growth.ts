/** A shape in pieces: text, and between the pieces the bodies of its `{ }`. */
interface Pieces {
  readonly texts: readonly string[];
  readonly bodies: readonly string[];
}

const QUOTES = new Set(["'", '"', '`']);

/** Calls `at` for every character outside of a string, with how deep it stands in brackets after it. */
function walk(text: string, at: (char: string, i: number, depth: number) => void): void {
  let depth = 0;
  let quote = '';
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i] ?? '';
    if (quote !== '') {
      quote = char === quote && text[i - 1] !== '\\' ? '' : quote;
    } else if (QUOTES.has(char)) {
      quote = char;
    } else {
      depth += '({['.includes(char) ? 1 : ')}]'.includes(char) ? -1 : 0;
      at(char, i, depth);
    }
  }
}

function piecesOf(shape: string): Pieces {
  const texts: string[] = [];
  const bodies: string[] = [];
  let [open, from, braces] = [0, 0, 0];
  walk(shape, (char, i) => {
    if (char === '{' && ++braces === 1) {
      texts.push(shape.slice(from, i));
      open = i + 1;
    } else if (char === '}' && --braces === 0) {
      bodies.push(shape.slice(open, i));
      from = i + 1;
    }
  });
  return { texts: [...texts, shape.slice(from)], bodies };
}

function membersOf(body: string): string[] {
  const members: string[] = [];
  let from = 0;
  walk(body, (char, i, depth) => {
    if (char === ';' && depth === 0) {
      members.push(body.slice(from, i).trim());
      from = i + 1;
    }
  });
  return [...members, body.slice(from).trim()].filter((member) => member !== '');
}

/** `after` is `before` with optional parameters added at the end. */
function tookOptional(before: string, after: string): boolean {
  const [i, j] = [before.lastIndexOf('): '), after.lastIndexOf('): ')];
  if (i < 0 || j < 0 || before.slice(i) !== after.slice(j)) {
    return false;
  }
  const [had, has] = [before.slice(0, i), after.slice(0, j)];
  return has.startsWith(had) && /^(, )?(\.\.\.)?\w+\?:/.test(has.slice(had.length));
}

/** Every member of `before` stands in `after`, in its order, as it was or grown. */
function bodyGrew(before: string, after: string): boolean {
  const now = membersOf(after);
  let at = 0;
  return membersOf(before).every((member) => {
    while (at < now.length && !onlyGrew(member, now[at] ?? '')) {
      at += 1;
    }
    at += 1;
    return at <= now.length;
  });
}

/** Whoever used `before` can go on with `after`: optional parameters came at the end, members came into its objects. */
export function onlyGrew(before: string, after: string): boolean {
  if (before === after || tookOptional(before, after)) {
    return true;
  }
  const [had, has] = [piecesOf(before), piecesOf(after)];
  return had.bodies.length > 0 && had.texts.length === has.texts.length && had.texts.every((text, i) => text === has.texts[i]) && had.bodies.every((body, i) => bodyGrew(body, has.bodies[i] ?? ''));
}
