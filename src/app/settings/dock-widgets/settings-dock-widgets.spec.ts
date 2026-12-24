import { TestBed } from '@angular/core/testing';
import type { PluginListing } from '../../../../shared/ipc-api';
import { PluginCatalogService } from '../../services/plugin-catalog.service';
import { SettingsDockWidgets } from './settings-dock-widgets';

const listing = (id: string, more: Partial<PluginListing> = {}): PluginListing => ({
  id,
  name: id,
  version: '1.0.0',
  description: `About ${id}`,
  status: 'active',
  manifest: { id, name: id, version: '1.0.0', apiVersion: 1 },
  builtin: false,
  ...more,
});

describe('Settings, Panels and plugins: what a row says about its plugin', () => {
  const row = (plugin: PluginListing): HTMLElement => {
    TestBed.inject(PluginCatalogService).plugins.set([plugin]);
    const fixture = TestBed.createComponent(SettingsDockWidgets);
    fixture.detectChanges();
    return (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(`#plugin-${plugin.id}`)!.closest<HTMLElement>('app-set-row')!;
  };
  const text = (element: Element | null): string | undefined => element?.textContent?.trim();

  it('shows why a plugin is refused, in place of its description', () => {
    const shown = row(listing('crew', { status: 'incompatible', error: 'Crew needs plugin SDK 2.4. This Drey has 2.3.' }));
    expect(text(shown.querySelector('[data-plugin-reason]'))).toBe('Crew needs plugin SDK 2.4. This Drey has 2.3.');
    expect(text(shown.querySelector('.plugin-status'))).toBe('Incompatible');
    expect(shown.textContent).not.toContain('About crew');
  });

  it('marks a plugin of the development folder, names the folder and offers no Remove', () => {
    const shown = row(listing('tags', { development: { folder: 'C:/dev/tags', replacesBuiltin: true } }));
    const mark = shown.querySelector('[data-plugin-development]');
    expect(text(mark)).toBe('Development folder, replaces the built-in one');
    expect(mark?.getAttribute('title')).toBe('C:/dev/tags');
    expect(shown.querySelector('[data-plugin-remove]')).toBeNull();
    expect(text(row(listing('own', { development: { folder: 'C:/dev/own', replacesBuiltin: false } })).querySelector('[data-plugin-development]'))).toBe('Development folder');
  });

  it('shows the version of an installed plugin with the commit of its package, and none for a shipped one', () => {
    const manifest = { ...listing('crew').manifest, build: { commit: 'bdc71a31e', date: '2026-12-23T08:52:38.000Z' } };
    expect(text(row(listing('crew', { manifest })).querySelector('[data-plugin-version]'))).toBe('1.0.0 · bdc71a31e');
    expect(text(row(listing('mine')).querySelector('[data-plugin-version]'))).toBe('1.0.0');
    expect(row(listing('shipped', { builtin: true, manifest })).querySelector('[data-plugin-version]')).toBeNull();
  });

  describe('while something of a switched-off plugin still runs', () => {
    const crew = { manifest: { ...listing('crew').manifest, main: 'main/index.js' } };
    const line = (shown: HTMLElement): string | undefined => text(shown.querySelector('.sc-desc'));
    const off = ({ manifest = crew.manifest, ...more }: Partial<PluginListing> = {}): HTMLElement => row(listing('crew', { ...more, manifest: { ...manifest, defaultEnabled: false } }));

    it('says so in the line of the description, with the part in Drey Service and its work', () => {
      expect(line(off())).toBe('Works in the background until the restart.');
      const { inService } = TestBed.inject(PluginCatalogService);
      inService.set([{ pluginId: 'crew', state: 'runs', work: 0, words: null }]);
      expect(line(off())).toBe('Works until the restart, also in Drey Service.');
      inService.set([{ pluginId: 'crew', state: 'runs', work: 2, words: null }]);
      expect(line(off())).toBe('Works until the restart, also in Drey Service. 2 sessions are still running.');
    });

    it('says after the restart why it goes on, and else shows the description', () => {
      const { inService } = TestBed.inject(PluginCatalogService);
      expect(line(off({ status: 'disabled' }))).toBe('About crew');
      inService.set([{ pluginId: 'crew', state: 'used' }]);
      expect(line(off({ status: 'disabled' }))).toBe('Still runs in Drey Service: another open Drey uses it.');
    });

    it('keeps the line of a plugin without a description', () => {
      expect(off({ status: 'disabled', description: undefined }).querySelector('.sc-desc')?.textContent).toBe('\u00a0');
    });

    it('says nothing for a plugin that is on, or that has nothing but a window', () => {
      expect(line(off({ manifest: listing('crew').manifest }))).toBe('About crew');
      TestBed.inject(PluginCatalogService).inService.set([{ pluginId: 'crew', state: 'runs', work: 1, words: null }]);
      expect(line(row(listing('crew', crew)))).toBe('About crew');
    });
  });

  it('shows an installed plugin with its description, Remove and no problem mark', () => {
    const shown = row(listing('mine'));
    expect(shown.textContent).toContain('About mine');
    expect(shown.querySelector('.status-error')).toBeNull();
    expect(shown.querySelector('[data-plugin-remove]')).not.toBeNull();
    expect(row(listing('shipped', { builtin: true })).querySelector('[data-plugin-remove]')).toBeNull();
  });
});
