/**
 * What the user chose: files of his own and what they read, a voice for each language, the speed, the language he dictates in, the pause that sends. A file of the main side (`<userRoot>/voice/`),
 * because the window can write the plugin's configuration and must not be able to name a program that is started.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { LISTENING_LANGUAGES, SEND_PAUSES, type ListeningLanguage, type SendPause } from '../shared/listening';
import type { SpokenLanguage } from '../shared/spoken-words';
import { NORMAL_SPEED, SPEEDS } from '../shared/voice';
import { OWN_USES, type OwnUse } from '../shared/voice-setup';

export interface MeasuredCard {
  readonly name: string;
  readonly factor: number;
}

export interface Choice {
  readonly program: string | null;
  readonly model: string | null;
  /** Which answers the own program and model read. */
  readonly own: OwnUse;
  readonly voices: Readonly<Record<SpokenLanguage, string | null>>;
  /** The voice for both languages where it reads one; `voices` stays, for when it cannot. */
  readonly both: Readonly<Record<SpokenLanguage, string | null>>;
  /** The graphics card it was measured on, and the seconds it needs for one second of speech. */
  readonly card: MeasuredCard | null;
  readonly speed: number;
  /** The program that showed it is a speech program, so it is not started only to ask. */
  readonly checked: string | null;
  /** The language the recognition expects. */
  readonly listens: ListeningLanguage;
  readonly pause: SendPause;
}

const NONE: Choice = { program: null, model: null, own: 'none', voices: { de: null, en: null }, both: { de: null, en: null }, card: null, speed: NORMAL_SPEED, checked: null, listens: 'auto', pause: 2 };

export class ChoiceStore {
  readonly folder: string;
  private choice: Promise<Choice>;
  private writing: Promise<unknown> = Promise.resolve();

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

  /** Writes a file of the plugin's own, one after the other; answers its place. */
  write(name: string, text: string): Promise<string> {
    const written = this.writing.then(() => this.put(path.join(this.folder, name), text));
    this.writing = written.catch(() => undefined);
    return written;
  }

  /** The same text is left alone: a program may be reading it. */
  private async put(file: string, text: string): Promise<string> {
    if ((await readFile(file, 'utf8').catch(() => null)) === text) {
      return file;
    }
    await mkdir(this.folder, { recursive: true });
    await writeFile(`${file}.tmp`, text, 'utf8');
    await rename(`${file}.tmp`, file);
    return file;
  }

  private async load(): Promise<Choice> {
    try {
      return choiceOf(JSON.parse(await readFile(path.join(this.folder, 'choice.json'), 'utf8')) as Record<string, unknown>);
    } catch {
      return NONE;
    }
  }
}

const word = (value: unknown): string | null => (typeof value === 'string' ? value : null);

function cardOf(raw: unknown): MeasuredCard | null {
  const { name, factor } = (raw ?? {}) as Partial<Record<keyof MeasuredCard, unknown>>;
  return typeof name === 'string' && typeof factor === 'number' ? { name, factor } : null;
}

/** A file without `own` names own files that read everything, with one voice. */
function choiceOf(raw: Record<string, unknown>): Choice {
  const [program, model] = [word(raw['program']), word(raw['model'])];
  const both = (raw['both'] ?? {}) as Partial<Record<SpokenLanguage, unknown>>;
  const voices = (raw['voices'] ?? { de: raw['voice'], en: raw['voice'] }) as Record<SpokenLanguage, unknown>;
  return {
    program,
    model,
    own: OWN_USES.find((use) => use === raw['own']) ?? (program !== null && model !== null ? 'all' : 'none'),
    voices: { de: word(voices.de), en: word(voices.en) },
    both: { de: word(both.de), en: word(both.en) },
    card: cardOf(raw['card']),
    speed: SPEEDS.find((speed) => speed === raw['speed']) ?? NORMAL_SPEED,
    checked: word(raw['checked']),
    listens: LISTENING_LANGUAGES.find((language) => language === raw['listens']) ?? 'auto',
    pause: SEND_PAUSES.find((pause) => pause === raw['pause']) ?? 2,
  };
}
