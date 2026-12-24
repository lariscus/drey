import { ComponentFixture, TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { DreyApi } from '../../../shared/ipc-api';
import { PaneDropService } from './pane-drop.service';
import { PaneLeaf } from './pane-leaf';
import { PaneService } from './pane.service';

/** A bubbling, cancelable `drop` with a fake `dataTransfer`. */
function dropEvent(types: string[]): DragEvent {
  const event = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent;
  Object.defineProperty(event, 'dataTransfer', {
    value: { types, getData: () => '', files: [] as unknown as FileList },
  });
  return event;
}

describe('PaneLeaf file drop', () => {
  let fixture: ComponentFixture<PaneLeaf>;
  let paneDrop: PaneDropService;

  beforeEach(() => {
    window.dreyApi = { listTags: () => Promise.resolve([]) } as unknown as DreyApi;
    TestBed.configureTestingModule({ imports: [PaneLeaf] });
    paneDrop = TestBed.inject(PaneDropService);
    fixture = TestBed.createComponent(PaneLeaf);
    fixture.componentRef.setInput('paneId', 'p1');
    fixture.detectChanges();
  });

  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  it('delegates a vault-file drop on the pane body to PaneDropService', () => {
    const open = vi.spyOn(paneDrop, 'openFromDrop').mockResolvedValue(true);
    const host = fixture.nativeElement as HTMLElement;

    host.dispatchEvent(dropEvent(['application/x-drey-vault-path']));

    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith('p1', expect.anything());
  });

  it('leaves a drop that lands on .cm-content to CodeMirror', () => {
    const open = vi.spyOn(paneDrop, 'openFromDrop').mockResolvedValue(true);
    const host = fixture.nativeElement as HTMLElement;
    const cmContent = document.createElement('div');
    cmContent.className = 'cm-content';
    host.appendChild(cmContent);

    cmContent.dispatchEvent(dropEvent(['application/x-drey-vault-path']));

    expect(open).not.toHaveBeenCalled();
  });
});

describe('PaneLeaf as a column of the pager (req-747)', () => {
  beforeEach(() => {
    window.dreyApi = { listTags: () => Promise.resolve([]) } as unknown as DreyApi;
    TestBed.configureTestingModule({ imports: [PaneLeaf] });
  });

  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  const render = (paneId: string): HTMLElement => {
    const fixture = TestBed.createComponent(PaneLeaf);
    fixture.componentRef.setInput('paneId', paneId);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('draws no tab strip in a band entry, at every width (req-763)', () => {
    const panes = TestBed.inject(PaneService);
    panes.open('a.md');
    panes.open('b.md');
    expect(render('p1').querySelector('app-tab-bar')).toBeNull();
  });
});

describe('PaneLeaf takes the focus', () => {
  beforeEach(() => {
    window.dreyApi = { listTags: () => Promise.resolve([]) } as unknown as DreyApi;
    TestBed.configureTestingModule({ imports: [PaneLeaf] });
  });

  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  const render = (paneId: string): HTMLElement => {
    const fixture = TestBed.createComponent(PaneLeaf);
    fixture.componentRef.setInput('paneId', paneId);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('a mousedown anywhere in the pane focuses it; a focus that arrives in it by hand of the app does not (D-193)', () => {
    const panes = TestBed.inject(PaneService);
    panes.open('a.md');
    panes.open('b.md');
    panes.focus('p1');
    const host = render('p2');
    const inside = document.createElement('div');
    host.appendChild(inside);

    inside.dispatchEvent(new FocusEvent('focusin', { bubbles: true })); // an editor of this pane focusing itself
    expect(panes.focusedId()).toBe('p1'); // the band laid its documents anew: not his doing

    host.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    expect(panes.focusedId()).toBe('p2');
  });
});
