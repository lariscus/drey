import { createHash } from 'node:crypto';
import { MemoryRefused, today, type MemoryAlone, type MemoryFiles, type MemoryItem, type MemoryLeft, type MemoryStore, type MemoryWords } from './memory-store';
import { OWNER_LINE_MAX, OWNER_PIN_MARKER, confirmedOwnerText, parseOwnerLine, saidOwnerText, writtenOwnerText } from './owner-line';
import { OWNER_MEMORY_CAP, OwnerText } from './owner-text';
import { parseRemovedLines, serializeRemovedLines, type RemovedLine, type RemovedReason, type RemovedRow } from './removed-lines';

/** The memory's folder, relative to the folder new workspaces are made in. */
export const OWNER_MEMORY_DIR = '.drey/pia';
const MEMORY_FILE = 'memory.md';
/** The lines that left, so each can be put back. */
const REMOVED_FILE = 'memory-removed.md';
/** The name of the lock Crew takes for the same files. */
export const OWNER_MEMORY_LOCK = 'pia-files';

interface Held {
  readonly memory: OwnerText;
  readonly removed: readonly RemovedRow[];
}

const REASON: Readonly<Record<MemoryLeft, RemovedReason>> = { deleted: 'deleted', replaced: 'edited', undone: 'dropped' };
const TEXT_OF: Readonly<Record<MemoryWords, (date: string, text: string) => string>> = { said: saidOwnerText, written: writtenOwnerText, confirmed: confirmedOwnerText };

/** A line has no name of its own in the file: its text gives one, so it stays the same wherever the line moves. */
export const ownerLineId = (line: string): string => `you-${createHash('sha256').update(bare(line)).digest('hex').slice(0, 10)}`;
const bare = (line: string): string => (line.endsWith(OWNER_PIN_MARKER) ? line.slice(0, -OWNER_PIN_MARKER.length) : line);
const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

function itemOf(line: string, left?: string): MemoryItem {
  const { author, lesson, date } = parseOwnerLine(bare(line));
  const by = author.kind === 'owner' ? 'owner' : author.kind === 'persona' && author.persona === 'pia' ? 'pia' : author.kind === 'persona' ? 'agents' : 'owner';
  return { id: ownerLineId(line), about: 'owner', title: lesson, text: lesson, date: date ?? '', by, ...(line === bare(line) ? {} : { always: true }), ...(left === undefined ? {} : { left }) };
}

const gone = (id: string): MemoryRefused => new MemoryRefused('gone', `no line "${id}" is there any more`);

/**
 * What Pia remembers about the owner: one file of lines, and beside it the lines that left. A line that goes is noted
 * among the removed ones first and one that comes back stands in the memory first: whatever breaks in between, it
 * stands in one of the two.
 */
export class OwnerMemory implements MemoryStore {
  constructor(
    private readonly files: MemoryFiles,
    private readonly alone: MemoryAlone,
    private readonly now: () => Date,
  ) {}

  /** *Always* first, then the newest. */
  async list(): Promise<readonly MemoryItem[]> {
    const lines = [...(await this.held()).memory.lines].reverse().map((line) => itemOf(line));
    return [...lines.filter(({ always }) => always === true), ...lines.filter(({ always }) => always !== true)];
  }

  async removed(): Promise<readonly MemoryItem[]> {
    return [...(await this.held()).removed].reverse().flatMap((row) => (typeof row === 'string' ? [] : [itemOf(row.line, row.date)]));
  }

  keep(text: string, words: MemoryWords): Promise<{ readonly item: MemoryItem; readonly already: boolean }> {
    return this.step(async (held, date) => {
      const lesson = fitting(text);
      const same = held.memory.entries.find((entry) => sameWords(parseOwnerLine(entry.text).lesson, lesson));
      if (same !== undefined) {
        return { item: itemOf(same.text), already: true };
      }
      const line = TEXT_OF[words](date, lesson);
      const grown = held.memory.with(line);
      const memory = grown.capped();
      if (!memory.lines.includes(line)) {
        throw new MemoryRefused('full', `the memory is full: ${OWNER_MEMORY_CAP} lines`);
      }
      const pushed = memory.lostFrom(grown).map((lost): RemovedLine => ({ date, reason: 'full', line: lost }));
      await this.write({ memory, removed: pushed.length === 0 ? held.removed : [...held.removed, ...pushed] }, held);
      return { item: itemOf(line), already: false };
    });
  }

