/**
 * The speech program on this computer (Pocket TTS, `pocket-tts generate`). Each sentence is a run of its own: the words
 * go in through standard input, the sound comes out of standard output while it is made. So there is no port that
 * another program or a web page could call, no file with what was said, and nothing in memory between two answers.
 */
import { spawn, type ChildProcessByStdio } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';
import type { SpeakResult } from '../shared/voice';

/** One run: what it speaks with. */
export interface SpeechFiles {
  readonly program: string;
  /** The folder it runs in: the model's. */
  readonly folder: string;
  readonly description: string;
  readonly voice: string;
}

type Child = ChildProcessByStdio<Writable, Readable, Readable>;

/** The head of a WAV file. The program writes it before the samples and, with their length, once more behind them. */
const WAV_HEAD = 44;
/** A program that is silent this long hangs. */
const SILENCE_MS = 30_000;
const CHECK_MS = 10_000;
/** A virus scanner reads a program it has not seen before it lets it start. */
export const FIRST_START_MS = 60_000;
const ERROR_TAIL = 2_000;

/**
 * What the program sees of the environment: what Windows or Linux needs to start it, and no way to the network. Port 0
 * is no address, so every download fails at once, whatever a voice or a description names.
 */
export function offlineEnvironment(from: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const nowhere = 'http://127.0.0.1:0';
  const kept = ['SystemRoot', 'windir', 'TEMP', 'TMP', 'TMPDIR', 'LANG', 'LD_LIBRARY_PATH'].flatMap((name) => (from[name] === undefined ? [] : [[name, from[name]] as const]));
  return {
    ...Object.fromEntries(kept),
    HTTP_PROXY: nowhere,
    HTTPS_PROXY: nowhere,
    ALL_PROXY: nowhere,
    NO_PROXY: '',
    HF_ENDPOINT: nowhere,
    HF_HUB_OFFLINE: '1',
    HF_HUB_DISABLE_IMPLICIT_TOKEN: '1',
    // Four threads make a sentence as fast as all of them, for a third of the work.
    RAYON_NUM_THREADS: '4',
  };
}

/** The last line the program wrote about its failure. */
const lastWords = (text: string): string => (text.trim().split(/\r?\n/).at(-1) ?? '').replace(/^ERROR:\s*/, '').slice(0, 300);

export class SpeechProgram {
  private readonly running = new Map<Child, Promise<void>>();
  /** The runs that say a sentence. */
  private readonly speaking = new Set<Child>();

  constructor(private readonly silenceMs = SILENCE_MS) {}

  /** Whether `program` is a speech program this plugin can use: it explains the options it will be given. */
  async fits(program: string, folder: string, limit = CHECK_MS): Promise<boolean> {
    let help = '';
    const child = this.begin(program, folder, ['generate', '--help']);
    if (typeof child === 'string') {
      return false;
    }
    const stop = setTimeout(() => child.kill(), limit);
    child.stdin.end();
    child.stdout.on('data', (chunk: Buffer) => (help += chunk.toString('utf8')));
    await this.running.get(child);
    clearTimeout(stop);
    return ['--text', '--voice', '--config', '--output-path'].every((option) => help.includes(option));
  }

  /** Says one sentence; `onSound` gets whole samples as they are made. Never rejects. */
  async speak(files: SpeechFiles, text: string, onSound: (samples: Buffer) => void, signal: AbortSignal): Promise<SpeakResult> {
    if (signal.aborted) {
      return { kind: 'stopped' };
    }
    const child = this.begin(files.program, files.folder, ['generate', '--text', '-', '--config', files.description, '--voice', files.voice, '--output-path', '-', '--quiet']);
    if (typeof child === 'string') {
      return { kind: 'failed', words: child };
    }
    this.speaking.add(child);
    const stop = (): void => void child.kill();
    signal.addEventListener('abort', stop, { once: true });
    const watch = setTimeout(stop, this.silenceMs);
    let failure = '';
    let sounded = false;
    const samples = wholeSamples((chunk) => {
      sounded = true;
      onSound(chunk);
    });
    child.stdout.on('data', (chunk: Buffer) => {
      watch.refresh();
      if (!signal.aborted) {
        samples.take(chunk);
      }
    });
    child.stderr.on('data', (chunk: Buffer) => (failure = (failure + chunk.toString('utf8')).slice(-ERROR_TAIL)));
    child.on('error', (error) => (failure = error.message));
    child.stdin.end(text, 'utf8');
    await this.running.get(child);
    this.speaking.delete(child);
    clearTimeout(watch);
    signal.removeEventListener('abort', stop);
    if (signal.aborted) {
      return { kind: 'stopped' };
    }
    samples.end();
    return child.exitCode === 0 && sounded ? { kind: 'said' } : { kind: 'failed', words: lastWords(failure) };
  }

  /** Ends every run; resolves when they are gone. */
  async end(): Promise<void> {
    await this.endRuns([...this.running]);
  }

  /** Ends what is said, and leaves a look at the program alone: that may be of another language. */
  async endSpeech(): Promise<void> {
    await this.endRuns([...this.running].filter(([child]) => this.speaking.has(child)));
  }

  private async endRuns(all: readonly (readonly [Child, Promise<void>])[]): Promise<void> {
    all.forEach(([child]) => child.kill());
    await Promise.all(all.map(([, gone]) => gone));
  }

  /** The run, or why there is none: Windows refuses some programs, such as one a virus scanner blocks, before they are a process. */
  private begin(program: string, folder: string, args: readonly string[]): Child | string {
    try {
      return this.start(program, folder, args);
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  }

  private start(program: string, folder: string, args: readonly string[]): Child {
    const child = spawn(program, args, { cwd: folder, env: offlineEnvironment(process.env), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    child.stdin.on('error', () => undefined); // it ended before it read the words; how it ended says why
    const gone = new Promise<void>((resolve) => {
      child.once('close', () => resolve());
      child.once('error', () => resolve()); // it never started
    }).then(() => void this.running.delete(child));
    this.running.set(child, gone);
    return child;
  }
}

/**
 * Drops the head of the WAV before and behind the samples, which would sound as a click, and hands on whole 16 bit
 * samples: a chunk may end in the middle of one. The last bytes wait until it is known whether more follows.
 */
function wholeSamples(next: (samples: Buffer) => void): { take(chunk: Buffer): void; end(): void } {
  let head = WAV_HEAD;
  let kept: Buffer = Buffer.alloc(0);
  const give = (count: number): void => {
    const whole = count - (count % 2);
    if (whole > 0) {
      next(kept.subarray(0, whole));
      kept = kept.subarray(whole);
    }
  };
  return {
    take: (chunk) => {
      const skipped = Math.min(head, chunk.length);
      head -= skipped;
      kept = Buffer.concat([kept, chunk.subarray(skipped)]);
      give(kept.length - WAV_HEAD);
    },
    end: () => {
      const at = kept.length - WAV_HEAD;
      give(at >= 0 && kept.toString('latin1', at, at + 4) === 'RIFF' ? at : kept.length);
    },
  };
}
