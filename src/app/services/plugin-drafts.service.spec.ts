import { TestBed } from '@angular/core/testing';
import type { DreyApi } from '../../../shared/ipc-api';
import { PLUGIN_DRAFTS_BACKUP_ID } from './fixed-backup-ids';
import { LogService } from './log.service';
import { PluginDraftsService } from './plugin-drafts.service';
import { UnsavedTabsService } from './unsaved-tabs.service';

/** What a plugin gave Drey to keep: it is on disk soon, back after a restart, and never lost without a word. */
describe('PluginDraftsService', () => {
  let backups: Map<string, string>;
  let failure: Error | null;
  let writes: number;
  let drafts: PluginDraftsService;
  let tabs: UnsavedTabsService;
  let log: ReturnType<typeof vi.fn>;

  const onDisk = (): string => backups.get(PLUGIN_DRAFTS_BACKUP_ID) ?? '';
  const refused = async (): Promise<void> => {
    if (failure !== null) {
      throw failure;
    }
  };

  /** A window over the same kept copies. */
  function start(): void {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: LogService, useValue: { record: log } }] });
    drafts = TestBed.inject(PluginDraftsService);
    tabs = TestBed.inject(UnsavedTabsService);
  }

  beforeEach(() => {
    vi.useFakeTimers();
    backups = new Map();
    failure = null;
    writes = 0;
    log = vi.fn();
    window.dreyApi = {
      readSessionBackup: async (id: string) => (failure === null && backups.has(id) ? { content: backups.get(id)!, savedMs: 1 } : null),
      listSessionBackups: async () => [...backups.keys()],
      writeSessionBackup: async (id: string, content: string) => {
        writes += 1;
        await refused();
        backups.set(id, content);
      },
      deleteSessionBackups: async (ids: string[]) => {
        await refused();
        ids.forEach((id) => backups.delete(id));
      },
    } as unknown as DreyApi;
    start();
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  it('writes a draft shortly after it changed, and gives it back to its own plugin after a restart', async () => {
    drafts.keep('crew', 'field', 'half');
    drafts.keep('crew', 'field', 'half a sentence');
    await vi.advanceTimersByTimeAsync(1000);
    expect(writes).toBe(1);
    start();
    expect(await drafts.read('crew', 'field')).toBe('half a sentence');
    expect(await drafts.read('other', 'field')).toBeNull();
    expect(await drafts.read('crew', 'other')).toBeNull();
  });

  it('answers the newest text, also before it is written', async () => {
    drafts.keep('crew', 'field', 'one');
    await tabs.flush();
    drafts.keep('crew', 'field', 'two');
    expect(await drafts.read('crew', 'field')).toBe('two');
    drafts.keep('crew', 'field', '');
    expect(await drafts.read('crew', 'field')).toBeNull();
  });

  it('leaves nothing on disk once the last draft is dropped', async () => {
    drafts.keep('crew', 'field', 'secret');
    await tabs.flush();
    expect(onDisk()).toContain('secret');
    start();
    drafts.keep('crew', 'field', '');
    await tabs.flush();
    expect(backups.size).toBe(0);
  });

  it('keeps what an earlier run left beside what is new', async () => {
    drafts.keep('crew', 'a', 'old');
    await tabs.flush();
    start();
    drafts.keep('crew', 'b', 'new');
    await tabs.flush();
    start();
    expect([await drafts.read('crew', 'a'), await drafts.read('crew', 'b')]).toEqual(['old', 'new']);
  });

  it('is written before Drey leaves, and then nothing is asked', async () => {
    expect(tabs.any).toBe(false);
    drafts.keep('crew', 'field', 'typed just now');
    expect(tabs.any).toBe(true);
    expect(await tabs.flush()).toBe(0);
    expect(onDisk()).toContain('typed just now');
    expect(tabs.any).toBe(false);
  });

  it('counts as unsaved when it could not be written, and is written by the next try', async () => {
    failure = new Error('disk full');
    drafts.keep('crew', 'field', 'typed');
    expect(await tabs.flush()).toBe(1);
    failure = null;
    expect(await tabs.flush()).toBe(0);
    expect(onDisk()).toContain('typed');
  });

  it('never writes over drafts it cannot read', async () => {
    drafts.keep('crew', 'a', 'old');
    await tabs.flush();
    const { readSessionBackup } = window.dreyApi;
    window.dreyApi.readSessionBackup = async () => null;
    start();
    expect(await drafts.read('crew', 'a')).toBeNull();
    drafts.keep('crew', 'b', 'new');
    expect(await tabs.flush()).toBe(1);
    expect(onDisk()).toContain('old');
    window.dreyApi.readSessionBackup = readSessionBackup;
    expect(await tabs.flush()).toBe(0);
    expect(await drafts.read('crew', 'a')).toBe('old');
  });

  it('sends the newest text at once when the window goes, without waiting for a write under way', async () => {
    drafts.keep('crew', 'field', 'first');
    await tabs.flush();
    const sent: string[] = [];
    window.dreyApi.writeSessionBackup = (_id, content) => (sent.push(content), new Promise(() => undefined));
    drafts.keep('crew', 'field', 'second');
    window.dispatchEvent(new Event('beforeunload'));
    drafts.keep('crew', 'field', 'third');
    window.dispatchEvent(new Event('beforeunload'));
    expect(sent.map((content) => /second|third/.exec(content)?.[0])).toEqual(['second', 'third']);
  });

  it('starts empty over a damaged file, and never writes a draft into the log', async () => {
    backups.set(PLUGIN_DRAFTS_BACKUP_ID, '[{"plugin":"crew","key":"field","text":"secret');
    expect(await drafts.read('crew', 'field')).toBeNull();
    failure = new Error('disk full');
    drafts.keep('crew', 'field', 'secret');
    await tabs.flush();
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret');
  });
});
