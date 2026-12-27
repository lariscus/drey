/**
 * The two hosts of the voice on this computer, for specs: one server answers for every host, whose name is the first
 * part of the path. It sends whole files and parts of them; a spec puts a mishap before the next answer.
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, request, type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import type { ListedFile, ListedLanguage, VoiceList } from '../plugins/voice/main/voice-list';
import type { AskWeb } from '../plugins/voice/main/web-request';
import { writeFakeModel } from './fake-speech';
import { writePluginZip } from './plugin-zip';

export const sha256 = (data: Buffer): string => createHash('sha256').update(data).digest('hex');

/** What happens instead of an ordinary answer; it answers `res` itself. */
export type Mishap = (res: ServerResponse, data: Buffer, from: number) => void;

export interface Asked {
  readonly path: string;
  readonly headers: IncomingHttpHeaders;
}

export class VoiceHosts {
  readonly asked: Asked[] = [];
  /** Taken one by one, by the next requests. */
  readonly mishaps: Mishap[] = [];
  port = 0;
  private readonly files = new Map<string, Buffer>();
  private readonly server = createServer((req, res) => {
    const asked = req.url!;
    this.asked.push({ path: asked, headers: req.headers });
    const data = this.files.get(asked);
    const from = Number(/^bytes=(\d+)-$/.exec(req.headers.range ?? '')?.[1] ?? 0);
    const mishap = this.mishaps.shift();
    if (mishap !== undefined) {
      mishap(res, data ?? Buffer.alloc(0), from);
    } else if (data === undefined) {
      res.writeHead(404).end();
    } else {
      serve(res, data, from);
    }
  });

  async start(): Promise<this> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    this.port = (this.server.address() as AddressInfo).port;
    return this;
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }

  /** Ends every connection that is open now. */
  lose(): void {
    this.server.closeAllConnections();
  }

  /** Puts a file at an address of the list. */
  file(address: string, data: Buffer): void {
    this.files.set(pathOf(address), data);
  }

  /** The way of a request in a spec: each `https` address leads to this server. */
  readonly ask: AskWeb = (address, headers, signal) =>
    new Promise((resolve, reject) => {
      const sent = request({ host: '127.0.0.1', port: this.port, path: pathOf(address), headers: { ...headers }, signal, agent: false }, (answer) =>
        resolve({ status: answer.statusCode!, location: answer.headers.location ?? null, length: Number(answer.headers['content-length'] ?? NaN) || null, range: answer.headers['content-range'] ?? null, body: untilCut(answer) }),
      );
      sent.on('error', reject);
      sent.end();
    });
}

const CUT = 'x-cut-after';

async function* untilCut(answer: IncomingMessage): AsyncIterable<Uint8Array> {
  let left = Number(answer.headers[CUT] ?? Infinity);
  for await (const chunk of answer) {
    yield chunk as Buffer;
    left -= (chunk as Buffer).length;
    if (left <= 0) {
      throw new Error('the connection is lost');
    }
  }
}

const pathOf = (address: string): string => {
  const { hostname, pathname } = new URL(address);
  return `/${hostname}${pathname}`;
};

/** A whole file, or what is left of it behind `from`. */
export function serve(res: ServerResponse, data: Buffer, from: number): void {
  const rest = data.subarray(from);
  res.writeHead(from > 0 ? 206 : 200, { 'content-length': rest.length, ...(from > 0 ? { 'content-range': `bytes ${from}-${data.length - 1}/${data.length}` } : {}) });
  res.end(rest);
}

/** The connection is lost before any answer. */
export const reset: Mishap = (res) => void res.destroy();

/**
 * The connection is lost behind `count` more bytes, once they are taken: `VoiceHosts.ask` ends it, or `lose` does. A
 * server that hangs up by itself takes along what is still on its way.
 */
export const cutAfter = (count: number): Mishap => (res, data, from) => {
  const rest = data.subarray(from);
  res.writeHead(from > 0 ? 206 : 200, { [CUT]: count, 'content-length': rest.length, ...(from > 0 ? { 'content-range': `bytes ${from}-${data.length - 1}/${data.length}` } : {}) });
  res.write(rest.subarray(0, count));
};

export const sendTo = (address: string): Mishap => (res) => void res.writeHead(302, { location: address }).end();

/** The files of a list as a spec wants them: `program` in a zip, and the same files for both languages. */
export interface FakeVoice {
  readonly archive: Buffer;
  readonly entry: string;
  readonly program: Buffer;
  readonly files: Readonly<Record<string, Buffer>>;
}

/** A list with the hosts of the real one, over files a spec made; the server has them. */
export function fakeVoiceList(hosts: VoiceHosts, voice: FakeVoice): VoiceList {
  const listed = (name: string, data: Buffer, kind: ListedFile['kind'], url: string): ListedFile => {
    hosts.file(url, data);
    return { name, kind, url, bytes: data.length, sha256: sha256(data) };
  };
  const language = (folder: string): ListedLanguage => ({
    folder,
    version: '1',
    files: Object.entries(voice.files).map(([name, data]) => listed(name, data, name.startsWith('anna') ? 'voice' : 'model', `https://huggingface.co/${folder}/${name}`)),
    voices: [{ id: 'anna', label: 'Anna' }],
  });
  return {
    hosts: ['github.com', 'release-assets.githubusercontent.com', 'huggingface.co', '.cdn.hf.co'],
    program: {
      version: '3.3.0',
      archive: listed('pocket-tts.zip', voice.archive, 'program', 'https://github.com/pocket-tts.zip'),
      entry: voice.entry,
      name: 'pocket-tts.exe',
      bytes: voice.program.length,
      sha256: sha256(voice.program),
    },
    languages: { de: language('german'), en: language('english') },
  };
}

/** What `Install` brings in a spec: Node under the name of the program, and the fake model of `writeFakeModel`. */
export async function fakeInstall(hosts: VoiceHosts, folder: string): Promise<VoiceList> {
  const model = path.join(folder, 'published');
  await writeFakeModel(model);
  const program = await readFile(process.execPath);
  const zip = writePluginZip(path.join(folder, 'program.zip'), { 'pocket/pocket-tts.exe': program });
  const names = ['model.safetensors', 'tokenizer.json', 'anna.safetensors', 'generate', 'package.json'];
  const files = Object.fromEntries(await Promise.all(names.map(async (name) => [name, Buffer.concat([await readFile(path.join(model, name)), Buffer.from(name.endsWith('.json') ? '\n'.repeat(name.length) : `\n// ${name}\n`)])] as const)));
  return fakeVoiceList(hosts, { archive: await readFile(zip), entry: 'pocket/pocket-tts.exe', program, files });
}
