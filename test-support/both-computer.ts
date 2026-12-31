/** A computer with the voice for both languages as a spec wants it: its files, its graphics cards, its stand-in. */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { bothArguments } from '../plugins/voice/main/both/both-files';
import { BOTH_LIST, type BothList } from '../plugins/voice/main/both/both-list';
import { BothReader } from '../plugins/voice/main/both/both-reader';
import { BothVoice } from '../plugins/voice/main/both/both-voice';
import type { VoiceDevice } from '../plugins/voice/main/both/devices';
import { ChoiceStore } from '../plugins/voice/main/choice-store';
import { FileLoader } from '../shared/node/file-loader';
import { unpack } from '../plugins/voice/main/unpack/unpack';
import type { CardCheck } from '../plugins/voice/shared/voice-setup';
import { bothFiles, bothListOf } from './both-files';
import { FakeBothVoice } from './fake-both-voice';
import type { VoiceHosts } from './voice-hosts';

export const card = (description: string, free = 11e9, total = 12e9): VoiceDevice => ({ name: 'Vulkan0', description, type: 'gpu', total, free });

export interface BothComputerSetUp {
  /** How the stand-in starts. */
  readonly model?: string;
  /** Without it nothing is there, and only `hosts` have something to offer. */
  readonly placed?: boolean;
  readonly hosts?: VoiceHosts;
  /** Free bytes on the disk. */
  free?(): number;
  readonly waitMs?: number;
}

export class BothComputer {
  readonly store: ChoiceStore;
  readonly fake: FakeBothVoice;
  readonly both: BothReader;
  devices: readonly VoiceDevice[] | null = [card('Big card')];
  /** While the program lists the cards. */
  listing: () => Promise<void> = () => Promise.resolve();
  check: CardCheck = { kind: 'fits' };
  changes = 0;
  /** Milliseconds by the clock of this computer. */
  now = 0;
  readonly folder: string;
  readonly list: BothList;
  /** What is there after an installation. */
  readonly files: Readonly<Record<string, Buffer>>;
  private readonly voice: BothVoice;

  constructor(root: string, { model = 'talker', placed = true, hosts, free, waitMs }: BothComputerSetUp = {}) {
    this.store = new ChoiceStore(root);
    this.folder = path.join(root, 'local', 'both', '1');
    this.files = bothFiles(model);
    if (placed) {
      rmSync(this.folder, { recursive: true, force: true });
      mkdirSync(this.folder, { recursive: true });
      Object.entries(this.files).forEach(([name, data]) => writeFileSync(path.join(this.folder, name), data));
    }
    this.fake = new FakeBothVoice(root);
    this.list = placed || hosts !== undefined ? bothListOf(this.files, model, hosts) : { ...BOTH_LIST, program: { ...BOTH_LIST.program, url: '' } };
    this.voice = new BothVoice((asked) => this.fake.startWith(process.execPath, bothArguments(asked)));
    this.both = new BothReader({
      store: this.store,
      list: this.list,
      root: path.join(root, 'local'),
      loader: hosts === undefined ? { load: () => Promise.reject(new Error('nothing is loaded here')) } : new FileLoader(hosts.ask, this.list.hosts, { again: [1], silence: 5_000 }),
      unpack: ({ archive, from, folder }, wrote) => unpack(archive, from, folder, wrote),
      voice: this.voice,
      devices: async () => (await this.listing(), this.devices),
      cards: () => Promise.resolve(this.check),
      changed: () => void (this.changes += 1),
      now: () => this.now,
      ...(waitMs === undefined ? {} : { waitMs }),
      ...(free === undefined ? {} : { free: () => Promise.resolve(free()) }),
    });
  }

  /** As after an installation: the card is known. */
  measured(): Promise<void> {
    return this.store.set({ card: { name: 'Big card', factor: 0.3 } });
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
