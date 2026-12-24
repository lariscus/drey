// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { ContextMenuItem, DreyPluginApi, EditorContextMenuTarget } from '../../../shared/plugin-api/renderer';
import strings from '../strings.en.json';
import plugin from './index';

/** *Recognize text* asks main for the image that was clicked, in the vault it lies in. */

type Provider = (target: EditorContextMenuTarget) => readonly ContextMenuItem[];

async function harness(ended = true): Promise<{ provider: Provider; asked: unknown[]; modals: unknown[]; stopped: string[] }> {
  const stopped: string[] = [];
  const asked: unknown[] = [];
  const modals: unknown[] = [];
  let provider: Provider = () => [];
  const api = {
    llm: { enabled: () => true, capabilities: () => Promise.resolve({ imageAttachments: true }), onCapabilitiesChanged: () => undefined, cancelTask: (id: string) => (stopped.push(id), Promise.resolve()) },
    editor: { registerContextMenuItems: (given: Provider) => (provider = given) },
    documents: {
      get: (path: string) => (path === 'v2::notes/n.md' ? { path: 'notes/n.md', vaultId: 'v2', buffer: '![a](pics/a.png)' } : null),
    },
    vault: {
      listFiles: (opts?: { vaultId?: string }) =>
        Promise.resolve(opts?.vaultId === 'v2' ? [{ relativePath: 'pics', children: [{ relativePath: 'pics/a.png' }] }] : [{ relativePath: 'notes', children: [{ relativePath: 'notes/pics/a.png' }] }]),
      onChanged: () => undefined,
    },
    backend: { on: () => () => undefined, invoke: (_method: string, payload: unknown) => (asked.push(payload), ended ? Promise.resolve({ kind: 'cancelled' }) : new Promise(() => undefined)) },
    ui: { showModal: (_mount: unknown, options: unknown) => (modals.push(options), () => undefined) },
  } as unknown as DreyPluginApi;
  await plugin.activate(api);
  await Promise.resolve();
  return { provider: (target) => provider(target), asked, modals, stopped };
}

async function click(target: EditorContextMenuTarget): Promise<unknown> {
  const { provider, asked } = await harness();
  const [row] = provider(target);
  row.run?.();
  await new Promise((resolve) => setTimeout(resolve, 0));
  return asked[0];
}

function editorTarget(target: Element, lineText: string | null): EditorContextMenuTarget {
  return { surface: 'editor', docPath: 'v2::notes/n.md', target, lineNumber: 1, lineText };
}

describe('Recognize text', () => {
  it('keeps its window open during the run: only there it can be stopped', async () => {
    const { provider, modals } = await harness();
    provider({ surface: 'image', imagePath: 'scans/a.png' })[0]!.run?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(modals).toMatchObject([{ keepOpen: true }]);
  });

  it('stops the run when its window goes, and nothing once the run has ended', async () => {
    for (const ended of [false, true]) {
      const { provider, modals, stopped } = await harness(ended);
      provider({ surface: 'image', imagePath: 'scans/a.png' })[0]!.run?.();
      await new Promise((resolve) => setTimeout(resolve, 0));
      (modals[0] as { onClose: () => void }).onClose();
      expect(stopped).toHaveLength(ended ? 0 : 1);
    }
  });

  it('sends the vault of an embedded picture from its address', async () => {
    const img = document.createElement('img');
    img.setAttribute('src', 'drey-asset://v3/asset/scans/a.png?v=1');
    expect(await click(editorTarget(img, null))).toMatchObject({ imageVaultPath: 'scans/a.png', vaultId: 'v3' });
  });

  it("reads a source line in the note's own vault", async () => {
    const line = document.createElement('div');
    expect(await click(editorTarget(line, '![a](pics/a.png)'))).toMatchObject({ imageVaultPath: 'pics/a.png', vaultId: 'v2' });
  });

  it('sends the vault an image tab names, and none when it names none', async () => {
    expect(await click({ surface: 'image', imagePath: 'scans/a.png', vaultId: 'v2' })).toMatchObject({ imageVaultPath: 'scans/a.png', vaultId: 'v2' });
    expect(await click({ surface: 'image', imagePath: 'scans/a.png' })).not.toHaveProperty('vaultId');
  });
});

