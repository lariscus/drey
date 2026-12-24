// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- the spec stands in for the host, which owns the catalog at runtime
import { i18n } from '../../../shared/i18n';
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { attachSections } from './attach-menu';
import { openFilePicker } from './picker-file';
import type { MessageParts } from './message-parts';
import type { VaultFileCache } from './vault-files';

const api = { i18n } as unknown as DreyPluginApi;
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** The attach button at the composer's left, low in a wide window. */
function anchor(left = 40, top = 860): HTMLButtonElement {
  const button = document.createElement('button');
  button.getBoundingClientRect = () => ({ left, top, right: left + 28, bottom: top + 28, width: 28, height: 28, x: left, y: top, toJSON: () => ({}) });
  document.body.appendChild(button);
  return button;
}

const key = (target: HTMLElement, name: string): void => {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
};

afterEach(() => {
  document.body.textContent = '';
});

describe("the Assistant's rows in the attach menu (req-875)", () => {
  it('lists the attach sources of today: the vault notes and files, its images, files from this computer', () => {
    const none = (): void => undefined;
    const sections = attachSections(api, { vaultFiles: none, vaultImages: none, computerFiles: none });
    expect(sections.map((section) => section.label)).toEqual(['Workspace', 'This computer']);
    expect(sections.flatMap((section) => section.entries.map((entry) => [entry.id, entry.label, entry.icon]))).toEqual([
      ['vault-files', 'Notes and files', 'file-text'],
      ['vault-images', 'Images', 'image'],
      ['computer-files', 'Files…', 'upload'],
    ]);
  });
});

describe("the attach menu's vault list (req-875)", () => {
  function cache(paths: readonly string[]): VaultFileCache {
    return { ensureLoaded: async () => paths, dispose: () => undefined } as unknown as VaultFileCache;
  }
  function fakeState() {
    const added: string[] = [];
    const parts = {
      notePath: () => 'Notes/Open.md',
      noteIncluded: () => true,
      addFile: (path: string) => (added.push(`file:${path}`), { ok: true }),
      addImage: (path: string) => (added.push(`image:${path}`), { ok: true }),
      addScratch: (path: string) => (added.push(`scratch:${path}`), { ok: true }),
    } as unknown as MessageParts;
    return { parts, added };
  }
  const showModal = vi.fn();
  const listApi = {
    i18n,
    ui: { showModal, holdOverlay: () => () => undefined },
    documents: { list: () => [{ kind: 'text', path: 'Untitled 1', saved: '', dirty: true }] },
  } as unknown as DreyPluginApi;
  const lists = { files: cache(['Notes/Open.md', 'Projects/Plan.md']), images: cache(['Pictures/Board.png']) };

  it('stands at the attach button like the menu, not in a modal, and lists the notes with the unsaved tabs first', async () => {
    const { parts, added } = fakeState();
    const button = anchor(40, 860);
    openFilePicker(listApi, parts, lists, { anchor: button, kind: 'files' });
    await settle();
    expect(showModal).not.toHaveBeenCalled();
    const box = document.querySelector<HTMLElement>('.assistant-attach-list')!;
    expect(box.style.left).toBe('40px');
    expect(box.querySelector('.assistant-picker-head')?.textContent).toBe('Notes and files');
    expect(box.querySelector('.assistant-picker-tabs')).toBeNull();
    const labels = [...box.querySelectorAll('.assistant-picker-row')].map((row) => row.firstChild?.textContent);
    expect(labels).toEqual(['Untitled 1', 'Plan.md']);
    key(box.querySelector('input')!, 'ArrowDown');
    key(box.querySelector('input')!, 'Enter');
    expect(added).toEqual(['file:Projects/Plan.md']);
    expect(document.querySelector('.assistant-attach-list')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("lists the vault's images under Images and says so when there are none", async () => {
    const { parts, added } = fakeState();
    openFilePicker(listApi, parts, lists, { anchor: anchor(), kind: 'images' });
    await settle();
    const box = document.querySelector<HTMLElement>('.assistant-attach-list')!;
    expect(box.querySelector('.assistant-picker-head')?.textContent).toBe('Images');
    (box.querySelector('.assistant-picker-row') as HTMLElement).click();
    expect(added).toEqual(['image:Pictures/Board.png']);

    openFilePicker(listApi, parts, { ...lists, images: cache([]) }, { anchor: anchor(), kind: 'images' });
    await settle();
    expect(document.querySelector('.assistant-picker-empty')?.textContent).toBe('No images in the workspace. Paste or drop one into the composer');
  });
});
