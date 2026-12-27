import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cutAfter, reset, sendTo, serve, sha256, VoiceHosts, type Mishap } from '../../../test-support/voice-hosts';
import { FileLoader } from './file-loader';
import { mayFetch, VOICE_LIST, type ListedFile } from './voice-list';

const DATA = Buffer.from(Array.from({ length: 200_000 }, (_one, at) => (at * 7) % 251));
const URL_ = 'https://huggingface.co/a/model.safetensors';
const FILE: ListedFile = { name: 'model.safetensors', kind: 'model', url: URL_, bytes: DATA.length, sha256: sha256(DATA) };

let hosts: VoiceHosts;
let root: string;
let part: string;

const load = (file: ListedFile = FILE, signal = new AbortController().signal, heard: (bytes: number) => void = () => undefined): Promise<void> =>
  new FileLoader(hosts.ask, VOICE_LIST.hosts, { again: [1, 2], silence: 400 }).load(file, part, heard, signal);
const kept = (): Promise<number | null> => stat(part).then(({ size }) => size, () => null);
const ranges = (): (string | undefined)[] => hosts.asked.map(({ headers }) => headers.range);

beforeEach(async () => {
  hosts = await new VoiceHosts().start();
  hosts.file(URL_, DATA);
  root = await mkdtemp(path.join(tmpdir(), 'drey-loader-'));
  part = path.join(root, 'loading', 'model.part');
});

afterEach(async () => {
  await hosts.stop();
  await rm(root, { recursive: true, force: true });
});

describe('a listed file', () => {
  it('is loaded over the redirects of its host, and says how far it is', async () => {
    hosts.file('https://us.aws.cdn.hf.co/x', DATA);
    hosts.mishaps.push(sendTo('/b/model.safetensors'), sendTo('https://us.aws.cdn.hf.co/x?signed=1'));
    const heard: number[] = [];
    await load(FILE, undefined, (bytes) => heard.push(bytes));
    expect(await readFile(part)).toEqual(DATA);
    expect(hosts.asked.map(({ path: asked }) => asked)).toEqual(['/huggingface.co/a/model.safetensors', '/huggingface.co/b/model.safetensors', '/us.aws.cdn.hf.co/x']);
    expect([heard[0], heard.at(-1)]).toEqual([0, DATA.length]);
  });

  it('goes on by itself after lost connections, from where it was', async () => {
    hosts.mishaps.push(reset, reset, cutAfter(50_000), reset);
    await load();
    expect(await readFile(part)).toEqual(DATA);
    expect(ranges()).toEqual([undefined, undefined, undefined, 'bytes=50000-', 'bytes=50000-']);
  });

  it('gives up when its host cannot be reached, and keeps what is here', async () => {
    hosts.mishaps.push(cutAfter(50_000), reset, reset, reset, reset);
    await expect(load()).rejects.toMatchObject({ kind: 'unreachable' });
    expect(await kept()).toBe(50_000);
  });

  it('takes silence for no network, without another try', async () => {
    hosts.mishaps.push((res, data) => void res.writeHead(200, { 'content-length': data.length }).write(data.subarray(0, 1_000)));
    await expect(load()).rejects.toMatchObject({ kind: 'silent' });
    expect([ranges(), await kept()]).toEqual([[undefined], 1_000]);
  });

  it('says nothing of the user or the computer', async () => {
    await load();
    const { 'user-agent': agent, 'accept-language': language, ...headers } = hosts.asked[0]!.headers;
    expect([agent, language, Object.keys(headers).sort()]).toEqual(['Drey', 'en', ['accept-encoding', 'connection', 'host']]);
  });

  it('stops at once and goes on later', async () => {
    const stop = new AbortController();
    hosts.mishaps.push((res, data) => void res.writeHead(200, { 'content-length': data.length }).write(data.subarray(0, 30_000)));
    await expect(load(FILE, stop.signal, (bytes) => (bytes >= 30_000 ? stop.abort() : undefined))).rejects.toThrow();
    expect(await kept()).toBe(30_000);
    await load();
    expect(await readFile(part)).toEqual(DATA);
    expect(ranges().at(-1)).toBe('bytes=30000-');
  });

  it.each<[string, Mishap]>([
    ['the whole file', (res, data) => serve(res, data, 0)],
    ['another part', (res, data) => void res.writeHead(206, { 'content-range': `bytes 10-${data.length - 1}/${data.length}` }).end(data.subarray(10))],
    ['a part without its place', (res, data, from) => void res.writeHead(206).end(data.subarray(from))],
    ['a part of a file of another size', (res, data, from) => void res.writeHead(206, { 'content-range': `bytes ${from}-9/10` }).end(data.subarray(from))],
    ['a refusal of the part', (res) => void res.writeHead(416).end()],
  ])('begins anew when a request for the rest gets %s', async (_what, mishap) => {
    hosts.mishaps.push(cutAfter(50_000), mishap);
    await load();
    expect(await readFile(part)).toEqual(DATA);
  });
});

