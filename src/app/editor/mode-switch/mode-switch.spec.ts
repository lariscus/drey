// @vitest-environment jsdom
import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { EditorViewMode } from '../editor-prefs.service';
import { EditorModeSwitch } from './mode-switch';

describe('EditorModeSwitch (req-373)', () => {
  let fixture: ComponentFixture<EditorModeSwitch>;
  let picked: EditorViewMode[];

  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const trigger = (): HTMLButtonElement => root().querySelector<HTMLButtonElement>('.mode-switch')!;
  const menu = (): HTMLElement | null => root().querySelector<HTMLElement>('.mode-menu');
  const rows = (): HTMLButtonElement[] => Array.from(root().querySelectorAll<HTMLButtonElement>('.mode-menu button'));
  const key = (target: HTMLElement, k: string): void => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    fixture.detectChanges();
  };
  const setMode = (mode: EditorViewMode): void => {
    fixture.componentRef.setInput('mode', mode);
    fixture.detectChanges();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [EditorModeSwitch] }).compileComponents();
    fixture = TestBed.createComponent(EditorModeSwitch);
    picked = [];
    fixture.componentInstance.modeChange.subscribe((m) => picked.push(m));
    setMode('live');
    document.body.appendChild(root());
  });

  afterEach(() => root().remove());

  it('is one icon button naming the current mode in title and aria-label', () => {
    expect(trigger().getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(trigger().getAttribute('aria-label')).toBe('Editor mode: Live Preview');
    expect(trigger().getAttribute('title')).toBe('Editor mode: Live Preview');
    expect(trigger().textContent?.trim()).toBe('');
    setMode('view');
    expect(trigger().getAttribute('aria-label')).toBe('Editor mode: View');
    setMode('source');
    expect(trigger().getAttribute('data-mode')).toBe('source');
  });

  it('opens a menu of View, Live Preview and Source with a check on the current one', () => {
    trigger().click();
    fixture.detectChanges();
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    expect(rows().map((b) => b.textContent?.trim())).toEqual(['View', 'Live Preview', 'Source']);
    expect(rows().map((b) => b.getAttribute('role'))).toEqual(['menuitemradio', 'menuitemradio', 'menuitemradio']);
    expect(rows().map((b) => b.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false']);
    expect(document.activeElement).toBe(rows()[1]);
  });

  it('offers only the modes it is given — View and Source for a PlantUML file (req-654c)', () => {
    fixture.componentRef.setInput('modes', ['view', 'source']);
    setMode('view');
    trigger().click();
    fixture.detectChanges();
    expect(rows().map((b) => b.textContent?.trim())).toEqual(['View', 'Source']);
  });

  it('a pick reports the mode, closes the menu and returns focus to the button', () => {
    trigger().click();
    fixture.detectChanges();
    rows()[2].click();
    fixture.detectChanges();
    expect(picked).toEqual(['source']);
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it('keyboard: ArrowDown opens on the current mode, ArrowUp on the last; arrows wrap; Escape closes', () => {
    key(trigger(), 'ArrowDown');
    expect(document.activeElement).toBe(rows()[1]);
    key(menu()!, 'ArrowDown');
    expect(document.activeElement).toBe(rows()[2]);
    key(menu()!, 'ArrowDown');
    expect(document.activeElement).toBe(rows()[0]);
    key(menu()!, 'End');
    expect(document.activeElement).toBe(rows()[2]);
    key(menu()!, 'Escape');
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(trigger());
    expect(picked).toEqual([]);

    key(trigger(), 'ArrowUp');
    expect(document.activeElement).toBe(rows()[2]);
    key(menu()!, 'Tab');
    expect(menu()).toBeNull();
  });

  it('is disabled when the document is read-only by nature (the manual)', () => {
    fixture.componentRef.setInput('disabled', true);
    fixture.detectChanges();
    expect(trigger().disabled).toBe(true);
  });
});
