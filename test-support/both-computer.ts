/** A computer with the voice for both languages as a spec wants it: its files, its graphics cards, its stand-in. */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { bothArguments } from '../plugins/voice/main/both/both-files';
import { BothPlaces } from '../plugins/voice/main/both/both-places';
import { BothReader } from '../plugins/voice/main/both/both-reader';
import { BothVoice } from '../plugins/voice/main/both/both-voice';
import type { VoiceDevice } from '../plugins/voice/main/both/devices';
import { ChoiceStore } from '../plugins/voice/main/choice-store';
import type { CardCheck } from '../plugins/voice/shared/voice-setup';
import { FakeBothVoice } from './fake-both-voice';
import { sha256 } from './voice-hosts';

export const spk = (first = 1): Buffer => {
  const voice = Buffer.alloc(8_192);
  voice.writeFloatLE(first, 0);
  return voice;
};

export const card = (description: string, free = 11e9, total = 12e9): VoiceDevice => ({ name: 'Vulkan0', description, type: 'gpu', total, free });

export class BothComputer {
  readonly store: ChoiceStore;
  readonly fake: FakeBothVoice;
  readonly both: BothReader;
  devices: readonly VoiceDevice[] | null = [card('Big card')];
  /** While the program lists the cards. */
  listing: () => Promise<void> = () => Promise.resolve();
  check: CardCheck = { kind: 'fits' };
  changes = 0;
  readonly folder: string;
  private readonly voice: BothVoice;

  /** `model`: how the stand-in starts. Without `placed` nothing is there. */
  constructor(root: string, { model = 'talker', placed = true, offered = false, waitMs }: { readonly model?: string; readonly placed?: boolean; readonly offered?: boolean; readonly waitMs?: number } = {}) {
    this.store = new ChoiceStore(root);
    this.folder = path.join(root, 'local', 'both', '1');
    rmSync(this.folder, { recursive: true, force: true });
    mkdirSync(this.folder, { recursive: true });
    const files = { 'drey-voice.exe': Buffer.from('program'), [model]: Buffer.from('talks'), 'codec': Buffer.from('sounds'), 'anna.spk': spk() };
    const listed = (name: string) => ({ name, bytes: files[name]!.length, sha256: sha256(files[name]!) });
    if (placed) {
      Object.entries(files).forEach(([name, data]) => writeFileSync(path.join(this.folder, name), data));
    }
    this.fake = new FakeBothVoice(root);
    const list = { version: '1', program: listed('drey-voice.exe'), talker: listed(model), codec: listed('codec'), anna: listed('anna.spk'), offered };
    this.voice = new BothVoice((asked) => this.fake.startWith(process.execPath, bothArguments(asked)));
    this.both = new BothReader({
      store: this.store,
      places: new BothPlaces(path.join(root, 'local'), list),
      voice: this.voice,
      devices: async () => (await this.listing(), this.devices),
      cards: () => Promise.resolve(this.check),
      changed: () => void (this.changes += 1),
      ...(waitMs === undefined ? {} : { waitMs }),
    });
  }

  /** As five minutes after the last sentence: the model is unloaded. */
  idle(): Promise<void> {
    return this.voice.end();
  }

  /** What the stand-in was asked to say, without the sample a card is measured with. */
  said(): string[] {
    return this.fake.calls().flatMap(({ text }) => (text === undefined || text.startsWith('So klingen') ? [] : [text]));
  }

  /** On which card each process was started. */
  cards(): (string | undefined)[] {
    return this.fake.calls().flatMap(({ args }) => (args === undefined ? [] : [args.at(-1)]));
  }
}
