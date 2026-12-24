import { describe, expect, it } from 'vitest';
import type { AppConfigStore } from './app-config';
import type { DictionarySpec, SpellEngine } from './spell-engine';
import { InProcessSpellEngine } from './spell-engine';
import { SpellcheckService } from './spellcheck';
import { WorkerSpellEngine } from './worker-spell-engine';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const settings = {
  enabled: true,
  language: 'en',
  autoDetect: false,
  dictionaries: [],
  personalWords: ['Drey'],
  languageWords: { en: ['Zork'] },
};
const store = { get: () => ({ spellcheck: settings }) } as unknown as AppConfigStore;

class RecordingEngine implements SpellEngine {
  readonly specs: DictionarySpec[] = [];
  drops = 0;
  state(spec: DictionarySpec): Promise<{ loaded: boolean }> {
    this.specs.push(spec);
    return Promise.resolve({ loaded: true });
  }
  check(spec: DictionarySpec, words: readonly string[]): Promise<string[] | null> {
    this.specs.push(spec);
    return Promise.resolve(words.filter((w) => w.startsWith('x')));
  }
  suggest(): Promise<string[]> {
    return Promise.resolve(['fix']);
  }
  drop(): Promise<void> {
    this.drops++;
    return Promise.resolve();
  }
  idle(): Promise<void> {
    return Promise.resolve();
  }
  dispose(): void {}
}

describe('SpellcheckService (D-164: the checker sits behind the engine port)', () => {
  it('hands the engine a plain spec and returns its verdicts unchanged', async () => {
    const engine = new RecordingEngine();
    const service = new SpellcheckService(store, engine);
    const result = await service.check(['fine', 'xyz'], 'en');
    expect(result).toEqual({ language: 'en', misspelled: ['xyz'] });
    expect(engine.specs[0]).toEqual({ language: 'en', personal: 'Drey\nZork' });
    expect(await service.suggest('xyz')).toEqual(['fix']);
  });

  it('drops the engine cache only on invalidate()', async () => {
    const engine = new RecordingEngine();
    const service = new SpellcheckService(store, engine);
    await service.check(['a']);
    expect(engine.drops).toBe(0);
    service.invalidate();
    expect(engine.drops).toBe(1);
  });

  it('answers nothing when the engine reports the dictionary unavailable', async () => {
    const engine = new RecordingEngine();
    engine.check = () => Promise.resolve(null);
    const service = new SpellcheckService(store, engine);
    expect(await service.check(['xyz'])).toEqual({ language: 'en', misspelled: [], unavailable: true });
  });
});

describe('a dictionary that cannot be read', () => {
  const inTemp = async (run: (spec: DictionarySpec, write: () => void) => Promise<void>): Promise<void> => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spell-dict-'));
    const custom = { affPath: path.join(dir, 'x.aff'), dicPath: path.join(dir, 'x.dic') };
    try {
      await run({ language: 'x', custom, personal: '' }, () => {
        fs.writeFileSync(custom.affPath, 'SET UTF-8\n');
        fs.writeFileSync(custom.dicPath, '1\nhello\n');
      });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };

  it('is read again later, not on every check and not never', () =>
    inTemp(async (spec, write) => {
      let now = 0;
      const engine = new InProcessSpellEngine(() => now);
      expect(await engine.check(spec, ['hello'])).toBeNull();
      write();
      now = 1000;
      expect(await engine.check(spec, ['hello'])).toBeNull();
      now = 60_000;
      expect(await engine.check(spec, ['hello', 'qqzxv'])).toEqual(['qqzxv']);
    }));

  it('is read at once when Settings asks for its state', () =>
    inTemp(async (spec, write) => {
      const engine = new InProcessSpellEngine(() => 0);
      expect((await engine.state(spec, true)).loaded).toBe(false);
      write();
      expect((await engine.state(spec, true)).loaded).toBe(true);
    }));
});

describe('InProcessSpellEngine', () => {
  it('keeps a dictionary while its spec is equal and reparses when it changes', async () => {
    const engine = new InProcessSpellEngine();
    const spec: DictionarySpec = { language: 'en', personal: '' };
    expect(await engine.check(spec, ['hello', 'qqzxv'])).toEqual(['qqzxv']);
    expect(await engine.check({ ...spec, personal: 'qqzxv' }, ['qqzxv'])).toEqual([]);
    expect(await engine.check({ language: 'nope', personal: '' }, ['x'])).toBeNull();
  });
});

describe('WorkerSpellEngine', () => {
  it('answers through the worker thread, the engine is not used in-process', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spell-worker-'));
    const file = path.join(dir, 'worker.js');
    fs.writeFileSync(
      file,
      "const {parentPort}=require('node:worker_threads');" +
        "parentPort.on('message',m=>parentPort.postMessage({id:m.id,ok:true,result:m.op==='check'?['from-worker']:[]}));",
    );
    const engine = new WorkerSpellEngine(file);
    try {
      expect(await engine.check({ language: 'en', personal: '' }, ['a'])).toEqual(['from-worker']);
      expect(engine.degraded).toBe(false);
      await engine.idle();
    } finally {
      engine.dispose();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('falls back to the in-process engine when the worker cannot start', async () => {
    const engine = new WorkerSpellEngine(path.join(os.tmpdir(), 'no-such-spell-worker.js'));
    try {
      expect(await engine.check({ language: 'en', personal: '' }, ['hello', 'qqzxv'])).toEqual(['qqzxv']);
      expect(engine.degraded).toBe(true);
    } finally {
      engine.dispose();
    }
  });
});