describe('a file that is not the listed one', () => {
  it('is deleted for another checksum', async () => {
    const other = Buffer.from(DATA);
    other[100_000]! ^= 1;
    hosts.file(URL_, other);
    await expect(load()).rejects.toMatchObject({ kind: 'wrong' });
    expect(await kept()).toBeNull();
  });

  it('is ended as soon as it is longer', async () => {
    hosts.mishaps.push((res, data) => void res.writeHead(200).end(Buffer.concat([data, Buffer.alloc(5_000_000)])));
    let most = 0;
    await expect(load(FILE, undefined, (bytes) => (most = Math.max(most, bytes)))).rejects.toMatchObject({ kind: 'wrong' });
    expect(await kept()).toBe(0);
    expect([most <= DATA.length, hosts.asked.length]).toEqual([true, 1]);
  });

  it('is found out when the part on the disk was changed', async () => {
    hosts.mishaps.push(cutAfter(50_000), reset, reset, reset);
    await expect(load()).rejects.toMatchObject({ kind: 'unreachable' });
    await writeFile(part, Buffer.alloc(50_000));
    await expect(load()).rejects.toMatchObject({ kind: 'wrong' });
  });
});

describe('an answer that is not the file', () => {
  const page = Buffer.from('<html>Sign in</html>');
  it.each<[string, Mishap]>([
    ['a page in its place', (res) => void res.writeHead(200, { 'content-length': page.length }).end(page)],
    ['no such file', (res) => void res.writeHead(404).end(page)],
    ['no permission', (res) => void res.writeHead(403).end(page)],
  ])('is refused and changes nothing: %s', async (_what, mishap) => {
    hosts.mishaps.push(cutAfter(50_000), mishap);
    await expect(load()).rejects.toMatchObject({ kind: 'refused' });
    expect([(await readFile(part)).equals(DATA.subarray(0, 50_000)), hosts.asked.length]).toEqual([true, 2]);
  });

  it('leaves nothing when it does not say how long it is', async () => {
    hosts.mishaps.push((res) => void res.writeHead(200).end(page));
    await expect(load()).rejects.toMatchObject({ kind: 'refused' });
    expect(await kept()).toBe(0);
  });

  it('is asked for again when the server is only busy', async () => {
    hosts.mishaps.push((res) => void res.writeHead(503).end());
    await load();
    expect(await readFile(part)).toEqual(DATA);
  });
});

describe('where a file may come from', () => {
  it.each(['https://example.com/x', 'http://huggingface.co/x', 'https://huggingface.co.example.com/x', 'https://evilcdn.hf.co/x', 'file:///c:/x'])('is not %s, whoever sends there', async (address) => {
    hosts.mishaps.push(sendTo(address));
    await expect(load()).rejects.toMatchObject({ kind: 'refused' });
    expect(hosts.asked).toHaveLength(1);
  });

  it('is only https at the hosts of the list', () => {
    const may = (address: string): boolean => mayFetch(address, VOICE_LIST.hosts);
    expect(['https://eu.aws.cdn.hf.co/x', 'https://release-assets.githubusercontent.com/x'].every(may)).toBe(true);
    expect(['https://cdn.hf.co.example.com/', 'https://me@github.com/', 'https://github.com:8443/', 'https://api.github.com/', 'nonsense'].some(may)).toBe(false);
  });
});
