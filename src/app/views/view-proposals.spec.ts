import { TestBed } from '@angular/core/testing';
import type { DreyApi } from '../../../shared/ipc-api';
import { DockService, WidgetRegistryService } from '../dock';
import { PaneService } from '../panes';
import { EditorService } from '../services/editor.service';
import { ViewProposals, type ProposalKinds } from './view-proposals';
import { ViewService } from './view.service';

describe('ViewProposals (req-746)', () => {
  let proposals: ViewProposals;
  let views: ViewService;
  let dock: DockService;
  let panes: PaneService;
  let restored: [string, string][];
  let kinds: ProposalKinds;

  beforeEach(() => {
    localStorage.clear();
    window.dreyApi = {
      readVaultFile: (p: string) => Promise.resolve({ content: `body of ${p}`, modifiedMs: 1 }),
    } as unknown as DreyApi;
    restored = [];
    kinds = { list: () => ['browser', 'diff'], restore: (kind, path) => void restored.push([kind, path]) };
    // The Assistant's panel is a plugin's: a stand-in registers it, as the plugin would.
    const registry = TestBed.inject(WidgetRegistryService);
    if (registry.descriptor('assistant') === undefined) {
      registry.registerPluginWidget({ id: 'assistant', title: 'Assistant', defaultDock: 'right', defaultOpen: true, defaultFlex: 100, order: 10, mount: () => () => undefined });
    }
    proposals = TestBed.inject(ViewProposals);
    views = TestBed.inject(ViewService);
    dock = TestBed.inject(DockService);
    panes = TestBed.inject(PaneService);
  });

  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    localStorage.clear();
  });

  const refusal = (label: string, layout: unknown): string => {
    const verdict = proposals.check({ label, layout }, kinds);
    if (verdict.ok) {
      throw new Error('accepted');
    }
    return verdict.sentence;
  };

  describe('the lists and limits it hands in', () => {
    it('names the panels registered now with their titles and the kinds registered now', () => {
      const facts = proposals.facts(kinds);
      expect(facts.panels).toContainEqual({ id: 'files', title: 'Files' });
      expect(facts.panels).toContainEqual({ id: 'calendar', title: 'Calendar' });
      expect(facts.kinds).toEqual(['browser', 'diff']);
    });

    it('holds the least sizes and six columns while no window is measured', () => {
      const facts = proposals.facts(kinds);
      expect(facts.side).toEqual({ min: 180 });
      expect(facts.bottom).toEqual({ min: 100, panelMin: 260 });
      expect(facts.columns).toBe(6);
    });

    it('gives the maxima of this window and the columns beside the frame\'s docks', () => {
      dock.setLayoutSize({ width: 2300, height: 900 });
      const facts = proposals.facts(kinds);
      // 2300 - 360 editor - 2 dividers - 180 for the other dock at its least.
      expect(facts.side).toEqual({ min: 180, max: 1758 });
      // 900 - 200 editor - 1 divider.
      expect(facts.bottom).toEqual({ min: 100, max: 699, panelMin: 260 });
      // 2300 - 320 - 360 - 2 = 1618: four columns of 360.
      expect(facts.columns).toBe(4);
    });
  });

  describe('what it refuses, in one sentence', () => {
    it('a label that is empty', () => {
      expect(refusal('  ', {})).toBe('The view needs a name.');
    });

    it('a label that is already a view\'s name, whatever its case', () => {
      expect(refusal('notes', {})).toBe('There is already a view named "notes"; give this one another name.');
    });

    it('a key a proposal does not have: the top strip, a whole space', () => {
      expect(refusal('Review', { top: true })).toBe('A proposed view has only left, right, bottom and documents; "top" is not one of them.');
      expect(refusal('Review', { mount: 'x' })).toBe('A proposed view has only left, right, bottom and documents; "mount" is not one of them.');
    });

    it('a layout that is not an object', () => {
      expect(refusal('Review', [])).toBe('The layout is not an object of regions and columns.');
    });

    it('an unknown panel id, naming the panels there are', () => {
      const sentence = refusal('Review', { left: { size: 320, panels: ['files', 'gallery'] } });
      expect(sentence).toMatch(/^There is no panel "gallery"; the panels are .*"files"/);
    });

    it('an unknown document kind, naming the kinds there are', () => {
      expect(refusal('Review', { documents: [{ tabs: [{ kind: 'kanban', path: 'x' }] }] })).toBe('There is no document kind "kanban"; the kinds are "browser", "diff".');
    });

    it('more columns than the area can show', () => {
      const column = { tabs: [{ kind: 'browser', path: 'https://example.org' }] };
      expect(refusal('Review', { documents: Array.from({ length: 7 }, () => column) })).toBe('This window shows at most 6 columns beside these docks; the view asks for 7.');
      dock.setLayoutSize({ width: 1360, height: 860 });
      expect(refusal('Review', { left: { size: 320, panels: ['files'] }, right: { size: 360, panels: ['assistant'] }, documents: [column, column] })).toBe(
        'This window shows at most 1 column beside these docks; the view asks for 2.',
      );
    });

    it('what the resolver\'s validator does not understand: one panel in two regions', () => {
      expect(refusal('Review', { left: { size: 320, panels: ['files'] }, right: { size: 360, panels: ['files'] } })).toBe(
        'The layout was not understood: right.panels: "files" is already in the left region.',
      );
    });
  });

  describe('what it clamps', () => {
    it('a size under its region\'s least, and shows the clamped number in the plan', () => {
      const verdict = proposals.check({ label: 'Review', layout: { left: { size: 50, panels: ['files'] }, bottom: { size: 20, panels: ['terminal-stub'] } } }, kinds);
      expect(verdict.ok).toBe(false); // an unregistered bottom panel is refused before any clamp
      const clamped = proposals.check({ label: 'Review', layout: { left: { size: 50.4, panels: ['files'] }, bottom: { size: 20, panels: ['calendar'] } } }, kinds);
      expect(clamped.ok && clamped.layout).toEqual({ left: { size: 180, panels: ['files'] }, bottom: { size: 100, panels: ['calendar'] } });
      expect(clamped.ok && clamped.plan).toEqual({ left: { size: 180, panels: ['Files'] }, bottom: { size: 100, panels: ['Calendar'] }, columns: [] });
    });

    it('sizes over what this window leaves: the side docks fitted beside the editor, the bottom under it', () => {
      dock.setLayoutSize({ width: 1360, height: 860 });
      const verdict = proposals.check({ label: 'Review', layout: { left: { size: 900, panels: ['files'] }, right: { size: 360, panels: ['assistant'] }, bottom: { size: 2000, panels: ['calendar'] } } }, kinds);
      if (!verdict.ok) {
        throw new Error(verdict.sentence);
      }
      const plan = verdict.plan;
      expect(plan.left!.size + plan.right!.size).toBeLessThanOrEqual(1360 - 360 - 2);
      expect(plan.left!.size).toBeGreaterThan(plan.right!.size);
      expect(plan.bottom!.size).toBe(860 - 200 - 1);
    });

    it('twelfths that do not sum to 12', () => {
      const verdict = proposals.check(
        { label: 'Review', layout: { documents: [{ tabs: [{ kind: 'browser', path: 'a' }], width: 8 }, { tabs: [{ kind: 'diff', path: 'main' }], width: 8 }] } },
        kinds,
      );
      expect(verdict.ok && verdict.plan.columns).toEqual([
        { tabs: [{ name: 'a', kind: 'browser' }], width: 6 },
        { tabs: [{ name: 'main', kind: 'diff' }], width: 6 },
      ]);
    });

    it('names a vault file\'s tab by its file name and no kind', () => {
      const verdict = proposals.check({ label: 'Review', layout: { documents: [{ tabs: [{ file: 'Garden/Garden plan 2027.md' }] }] } }, kinds);
      expect(verdict.ok && verdict.plan.columns).toEqual([{ tabs: [{ name: 'Garden plan 2027.md' }] }]);
    });

    it('changes nothing while it checks', () => {
      proposals.check({ label: 'Review', layout: { left: { size: 320, panels: ['files'] } } }, kinds);
      expect(views.views().map((view) => view.label)).toEqual(['Notes']);
      expect(views.activeId()).toBe('notes');
    });
  });

  describe('keep', () => {
    it('makes a saved view of the owner\'s with the proposal\'s docks and tabs, and opens it', async () => {
      const verdict = await proposals.keep(
        {
          label: 'Review week',
          layout: {
            left: { size: 320, panels: ['calendar', 'files'] },
            right: { size: 360, panels: ['assistant'] },
            documents: [{ tabs: [{ file: 'a.md' }] }, { tabs: [{ kind: 'diff', path: 'main' }] }],
          },
        },
        kinds,
      );
      if (!verdict.ok) {
        throw new Error(verdict.sentence);
      }
      const view = views.views().find((v) => v.id === verdict.viewId);
      expect(view).toEqual({ id: verdict.viewId, label: 'Review week', builtin: false });
      expect(views.activeId()).toBe(verdict.viewId);
      expect(dock.dockWidth('left')).toBe(320);
      expect(dock.dockWidth('right')).toBe(360);
      expect(panes.tabsOfView(verdict.viewId!)).toContain('a.md');
      expect(restored).toEqual([['diff', 'main']]);
      expect(JSON.parse(localStorage.getItem('drey.views')!).views).toEqual([{ id: verdict.viewId, label: 'Review week', builtin: false }]);
    });

    it('is renamable and deletable like a view he made', async () => {
      const verdict = await proposals.keep({ label: 'Review week', layout: { left: { size: 320, panels: ['files'] } } }, kinds);
      const id = verdict.ok ? verdict.viewId! : '';
      views.rename(id, 'Weekly');
      expect(views.active().label).toBe('Weekly');
      await views.remove(id);
      expect(views.views().map((v) => v.label)).toEqual(['Notes']);
    });

    it('never changes a view that exists: a second keep of the same name is refused', async () => {
      await proposals.keep({ label: 'Review week', layout: {} }, kinds);
      const again = await proposals.keep({ label: 'Review week', layout: {} }, kinds);
      expect(again).toEqual({ ok: false, sentence: 'There is already a view named "Review week"; give this one another name.' });
      expect(views.views().filter((v) => v.label === 'Review week')).toHaveLength(1);
    });

    it('makes nothing for a proposal it refuses', async () => {
      const verdict = await proposals.keep({ label: 'Review', layout: { left: { size: 320, panels: ['gallery'] } } }, kinds);
      expect(verdict.ok).toBe(false);
      expect(views.views().map((v) => v.label)).toEqual(['Notes']);
    });
  });
});
