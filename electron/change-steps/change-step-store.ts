import * as crypto from 'node:crypto';
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { withWrite, type ChangeStep, type StepRange, type StepWrite } from '../../shared/change-steps';

export interface ChangeStepStoreOptions {
  /** `<userData>/change-steps`, beside the local versions. */
  readonly root: string;
  /** The atomic replace. */
  readonly replace: (file: string, text: string) => Promise<void>;
  /** One writer per vault across processes; absent: this process alone writes. */
  readonly locks?: { forName<T>(name: string, task: () => Promise<T>): Promise<T> };
  readonly now?: () => number;
  readonly log?: (message: string) => void;
}

/** A step goes this long after its last write. */
export const KEEP_MS = 30 * 24 * 60 * 60 * 1000;

export interface NoteAt {
  readonly vaultId: string;
  readonly path: string;
}

/** What recording a write answers: the step it belongs to, and the way back when the write did not happen. */
export interface RecordedWrite {
  readonly stepId: string;
  drop(): Promise<void>;
}

interface NoteFile {
  readonly path: string;
  readonly steps: readonly ChangeStep[];
}

/**
 * The open steps of the notes, on disk so that they outlive a restart: `<root>/<vaultId>/<hash of the path>.json`,
 * each with the note's path and its steps, oldest first. The texts lie outside the vault, like the local versions,
 * and go with *Done*, with a saved Undo, with the note, or after {@link KEEP_MS}.
 */
