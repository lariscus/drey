import { TestBed } from '@angular/core/testing';
import { DreyApi, OpenDocsReply, OpenDocsRequest } from '../../../shared/ipc-api';
import type { PluginDocKindContrib } from '../../../shared/plugin-api/renderer';
import type { EditorPlaces } from '../../../shared/review';
import { CommentsService } from '../comments';
import { DocKindRegistry } from '../plugin-host';
import { EditorService } from './editor.service';
import { OpenDoc, textDoc } from './open-doc';
import { OpenDocsBridgeService } from './open-docs-bridge.service';

/** What the vault tools ask about open tabs (milestone 78, ADR-0071). */
describe('OpenDocsBridgeService', () => {
  let service: OpenDocsBridgeService;
  let docs: OpenDoc[];
  let calls: string[];
  let replies: Array<{ id: number; reply: OpenDocsReply }>;
  let push: (request: OpenDocsRequest) => void;
  /** What a save does to the tab: `true` leaves it clean. */
  let saveSucceeds: boolean;
  /** Where the tab of a key holds its open changes, as the loaded comments give it. */
  let held: Map<string, EditorPlaces>;

  const open = (path: string, saved: string, buffer = saved, vaultId: string | null = 'v1'): OpenDoc => {
    const doc = { ...textDoc(path, vaultId, saved, 1, true, 'live'), bufferContent: buffer };
    docs.push(doc);
    return doc;
  };

  beforeEach(() => {
    docs = [];
    calls = [];
    replies = [];
    saveSucceeds = true;
    const editor: Partial<EditorService> = {
      openDocs: (() => docs) as EditorService['openDocs'],
      docFor: (key) => docs.find((doc) => doc.key === key) ?? null,
      updateBuffer: (key, content) => {
        calls.push(`updateBuffer ${key}`);
        const doc = docs.find((entry) => entry.key === key);
        if (doc) {
          doc.bufferContent = content;
        }
      },
      applyRewrite: async (key, content, options) => {
        calls.push(`applyRewrite ${key} ${options?.origin} ${options?.reveal === false ? 'behind' : 'in front'}`);
        const doc = docs.find((entry) => entry.key === key);
        if (doc === undefined || doc.otherEncoding === true) {
          return false;
        }
        doc.bufferContent = content;
        if (saveSucceeds) {
          doc.savedContent = content;
        }
        return true;
      },
      relinkBuffer: (key) => {
        calls.push(`relinkBuffer ${key}`);
        return true;
      },
      retargetTabs: (from, to) => {
        calls.push(`retarget ${from} > ${to}`);
      },
      closeTabsUnder: (vaultId, path) => {
        calls.push(`close ${vaultId} ${path}`);
      },
    };
    const api: Partial<DreyApi> = {
      onOpenDocsRequest: (listener) => {
        push = listener;
        return () => undefined;
      },
      replyOpenDocs: (id, reply) => {
        replies.push({ id, reply });
        return Promise.resolve();
      },
    };
    window.dreyApi = api as DreyApi;
    held = new Map();
    const comments: Partial<CommentsService> = {
      loadedFor: ((key: string) => {
        const places = held.get(key);
        return places === undefined ? undefined : { editorPlaces: () => places };
      }) as unknown as CommentsService['loadedFor'],
    };
    TestBed.configureTestingModule({ providers: [{ provide: EditorService, useValue: editor }, { provide: CommentsService, useValue: comments }] });
    service = TestBed.inject(OpenDocsBridgeService);
  });

  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  it('answers a request over the reply channel', async () => {
    open('a.md', 'Saved\n', 'Typed\n');
    service.start();

    push({ id: 7, kind: 'peek', vaultId: 'v1', path: 'a.md' });
    await Promise.resolve();
    await Promise.resolve();

    expect(replies).toEqual([
      { id: 7, reply: { buffers: [{ vaultId: 'v1', path: 'a.md', content: 'Typed\n', dirty: true }] } },
    ]);
  });

  it('peeks the buffer of an open vault file, and nothing for a file that is not open', async () => {
    open('a.md', 'Saved\n');

    expect(await service.handle({ id: 1, kind: 'peek', vaultId: 'v1', path: 'a.md' })).toEqual({
      buffers: [{ vaultId: 'v1', path: 'a.md', content: 'Saved\n', dirty: false }],
    });
    expect(await service.handle({ id: 2, kind: 'peek', vaultId: 'v1', path: 'b.md' })).toEqual({
      buffers: [],
    });
    // The same path in another vault is another file.
    expect(await service.handle({ id: 3, kind: 'peek', vaultId: 'v2', path: 'a.md' })).toEqual({
      buffers: [],
    });
  });

  it('D-279: a peek carries where the tab holds the open changes of the note, so the vault tools meet them there', async () => {
    const doc = open('a.md', 'Saved\n', 'New.\nSaved\n');
    held.set(doc.key, new Map([['s1', [{ from: 5, to: 10, of: 'key' }]]]));
    expect(await service.handle({ id: 1, kind: 'peek', vaultId: 'v1', path: 'a.md' })).toEqual({
      buffers: [{ vaultId: 'v1', path: 'a.md', content: 'New.\nSaved\n', dirty: true, changes: { s1: [{ from: 5, to: 10, of: 'key' }] } }],
    });
  });

  it('counts a daily-note draft as open: its tab is where the text is', async () => {
    const draft = open('daily/2026-10-13.md', '# Today');
    draft.existsOnDisk = false;

    const reply = await service.handle({ id: 1, kind: 'peek', vaultId: 'v1', path: draft.path });

    expect(reply.buffers).toHaveLength(1);
  });

  it('lists the unsaved vault files only', async () => {
    open('clean.md', 'x\n');
    open('dirty.md', 'x\n', 'y\n');
    open('Untitled-1', '', 'scratch\n', null);

    expect(await service.handle({ id: 1, kind: 'dirty' })).toEqual({
      buffers: [{ vaultId: 'v1', path: 'dirty.md', content: 'y\n', dirty: true }],
    });
  });

  it('names unsaved files from outside any vault apart, by their absolute path', async () => {
    open('C:\\repo\\readme.md', 'x\n', 'y\n', null).external = true;
    open('C:\\repo\\clean.md', 'x\n', 'x\n', null).external = true;
    expect(await service.handle({ id: 1, kind: 'dirty' })).toEqual({ buffers: [], external: ['C:\\repo\\readme.md'] });
  });

  it('applies a change to the buffer without saving', async () => {
    open('a.md', 'Old\n');

    const reply = await service.handle({
      id: 1,
      kind: 'apply',
      vaultId: 'v1',
      path: 'a.md',
      before: 'Old\n',
      after: 'New\n',
      save: false,
      origin: 'assistant',
      reveal: false,
    });

    expect(reply).toEqual({ outcome: 'unsaved' });
    expect(calls).toEqual(['updateBuffer v1::a.md']);
  });

  it('hands the exchanged links of a move to the open tab, and says when no tab is there', async () => {
    open('a.md', 'x\n', '[[Old]]\n');
    const replacements = [{ kind: 'wikilink', bracketed: false, target: 'Old', text: 'New' }] as const;
    expect(await service.handle({ id: 1, kind: 'relink', vaultId: 'v1', path: 'a.md', replacements: [...replacements] })).toEqual({ applied: true });
    expect(await service.handle({ id: 2, kind: 'relink', vaultId: 'v1', path: 'gone.md', replacements: [...replacements] })).toEqual({ applied: false });
    expect(calls).toEqual(['relinkBuffer v1::a.md']);
  });

  it('applies and saves, and says when the save left the tab unsaved', async () => {
    open('a.md', 'Old\n');
    const request: OpenDocsRequest = {
      id: 1,
      kind: 'apply',
      vaultId: 'v1',
      path: 'a.md',
      before: 'Old\n',
      after: 'New\n',
      save: true,
      origin: 'mcp',
      reveal: true,
    };

    expect(await service.handle(request)).toEqual({ outcome: 'saved' });
    expect(await service.handle({ ...request, before: 'New\n', after: 'Next\n', reveal: false })).toEqual({ outcome: 'saved' });
    expect(calls).toEqual(['applyRewrite v1::a.md mcp in front', 'applyRewrite v1::a.md mcp behind']);

    saveSucceeds = false;
    expect(await service.handle({ ...request, before: 'Next\n', after: 'Newer\n' })).toEqual({ outcome: 'unsaved' });
  });

  it('does not say that a tab which takes no text was changed', async () => {
    const doc = open('old.md', 'Gr\ufffd\ufffde\n');
    doc.otherEncoding = true;
    const request = { id: 1, kind: 'apply', vaultId: 'v1', path: 'old.md', before: 'Gr\ufffd\ufffde\n', after: 'New\n', origin: 'mcp', reveal: true } as const;
    expect(await service.handle({ ...request, save: true })).toEqual({ outcome: 'refused' });
  });

  it('reaches a tab that was never saved by its name and an empty vault id, and never saves it', async () => {
    const tab = open('untitled.md', '', 'Draft\n', null);
    tab.askOnSave = true;

    expect(await service.handle({ id: 1, kind: 'peek', vaultId: '', path: 'untitled.md' })).toEqual({
      buffers: [{ vaultId: '', path: 'untitled.md', content: 'Draft\n', dirty: true }],
    });
    // A vault file of the same name is another document.
    expect((await service.handle({ id: 2, kind: 'peek', vaultId: 'v1', path: 'untitled.md' })).buffers).toEqual([]);

    const reply = await service.handle({
      id: 3,
      kind: 'apply',
      vaultId: '',
      path: 'untitled.md',
      before: 'Draft\n',
      after: 'Final\n',
      save: false,
      origin: 'assistant',
      reveal: false,
    });
    expect(reply).toEqual({ outcome: 'unsaved' });
    expect(calls).toEqual(['updateBuffer untitled.md']);
  });

  it('applies nothing to a file that is not open', async () => {
    expect(
      await service.handle({
        id: 1,
        kind: 'apply',
        vaultId: 'v1',
        path: 'gone.md',
        before: '',
        after: 'x',
        save: true,
        origin: 'assistant',
        reveal: true,
      }),
    ).toEqual({ outcome: 'refused' });
    expect(calls).toEqual([]);
  });

  it('says that a file holds everything only when every kind of tab says so', async () => {
    const kinds = TestBed.inject(DocKindRegistry);
    const asked: unknown[] = [];
    let answer: () => Promise<boolean> = async () => true;
    const contrib = { mount: () => () => undefined } as unknown as PluginDocKindContrib;
    kinds.register({ ...contrib, kind: 'quiet' });
    kinds.register({ ...contrib, kind: 'drawio', settle: (file) => (asked.push(file), answer()) });
    const settled = () => service.handle({ id: 1, kind: 'settle', vaultId: 'v1', path: 'a.drawio' });
    expect(await settled()).toEqual({ settled: true });
    answer = async () => false;
    expect(await settled()).toEqual({ settled: false });
    answer = () => Promise.reject(new Error('no'));
    expect(await settled()).toEqual({ settled: false });
    expect(asked[0]).toEqual({ vaultId: 'v1', path: 'a.drawio' });
  });

  it('retargets the tab of a moved file and closes the tab of a deleted one', async () => {
    await service.handle({ id: 1, kind: 'moved', vaultId: 'v1', from: 'a.md', to: 'b/a.md' });
    await service.handle({ id: 2, kind: 'closed', vaultId: 'v1', path: 'old.md' });

    expect(calls).toEqual(['retarget v1::a.md > v1::b/a.md', 'close v1 old.md']);
  });
});
