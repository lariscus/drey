import { createHash } from 'node:crypto';
import { MEMORY_DEFAULT_ROLES, isJudgingRole, type MemoryEntry, type MemoryRole } from '../memory-entry';
import type { MemoryAlone, MemoryFiles } from './memory-store';
import type { JudgeTicks } from './project-memory';

/** The file in the home of Drey Service: which lines the owner ticked for a reviewer or a tester. */
export const OWNER_TICKS_FILE = 'memory-roles.json';
const OWNER_TICKS_LOCK = 'memory-roles';

/** The line as he ticked it, and whether it still stands: one he deleted counts again once he puts it back. */
interface Tick {
  readonly line: string;
  /** The judging roles he ticked; the file may name one more that he did not. */
  readonly roles: readonly string[];
  readonly live: boolean;
}
type Ticks = Readonly<Record<string, Tick>>;

const keyOf = (place: string, { id }: MemoryEntry): string => `${place}/${id}`;
const rolesOf = (entry: MemoryEntry): readonly MemoryRole[] => entry.roles ?? MEMORY_DEFAULT_ROLES;
const digestOf = (entry: MemoryEntry): string => createHash('sha256').update(JSON.stringify([entry.title, entry.body, [...rolesOf(entry)].sort()])).digest('hex');

function ticksOf(text: string): Ticks | null {
  try {
    const { lines } = JSON.parse(text) as { lines?: Record<string, Partial<Tick> | null> };
    return Object.fromEntries(Object.entries(lines ?? {}).filter((entry): entry is [string, Tick] => typeof entry[1]?.line === 'string' && typeof entry[1].live === 'boolean' && Array.isArray(entry[1].roles)));
  } catch {
    return null;
  }
}

/**
 * Who set the role of a reviewer or a tester (ADR-0166): only the owner may. A line's file is written by agents and
 * colleagues too, so what it says proves nothing; the proof is a file of its own, a digest of the line as he left it.
 * A line somebody else wrote or changed has none, and the role does not count. Drey's window and Drey Service write the
 * file, so each change of it is done alone. A `place` is the id of a workspace, or the name of the folder for all.
 */
export class OwnerTicks {
  constructor(
    private readonly home: MemoryFiles,
    private readonly alone: MemoryAlone,
  ) {}

  /** The roles that count for each of a place's lines; a file of ticks that does not read proves none. */
  async honoured(place: string, entries: readonly MemoryEntry[]): Promise<ReadonlyMap<MemoryEntry, readonly MemoryRole[]>> {
    const ticks = (await this.known()) ?? {};
    return new Map(entries.map((entry) => [entry, rolesOf(entry).filter((role) => !isJudgingRole(role) || provenIn(ticks, place, entry).includes(role))] as const));
  }

  /**
   * Why a change of a line with these roles cannot keep what he ticked, asked before anything is written; null when it
   * can. A line without a judging role needs no tick, so an unreadable file does not stop it.
   */
  async refusal(roles: readonly MemoryRole[]): Promise<string | null> {
    return !roles.some(isJudgingRole) || (await this.known()) !== null
      ? null
      : `${this.home.folder}/${OWNER_TICKS_FILE} cannot be read, and it holds what you ticked for a reviewer or a tester. Nothing was changed. Repair the file, or delete it and tick those lines again.`;
  }

  /** The owner has written the line as it stands, with `ticked` as the roles he chose. */
  set(place: string, entry: MemoryEntry, ticked: readonly MemoryRole[]): Promise<void> {
    return this.change((ticks) => ticking(ticks, keyOf(place, entry), entry, ticked.filter(isJudgingRole)));
  }

  /** The ticks of one place, for the store that changes its lines on his word. */
  of(place: string): JudgeTicks {
    return {
      refusal: (entry) => this.refusal(rolesOf(entry)),
      carry: (before, after) => this.change((ticks) => ticking(ticks, keyOf(place, after), after, provenIn(ticks, place, before))),
      withdraw: (entry, left) => this.turn(keyOf(place, entry), keyOf(place, left), false),
      putBack: (left, back) => this.turn(keyOf(place, left), keyOf(place, back), true),
    };
  }

  /** The digest stays: what somebody changed in the archive meanwhile is unproven. */
  private turn(from: string, to: string, live: boolean): Promise<void> {
    return this.change((ticks) => {
      const tick = ticks[from];
      return tick === undefined ? ticks : { ...without(ticks, from), [to]: { ...tick, live } };
    });
  }

  /** What is ticked; none before the first tick, null when the file does not read. */
  private async known(): Promise<Ticks | null> {
    const text = await this.home.read(OWNER_TICKS_FILE).catch(() => undefined);
    return text === undefined ? null : text === null ? {} : ticksOf(text);
  }

  /** A file that does not read stays as it is: writing over it would lose the other ticks. */
  private change(apply: (ticks: Ticks) => Ticks): Promise<void> {
    return this.alone(OWNER_TICKS_LOCK, async () => {
      const known = await this.known();
      const next = known === null ? null : apply(known);
      if (next !== null && next !== known) {
        await this.home.write(OWNER_TICKS_FILE, `${JSON.stringify({ lines: next }, null, 2)}\n`);
      }
    });
  }
}

/** The judging roles he ticked on exactly this line. */
function provenIn(ticks: Ticks, place: string, entry: MemoryEntry): readonly string[] {
  const tick = ticks[keyOf(place, entry)];
  return tick !== undefined && tick.live && tick.line === digestOf(entry) ? tick.roles : [];
}

function ticking(ticks: Ticks, key: string, entry: MemoryEntry, roles: readonly string[]): Ticks {
  if (roles.length > 0) {
    return { ...ticks, [key]: { line: digestOf(entry), roles, live: true } };
  }
  return ticks[key] === undefined ? ticks : without(ticks, key);
}

const without = (ticks: Ticks, gone: string): Ticks => Object.fromEntries(Object.entries(ticks).filter(([key]) => key !== gone));
