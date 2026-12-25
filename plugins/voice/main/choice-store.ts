/**
 * What the user chose: the program, the model's folder, the voice. A file of the main side (`<userRoot>/voice/`),
 * because the window can write the plugin's configuration and must not be able to name a program that is started.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { NORMAL_SPEED, SPEEDS } from '../shared/voice';

export interface Choice {
  readonly program: string | null;
  readonly model: string | null;
  readonly voice: string | null;
  readonly speed: number;
  /** The program that showed it is a speech program, so it is not started only to ask. */
  readonly checked: string | null;
}

const NONE: Choice = { program: null, model: null, voice: null, speed: NORMAL_SPEED, checked: null };

export class ChoiceStore {
  readonly folder: string;
  private choice: Promise<Choice>;

  constructor(userRoot: string) {
    this.folder = path.join(userRoot, 'voice');
    this.choice = this.load();
  }

  get(): Promise<Choice> {
    return this.choice;
  }

  /** One change after the other; a failed write leaves the choice as it was. */
  async set(change: Partial<Choice>): Promise<void> {
    const before = this.choice;
    const after = before.then(async (now) => {
      const next = { ...now, ...change };
      await this.write('choice.json', JSON.stringify(next, null, 2));
      return next;
    });
    this.choice = after.catch(() => before);
    await after;
  }

  /** Writes a file of the plugin's own; answers its place. */
  async write(name: string, text: string): Promise<string> {
    await mkdir(this.folder, { recursive: true });
    const file = path.join(this.folder, name);
    await writeFile(`${file}.tmp`, text, 'utf8');
    await rename(`${file}.tmp`, file);
    return file;
  }

  private async load(): Promise<Choice> {
    try {
      const raw = JSON.parse(await readFile(path.join(this.folder, 'choice.json'), 'utf8')) as Record<string, unknown>;
      const words = (key: string): string | null => (typeof raw[key] === 'string' ? raw[key] : null);
      return { program: words('program'), model: words('model'), voice: words('voice'), speed: SPEEDS.find((speed) => speed === raw['speed']) ?? NORMAL_SPEED, checked: words('checked') };
    } catch {
      return NONE;
    }
  }
}
