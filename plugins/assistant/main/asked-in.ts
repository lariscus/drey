/** In which chat the owner asked for something that brings an answer later (ADR-0214), by the thing that brings it. */
export interface AskedInDeps {
  readonly list: (book: string) => Promise<readonly string[]>;
  readonly set: (book: string, list: readonly string[]) => Promise<void>;
}

interface Asked {
  readonly thing: string;
  readonly chat: string;
  /** The occasion of the answer, once it was said. */
  readonly said?: string;
}

const entryOf = ({ thing, chat, said }: Asked): string => JSON.stringify(said === undefined ? [thing, chat] : [thing, chat, said]);

/** The file may have been written by anybody. */
function askedOf(entry: string): readonly Asked[] {
  try {
    const parts: unknown = JSON.parse(entry);
    const [thing, chat, said] = Array.isArray(parts) ? (parts as unknown[]) : [];
    return typeof thing === 'string' && typeof chat === 'string' ? [{ thing, chat, ...(typeof said === 'string' ? { said } : {}) }] : [];
  } catch {
    return [];
  }
}

export class AskedIn {
  constructor(private readonly deps: AskedInDeps) {}

  /** He asked again for the same: the answer goes where he did so last. */
  async note(book: string, chat: string, things: readonly string[]): Promise<void> {
    const before = (await this.read(book)).filter(({ thing }) => !things.includes(thing));
    await this.write(book, [...before, ...things.map((thing) => ({ thing, chat }))]);
  }

  /** The chat of each thing. One whose answer was said and is off the list, by `stands`, is forgotten. */
  async of(book: string, stands: (thing: string, occasion: string) => boolean): Promise<ReadonlyMap<string, string>> {
    const all = await this.read(book);
    const left = all.filter(({ thing, said }) => said === undefined || stands(thing, said));
    if (left.length < all.length) {
      await this.write(book, left);
    }
    return new Map(left.map(({ thing, chat }) => [thing, chat]));
  }

  async said(book: string, answers: readonly (readonly [thing: string, occasion: string])[]): Promise<void> {
    const occasions = new Map(answers);
    if (occasions.size > 0) {
      await this.write(book, (await this.read(book)).map((one) => ({ ...one, ...(occasions.has(one.thing) ? { said: occasions.get(one.thing)! } : {}) })));
    }
  }

  private async read(book: string): Promise<readonly Asked[]> {
    return (await this.deps.list(book)).flatMap(askedOf);
  }

  private write(book: string, all: readonly Asked[]): Promise<void> {
    return this.deps.set(book, all.map(entryOf));
  }
}
