// @vitest-environment jsdom
import { TestBed } from '@angular/core/testing';
import type { PluginDocKindContrib } from '../../../shared/plugin-api/renderer';
import { EditorService } from '../services/editor.service';
import { TabsComingBack } from '../services/tabs-coming-back';
import { PluginDocHost } from './plugin-doc-host';

describe('PluginDocHost', () => {
  afterEach(() => localStorage.clear());

  it('mounts nothing while the session comes back, and the tab that is shown afterwards', () => {
    const mounted: string[] = [];
    const contrib: PluginDocKindContrib = {
      kind: 'page',
      serialize: () => null,
      restore: () => undefined,
      mount: (_el, path) => {
        mounted.push(path);
        return () => undefined;
      },
    };
    const comingBack = TestBed.inject(TabsComingBack);
    comingBack.active.set(true);
    const fixture = TestBed.createComponent(PluginDocHost);
    fixture.componentRef.setInput('contrib', contrib);
    fixture.componentRef.setInput('path', 'page://1');
    fixture.detectChanges();
    fixture.componentRef.setInput('path', 'page://2');
    fixture.detectChanges();
    expect(mounted).toEqual([]);

    comingBack.active.set(false);
    fixture.detectChanges();
    expect(mounted).toEqual(['page://2']);
    fixture.destroy();
  });

  it('mounts a doc kind once when its mount renames the doc (no remount loop)', () => {
    const editor = TestBed.inject(EditorService);
    editor.addPluginDoc('review', 'review://T-0001', 'Review');
    let mounts = 0;
    let disposals = 0;
    const contrib: PluginDocKindContrib = {
      kind: 'review',
      serialize: () => null,
      restore: () => undefined,
      mount: (_el, path) => {
        mounts += 1;
        // The Review tab's retitle: a rename reads and writes the documents signal. Capped so a regression fails
        // here instead of spinning like the frozen renderer did.
        if (mounts < 5) {
          editor.renameDoc(path, `Review ${mounts}`);
        }
        return () => {
          disposals += 1;
        };
      },
      onFocused: (path) => editor.renameDoc(path, 'Focused'),
    };

    const fixture = TestBed.createComponent(PluginDocHost);
    fixture.componentRef.setInput('contrib', contrib);
    fixture.componentRef.setInput('path', 'review://T-0001');
    fixture.detectChanges();
    TestBed.tick();
    fixture.detectChanges();
    TestBed.tick();

    expect(mounts).toBe(1);
    expect(disposals).toBe(0);
    expect(editor.docFor('review://T-0001')?.name).toBe('Focused');

    fixture.destroy();
    expect(disposals).toBe(1);
  });
});
