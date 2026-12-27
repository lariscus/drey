import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { pngToText } from '../../../shared/drawing/drawing-file';
import { contentHash } from '../../../shared/review';
import { DiffDialogService } from '../diff-view';
import { EditorService } from '../services/editor.service';
import { LogService } from '../services/log.service';
import { ToastService } from '../states';
import { DiagramChangesService } from './diagram-changes.service';
import { ReviewBridge } from './review-bridge.fixture';

const PATH = 'flow.puml';
const KEY = `v1::${PATH}`;

describe('a diagram change settled beside other writers', () => {
  let bridge: ReviewBridge;
  let file: { content: string; modifiedMs: number };
  let writes: { text: string; base: number | undefined }[];
  let compare: ReturnType<typeof vi.fn>;
  let toast: ReturnType<typeof vi.fn>;
  let svc: DiagramChangesService;

  beforeEach(async () => {
    bridge = new ReviewBridge('Robert');
    file = { content: 'new', modifiedMs: 7 };
    writes = [];
    compare = vi.fn(async () => undefined);
    toast = vi.fn();
    bridge.elsewhere(PATH, (sidecar) =>
      sidecar.add({ id: 'd1', author: 'Pia', timestamp: '2026-12-22T10:00:00Z', text: 'Two steps.', resolved: false, type: 'change', x_drey_previous: 'old', x_drey_written: contentHash('new') }),
    );
    (window as unknown as { dreyApi: unknown }).dreyApi = {
      ...bridge.api,
      readVaultFileIfPresent: async () => file,
      writeVaultFile: async (_path: string, text: string, _vault: string, opts?: { baseModifiedMs?: number }) => void writes.push({ text, base: opts?.baseModifiedMs }),
    };
    const doc = { key: KEY, vaultId: 'v1', path: PATH, kind: 'text', existsOnDisk: true };
    TestBed.configureTestingModule({
      providers: [
        { provide: EditorService, useValue: { activePath: signal(KEY), docFor: () => doc } },
        { provide: DiffDialogService, useValue: { show: compare } },
        { provide: LogService, useValue: { record: vi.fn() } },
        { provide: ToastService, useValue: { show: toast } },
      ],
    });
    svc = TestBed.inject(DiagramChangesService);
    TestBed.tick();
    await vi.waitFor(() => expect(svc.cards()).toHaveLength(1));
  });

  afterEach(() => delete (window as unknown as { dreyApi?: unknown }).dreyApi);

  it('Accept keeps the comment another writer added since the card was drawn', async () => {
    bridge.elsewhere(PATH, (sidecar) => sidecar.add({ id: 'w1', author: 'Paul', timestamp: '2026-12-22T10:01:00Z', text: 'Why?', resolved: false }));
    await svc.accept('d1');
    expect(bridge.files.get(PATH)).toContain('Why?');
    expect(bridge.files.get(PATH)).toContain('x_drey_outcome: accepted');
  });

  it('Reject writes over the version it read, and never over a diagram that changed since', async () => {
    file = { content: 'drawn by him', modifiedMs: 8 };
    await svc.reject('d1');
    expect(writes).toEqual([]);
    expect(compare).toHaveBeenCalledTimes(1);
    file = { content: 'new', modifiedMs: 9 };
    await svc.reject('d1');
    expect(writes).toEqual([{ text: 'old', base: 9 }]);
    expect(bridge.files.get(PATH)).toContain('x_drey_outcome: rejected');
  });

  it('says so when the decision cannot be written, and a second Reject then only settles', async () => {
    bridge.failure = new Error('held');
    await svc.reject('d1');
    expect(writes).toEqual([{ text: 'old', base: 7 }]);
    expect(toast).toHaveBeenCalledExactlyOnceWith({ text: expect.stringContaining(PATH), kind: 'error' });
    bridge.failure = null;
    file = { content: 'old', modifiedMs: 8 };
    await svc.reject('d1');
    expect(writes).toHaveLength(1);
    expect(compare).not.toHaveBeenCalled();
    expect(bridge.files.get(PATH)).toContain('x_drey_outcome: rejected');
  });

  it('brings a PNG back as a picture, over the very bytes it read, also from the line in the chat', async () => {
    const [before, now] = [pngToText(new Uint8Array([1, 2])), new Uint8Array([3, 4])];
    const pictures: { path: string; bytes: Uint8Array; replaces: Uint8Array | undefined }[] = [];
    Object.assign((window as unknown as { dreyApi: object }).dreyApi, {
      readVaultBinary: async () => now,
      writeVaultBinary: async (path: string, bytes: Uint8Array, _vault: string, opts?: { replaces?: Uint8Array }) => void pictures.push({ path, bytes, replaces: opts?.replaces }),
    });
    bridge.elsewhere('a.drawio.png', (sidecar) =>
      sidecar.add({ id: 'p1', author: 'Pia', timestamp: '2026-12-22T10:00:00Z', text: '', resolved: false, type: 'change', x_drey_previous: before, x_drey_written: contentHash(pngToText(now)) }),
    );
    await svc.undo({ vaultId: 'v1', path: 'a.drawio.png' }, 'p1');
    expect(pictures).toEqual([{ path: 'a.drawio.png', bytes: new Uint8Array([1, 2]), replaces: now }]);
    expect(bridge.files.get('a.drawio.png')).toContain('x_drey_outcome: rejected');
  });

  it('says so when the previous version cannot be written back', async () => {
    (window as unknown as { dreyApi: { writeVaultFile: unknown } }).dreyApi.writeVaultFile = () => Promise.reject(new Error('held'));
    await svc.reject('d1');
    expect(toast).toHaveBeenCalledExactlyOnceWith({ text: expect.stringContaining(PATH), kind: 'error' });
    expect(bridge.files.get(PATH)).not.toContain('x_drey_outcome');
  });

  it('says so when the change was settled elsewhere', async () => {
    bridge.elsewhere(PATH, (sidecar) => sidecar.update('d1', { resolved: true, x_drey_outcome: 'superseded' }));
    await svc.accept('d1');
    expect(toast).toHaveBeenCalledTimes(1);
    expect(bridge.files.get(PATH)).toContain('x_drey_outcome: superseded');
  });
});
