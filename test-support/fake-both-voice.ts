/**
 * A stand-in for drey-voice: Node with a script that speaks its protocol (`plugins/voice/native/README.md`) and behaves
 * badly when it is told to. A word in the text says how; `slow`, `unable`, `deaf`, `tired` and `cold` in the
 * model's name say how it starts, or that it takes long for little: always, or with its first sentence. The files `card` and `calm` beside the script name the graphics card and make every text an ordinary one. It writes what it was asked, and its process number, into `calls.jsonl` beside the script.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { bothArguments, type BothFiles } from '../plugins/voice/main/both/both-files';
import { spawnVoice, type VoiceChild } from '../plugins/voice/main/both/spawn-voice';

const SCRIPT = `
const fs = require('node:fs');
const path = require('node:path');
const note = (what) => fs.appendFileSync(path.join(__dirname, 'calls.jsonl'), JSON.stringify({ pid: process.pid, ...what }) + '\\n');
const [ready, sound, end, stopped, failed] = [1, 2, 3, 4, 5];
const head = (kind, id, length) => { const b = Buffer.alloc(12); b.writeUInt32LE(kind, 0); b.writeUInt32LE(id, 4); b.writeUInt32LE(length, 8); return b; };
const frame = (kind, id, content = Buffer.alloc(0)) => Buffer.concat([head(kind, id, content.length), content]);
const out = (bytes) => process.stdout.write(bytes);
const samples = (count, value) => { const b = Buffer.alloc(count * 2); for (let i = 0; i < count; i++) b.writeInt16LE(value, i * 2); return b; };
const args = process.argv.slice(2);
const said = (name) => { const file = path.join(__dirname, name); return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null; };
const card = said('card') ?? 'Big card';
note({ args, env: Object.keys(process.env), cwd: process.cwd() });
if (args[0] === '--list') {
  const wrong = fs.existsSync(path.join(__dirname, 'wrong-list'));
  const devices = [{ name: 'Vulkan0', description: card, type: 'gpu', total: 12e9, free: 11e9 }, { name: 'CPU', description: 'CPU', type: 'cpu', total: 32e9, free: 2e9 }];
  out(wrong ? '{"devices":[{"name":1}]}' : JSON.stringify({ version: 'x', devices }) + '\\n');
  return;
}
const model = path.basename(args[1]);
let voice = null;
let cold = model.includes('cold');
let open = null;
const last = (id) => out(frame(end, id));
const ways = {
  // The sample a graphics card is measured with; first, as *die* is a word of it.
  klingen: (id) => { const tired = model.includes('tired') || cold; cold = false; setTimeout(() => { out(frame(sound, id, samples(tired ? 2400 : 72000, 8000))); last(id); }, tired ? 130 : 0); },
  die: (id) => { out(frame(sound, id, samples(10, 1))); setTimeout(() => process.exit(1), 20); },
  hang: (id) => { out(frame(sound, id, samples(10, 1))); open = { id, stop: () => undefined }; },
  half: (id) => out(frame(sound, id, samples(10, 1)).subarray(0, 21)),
  halfdie: (id) => { out(frame(sound, id, samples(10, 1)).subarray(0, 21)); setTimeout(() => process.exit(0), 20); },
  strange: (id) => { out(frame(99, id)); out(frame(sound, id, samples(10, 1))); last(id); },
  huge: (id) => out(head(sound, id, 0xffffffff)),
  odd: (id) => out(frame(sound, id, Buffer.alloc(3))),
  other: (id) => { out(frame(sound, id + 1, samples(10, 1))); last(id); },
  mute: (id) => last(id),
  shy: (id, seed) => { if (seed !== 42) out(frame(sound, id, samples(10, 1))); last(id); },
  loud: (id) => { out(frame(sound, id, samples(24000, 8000))); last(id); },
  // As at the end of what it may say at most: all of it was heard, and it is a failure.
  runaway: (id) => { out(frame(sound, id, samples(10, 1))); out(frame(failed, id, Buffer.from('endless'))); },
  slowly: (id) => { out(frame(sound, id, samples(10, 1))); setTimeout(() => last(id), 30); },
  refuse: (id) => out(frame(failed, id, Buffer.from('speech'))),
  endless: (id) => { const t = setInterval(() => out(frame(sound, id, samples(10, 1))), 5); open = { id, stop: () => { clearInterval(t); out(frame(stopped, id)); } }; },
  // Goes on for a while after the word to stop, as a program does that is in the middle of a step.
  late: (id) => { const t = setInterval(() => out(frame(sound, id, samples(10, 1))), 5); open = { id, stop: () => setTimeout(() => { clearInterval(t); out(frame(stopped, id)); }, 150) }; },
};
const ask = (line) => {
  const request = JSON.parse(line);
  if (request.voice) { voice = Buffer.from(request.voice, 'base64'); note({ voice: voice.length }); return; }
  if (request.stop) { note({ stop: request.stop }); if (open && open.id === request.stop) { const { stop } = open; open = null; stop(); } return; }
  note({ ...request, first: voice && voice[0] });
  const way = said('calm') === null || request.text.includes('klingen') ? Object.keys(ways).find((name) => request.text.split(' ').includes(name)) : undefined;
  if (way) return ways[way](request.id, request.seed);
  const whole = Buffer.concat([frame(sound, request.id, samples(5000, 7)), frame(sound, request.id, samples(3, 8)), frame(end, request.id)]);
  out(whole.subarray(0, 1001));
  setTimeout(() => out(whole.subarray(1001)), 5);
};
let pending = '';
process.stdin.on('data', (chunk) => {
  const lines = (pending + chunk).split('\\n');
  pending = lines.pop();
  lines.forEach(ask);
});
process.stdin.on('end', () => { if (!model.includes('deaf')) process.exit(0); });
if (model.includes('deaf')) setInterval(() => undefined, 1000);
if (model.includes('unable')) { out(frame(failed, 0, Buffer.from('model'))); setTimeout(() => process.exit(4), 20); }
else if (!model.includes('slow')) out(frame(ready, 0, Buffer.from(card)));
`;

export interface Call {
  readonly pid: number;
  readonly args?: string[];
  readonly env?: string[];
  readonly cwd?: string;
  readonly text?: string;
  readonly language?: string;
  readonly temperature?: number;
  readonly stop?: number;
  readonly voice?: number;
  /** The first byte of the voice a sentence was said with. */
  readonly first?: number;
}

