// @vitest-environment jsdom
import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import type { LogEntry } from '../../../shared/ipc-api';
import type { ViewSpec } from '../../../shared/plugin-api/renderer';
import { Rail, RailService } from '../rail';
import { LogService } from '../services/log.service';
import { ViewSwitcher } from '../titlebar';
import { ViewService } from '../views';
import { PluginViewHost, type ViewOpeners } from './plugin-view-host.service';

/** The title bar's tabs and the rail, side by side: what the owner sees of a plugin view. */
@Component({
  selector: 'app-test-frame',
  imports: [Rail, ViewSwitcher],
  template: '<app-view-switcher /><app-rail />',
})
class TestFrame {}

const OPENERS: ViewOpeners = { opener: () => undefined, files: () => Promise.resolve(true) };

const REVIEW: ViewSpec = {
  id: 'acme.review',
  label: 'Review',
  icon: 'eye',
  order: 30,
  layout: { left: { size: 320, panels: ['files'] }, right: { size: 360, panels: ['calendar'] } },
};

describe('the view API (SDK 1.124, req-745): a plugin registers a view, the host gives it a tab and a switcher', () => {
  let fixture: ComponentFixture<TestFrame>;
  let host: PluginViewHost;
  let views: ViewService;
  let rail: RailService;
  const logged: string[] = [];

  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const tab = (label: string): HTMLButtonElement | undefined =>
    Array.from(root().querySelectorAll<HTMLButtonElement>('.vs-seg[role="tab"]')).find((b) => b.textContent?.includes(label));
  const switcher = (key: string): HTMLButtonElement | null => root().querySelector<HTMLButtonElement>(`.views [data-rail-item="${key}"]`);
  const draw = (): void => fixture.detectChanges();

  beforeEach(async () => {
    localStorage.clear();
    logged.length = 0;
    delete (window as { dreyApi?: unknown }).dreyApi;
    await TestBed.configureTestingModule({ imports: [TestFrame] }).compileComponents();
    vi.spyOn(TestBed.inject(LogService), 'record').mockImplementation((level: LogEntry['level'], message: string) => {
      logged.push(`${level} ${message}`);
    });
    host = TestBed.inject(PluginViewHost);
    views = TestBed.inject(ViewService);
    rail = TestBed.inject(RailService);
    fixture = TestBed.createComponent(TestFrame);
    draw();
  });

  afterEach(() => localStorage.clear());

  it('says in the log that a view names an icon the app does not have', () => {
    host.register('acme', { ...REVIEW, icon: 'no-such-glyph' }, OPENERS);
    expect(logged).toEqual(['warn view "acme.review" of plugin "acme": no icon "no-such-glyph" in the app\'s set, another one is shown']);
  });

  it('lists the view after the presets, in its order, with its glyph; never renamable, never closable', () => {
    host.register('acme', { ...REVIEW, id: 'acme.later', label: 'Later', order: 40 }, OPENERS);
    host.register('acme', REVIEW, OPENERS);
    views.registerPreset('crew', { id: 'crew.work', label: 'Work' });
    draw();

    expect(views.views().map((v) => v.id)).toEqual(['notes', 'crew.work', 'acme.review', 'acme.later']);
    const def = views.views().find((v) => v.id === 'acme.review');
    expect(def).toEqual({ id: 'acme.review', label: 'Review', builtin: true, pluginId: 'acme', icon: 'eye' });
    expect(tab('Review')?.querySelector('app-icon')).not.toBeNull();
    expect(tab('Work')?.querySelector('app-icon')).toBeNull();
  });

  it('draws the switcher in the rail\'s lower group; the tab and the switcher are pressed together while the view is open', () => {
    host.register('acme', REVIEW, OPENERS);
    draw();
    expect(switcher('acme:view:acme.review')?.getAttribute('aria-label')).toBe('Review');
    expect([tab('Review')?.classList.contains('on'), switcher('acme:view:acme.review')?.classList.contains('on')]).toEqual([false, false]);

    switcher('acme:view:acme.review')?.click();
    draw();
    expect(views.activeId()).toBe('acme.review');
    expect([tab('Review')?.classList.contains('on'), switcher('acme:view:acme.review')?.classList.contains('on')]).toEqual([true, true]);

    tab('Notes')?.click();
    draw();
    expect([tab('Review')?.classList.contains('on'), switcher('acme:view:acme.review')?.classList.contains('on')]).toEqual([false, false]);
    tab('Review')?.click();
    draw();
    expect(switcher('acme:view:acme.review')?.getAttribute('aria-current')).toBe('page');
  });

  it('takes the view icon the host set has, and kanban for a name it does not know', () => {
    host.register('acme', { ...REVIEW, icon: 'no-such-glyph' }, OPENERS);
    expect(views.views().find((v) => v.id === 'acme.review')?.icon).toBe('kanban');
    expect(rail.groups().switchers.visible[0]?.icon).toBe('kanban');
  });

  it('refuses a taken id -- Notes, a preset, another plugin view -- and an empty one, with a log line; the handle does nothing', () => {
    views.registerPreset('crew', { id: 'crew.work', label: 'Work' });
    host.register('acme', REVIEW, OPENERS);
    const refused = [
      host.register('other', { ...REVIEW, label: 'Again' }, OPENERS),
      host.register('other', { ...REVIEW, id: 'crew.work' }, OPENERS),
      host.register('other', { ...REVIEW, id: 'notes' }, OPENERS),
      host.register('other', { ...REVIEW, id: '  ' }, OPENERS),
      host.register('other', { ...REVIEW, id: 'other.blank', label: '' }, OPENERS),
    ];

    expect(views.views().filter((v) => v.pluginId === 'other')).toEqual([]);
    expect(rail.groups().switchers.visible.map((e) => e.key)).toEqual(['acme:view:acme.review']);
    expect(logged).toEqual([
      'warn view "acme.review" of plugin "other" refused: empty or taken id',
      'warn view "crew.work" of plugin "other" refused: empty or taken id',
      'warn view "notes" of plugin "other" refused: empty or taken id',
      'warn view "  " of plugin "other" refused: empty or taken id',
      'warn view "other.blank" of plugin "other" refused: empty or taken id',
    ]);
    refused[0].setBadge(true);
    refused[0].dispose();
    expect(views.badge('acme.review')).toBe(false);
    expect(views.views().some((v) => v.id === 'acme.review')).toBe(true);
  });

  it('setBadge flags the tab and the switcher together', () => {
    const handle = host.register('acme', REVIEW, OPENERS);
    handle.setBadge(true);
    draw();
    expect(views.badge('acme.review')).toBe(true);
    expect(rail.hasBadge('acme:view:acme.review')).toBe(true);
    expect(tab('Review')?.querySelector('.vs-dot')).not.toBeNull();
    expect(switcher('acme:view:acme.review')?.querySelector('.dot')).not.toBeNull();

    handle.setBadge(false);
    expect([views.badge('acme.review'), rail.hasBadge('acme:view:acme.review')]).toEqual([false, false]);
  });

  it('the owner may hide the switcher; the tab stays', () => {
    host.register('acme', REVIEW, OPENERS);
    rail.hide('acme:view:acme.review');
    draw();
    expect(switcher('acme:view:acme.review')).toBeNull();
    expect(rail.groups().switchers.hidden.map((e) => e.key)).toEqual(['acme:view:acme.review']);
    expect(tab('Review')).toBeDefined();
  });

  it('dispose takes the tab, the switcher and the dot away together, and the owner lands in Notes if the view was open', () => {
    const handle = host.register('acme', REVIEW, OPENERS);
    handle.setBadge(true);
    views.switchTo('acme.review');
    handle.dispose();
    draw();

    expect(views.activeId()).toBe('notes');
    expect(views.views().some((v) => v.id === 'acme.review')).toBe(false);
    expect(rail.groups().switchers.visible).toEqual([]);
    expect([views.badge('acme.review'), rail.hasBadge('acme:view:acme.review')]).toEqual([false, false]);
    expect(tab('Review')).toBeUndefined();
    handle.dispose();
    handle.setBadge(true);
    expect(views.badge('acme.review')).toBe(false);
  });

  it('a view with a preset is the owner\'s to rearrange: a tab before the other plugin views, no switcher, a dot, and its panels as a start only', () => {
    host.register('acme', REVIEW, OPENERS);
    const opened: string[] = [];
    const handle = host.register(
      'crew',
      { id: 'crew.work', label: 'Work', preset: { left: ['files'], openTabs: [{ kind: 'k', path: 'k://1' }] } },
      { ...OPENERS, opener: (kind, path) => opened.push(`${kind} ${path}`) },
    );
    handle.setBadge(true);
    draw();
    expect(views.views().map((v) => v.id)).toEqual(['notes', 'crew.work', 'acme.review']);
    expect(rail.groups().switchers.visible.map((e) => e.key)).toEqual(['acme:view:acme.review']);
    expect([views.badge('crew.work'), tab('Work') !== undefined]).toEqual([true, true]);
    expect(views.sourceOf('crew.work')).toMatchObject({ kind: 'preset', layout: { left: ['files'] } });

    views.switchTo('crew.work');
    expect(opened).toEqual(['k k://1']);
    handle.dispose();
    handle.setBadge(true);
    expect([views.activeId(), views.badge('crew.work')]).toEqual(['notes', false]);
    expect(host.register('crew', { id: 'acme.review', label: 'Work', preset: {} }, OPENERS)).toBeDefined();
    expect(logged).toEqual(['warn view "acme.review" of plugin "crew" refused: empty or taken id']);
  });

  it('a view in the whole space is marked as such: the title bar and the shell read it from the active view', () => {
    host.register('acme', { id: 'acme.board', label: 'Board', mount: () => undefined }, OPENERS);
    expect(views.wholeSpace()).toBe(false);
    views.switchTo('acme.board');
    expect(views.wholeSpace()).toBe(true);
    expect(views.sourceOf('acme.board')).toBeNull();
    expect(views.sourceOf('acme.board')).toBeNull();
    views.switchTo('notes');
    expect(views.wholeSpace()).toBe(false);
  });
});
