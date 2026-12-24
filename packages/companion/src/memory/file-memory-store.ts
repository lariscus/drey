/**
 * The memory store over files (req-541, ADR-0118): `memory.md` and `focus.md` in Pia's persona folder and
 * the companion's state file, at paths the host names. It is also the catch-up's journal ledger.
 */
import type { JournalLedger } from '../catch-up/journal-ledger';
import type { AgeingLine, CardLine, ConfirmOutcome, JournalFact, LineUse, MemoryCard, MemoryLayer, MemoryStore, ProposedLine } from '../core/memory-store';
import type { CompanionFiles } from '../ports/companion-files';
import { CompanionStateFile } from './companion-state-file';
import { ageingLines } from './memory-ageing';
import { carriedTo, withoutLines, withProposal } from './memory-card-rules';
import { lessonKeyOf, memoryEntriesOf } from './memory-entries';
import { MemoryFile } from './memory-file';
import { usedKeys } from './memory-use';

export interface MemoryPaths {
  readonly memory: string;
  readonly focus: string;
  readonly state: string;
}

export interface FileMemoryStoreOptions {
  readonly files: CompanionFiles;
  readonly paths: MemoryPaths;
  /** The clock; the specs pin it. */
  readonly now?: () => Date;
}

export class FileMemoryStore implements MemoryStore, JournalLedger {
  private readonly state: CompanionStateFile;
  private readonly memory: MemoryFile;
  private readonly now: () => Date;

  constructor(private readonly options: FileMemoryStoreOptions) {
    this.state = new CompanionStateFile(options.files, options.paths.state);
    this.memory = new MemoryFile(options.files, options.paths.memory);
    this.now = options.now ?? (() => new Date());
  }

  read(layer: MemoryLayer): Promise<string | null> {
    return layer === 'memory' ? this.memory.read() : this.options.files.read(this.options.paths.focus);
  }

  writeFocus(text: string): Promise<void> {
    return this.options.files.write(this.options.paths.focus, text);
  }

  propose(line: ProposedLine, day: string): Promise<MemoryCard> {
    return this.state.update((state) => {
      const next = withProposal(state, line, day, this.now().toISOString());
      return { state: next, value: next.card! };
    });
  }

  confirm(ids: readonly string[]): Promise<ConfirmOutcome> {
    return this.state.update(async (state) => {
      const { state: next, taken } = withoutLines(state, ids);
      const date = this.now().toISOString().slice(0, 10);
      await this.memory.append(taken, date);
      return { state: { ...next, uses: withKept(next.uses, taken, date) }, value: { written: taken, card: next.card } };
    });
  }

  reject(ids: readonly string[]): Promise<MemoryCard | null> {
    return this.state.update((state) => {
      const { state: next } = withoutLines(state, ids);
      return { state: next, value: next.card };
    });
  }

  async card(): Promise<MemoryCard | null> {
    return (await this.state.load()).card;
  }

  carryTo(day: string): Promise<MemoryCard | null> {
    return this.state.update((state) => {
      const next = carriedTo(state, day);
      return { state: next, value: next.card };
    });
  }

  async journalFacts(since: string | null): Promise<readonly JournalFact[]> {
    const { facts } = await this.state.load();
    return facts.filter((fact) => since === null || fact.at > since);
  }

  async noteUse(texts: readonly string[], day: string): Promise<readonly string[]> {
    const entries = memoryEntriesOf(await this.memory.read());
    const used = new Set(usedKeys(entries, texts));
    if (used.size === 0) return [];
    return this.state.update((state) => {
      const known = new Set(state.uses.map((use) => use.key));
      const fresh = [...used].filter((key) => !known.has(key)).map((key): LineUse => ({ key, source: null, since: dateOf(entries, key) ?? day, lastUse: day }));
      const uses = [...state.uses.map((use) => (used.has(use.key) ? { ...use, lastUse: day } : use)), ...fresh];
      return { state: { ...state, uses }, value: [...used] };
    });
  }

  async ageing(day: string, days?: number): Promise<readonly AgeingLine[]> {
    const [text, state] = await Promise.all([this.memory.read(), this.state.load()]);
    return ageingLines(memoryEntriesOf(text), state.uses, day, days);
  }

  keepAged(keys: readonly string[], day: string): Promise<void> {
    const kept = new Set(keys);
    return this.state.update((state) => {
      const known = new Set(state.uses.map((use) => use.key));
      const fresh = keys.filter((key) => !known.has(key)).map((key): LineUse => ({ key, source: null, since: day, lastUse: null }));
      const uses = [...state.uses.map((use) => (kept.has(use.key) ? { ...use, since: day } : use)), ...fresh];
      return { state: { ...state, uses }, value: undefined };
    });
  }

  async dropAged(keys: readonly string[]): Promise<void> {
    const dropped = new Set(keys);
    await this.memory.remove(dropped);
    await this.state.update((state) => ({ state: { ...state, uses: state.uses.filter((use) => !dropped.has(use.key)) }, value: undefined }));
  }

  async stamp(): Promise<string | null> {
    return (await this.state.load()).stamp;
  }

  async knownKeys(): Promise<ReadonlySet<string>> {
    return new Set((await this.state.load()).facts.map((fact) => fact.key));
  }

  record(facts: readonly JournalFact[], stamp: string | null): Promise<readonly JournalFact[]> {
    return this.state.update((state) => {
      const known = new Set(state.facts.map((fact) => fact.key));
      const added: JournalFact[] = [];
      for (const fact of facts) {
        if (known.has(fact.key)) continue;
        known.add(fact.key);
        added.push({ ...fact, written: false });
      }
      const newer = stamp !== null && (state.stamp === null || stamp > state.stamp) ? stamp : state.stamp;
      return { state: { ...state, stamp: newer, facts: [...state.facts, ...added] }, value: added };
    });
  }

  async pendingFacts(): Promise<readonly JournalFact[]> {
    return (await this.state.load()).facts.filter((fact) => !fact.written);
  }

  markWritten(keys: readonly string[]): Promise<void> {
    const done = new Set(keys);
    return this.state.update((state) => ({
      state: { ...state, facts: state.facts.map((fact) => (done.has(fact.key) ? { ...fact, written: true } : fact)) },
      value: undefined,
    }));
  }
}

/** The uses with the confirmed lines entered: their source, kept today, not used yet. */
function withKept(uses: readonly LineUse[], taken: readonly CardLine[], date: string): readonly LineUse[] {
  const added = new Map(taken.map((line) => [lessonKeyOf(line.text), line.source]));
  return [...uses.filter((use) => !added.has(use.key)), ...[...added].map(([key, source]): LineUse => ({ key, source, since: date, lastUse: null }))];
}

function dateOf(entries: readonly { readonly key: string; readonly date: string | null }[], key: string): string | null {
  return entries.find((entry) => entry.key === key)?.date ?? null;
}
