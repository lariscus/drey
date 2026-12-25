import type { TreeFacts } from '../../../../packages/code-facts/src/facts';
import type { Field, Shape } from './function-picture';

/** What goes over an interface, and what comes back; null = the code does not write it down. */
export interface Signature {
  readonly over: readonly Shape[];
  readonly back: Shape | null;
}

type Known = Pick<TreeFacts, 'declarations' | 'users'>;

const OPEN = '([{<';
const CLOSE = ')]}>';

/** The parts of a text between a sign, where no bracket is open. */
export function split(text: string, sign: string): readonly string[] {
  const parts = [''];
  let depth = 0;
  for (let at = 0; at < text.length; at += 1) {
    const one = text[at]!;
    depth += OPEN.includes(one) ? 1 : CLOSE.includes(one) && text[at - 1] !== '=' ? -1 : 0;
    if (depth === 0 && one === sign) {
      parts.push('');
    } else {
      parts[parts.length - 1] += one;
    }
  }
  return parts.map((part) => part.trim()).filter((part) => part !== '');
}

/** Where the bracket that begins a text closes. */
function closing(text: string): number {
  let depth = 0;
  for (let at = 0; at < text.length; at += 1) {
    depth += OPEN.includes(text[at]!) ? 1 : CLOSE.includes(text[at]!) && text[at - 1] !== '=' ? -1 : 0;
    if (depth === 0) {
      return at;
    }
  }
  return -1;
}

const tidy = (type: string): string => type.replace(/\breadonly /g, '').replace(/\s+/g, ' ').trim();
/** A named type out of `Promise<Note | null>`; the text as it stands where it is something else. */
function bare(type: string): string {
  const wrapped = /^(?:Promise|Readonly|Partial|Observable)<(.*)>$/.exec(type);
  if (wrapped !== null && closing(type.slice(type.indexOf('<'))) === type.length - type.indexOf('<') - 1) {
    return bare(tidy(wrapped[1]!));
  }
  const kinds = split(type, '|').filter((one) => one !== 'null' && one !== 'undefined');
  return kinds.length === 1 && kinds[0] !== type ? bare(kinds[0]!) : type;
}

/** Reads the types that are written at a member, and looks up the fields of those the project itself names. */
export class Shapes {
  private readonly byName = new Map<string, string[]>();
  /** Types speak of each other: each is looked up once, and one that is being looked up says nothing more. */
  private readonly known = new Map<string, readonly Field[]>();

  constructor(private readonly facts: Known) {
    for (const [key, { kind }] of Object.entries(facts.declarations)) {
      if (kind === 'interface' || kind === 'type') {
        const name = key.slice(key.lastIndexOf('::') + 2);
        this.byName.set(name, [...(this.byName.get(name) ?? []), key]);
      }
    }
  }

  /** `shape` is `(note: Note, at?: number): Promise<Saved>` or the same with an arrow, written in `file`. */
  of(shape: string, file: string): Signature {
    const text = shape.replace(/^\?/, '');
    const end = text.startsWith('(') ? closing(text) : -1;
    if (end < 0) {
      return { over: [], back: null };
    }
    const values: Field[] = [];
    const named: Shape[] = [];
    for (const parameter of split(text.slice(1, end), ',')) {
      const [name = '', ...types] = split(parameter, ':');
      const type = tidy(types.join(': '));
      const found = this.named(bare(type), file);
      if (found !== null) {
        named.push(found);
      } else {
        values.push({ name, type: type === '_' ? '' : type });
      }
    }
    const answer = tidy(text.slice(end + 1).replace(/^\s*(?::|=>)/, ''));
    return { over: [...(values.length > 0 ? [{ name: '', fields: values }] : []), ...named], back: answer === '' || answer === '_' ? null : (this.named(bare(answer), file) ?? { name: answer.replace(/^Promise<(.*)>$/, '$1'), fields: [] }) };
  }

  /** The one interface or object type of the project that `file` can mean by a name. */
  private named(name: string, file: string): Shape | null {
    const key = this.keyOf(name, file);
    const fields = key === null ? [] : this.fieldsOf(key);
    return fields.length === 0 ? null : { name, fields };
  }

  private keyOf(name: string, file: string): string | null {
    const all = this.byName.get(name) ?? [];
    const near = all.filter((key) => key === `${file}::${name}` || (Object.hasOwn(this.facts.users, key) && this.facts.users[key]!.includes(file)));
    const [only, ...others] = near.length > 0 ? near : all;
    return only !== undefined && others.length === 0 ? only : null;
  }

  private fieldsOf(key: string): readonly Field[] {
    const before = this.known.get(key);
    if (before === undefined) {
      this.known.set(key, []);
      this.known.set(key, this.readFields(key));
    }
    return before ?? this.known.get(key)!;
  }

  private readFields(key: string): readonly Field[] {
    const file = key.slice(0, key.lastIndexOf('::'));
    const { kind, members } = this.facts.declarations[key]!;
    const alias = Object.hasOwn(members, '=') ? members['='] : undefined;
    if (alias !== undefined) {
      return this.unionOf(alias, file);
    }
    return Object.entries(members).flatMap(([name, type]): readonly Field[] => {
      if (kind === 'interface' && name === 'extends') {
        return split(type.trim().replace(/^extends /, ''), ',').flatMap((parent) => this.behind(parent, file));
      }
      return [{ name: type.startsWith('?') ? `${name}?` : name, type: tidy(type.replace(/^\?/, '')) }];
    });
  }

  private behind(name: string, file: string): readonly Field[] {
    const key = this.keyOf(name, file);
    return key === null ? [] : this.fieldsOf(key);
  }

  /** The fields of an answer that comes in several forms: each once, with a question mark where a form is without it. */
  private unionOf(type: string, file: string): readonly Field[] {
    const forms = split(type, '|').map((one) => (one.startsWith('{') ? literal(one) : this.behind(tidy(one), file)));
    if (forms.length === 0 || forms.some((form) => form.length === 0)) {
      return [];
    }
    const types = new Map<string, Set<string>>();
    forms.flat().forEach((field) => types.set(field.name, (types.get(field.name) ?? new Set<string>()).add(field.type)));
    return [...types].map(([name, texts]) => {
      const isAlways = forms.every((form) => form.some((field) => field.name === name));
      return { name: isAlways || name.endsWith('?') ? name : `${name}?`, type: [...texts].join(' | ') };
    });
  }
}

/** The fields of `{ readonly a: string; b?: number }`. */
const literal = (text: string): readonly Field[] =>
  split(text.slice(1, -1), ';').map((field) => {
    const [name = '', ...types] = split(field, ':');
    return { name: tidy(name), type: tidy(types.join(': ')) };
  });
