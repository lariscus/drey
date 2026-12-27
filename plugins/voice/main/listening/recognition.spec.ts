import { mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakeRecognition, PROGRAM } from '../../../../test-support/recognition-files';
import { VoiceHosts } from '../../../../test-support/voice-hosts';
import { FileLoader } from '../../../../shared/node/file-loader';
import { unpack } from '../unpack/unpack';
import { Recognition, type RecognitionDeps } from './recognition';
import type { RecognitionList } from './recognition-list';

let hosts: VoiceHosts;
let root: string;
let list: RecognitionList;
const starts = vi.fn(() => Promise.resolve(true));

/** One run of Drey. */
const open = (over: Partial<RecognitionDeps> = {}): Recognition =>
  new Recognition({ list, root, loader: new FileLoader(hosts.ask, list.hosts, { again: [1], silence: 5_000 }), unpack: ({ archive, from, folder }, wrote) => unpack(archive, from, folder, wrote), starts, halt: () => Promise.resolve(), changed: () => undefined, ...over });
const tree = async (): Promise<string[]> => (await readdir(root, { recursive: true, withFileTypes: true }).catch(() => [])).filter((one) => one.isFile()).map(({ name }) => name).sort();
const NAMES = ['encoder.onnx', 'onnxruntime.dll', 'sherpa-onnx.node', 'tokens.txt'];

beforeEach(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  starts.mockClear();
  root = await mkdtemp(path.join(tmpdir(), 'drey-recognition-'));
  hosts = await new VoiceHosts().start();
  list = fakeRecognition(hosts);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await hosts.stop();
  await rm(root, { recursive: true, force: true });
});

it('installs the listed files of both archives, starts the program when all are there, and removes it all', async () => {
  const seen: string[][] = [];
  const recognition = open({ starts: async () => (seen.push(await tree()), true) });
  expect(await recognition.state()).toMatchObject({ state: 'none', have: 0, total: list.program.bytes + list.model.bytes });
  expect(await recognition.install()).toBe('installed');
  expect([seen, await tree()]).toEqual([[NAMES], NAMES]);
  expect(await recognition.state()).toMatchObject({ state: 'installed', fault: null });
  expect(await recognition.ready()).toEqual({ folder: path.join(root, 'listening', '1') });
  expect(await recognition.remove()).toBe('ended');
  expect(await tree()).toEqual([]);
  expect(await recognition.ready()).toEqual({ fault: null });
});

it('starts nothing when an archive holds another file than the listed one', async () => {
  const other = { ...PROGRAM, 'package/sherpa-onnx.node': Buffer.from('the native PART') };
  list = fakeRecognition(hosts, other);
  const recognition = open();
  expect(await recognition.install()).toBe('ended');
  expect(starts).not.toHaveBeenCalled();
  expect(await recognition.state()).toMatchObject({ state: 'stopped', fault: { kind: 'wrong', file: 'program' } });
  expect(await recognition.ready()).toEqual({ fault: null });
});

it('does not start a program that was exchanged since, and brings the listed one back', async () => {
  await open().install();
  const file = path.join(root, 'listening', '1', 'onnxruntime.dll');
  await writeFile(file, 'WHAT it needs');
  const next = open();
  expect(await next.ready()).toEqual({ fault: { kind: 'exchanged' } });
  expect(await next.state()).toMatchObject({ state: 'installed', fault: { kind: 'exchanged' } });
  expect(await next.install()).toBe('installed');
  expect(await readFile(file, 'utf8')).toBe('what it needs');
  expect(await next.state()).toMatchObject({ state: 'installed', fault: null });
});

it('keeps what is loaded when it is cancelled while it unpacks', async () => {
  let recognition!: Recognition;
  recognition = open({ unpack: (task, _wrote, signal) => new Promise((_resolve, reject) => (signal.addEventListener('abort', () => reject(signal.reason as Error)), void recognition.cancel(), void task)) });
  expect(await recognition.install()).toBe('ended');
  expect(await recognition.state()).toMatchObject({ state: 'stopped', fault: null, have: list.program.bytes + list.model.bytes });
  hosts.asked.length = 0;
  expect(await open().install()).toBe('installed');
  expect(hosts.asked).toEqual([]);
});

it('says so when there is no room for the unpacked files too', async () => {
  const recognition = open({ free: () => Promise.resolve(list.program.bytes + list.model.bytes + 3_000_000) });
  expect(await recognition.install()).toBe('ended');
  expect(await recognition.state()).toMatchObject({ fault: { kind: 'space' } });
  expect(hosts.asked).toEqual([]);
});

/** As Windows does for a library another program has loaded: it can be renamed, not opened for writing and not deleted. */
const loaded = vi.hoisted(() => ({ name: null as string | null }));
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>();
  const refuse = (file: unknown): void => {
    if (loaded.name !== null && String(file).endsWith(loaded.name)) {
      throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
    }
  };
  return {
    ...real,
    open: async (file: string, flags?: string) => (refuse(flags === 'r+' ? file : ''), real.open(file, flags)),
    rm: async (file: string, options?: object) => {
      const inside = await real.readdir(file, { recursive: true }).catch(() => []);
      [file, ...inside].forEach(refuse);
      return real.rm(file, options);
    },
  };
});
afterEach(() => void (loaded.name = null));

it('is removed or replaced whole or not at all while another Drey listens with it', async () => {
  const recognition = open();
  await recognition.install();
  loaded.name = 'onnxruntime.dll';
  expect(await recognition.remove()).toBe('busy');
  expect([await tree(), await recognition.ready()]).toEqual([NAMES, { folder: path.join(root, 'listening', '1') }]);
  await writeFile(path.join(root, 'listening', '1', 'tokens.txt'), 'cut');
  const unpacks = vi.fn(() => Promise.resolve());
  expect(await open({ unpack: unpacks }).install()).toBe('busy');
  expect(unpacks).not.toHaveBeenCalled();
});

it('says so when another Drey still uses what an earlier try left behind', async () => {
  await open().install();
  await rename(path.join(root, 'listening'), path.join(root, 'listening.leaving'));
  loaded.name = 'onnxruntime.dll';
  const recognition = open();
  expect(await recognition.install()).toBe('busy');
  expect(await recognition.state()).toMatchObject({ state: 'none', fault: null });
});

it('starts nothing when it is cancelled while the files get their place', async () => {
  const recognition = open();
  const steps = recognition as unknown as { place(...args: unknown[]): Promise<void> };
  const place = steps.place.bind(recognition);
  steps.place = async (...args) => {
    await place(...args);
    void recognition.cancel();
  };
  expect(await recognition.install()).toBe('ended');
  expect(await tree()).toEqual(NAMES);
  expect(starts).not.toHaveBeenCalled();
});