export class ChangeStepStore {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly options: ChangeStepStoreOptions) {}

  /** The steps of a note, oldest first; those whose time is over go now, however long the app runs. */
  async list(note: NoteAt): Promise<readonly ChangeStep[]> {
    const { steps } = await this.read(this.fileOf(note));
    const kept = this.inTime(steps);
    if (kept !== steps) {
      await this.change(note, (all) => all);
    }
    return kept;
  }

  /** Where the note of a step is now, in whichever vault; null when the step is not kept any more. */
  async find(stepId: string): Promise<NoteAt | null> {
    for (const vaultId of await this.vaults()) {
      const held = (await this.filesOf(vaultId)).find(({ note }) => this.inTime(note.steps).some((step) => step.id === stepId));
      if (held !== undefined) {
        return { vaultId, path: held.note.path };
      }
    }
    return null;
  }

  /** Keeps the text before a write. Rejects when it cannot: then the caller does not write. */
  record(note: NoteAt, write: StepWrite): Promise<RecordedWrite> {
    return this.alone(note.vaultId, async () => {
      const file = this.fileOf(note);
      const { steps } = await this.read(file);
      const next = withWrite(this.inTime(steps), write, () => crypto.randomBytes(8).toString('hex'));
      await this.save(file, { path: note.path, steps: next });
      const step = next[next.length - 1]!;
      const earlier = steps.find((one) => one.id === step.id);
      return { stepId: step.id, drop: () => this.putBack(note, step.id, earlier) };
    });
  }

  /** Forgets the steps of a range; the text of the note is not touched. */
  remove(note: NoteAt, range: StepRange): Promise<void> {
    return this.change(note, (steps) => {
      const [from, to] = [steps.findIndex((step) => step.id === range.first), steps.findIndex((step) => step.id === range.last)];
      return from < 0 || to < from ? steps : [...steps.slice(0, from), ...steps.slice(to + 1)];
    });
  }

  /** The steps follow a renamed or moved file, and everything under a folder; an earlier note of the new name leaves none. */
  async rename(from: NoteAt, to: NoteAt): Promise<void> {
    if (this.fileOf(from) !== this.fileOf(to)) {
      await this.forget(to);
    }
    for (const { file, note } of await this.under(from)) {
      const target = { vaultId: to.vaultId, path: to.path + note.path.slice(from.path.length) };
      await this.alone(to.vaultId, () => this.save(this.fileOf(target), { path: target.path, steps: note.steps }));
      if (this.fileOf(target) !== file) {
        await this.alone(from.vaultId, () => fsp.rm(file, { force: true }));
      }
    }
  }

  /** The steps of a deleted file, or of everything under a deleted folder, go with it. */
  async forget(gone: NoteAt): Promise<void> {
    for (const { file } of await this.under(gone)) {
      await this.alone(gone.vaultId, () => fsp.rm(file, { force: true }));
    }
  }

  /** Drops what is older than {@link KEEP_MS}, once per start. */
  async sweep(): Promise<void> {
    for (const vaultId of await this.vaults()) {
      for (const { file, note } of await this.filesOf(vaultId)) {
        if (note.steps.length === 0) {
          await fsp.rm(file, { force: true });
        } else {
          await this.list({ vaultId, path: note.path });
        }
      }
    }
  }

  private async vaults(): Promise<readonly string[]> {
    const entries = await fsp.readdir(this.options.root, { withFileTypes: true }).catch(() => []);
    return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  }

  /** The steps whose time is not over; the same list when that is all of them. */
  private inTime(steps: readonly ChangeStep[]): readonly ChangeStep[] {
    const oldest = this.now() - KEEP_MS;
    return steps.every((step) => step.lastAt >= oldest) ? steps : steps.filter((step) => step.lastAt >= oldest);
  }

  /** The step as it was before a write that did not happen: gone when that write had made it. */
  private putBack(note: NoteAt, stepId: string, earlier: ChangeStep | undefined): Promise<void> {
    return this.change(note, (steps) => steps.flatMap((step) => (step.id !== stepId ? [step] : earlier === undefined ? [] : [earlier])));
  }

  private change(note: NoteAt, make: (steps: readonly ChangeStep[]) => readonly ChangeStep[]): Promise<void> {
    return this.alone(note.vaultId, async () => {
      const file = this.fileOf(note);
      const { steps } = await this.read(file);
      const next = make(this.inTime(steps));
      if (next.length === 0) {
        await fsp.rm(file, { force: true });
      } else if (next !== steps) {
        await this.save(file, { path: note.path, steps: next });
      }
    });
  }

  private async under(at: NoteAt): Promise<{ file: string; note: NoteFile }[]> {
    const key = at.path.toLowerCase();
    return (await this.filesOf(at.vaultId)).filter(({ note }) => note.path.toLowerCase() === key || note.path.toLowerCase().startsWith(`${key}/`));
  }

  private async filesOf(vaultId: string): Promise<{ file: string; note: NoteFile }[]> {
    const dir = path.join(this.options.root, vaultId);
    const names = await fsp.readdir(dir).catch(() => []);
    return Promise.all(names.filter((name) => name.endsWith('.json')).map(async (name) => ({ file: path.join(dir, name), note: await this.read(path.join(dir, name)) })));
  }

  private async read(file: string): Promise<NoteFile> {
    let text: string;
    try {
      text = await fsp.readFile(file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return { path: '', steps: [] };
      }
      throw error;
    }
    const note = noteOf(text);
    if (note === null) {
      this.options.log?.(`change steps: ${file} cannot be read as steps; the local versions still have the texts`);
    }
    return note ?? { path: '', steps: [] };
  }

  private async save(file: string, note: NoteFile): Promise<void> {
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await this.options.replace(file, JSON.stringify(note));
  }

  /** One change at a time, in this process and across processes. */
  private alone<T>(vaultId: string, task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(() => this.options.locks?.forName(`change-steps:${vaultId}`, task) ?? task());
    this.queue = next.catch(() => undefined);
    return next;
  }

  private fileOf(note: NoteAt): string {
    const name = crypto.createHash('sha256').update(note.path.toLowerCase()).digest('hex').slice(0, 32);
    return path.join(this.options.root, note.vaultId, `${name}.json`);
  }

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }
}

/** The file's content, checked; null when it is something else. */
function noteOf(text: string): NoteFile | null {
  try {
    const raw = JSON.parse(text) as Partial<NoteFile> | null;
    return raw !== null && typeof raw.path === 'string' && Array.isArray(raw.steps) && raw.steps.every(isStep) ? { path: raw.path, steps: raw.steps } : null;
  } catch {
    return null;
  }
}

function isStep(value: unknown): value is ChangeStep {
  const step = value as Record<string, unknown> | null;
  return step !== null && typeof step === 'object' && ['id', 'request', 'origin', 'before', 'after'].every((key) => typeof step[key] === 'string') && ['at', 'lastAt'].every((key) => typeof step[key] === 'number');
}