describe('the recognized text', () => {
  /** Reads the picture of line 1 while the note becomes `now` (null: it is gone), and tells where the text went. */
  async function read(outcome: { text: string; cut?: true }, now: string | null, rewrite = 'written', onDisk = false) {
    let buffer: string | null = '![a](pics/a.png)\nend';
    let answer: (value: unknown) => void = () => undefined;
    let provider: Provider = () => [];
    const went = { rewrites: [] as { after: string; summary: string }[], tabs: [] as string[], toasts: [] as string[] };
    const api = {
      i18n: { t: (key: string, params: Record<string, string>) => (strings as Record<string, string>)[key]!.replace(/\{(\w+)\}/g, (_all, name: string) => params[name]!) },
      llm: { enabled: () => true, capabilities: () => Promise.resolve({ imageAttachments: true }), onCapabilitiesChanged: () => undefined },
      editor: { registerContextMenuItems: (given: Provider) => (provider = given) },
      documents: {
        get: () => (buffer === null ? null : { path: 'n.md', vaultId: 'v2', buffer }),
        openScratch: (_name: string, text: string) => went.tabs.push(text),
        requestRewrite: (request: { after: string; summary: string }) => (went.rewrites.push(request), Promise.resolve(rewrite)),
      },
      vault: { listFiles: () => Promise.resolve([]), readFile: () => (onDisk ? Promise.resolve({ content: '![a](pics/a.png)\nend' }) : Promise.reject(new Error('gone'))) },
      backend: { on: () => () => undefined, invoke: () => new Promise((resolve) => (answer = resolve)) },
      ui: { showModal: () => () => undefined, toast: ({ text }: { text: string }) => went.toasts.push(text) },
    } as unknown as DreyPluginApi;
    await plugin.activate(api);
    await Promise.resolve();
    const img = document.createElement('img');
    img.setAttribute('src', 'drey-asset://v2/asset/pics/a.png');
    provider({ surface: 'editor', docPath: 'v2::n.md', target: img, lineNumber: 1, lineText: null })[0]!.run?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    buffer = now;
    answer({ kind: 'ok', ...outcome });
    await new Promise((resolve) => setTimeout(resolve, 0));
    return went;
  }

  it('goes below its picture although lines were written above it meanwhile', async () => {
    const went = await read({ text: 'TEXT' }, 'one\ntwo\n![a](pics/a.png)\nend');
    expect(went.rewrites.map((one) => [one.after, one.summary])).toEqual([['one\ntwo\n![a](pics/a.png)\n\nTEXT\nend', 'Text recognized in a.png']]);
  });

  it('goes to a new tab when the picture, or the note, is gone', async () => {
    for (const now of ['end', null]) {
      const went = await read({ text: 'TEXT' }, now);
      expect([went.rewrites, went.tabs, went.toasts.length]).toEqual([[], ['TEXT'], 1]);
    }
  });

  it('goes to a new tab when the note was closed and could not take it, not when the owner declined', async () => {
    const lost = await read({ text: 'TEXT' }, null, 'not-written', true);
    expect([lost.rewrites.length, lost.tabs, lost.toasts]).toEqual([1, ['TEXT'], ['The note was closed or changed, so the text of a.png is in a new tab instead.']]);
    expect(await read({ text: 'TEXT' }, null, 'declined', true)).toMatchObject({ tabs: [], toasts: [] });
  });

  it('says when it ends early', async () => {
    const went = await read({ text: 'TEX', cut: true }, '![a](pics/a.png)\nend');
    expect(went.rewrites[0]!.summary).toContain('It ends early');
  });
});
