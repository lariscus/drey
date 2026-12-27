import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { writePluginZip } from '../../../test-support/plugin-zip';
import { cutAfter, fakeVoiceList, reset, sendTo, VoiceHosts } from '../../../test-support/voice-hosts';
import { FileLoader } from '../../../shared/node/file-loader';
import { Languages, type LanguagesDeps } from './languages';
import { OneDrey } from './one-drey';
import type { VoiceList } from './voice-list';
import { VoicePlaces } from './voice-places';

const PROGRAM = Buffer.from('a program, no more than its bytes');
const FILES = { 'model.safetensors': Buffer.alloc(60_000, 'm'), 'tokenizer.json': Buffer.from('{}'), 'anna.safetensors': Buffer.alloc(5_000, 'a') };
const LANGUAGE_BYTES = 65_002;

let hosts: VoiceHosts;
let root: string;
let list: VoiceList;
let places: VoicePlaces;

/** One run of Drey. */
const open = (over: Partial<LanguagesDeps> = {}): Languages =>
  new Languages({ list, places, loader: new FileLoader(hosts.ask, list.hosts, { again: [1], silence: 5_000 }), starts: () => Promise.resolve(true), changed: () => undefined, ...over });
const tree = async (): Promise<string[]> => (await readdir(places.root, { recursive: true, withFileTypes: true }).catch(() => [])).filter((one) => one.isFile()).map(({ name }) => name).sort();

beforeEach(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  root = await mkdtemp(path.join(tmpdir(), 'drey-languages-'));
  const zip = writePluginZip(path.join(root, 'program.zip'), { 'pocket/LICENSE': 'MIT', 'pocket/pocket-tts.exe': PROGRAM });
  hosts = await new VoiceHosts().start();
  list = fakeVoiceList(hosts, { archive: await readFile(zip), entry: 'pocket/pocket-tts.exe', program: PROGRAM, files: FILES });
  places = new VoicePlaces(path.join(root, 'voice'), list);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await hosts.stop();
  await rm(root, { recursive: true, force: true });
});

describe('an installation', () => {
  it('brings the program and the files of a language, and starts the program only when all is there', async () => {
    const seen: string[][] = [];
    const languages = open({ starts: async () => (seen.push(await tree()), true) });
    const archive = list.program.archive.bytes;
    expect(await languages.state('de')).toMatchObject({ state: 'none', have: 0, program: archive, total: archive + LANGUAGE_BYTES });
    expect(await languages.files('de')).toBeNull();
    expect(await languages.install('de')).toBe('installed');
    const all = ['anna.safetensors', 'model.safetensors', 'pocket-tts.exe', 'tokenizer.json'];
    expect([seen, await tree()]).toEqual([[all], all]);
    expect(await readFile(places.program)).toEqual(PROGRAM);
    expect(await languages.state('de')).toMatchObject({ state: 'installed', fault: null });
    expect(await languages.files('de')).toEqual({ program: places.program, folder: places.language('de') });
    expect(await languages.state('en')).toMatchObject({ state: 'none', program: 0, total: LANGUAGE_BYTES });
  });

  it('is one at a time, for whoever asks', async () => {
    const languages = open();
    const first = languages.install('de');
    expect(await Promise.all([languages.install('de'), languages.install('en')])).toEqual(['ended', 'ended']);
    expect(await languages.state('de')).toMatchObject({ state: 'loading' });
    // The program is on its way with German.
    expect(await languages.state('en')).toMatchObject({ state: 'none', total: LANGUAGE_BYTES });
    expect(await first).toBe('installed');
    expect(hosts.asked).toHaveLength(4);
  });

  it('stopped, it keeps what is loaded, and another run of Drey goes on with it', async () => {
    let languages!: Languages;
    hosts.mishaps.push((res, data) => void res.writeHead(200, { 'content-length': data.length }).end(data), (res, data) => void res.writeHead(200, { 'content-length': data.length }).write(data.subarray(0, 20_000)));
    const archive = list.program.archive.bytes;
    const loaded = new Promise<void>((resolve) => {
      languages = open({ changed: () => void languages.state('de').then(({ have }) => (have >= archive + 20_000 ? resolve() : undefined)) });
    });
    const install = languages.install('de');
    await loaded;
    await languages.cancel();
    expect(await install).toBe('ended');
    const next = open();
    expect(await next.state('de')).toMatchObject({ state: 'stopped', fault: null, have: archive + 20_000, total: archive + LANGUAGE_BYTES });
    expect(await next.install('de')).toBe('installed');
    expect(hosts.asked.filter(({ path: asked }) => asked.endsWith('.zip'))).toHaveLength(1);
    expect(hosts.asked[2]!.headers.range).toBe('bytes=20000-');
  });

  it('discarded, it leaves nothing', async () => {
    hosts.mishaps.push(cutAfter(10), reset, reset, reset);
    const languages = open();
    expect(await languages.install('de')).toBe('ended');
    expect(await languages.state('de')).toMatchObject({ state: 'stopped', have: 10, fault: { kind: 'unreachable', host: 'github.com' } });
    await languages.discard('de');
    expect([await tree(), await languages.state('de')]).toEqual([[], expect.objectContaining({ state: 'none', have: 0, fault: null })]);
  });
});

