import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { MainPluginContext } from '../../../shared/plugin-api';
import { extensionOf, normalizeExtensions } from '../shared/formats';
import { normalizePrograms, withProgram, type ProgramEntry } from '../shared/settings';

/** What the store needs of its context: the app-data folder and the plugin's own configuration. */
export interface ProgramStoreContext {
  readonly app: Pick<MainPluginContext['app'], 'userRoot'>;
  readonly config: Pick<MainPluginContext['config'], 'get' | 'set'>;
}

interface Choices {
  readonly programs: readonly ProgramEntry[];
  /** The extensions the user let the system's default program open, beyond the plugin's own kinds. */
  readonly openDefault: readonly string[];
}

const NONE: Choices = { programs: [], openDefault: [] };

function choicesOf(raw: unknown): Choices {
  const record = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const kinds = Array.isArray(record['openDefault']) ? (record['openDefault'] as unknown[]) : [];
  return { programs: normalizePrograms(record['programs']), openDefault: normalizeExtensions(kinds.filter((item): item is string => typeof item === 'string')) };
}

/**
 * What the user chose in a dialog of the main side: one program per extension, the only programs the plugin starts,
 * and the kinds the default program may open. It has a file of its own because the window can write the plugin's
 * configuration, and a window must not be able to make either choice.
 */
export class ProgramStore {
  private readonly file: string;
  /** Written once, before anything else: an earlier version's list is never looked for again. */
  private readonly marker: string;
  private choices: Promise<Choices>;

  constructor(ctx: ProgramStoreContext) {
    const dir = path.join(ctx.app.userRoot, 'model-viewer');
    this.file = path.join(dir, 'programs.json');
    this.marker = path.join(dir, 'programs-taken-over');
    this.choices = this.load(ctx);
  }

  async list(): Promise<readonly ProgramEntry[]> {
    return (await this.choices).programs;
  }

  /** The program chosen for the file's extension, or null. */
  async programFor(file: string): Promise<string | null> {
    const extension = extensionOf(file);
    return (await this.list()).find((entry) => entry.extension === extension)?.program ?? null;
  }

  remember(extension: string, program: string): Promise<readonly ProgramEntry[]> {
    return this.change((now) => ({ ...now, programs: withProgram(now.programs, extension, program) }));
  }

  forget(extension: string): Promise<readonly ProgramEntry[]> {
    return this.change((now) => ({ ...now, programs: now.programs.filter((entry) => entry.extension !== extension) }));
  }

  async opensInDefault(extension: string): Promise<boolean> {
    return (await this.choices).openDefault.includes(extension);
  }

  async letDefaultOpen(extension: string): Promise<void> {
    await this.change((now) => ({ ...now, openDefault: normalizeExtensions([...now.openDefault, extension]) }));
  }

  /** One change after the other; a failed write leaves the choices as they were. */
  private change(edit: (now: Choices) => Choices): Promise<readonly ProgramEntry[]> {
    const before = this.choices;
    const after = before.then(async (now) => {
      const next = edit(now);
      await this.write(next);
      return next;
    });
    this.choices = after.catch(() => before);
    return after.then((next) => next.programs);
  }

  private async load(ctx: ProgramStoreContext): Promise<Choices> {
    const first = await this.mark();
    let text: string;
    try {
      text = await readFile(this.file, 'utf8');
    } catch (error) {
      return first && (error as NodeJS.ErrnoException).code === 'ENOENT' ? this.adopt(ctx) : NONE;
    }
    try {
      return choicesOf(JSON.parse(text));
    } catch {
      return NONE;
    }
  }

  /** True for the one start that wrote the marker; false when it is there already or cannot be written. */
  private async mark(): Promise<boolean> {
    try {
      await mkdir(path.dirname(this.marker), { recursive: true });
      await writeFile(this.marker, '', { flag: 'wx' });
      return true;
    } catch {
      return false;
    }
  }

  /** The programs an earlier version kept in the plugin's configuration, taken over once and removed there. */
  private async adopt(ctx: ProgramStoreContext): Promise<Choices> {
    const found = normalizePrograms(await ctx.config.get<unknown>('programs').catch(() => undefined));
    const choices: Choices = { ...NONE, programs: found };
    try {
      await this.write(choices);
      await ctx.config.set('programs', undefined);
    } catch (error) {
      console.warn('[model-viewer] the programs of the earlier version were not fully taken over:', error);
    }
    return choices;
  }

  private async write(choices: Choices): Promise<void> {
    await mkdir(path.dirname(this.file), { recursive: true });
    const temp = `${this.file}.tmp`;
    await writeFile(temp, JSON.stringify(choices, null, 2), 'utf8');
    await rename(temp, this.file);
  }
}
