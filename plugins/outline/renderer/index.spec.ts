// @vitest-environment jsdom
/** The Outline panel's folding, driven through the panel's own buttons. */
import { describe, expect, it } from 'vitest';
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import plugin from './index.js';

const NOTE = '# A\n## A1\n# B\n## B1\n';

interface Widget {
  headerActions(host: HTMLElement): void;
  mount(body: HTMLElement): void;
}

function open() {
  let path = 'one.md';
  let changed: (event: { type: string }) => void = () => undefined;
  let widget: Widget | undefined;
  const api = {
    i18n: { t: (key: string) => key, lookup: (key: string) => key },
    documents: {
      active: () => ({ path, vaultId: 'v', kind: 'text', buffer: NOTE, selection: null, caret: null }),
      onChange: (listener: typeof changed) => (changed = listener),
    },
    ui: {
      onSectionStatesChange: () => undefined,
      sectionStates: () => [],
      icon: () => document.createElement('i'),
      state: () => document.createElement('p'),
      registerWidget: (contribution: Widget) => (widget = contribution),
    },
    editor: { registerExtension: () => undefined },
  } as unknown as DreyPluginApi;
  void plugin.activate(api);
  const header = document.createElement('div');
  const body = document.createElement('div');
  widget!.headerActions(header);
  widget!.mount(body);
  return {
    collapseAll: () => header.querySelector('button')!.click(),
    show: (next: string) => {
      path = next;
      changed({ type: 'active-changed' });
    },
    rows: () => [...body.querySelectorAll('.label')].map((label) => label.textContent),
    arrow: (at: number) => body.querySelectorAll<HTMLButtonElement>('.twist')[at]!.click(),
  };
}

describe('Outline after Collapse all', () => {
  it('opens in another note exactly the heading whose arrow is clicked, at the first click', () => {
    const panel = open();
    panel.collapseAll();
    panel.show('two.md');
    expect(panel.rows()).toEqual(['A', 'B']);
    panel.arrow(0);
    expect(panel.rows()).toEqual(['A', 'A1', 'B']);
    panel.arrow(0);
    expect(panel.rows()).toEqual(['A', 'B']);
  });
});
