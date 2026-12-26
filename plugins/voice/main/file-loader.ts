/**
 * Loads one listed file into a part file: from where the part ends, only from hosts of the list, never more bytes than
 * listed. A connection that is lost is taken up again a few times by itself; a file that is not the listed one is deleted.
 */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, rm, stat, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { mayFetch, type ListedFile } from './voice-list';
import type { AskWeb, WebAnswer } from './web-request';

/** Why a file could not be loaded: its host cannot be reached or sends elsewhere, or it is not the file of the list. */
export class LoadError extends Error {
  constructor(
    readonly kind: 'unreachable' | 'elsewhere' | 'wrong',
    readonly file: ListedFile,
    why: string,
  ) {
    super(`${file.url}: ${why}`);
  }
}

export interface LoaderTimes {
  /** The pauses before a lost connection is tried again; a new row of them after each byte that came. */
  readonly again: readonly number[];
  /** This long without a byte is a lost connection. */
  readonly silence: number;
}

const TIMES: LoaderTimes = { again: [1_000, 2_000, 4_000, 8_000], silence: 60_000 };
const MOST_REDIRECTS = 5;

export const sizeOf = (file: string): Promise<number> => stat(file).then((info) => info.size, () => 0);

export async function hashOf(file: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) {
    hash.update(chunk as Buffer);
  }
  return hash.digest('hex');
}

const wait = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });

/** The signal of one request: it ends with `signal`, when nothing was heard for a while, and when the request is done with. */
function whileHeard(signal: AbortSignal, silence: number): { readonly signal: AbortSignal; heard(): void; end(): void } {
  const quiet = new AbortController();
  const timer = setTimeout(() => quiet.abort(new Error('no byte came')), silence);
  const end = (): void => {
    clearTimeout(timer);
    quiet.abort();
  };
  return { signal: AbortSignal.any([signal, quiet.signal]), heard: () => void timer.refresh(), end };
}

export class FileLoader {
  constructor(
    private readonly ask: AskWeb,
    private readonly hosts: readonly string[],
    private readonly times: LoaderTimes = TIMES,
  ) {}

  /** Resolves when `part` is the listed file, checked; rejects with a {@link LoadError}, what the disk says, or the signal's reason. */
  async load(file: ListedFile, part: string, onProgress: (bytes: number) => void, signal: AbortSignal): Promise<void> {
    await mkdir(path.dirname(part), { recursive: true });
    let have = await this.room(file, part);
    for (let lost = 0; have < file.bytes; ) {
      onProgress(have);
      const before = have;
      try {
        await this.once(file, part, have, onProgress, signal);
      } catch (error) {
        signal.throwIfAborted();
        if (!(error instanceof LoadError) || error.kind !== 'unreachable') {
          throw error;
        }
        lost = (await sizeOf(part)) > before ? 0 : lost;
        const pause = this.times.again[lost++];
        if (pause === undefined) {
          throw error;
        }
        await wait(pause, signal);
        signal.throwIfAborted();
      }
      have = await this.room(file, part);
    }
    onProgress(have);
    if ((await hashOf(part)) !== file.sha256) {
      await rm(part, { force: true });
      throw new LoadError('wrong', file, 'another checksum');
    }
    signal.throwIfAborted();
  }

  /** How much of the file is here; a part that is too long is none. */
  private async room(file: ListedFile, part: string): Promise<number> {
    const have = await sizeOf(part);
    if (have > file.bytes) {
      await rm(part, { force: true });
      return 0;
    }
    return have;
  }

  private async once(file: ListedFile, part: string, have: number, onProgress: (bytes: number) => void, outer: AbortSignal): Promise<void> {
    const watch = whileHeard(outer, this.times.silence);
    try {
      // `identity`: packed bytes would have another place in the file than the ones a range names.
      const headers = { 'Accept-Encoding': 'identity', ...(have > 0 ? { Range: `bytes=${have}-` } : {}) };
      const answer = await this.follow(file, headers, watch.signal);
      const from = startOf(answer, have, file);
      if (from === null) {
        await rm(part, { force: true });
        throw new LoadError('unreachable', file, `a part that was not asked for (${answer.status}, ${answer.range})`);
      }
      await this.take(file, part, from, answer, (bytes) => {
        watch.heard();
        onProgress(bytes);
      });
    } finally {
      watch.end();
    }
  }

  /** The answer behind the redirects, each of them checked. */
  private async follow(file: ListedFile, headers: Readonly<Record<string, string>>, signal: AbortSignal): Promise<WebAnswer> {
    let url = file.url;
    for (let hop = 0; hop <= MOST_REDIRECTS; hop++) {
      if (!mayFetch(url, this.hosts)) {
        throw new LoadError('elsewhere', file, `sent to ${url}, which is not on the list`);
      }
      const answer = await this.ask(url, headers, signal).catch((error: unknown) => {
        throw new LoadError('unreachable', file, String(error));
      });
      if (answer.location === null) {
        return answer;
      }
      url = URL.parse(answer.location, url)?.href ?? '';
    }
    throw new LoadError('unreachable', file, 'too many redirects');
  }

  private async take(file: ListedFile, part: string, from: number, answer: WebAnswer, onProgress: (bytes: number) => void): Promise<void> {
    const out = await open(part, from === 0 ? 'w' : 'a');
    let have = from;
    try {
      for await (const chunk of heard(file, answer.body)) {
        if (have + chunk.length > file.bytes) {
          throw new LoadError('wrong', file, 'more bytes than listed');
        }
        await writeAll(out, chunk);
        have += chunk.length;
        onProgress(have);
      }
    } catch (error) {
      if (error instanceof LoadError && error.kind === 'wrong') {
        await out.truncate(0);
      }
      throw error;
    } finally {
      await out.close();
    }
    if (have < file.bytes) {
      throw new LoadError('unreachable', file, 'the connection ended early');
    }
  }
}

/** Where the body belongs in the file; null = nowhere, the file begins anew. A refusal throws and leaves the part. */
function startOf(answer: WebAnswer, have: number, file: ListedFile): number | null {
  if (answer.status === 200) {
    return 0;
  }
  if (have > 0 && answer.status === 206) {
    return answer.range === `bytes ${have}-${file.bytes - 1}/${file.bytes}` ? have : null;
  }
  if (have > 0 && answer.status === 416) {
    return null;
  }
  throw new LoadError('unreachable', file, `answer ${answer.status}`);
}

/** The body, whose loss is told apart from a disk that takes no more. */
async function* heard(file: ListedFile, body: AsyncIterable<Uint8Array>): AsyncIterable<Uint8Array> {
  const chunks = body[Symbol.asyncIterator]();
  try {
    for (;;) {
      const next = await chunks.next().catch((error: unknown) => {
        throw new LoadError('unreachable', file, String(error));
      });
      if (next.done === true) {
        return;
      }
      yield next.value;
    }
  } finally {
    await chunks.return?.(undefined);
  }
}

async function writeAll(out: FileHandle, chunk: Uint8Array): Promise<void> {
  for (let at = 0; at < chunk.length; ) {
    at += (await out.write(chunk, at)).bytesWritten;
  }
}