  change(id: string, { text }: { readonly text: string }): Promise<MemoryItem> {
    return this.step(async (held, date) => {
      const at = refOf(held.memory, id);
      const line = writtenOwnerText(date, fitting(text));
      const memory = held.memory.replaced(at, line)!;
      await this.write({ memory, removed: noted(held, memory, 'edited', date) }, held);
      return itemOf(line);
    });
  }

  /** Marks a line *Always*, or takes the mark away. */
  always(id: string, on: boolean): Promise<MemoryItem> {
    return this.step(async (held) => {
      const memory = held.memory.pinned(refOf(held.memory, id), on);
      await this.write({ ...held, memory }, held);
      return itemOf(memory.lines[refOf(memory, id).index]!);
    });
  }

  remove(id: string, why: MemoryLeft): Promise<MemoryItem> {
    return this.step(async (held, date) => {
      const at = refOf(held.memory, id);
      const memory = held.memory.without(at)!;
      await this.write({ memory, removed: noted(held, memory, REASON[why], date) }, held);
      return itemOf(at.text, date);
    });
  }

  restore(id: string): Promise<MemoryItem> {
    return this.step(async (held) => {
      const at = held.removed.map((row) => (typeof row === 'string' ? '' : ownerLineId(row.line))).lastIndexOf(id);
      const row = held.removed[at];
      if (row === undefined || typeof row === 'string') {
        throw gone(id);
      }
      const { line } = row;
      const stands = held.memory.entries.some((entry) => ownerLineId(entry.text) === id);
      if (!stands && held.memory.entries.length >= OWNER_MEMORY_CAP) {
        throw new MemoryRefused('full', `the memory is full: ${OWNER_MEMORY_CAP} lines`);
      }
      if (!stands) {
        await this.files.write(MEMORY_FILE, held.memory.with(line).toString());
      }
      await this.files.write(REMOVED_FILE, serializeRemovedLines(held.removed.filter((_line, i) => i !== at)));
      return itemOf(line);
    });
  }

  private step<T>(task: (held: Held, date: string) => Promise<T>): Promise<T> {
    return this.alone(OWNER_MEMORY_LOCK, async () => task(await this.held(), today(this.now())));
  }

  private async held(): Promise<Held> {
    const [memory, removed] = await Promise.all([this.files.read(MEMORY_FILE), this.files.read(REMOVED_FILE)]);
    return { memory: OwnerText.of(memory), removed: parseRemovedLines(removed) };
  }

  private async write(next: Held, before: Held): Promise<void> {
    if (next.removed !== before.removed) {
      await this.files.write(REMOVED_FILE, serializeRemovedLines(next.removed));
    }
    await this.files.write(MEMORY_FILE, next.memory.toString());
  }
}

function fitting(text: string): string {
  const lesson = oneLine(text);
  if (lesson === '') {
    throw new MemoryRefused('empty', 'a line needs a text');
  }
  if (lesson.length > OWNER_LINE_MAX) {
    throw new MemoryRefused('long', `a line has at most ${OWNER_LINE_MAX} characters`);
  }
  return lesson;
}

const sameWords = (a: string, b: string): boolean => key(a) === key(b);
const key = (text: string): string => oneLine(text).replace(/[.!…]+$/, '').toLowerCase();

function refOf(memory: OwnerText, id: string): { readonly index: number; readonly text: string } {
  const index = memory.entries.findIndex((entry) => ownerLineId(entry.text) === id);
  if (index < 0) {
    throw gone(id);
  }
  return { index, text: memory.entries[index]!.text };
}

function noted(held: Held, memory: OwnerText, reason: RemovedReason, date: string): readonly RemovedRow[] {
  return [...held.removed, ...memory.lostFrom(held.memory).map((line): RemovedLine => ({ date, reason, line }))];
}