export class FakeBothVoice {
  private readonly script: string;
  /** Every process that was started. */
  readonly children: VoiceChild[] = [];

  constructor(private readonly folder: string) {
    this.script = path.join(folder, 'drey-voice.cjs');
    writeFileSync(this.script, `(() => {${SCRIPT}})();`);
  }

  readonly start = (files: BothFiles): VoiceChild => this.startWith(files.program, bothArguments(files));

  readonly startWith = (program: string, args: readonly string[]): VoiceChild => {
    const child = spawnVoice(program, [this.script, ...args]);
    this.children.push(child);
    return child;
  };

  /** `model` says how it starts. */
  files(model = 'talker'): BothFiles {
    return { program: process.execPath, talker: path.join(this.folder, model), codec: path.join(this.folder, 'codec'), device: 'Big card' };
  }

  calls(): Call[] {
    const file = path.join(this.folder, 'calls.jsonl');
    return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Call) : [];
  }

  /** What another process has to start in the place of the program. */
  get stand(): string {
    return this.script;
  }

  /** `card`: the name of the graphics card; `calm`: no word makes it behave badly. */
  put(name: 'card' | 'calm', text = ''): void {
    writeFileSync(path.join(this.folder, name), text);
  }

  answerWrongly(): void {
    writeFileSync(path.join(this.folder, 'wrong-list'), '');
  }

  /** Another program that starts the stand-in the way Drey does, and tells its process number when it speaks. */
  startFromAnother(model: string): { readonly drey: ReturnType<typeof spawn>; readonly voice: Promise<number> } {
    const spawner = path.resolve(__dirname, '../plugins/voice/main/both/spawn-voice.ts');
    const code = `
      const { pathToFileURL } = await import('node:url');
      const { spawnVoice } = await import(pathToFileURL(${JSON.stringify(spawner)}).href);
      const child = spawnVoice(process.execPath, ${JSON.stringify([this.script, ...bothArguments(this.files(model))])});
      child.stdout.once('data', () => console.log(child.pid));
      setInterval(() => undefined, 1000);`;
    const drey = spawn(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
    return { drey, voice: new Promise((resolve) => drey.stdout.once('data', (chunk: Buffer) => resolve(Number(chunk.toString())))) };
  }
}
