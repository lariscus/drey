/** The installation of the voice for both languages, over a server and a program of the spec. */
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BothComputer, card, type BothComputerSetUp } from '../../../../test-support/both-computer';
import { cutAfter, reset, sha256, VoiceHosts } from '../../../../test-support/voice-hosts';
import { mayFetch } from '../../../../shared/node/file-loader';
import { ANNA, BOTH_LIST, LICENCES, offers, PROGRAM } from './both-list';

let root: string;
let hosts: VoiceHosts;
let computer: BothComputer;
const open = (how: BothComputerSetUp = {}): BothComputer => (computer = new BothComputer(root, { placed: false, hosts, ...how }));
const setup = async () => (await computer.both.setup())!;
const tree = async (): Promise<string[]> => (await readdir(path.join(root, 'local'), { recursive: true, withFileTypes: true }).catch(() => [])).filter((one) => one.isFile()).map(({ name }) => name).sort();
const NAMES = ['anna.spk', 'codec', 'drey-voice.exe', 'talker'];
const gone = (): boolean => computer.fake.children.every(({ exitCode, signalCode }) => exitCode !== null || signalCode !== null);

beforeEach(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  root = await mkdtemp(path.join(tmpdir(), 'drey-both-install-'));
  hosts = await new VoiceHosts().start();
  open();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await computer.both.close();
  await hosts.stop();
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
});

it('loads, checks, measures the card with a sentence and reads both languages then; Remove leaves nothing', async () => {
  const { program, talker, codec } = computer.list;
  expect(await setup()).toMatchObject({ state: 'none', total: program.bytes + talker.bytes + codec.bytes, card: null });
  expect(await computer.both.install()).toBe('installed');
  expect(await setup()).toMatchObject({ state: 'installed', fault: null, unfit: null, card: 'Big card' });
  expect([await tree(), (await computer.store.get()).both]).toEqual([NAMES, { de: 'both:anna', en: 'both:anna' }]);
  expect([await computer.both.remove(), await tree(), gone()]).toEqual(['ended', [], true]);
});

it('goes on where it was cancelled, and leaves a voice alone that was chosen before', async () => {
  await computer.store.set({ both: { de: 'both:own:jo.spk', en: null } });
  hosts.mishaps.push((res, data) => (res.writeHead(200, { 'content-length': data.length }), res.write(data.subarray(0, 100))));
  const ended = computer.both.install();
  await vi.waitFor(async () => expect(await setup()).toMatchObject({ state: 'loading', have: 100 }));
  await computer.both.cancel();
  expect([await ended, (await setup()).state, (await setup()).have]).toEqual(['ended', 'stopped', 100]);
  hosts.asked.length = 0;
  open();
  expect(await computer.both.install()).toBe('installed');
  expect(hosts.asked[0]!.headers.range).toBe('bytes=100-');
  expect((await computer.store.get()).both).toEqual({ de: 'both:own:jo.spk', en: 'both:anna' });
});

it('discards what a stopped one left', async () => {
  hosts.mishaps.push(cutAfter(100), reset);
  expect(await computer.both.install()).toBe('ended');
  expect(await setup()).toMatchObject({ state: 'stopped', have: 100, fault: { kind: 'unreachable', host: 'github.com' } });
  await computer.both.discard();
  expect([(await setup()).state, await tree()]).toEqual(['none', []]);
});

it('starts nothing when a file is another one, and says which', async () => {
  hosts.file(computer.list.codec.url, Buffer.from('IT sounds'));
  expect(await computer.both.install()).toBe('ended');
  expect(await setup()).toMatchObject({ state: 'stopped', fault: { kind: 'wrong', file: 'model' } });
  expect([computer.fake.children, (await tree()).includes('drey-voice.exe')]).toEqual([[], false]);
});

it('asks for the room before it loads', async () => {
  open({ free: () => 1_000 });
  expect(await computer.both.install()).toBe('ended');
  expect([(await setup()).fault?.kind, hosts.asked]).toEqual(['space', []]);
});

it.each([{ kind: 'none' }, { kind: 'small', card: 'Little card', memory: 4e9 }] as const)('loads nothing on a computer whose card is known to be too weak: $kind', async (check) => {
  computer.check = check;
  expect([await computer.both.install(), (await setup()).check, hosts.asked]).toEqual(['ended', check, []]);
});

it('is there and reads nothing when the card is too slow for it', async () => {
  open({ model: 'tired' });
  expect(await computer.both.install()).toBe('installed');
  expect(await setup()).toMatchObject({ state: 'installed', fault: null, unfit: { kind: 'slow' } });
  expect([await computer.both.voices({ model: null }), gone()]).toEqual([[], true]);
});

it('measures a card that is slow only with its first sentence by the second', async () => {
  open({ model: 'cold' });
  expect(await computer.both.install()).toBe('installed');
  expect(await setup()).toMatchObject({ state: 'installed', unfit: null, card: 'Big card' });
});

it('says when the program does not start, and starts it with Try again', async () => {
  computer.devices = null;
  expect(await computer.both.install()).toBe('ended');
  expect(await setup()).toMatchObject({ state: 'installed', fault: { kind: 'blocked' } });
  expect(await computer.both.voices({ model: null })).toEqual([]);
  computer.devices = [card('Big card')];
  hosts.asked.length = 0;
  expect([await computer.both.install(), (await setup()).fault, hosts.asked]).toEqual(['installed', null, []]);
});

