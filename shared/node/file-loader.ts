/**
 * Loads one listed file into a part file: from where the part ends, only from hosts of the list, never more bytes than
 * listed. A connection that is lost is taken up again a few times by itself; a file that is not the listed one is deleted.
 * An answer that is no file at all, such as a page with an explanation, changes nothing.
 */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, rm, stat, truncate, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import type { AskWeb, WebAnswer } from './web-request';

/** A file Drey may fetch: its address names a fixed version, and its size and SHA-256 are part of Drey. */
export interface ListedFile {
  readonly url: string;
  readonly bytes: number;
  readonly sha256: string;
}

/** Whether a file may be fetched from this address: https alone, a listed host (with a leading dot every host under it), no port and no sign-in of its own. */
export function mayFetch(address: string, hosts: readonly string[]): boolean {
  const url = URL.parse(address);
  if (url === null || url.protocol !== 'https:' || url.port !== '' || url.username !== '' || url.password !== '') {
    return false;
  }
  return hosts.some((host) => (host.startsWith('.') ? url.hostname.endsWith(host) : url.hostname === host));
}

/**
 * Why a file could not be loaded: its host cannot be reached or says nothing any more, it does not give the file (it
 * refuses, sends elsewhere or sends something else), or what came is not the file of the list.
 */
export class LoadError extends Error {
  constructor(
    readonly kind: 'unreachable' | 'silent' | 'refused' | 'wrong',
    readonly file: ListedFile,
    why: string,
  ) {
    super(`${file.url}: ${why}`);
  }
}

export interface LoaderTimes {
  /** The pauses before a lost connection is tried again; a new row of them after each byte that came. */
  readonly again: readonly number[];
  /** This long without a byte is no network: that is not tried again. */
  readonly silence: number;
}

const TIMES: LoaderTimes = { again: [1_000, 2_000, 4_000, 8_000], silence: 60_000 };
const MOST_REDIRECTS = 5;
/** The same words for everybody: Electron would name the versions of Drey and Windows and the user's language. */
const WHO = { 'User-Agent': 'Drey', 'Accept-Language': 'en' };
/** The server is only busy. */
const passes = (status: number): boolean => status >= 500 || status === 408 || status === 429;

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
function whileHeard(signal: AbortSignal, silence: number): { readonly signal: AbortSignal; silent(): boolean; heard(): void; end(): void } {
  const quiet = new AbortController();
  let silent = false;
  const timer = setTimeout(() => {
    silent = true;
    quiet.abort(new Error('no byte came'));
  }, silence);
  const end = (): void => {
    clearTimeout(timer);
    quiet.abort();
  };
  return { signal: AbortSignal.any([signal, quiet.signal]), silent: () => silent, heard: () => void timer.refresh(), end };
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
      const headers = { ...WHO, 'Accept-Encoding': 'identity', ...(have > 0 ? { Range: `bytes=${have}-` } : {}) };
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
    } catch (error) {
      throw watch.silent() ? new LoadError('silent', file, 'no byte came') : error;
    } finally {
      watch.end();
    }
  }

  /** The answer behind the redirects, each of them checked. */
  private async follow(file: ListedFile, headers: Readonly<Record<string, string>>, signal: AbortSignal): Promise<WebAnswer> {
    let url = file.url;
    for (let hop = 0; hop <= MOST_REDIRECTS; hop++) {
      if (!mayFetch(url, this.hosts)) {
        throw new LoadError('refused', file, `sent to ${url}, which is not on the list`);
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
      if (answer.status === 200 && answer.length === null) {
        await truncate(part); // it ended in order, and was something else
        throw new LoadError('refused', file, `${have} bytes instead of the file`);
      }
      throw new LoadError('unreachable', file, 'the connection ended early');
    }
  }
}

/** Where the body belongs in the file; null = nowhere, the file begins anew. A refusal throws and leaves the part. */
function startOf(answer: WebAnswer, have: number, file: ListedFile): number | null {
  if (answer.status === 200 && (answer.length ?? file.bytes) === file.bytes) {
    return 0;
  }
  if (have > 0 && answer.status === 206) {
    return answer.range === `bytes ${have}-${file.bytes - 1}/${file.bytes}` ? have : null;
  }
  if (have > 0 && answer.status === 416) {
    return null;
  }
  throw new LoadError(passes(answer.status) ? 'unreachable' : 'refused', file, `answer ${answer.status}, ${answer.length} bytes`);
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