describe('what goes wrong', () => {
  it('names a file that is not the listed one, keeps the others and starts nothing', async () => {
    const right = Buffer.from(FILES['model.safetensors']);
    const url = list.languages.de.files[0]!.url;
    hosts.file(url, Buffer.alloc(right.length, 'x'));
    const starts = vi.fn(() => Promise.resolve(true));
    const languages = open({ starts });
    await languages.install('de');
    expect(await languages.state('de')).toMatchObject({ state: 'stopped', have: list.program.archive.bytes, fault: { kind: 'wrong', file: 'model' } });
    expect(starts).not.toHaveBeenCalled();
    hosts.file(url, right);
    expect(await languages.install('de')).toBe('installed');
  });

  it('asks for the space before the first byte', async () => {
    const languages = open({ free: () => Promise.resolve(1_000) });
    await languages.install('de');
    const needed = list.program.archive.bytes + LANGUAGE_BYTES + PROGRAM.length + 3_000_000;
    expect(await languages.state('de')).toMatchObject({ state: 'stopped', have: 0, fault: { kind: 'space', free: 1_000, needed } });
    expect(hosts.asked).toEqual([]);
  });

  it('says so when the disk is full in the middle, and hands on what else the disk says', async () => {
    const full = open({ loader: { load: () => Promise.reject(Object.assign(new Error('full'), { code: 'ENOSPC' })) } });
    await full.install('de');
    expect((await full.state('de')).fault).toMatchObject({ kind: 'space' });
    const denied = open({ loader: { load: () => Promise.reject(Object.assign(new Error('denied'), { code: 'EACCES' })) } });
    await expect(denied.install('de')).rejects.toThrow('denied');
    expect((await denied.state('de')).state).toBe('none');
  });

  it('does not read with a program that was not allowed to start, until it starts', async () => {
    let allowed = false;
    const languages = open({ starts: () => Promise.resolve(allowed) });
    expect(await languages.install('de')).toBe('ended');
    expect([await languages.state('de'), await languages.files('de')]).toEqual([expect.objectContaining({ state: 'installed', fault: { kind: 'blocked' } }), null]);
    allowed = true;
    expect(await languages.install('de')).toBe('installed');
    expect(await languages.files('de')).not.toBeNull();
    expect(hosts.asked).toHaveLength(4);
  });

  it('does not trust a program that was exchanged, and loads it again when asked', async () => {
    await open().install('de');
    await writeFile(places.program, Buffer.alloc(PROGRAM.length, 'x'));
    const languages = open();
    expect(await languages.trusted()).toBe(false);
    expect(await languages.files('de')).toBeNull();
    expect(await languages.state('de')).toMatchObject({ state: 'installed', fault: { kind: 'exchanged' }, program: list.program.archive.bytes });
    expect((await languages.state('en')).fault).toBeNull();
    expect(await languages.install('de')).toBe('installed');
    expect([await readFile(places.program), await languages.trusted()]).toEqual([PROGRAM, true]);
  });

  it('says that the program is gone, then why it could not be loaded again', async () => {
    const languages = open();
    await languages.install('de');
    await rm(places.program);
    const gone = { state: 'installed', fault: { kind: 'missing' }, program: list.program.archive.bytes };
    expect(await languages.state('de')).toMatchObject(gone);
    hosts.mishaps.push(reset, reset);
    expect(await languages.install('de')).toBe('ended');
    expect(await languages.state('de')).toMatchObject({ state: 'installed', fault: { kind: 'unreachable', host: 'github.com' } });
    // The other language brings the program: the reason is no longer true.
    await languages.install('en');
    expect((await languages.state('de')).fault).toBeNull();
    expect(await languages.files('de')).not.toBeNull();
  });

  it('says another thing for a host that does not give the file than for no network', async () => {
    hosts.mishaps.push(sendTo('https://example.com/x'));
    const languages = open();
    await languages.install('de');
    expect((await languages.state('de')).fault).toEqual({ kind: 'refused', host: 'github.com' });
  });
});

describe('a removal', () => {
  it('takes the language, and the program with the last one', async () => {
    const languages = open();
    await languages.install('de');
    await languages.install('en');
    await languages.remove('de');
    expect(await languages.files('en')).not.toBeNull();
    expect((await languages.state('de')).state).toBe('none');
    await languages.remove('en');
    expect(await tree()).toEqual([]);
  });

  it('leaves the program while the other language is loaded with it', async () => {
    const languages = open();
    await languages.install('de');
    const install = languages.install('en');
    await languages.remove('de');
    expect(await install).toBe('installed');
    expect(await languages.files('en')).not.toBeNull();
  });

  it('clears away what a crash left half done, and so does an installation', async () => {
    const crash = async (): Promise<void> => {
      for (const folder of ['german/1.coming', 'german.leaving', 'english/1.leaving', 'program/3.3.0.coming', 'program.leaving']) {
        await mkdir(path.join(places.root, folder), { recursive: true });
        await writeFile(path.join(places.root, folder, 'half'), 'half');
      }
    };
    const languages = open();
    await crash();
    await languages.install('de');
    expect(await tree()).not.toContain('half');
    await crash();
    await languages.remove('de');
    expect(await tree()).toEqual([]);
    expect(await readdir(places.root)).not.toContain('program');
  });

  it('and an installation change nothing while another Drey is at it', async () => {
    const languages = open();
    await languages.install('de');
    const before = await tree();
    vi.spyOn(OneDrey.prototype, 'during').mockResolvedValue('busy');
    expect([await languages.install('en'), await languages.remove('de'), await languages.discard('de')]).toEqual(['busy', 'busy', 'busy']);
    expect(await tree()).toEqual(before);
    expect(await languages.files('de')).not.toBeNull();
  });

  it('touches nothing beside its own folders', async () => {
    await mkdir(places.root, { recursive: true });
    await writeFile(path.join(places.root, 'mine.txt'), 'mine');
    const languages = open();
    await languages.install('de');
    await languages.remove('de');
    expect(await tree()).toEqual(['mine.txt']);
  });
});