it.each(['exchanged', 'missing'] as const)('brings back a program that is %s without the model', async (kind) => {
  await computer.both.install();
  const file = path.join(computer.folder, 'drey-voice.exe');
  await computer.both.close();
  open();
  await (kind === 'missing' ? rm(file) : writeFile(file, 'PROGRAM'));
  await computer.both.prepare(false);
  expect(await setup()).toMatchObject({ state: 'installed', fault: { kind } });
  hosts.asked.length = 0;
  expect([await computer.both.install(), hosts.asked.map((one) => one.path)]).toEqual(['installed', ['/github.com/drey-voice.tar.gz']]);
  expect([(await setup()).fault, await tree()]).toEqual([null, NAMES]);
});

it('is not through when it was cancelled while it measured, and reads nothing until it is', async () => {
  let list: (() => void) | null = null;
  computer.listing = () => new Promise((resolve) => (list = resolve));
  const ended = computer.both.install();
  await vi.waitFor(() => expect(list).not.toBeNull());
  const cancelled = computer.both.cancel();
  list!();
  await cancelled;
  const { state, have, total } = await setup();
  expect([await ended, state, have === total, await computer.both.voices({ model: null }), gone()]).toEqual(['ended', 'stopped', true, [], true]);
  computer.listing = () => Promise.resolve();
  hosts.asked.length = 0;
  expect([await computer.both.install(), hosts.asked, (await setup()).state]).toEqual(['installed', [], 'installed']);
});

it('keeps saying what is wrong with the program when it could not be brought back', async () => {
  await computer.both.install();
  await computer.both.close();
  open();
  await writeFile(path.join(computer.folder, 'drey-voice.exe'), 'PROGRAM');
  await computer.both.prepare(false);
  hosts.mishaps.push(reset, reset);
  expect([await computer.both.install(), await setup()]).toMatchObject(['ended', { state: 'installed', fault: { kind: 'unreachable', host: 'github.com' } }]);
  hosts.mishaps.push((res, data) => void res.writeHead(200, { 'content-length': data.length }));
  const ended = computer.both.install();
  await vi.waitFor(async () => expect((await setup()).state).toBe('loading'));
  await computer.both.cancel();
  expect([await ended, (await setup()).fault]).toEqual(['ended', { kind: 'exchanged' }]);
  expect([await computer.both.install(), (await setup()).fault]).toEqual(['installed', null]);
});

it('shows what a crash left where it was put in place, and Discard deletes it', async () => {
  await computer.both.install();
  await computer.both.close();
  await rename(computer.folder, `${computer.folder}.coming`);
  open();
  const { talker, codec } = computer.list;
  expect(await setup()).toMatchObject({ state: 'stopped', have: talker.bytes + codec.bytes });
  expect([await computer.both.discard(), await tree(), (await setup()).state]).toEqual(['ended', [], 'none']);
});

it.each(['both', path.join('both', '1')])('deletes at the start of Drey what a crash left of a removed one: %s', async (name) => {
  await computer.both.install();
  await computer.both.close();
  await rename(path.join(root, 'local', name), path.join(root, 'local', `${name}.leaving`));
  open();
  await computer.both.tidy();
  expect(await tree()).toEqual([]);
});

it('says that it tests the card, and stops there without a fault when the computer goes to sleep', async () => {
  for (const sleeps of [true, false]) {
    let list: (() => void) | null = null;
    computer.listing = () => new Promise((resolve) => (list = resolve));
    const ended = computer.both.install();
    await vi.waitFor(() => expect(list).not.toBeNull());
    expect(await setup()).toMatchObject({ state: 'testing', fault: null });
    const slept = sleeps ? computer.both.sleep() : null;
    list!();
    await slept;
    expect([await ended, (await setup()).state, (await setup()).fault]).toEqual(sleeps ? ['ended', 'stopped', null] : ['installed', 'installed', null]);
  }
});

it('does not load the model again that a crash left where it was put in place', async () => {
  await computer.both.install();
  await computer.both.close();
  await rename(computer.folder, `${computer.folder}.coming`);
  open();
  hosts.asked.length = 0;
  expect([await computer.both.install(), hosts.asked.map((one) => one.path)]).toEqual(['installed', ['/github.com/drey-voice.tar.gz']]);
});

it('loads a model again that is not the listed one, when the program did not start with it', async () => {
  await computer.both.install();
  await writeFile(path.join(computer.folder, 'codec'), 'IT sounds');
  computer.devices = null;
  await computer.both.install();
  computer.devices = [card('Big card')];
  hosts.asked.length = 0;
  expect([await computer.both.install(), hosts.asked.map((one) => one.path)]).toEqual(['installed', ['/github.com/drey-voice.tar.gz', '/huggingface.co/codec']]);
});

it('lists every file of the archive, and Anna as she lies here', async () => {
  const { entries } = BOTH_LIST.program;
  expect(entries.map(({ name }) => name).sort()).toEqual([PROGRAM, ANNA, ...LICENCES].sort());
  for (const file of [ANNA, 'LICENSE-anna.txt']) {
    const data = await readFile(path.join(__dirname, '../../native', file));
    expect(entries.find(({ name }) => name === file)).toMatchObject({ bytes: data.length, sha256: sha256(data) });
  }
});

it('is offered with every file complete, or not at all', async () => {
  const { program, talker, codec, hosts: allowed } = BOTH_LIST;
  if (!offers(BOTH_LIST)) {
    await mkdir(path.join(root, 'local', 'both', '1'), { recursive: true });
    open({ hosts: undefined as never });
    expect(await computer.both.setup()).toBeNull();
    return;
  }
  const none = createHash('sha256').digest('hex');
  for (const { url, bytes, sha256: sum } of [program, talker, codec]) {
    expect([mayFetch(url, allowed), /\/releases\/download\/|\/resolve\/[0-9a-f]{40}\//.test(url), bytes > 0, /^[0-9a-f]{64}$/.test(sum), sum !== none], url).toEqual([true, true, true, true, true]);
  }
});
