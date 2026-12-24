// @vitest-environment jsdom
/**
 * The task badge in Live Preview (req-472, `task-badge.ts`): the specs a
 * task line's tokens turn into, and the extension on a real CodeMirror view
 * — badges in Live Preview, raw tokens under the caret and in Source mode.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- the spec stands in for the host's CodeMirror (api.editor.cm)
import * as autocomplete from '@codemirror/autocomplete';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- the spec stands in for the host's CodeMirror (api.editor.cm)
import * as language from '@codemirror/language';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- the spec stands in for the host's CodeMirror (api.editor.cm)
import * as langMarkdown from '@codemirror/lang-markdown';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- the spec stands in for the host's CodeMirror (api.editor.cm)
import * as cmState from '@codemirror/state';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- the spec stands in for the host's CodeMirror (api.editor.cm)
import * as cmView from '@codemirror/view';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- the spec stands in for the host's CodeMirror (api.editor.cm)
import { EditorState, type Extension } from '@codemirror/state';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- the spec stands in for the host's CodeMirror (api.editor.cm)
import { EditorView } from '@codemirror/view';
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { badgeSpecs, isRawSurface, shortDue, taskBadgeExtension } from './task-badge.js';

const api = {
  editor: { cm: { state: cmState, view: cmView, autocomplete, language, langMarkdown } },
  ui: {
    icon: (name: string) => {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('data-icon', name);
      return svg;
    },
  },
  i18n: {
    locale: 'en',
    t: (key: string, params?: Record<string, string>) => (key === 'tasks.panel.due.today' ? 'Today' : `${key}${params ? `:${Object.values(params).join(',')}` : ''}`),
    lookup: (key: string) => ({ 'tasks.panel.priority.high': 'High', 'tasks.panel.priority.highest': 'Highest', 'tasks.panel.priority.low': 'Low' })[key] ?? key,
  },
} as unknown as DreyPluginApi;

describe('badgeSpecs', () => {
  it('turns the due token and the priority glyph into badge specs', () => {
    const line = '- [ ] Update the tickets 📅 2026-11-25 ⏫';
    const specs = badgeSpecs(api, line, '2026-11-23');
    expect(specs.map((s) => [line.slice(s.from, s.to), s.spec.kind, s.spec.state, s.spec.text])).toEqual([
      ['📅 2026-11-25', 'due', 'future', 'Nov 25'],
      ['⏫', 'priority', '', 'High'],
    ]);
  });

  it('says Today for today and marks an overdue date', () => {
    expect(badgeSpecs(api, '- [ ] a 📅 2026-11-23', '2026-11-23')[0]!.spec).toMatchObject({ state: 'today', text: 'Today' });
    expect(badgeSpecs(api, '- [ ] a 📅 2026-11-20', '2026-11-23')[0]!.spec.state).toBe('overdue');
  });

  it('a line that is not a task has no badges', () => {
    expect(badgeSpecs(api, 'Plain 📅 2026-11-25', '2026-11-23')).toEqual([]);
  });
});

describe('shortDue', () => {
  it('drops the year in the current year and keeps it otherwise', () => {
    const now = new Date(2026, 10, 23);
    expect(shortDue('2026-11-25', 'en', now)).toBe('Nov 25');
    expect(shortDue('2027-01-02', 'en', now)).toBe('Jan 2, 2027');
  });
});

describe('the badge extension', () => {
  let view: EditorView | null = null;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 23, 12));
  });
  afterEach(() => {
    vi.useRealTimers();
    view?.destroy();
    view = null;
  });

  const DOC = 'Intro\n- [ ] Update 📅 2026-11-25 ⏫\nEnd';
  function mount(extra: Extension, anchor = 0): EditorView {
    view = new EditorView({
      state: EditorState.create({ doc: DOC, selection: { anchor }, extensions: [taskBadgeExtension(api) as Extension, extra] }),
      parent: document.body,
    });
    return view;
  }

  it('draws badges in Live Preview', () => {
    const v = mount([]);
    const badges = [...v.dom.querySelectorAll('.task-badge')];
    expect(badges.map((b) => b.textContent)).toEqual(['Nov 25', 'High']);
    expect(v.dom.textContent).not.toContain('📅');
  });

  it('shows the raw tokens with the caret on the line', () => {
    const v = mount([], 12);
    v.focus();
    v.dispatch({ selection: { anchor: 12 } });
    expect(v.hasFocus).toBe(true);
    expect(v.dom.querySelectorAll('.task-badge')).toHaveLength(0);
    expect(v.dom.textContent).toContain('📅 2026-11-25');
    // The caret leaves the line: the badges come back.
    v.dispatch({ selection: { anchor: 0 } });
    expect(v.dom.querySelectorAll('.task-badge')).toHaveLength(2);
  });

  it('stays raw in Source mode (the `cm-source` class on the editor)', () => {
    const source = EditorView.editorAttributes.of({ class: 'cm-source' });
    const v = mount(source);
    expect(isRawSurface(v.state, EditorView.editorAttributes)).toBe(true);
    expect(v.dom.querySelectorAll('.task-badge')).toHaveLength(0);
    expect(v.dom.textContent).toContain('📅 2026-11-25 ⏫');
  });
});
