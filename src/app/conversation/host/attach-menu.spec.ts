// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../../../../shared/i18n';
import type { DreyPluginApi } from '../../../../shared/plugin-api/renderer';
import { openAttachMenu, type AttachSection } from './attach-menu';

/**
 * The spec of the req-938 copy `attach-menu.ts`, written in req-941 from the Assistant's `attach-menu.spec.ts`: the
 * menu's frame. The vault's and the computer's attach sources are the conversation's own
 * (`attachSections`, the vault list), and so are their cases; the menu here is drawn over sections the spec builds.
 */

const holdOverlay = vi.fn(() => () => undefined);
const api = { i18n, ui: { holdOverlay } } as unknown as DreyPluginApi;
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** The attach button at the composer's left, low in a wide window. */
function anchor(left = 40, top = 860): HTMLButtonElement {
  const button = document.createElement('button');
  button.getBoundingClientRect = () => ({ left, top, right: left + 28, bottom: top + 28, width: 28, height: 28, x: left, y: top, toJSON: () => ({}) });
  document.body.appendChild(button);
  return button;
}

/** Two sections, three entries, each noting that it ran. */
function actions() {
  const ran: string[] = [];
  const sections: AttachSection[] = [
    {
      id: 'first',
      label: 'First',
      entries: [
        { id: 'one', icon: 'file-text', label: 'One', run: () => ran.push('one') },
        { id: 'two', icon: 'image', label: 'Two', run: () => ran.push('two') },
      ],
    },
    { id: 'second', label: 'Second', entries: [{ id: 'three', icon: 'upload', label: 'Three', run: () => ran.push('three') }] },
  ];
  return { ran, sections };
}

const menu = (): HTMLElement | null => document.querySelector('.assistant-attach-menu');
const rows = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.attach-menu-row')];
const key = (target: HTMLElement, name: string): void => {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
};

afterEach(() => {
  document.body.textContent = '';
});

describe("the base host's attach menu (req-938 copy)", () => {
  it('opens right above the attach button, its left edge on the button, inside the window — never as a modal', () => {
    window.innerHeight = 900;
    const button = anchor(40, 860);
    openAttachMenu(api, button, actions().sections);
    const box = menu()!;
    expect(holdOverlay).toHaveBeenLastCalledWith(box);
    expect(box.parentElement).toBe(document.body);
    expect(box.classList).toContain('assistant-anchored');
    expect(box.style.left).toBe('40px');
    expect(box.style.right).toBe('');
    expect(box.style.bottom).toBe('calc(40px + var(--space-1))');
    expect(box.style.maxHeight).toBe('calc(860px - var(--space-2))');
    expect(document.querySelector('.assistant-menu-backdrop')).not.toBeNull();
  });

  it("opens above the whole composer when it is named, so the input stays in view, still on the button's left edge", () => {
    window.innerHeight = 900;
    const composerBox = document.createElement('div');
    composerBox.getBoundingClientRect = () => ({ left: 32, top: 780, right: 420, bottom: 892, width: 388, height: 112, x: 32, y: 780, toJSON: () => ({}) });
    openAttachMenu(api, anchor(40, 860), actions().sections, { above: composerBox });
    const box = menu()!;
    expect(box.style.left).toBe('40px');
    expect(box.style.bottom).toBe('calc(120px + var(--space-1))');
    expect(box.style.maxHeight).toBe('calc(780px - var(--space-2))');
  });

  it('draws section heads, then rows of icon and name; a detail and a shortcut only where an entry has them', () => {
    const sections: AttachSection[] = [
      { id: 'a', label: 'Add', entries: [{ id: 'x', icon: 'paperclip', label: 'Files', shortcut: 'Ctrl+U', run: () => undefined }] },
      { id: 'b', label: 'More', entries: [{ id: 'y', icon: 'image', label: 'Images', detail: 'from the vault', run: () => undefined }] },
      { id: 'c', label: 'Empty', entries: [] },
    ];
    openAttachMenu(api, anchor(), sections);
    expect([...document.querySelectorAll('.attach-menu-head')].map((head) => head.textContent)).toEqual(['Add', 'More']);
    const [first, second] = rows();
    expect(first!.querySelector('svg')).not.toBeNull();
    expect(first!.querySelector('.attach-menu-shortcut')?.textContent).toBe('Ctrl+U');
    expect(first!.getAttribute('aria-keyshortcuts')).toBe('Ctrl+U');
    expect(first!.querySelector('.attach-menu-detail')).toBeNull();
    expect(second!.querySelector('.attach-menu-detail')?.textContent).toBe('from the vault');
    expect(second!.querySelector('.attach-menu-shortcut')).toBeNull();
    expect(document.querySelector('[role="menu"]')?.getAttribute('aria-label')).toBe('Attach');
  });

  it('moves with the arrow keys across the sections, wraps, jumps with Home and End, and Enter runs the row', async () => {
    const { ran, sections } = actions();
    const button = anchor();
    openAttachMenu(api, button, sections);
    await settle();
    const list = document.querySelector<HTMLElement>('[role="menu"]')!;
    expect(document.activeElement).toBe(list);
    const active = (): string | undefined => rows().find((row) => row.classList.contains('active'))?.dataset['entry'];
    expect(active()).toBe('one');
    key(list, 'ArrowDown');
    key(list, 'ArrowDown');
    expect(active()).toBe('three');
    expect(list.getAttribute('aria-activedescendant')).toBe(rows()[2]!.id);
    key(list, 'ArrowDown');
    expect(active()).toBe('one');
    key(list, 'ArrowUp');
    expect(active()).toBe('three');
    key(list, 'Home');
    expect(active()).toBe('one');
    key(list, 'End');
    key(list, 'Enter');
    expect(ran).toEqual(['three']);
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('closes on Escape, on Tab and on a click outside, the focus back on the button, nothing run', async () => {
    const { ran, sections } = actions();
    const button = anchor();
    for (const close of [
      (list: HTMLElement) => key(list, 'Escape'),
      (list: HTMLElement) => key(list, 'Tab'),
      () => document.querySelector('.assistant-menu-backdrop')!.dispatchEvent(new Event('pointerdown')),
    ]) {
      openAttachMenu(api, button, sections);
      await settle();
      close(document.querySelector<HTMLElement>('[role="menu"]')!);
      expect(menu()).toBeNull();
      expect(document.querySelector('.assistant-menu-backdrop')).toBeNull();
      expect(document.activeElement).toBe(button);
    }
    expect(ran).toEqual([]);
  });

  it('a click on a row closes the menu and runs it', () => {
    const { ran, sections } = actions();
    openAttachMenu(api, anchor(), sections);
    rows()[1]!.click();
    expect(ran).toEqual(['two']);
    expect(menu()).toBeNull();
  });

  it('draws a glyph the panel does not have from the host\'s icon set', () => {
    const hostIcon = vi.fn(() => document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
    const host = { i18n, ui: { icon: hostIcon, holdOverlay } } as unknown as DreyPluginApi;
    openAttachMenu(host, anchor(), [{ id: 's', label: 'S', entries: [{ id: 'one', icon: 'host-only-glyph', label: 'One', run: () => undefined }] }]);
    expect(hostIcon).toHaveBeenCalledWith('host-only-glyph');
  });
});
