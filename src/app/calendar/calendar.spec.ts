import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Calendar } from './calendar';
import { CalendarService } from './calendar.service';
import { VaultService } from '../vault';
import { WorkspaceService } from '../workspace';
import { EditorService } from '../services/editor.service';
import { DreyApi } from '../../../shared/ipc-api';

describe('Calendar', () => {
  let fixture: ComponentFixture<Calendar>;
  let cal: CalendarService;
  let editor: EditorService;

  beforeEach(async () => {
    const fakeApi: Partial<DreyApi> = {
      getActiveVault: () => Promise.resolve('E:/vault'),
      listVaultFiles: () => Promise.resolve([]),
      readVaultFile: () => Promise.reject(new Error('ENOENT')),
      readVaultFileIfPresent: () => Promise.resolve(null),
      buildDailyNoteContent: () => Promise.resolve('# draft\n'),
    };
    window.dreyApi = fakeApi as DreyApi;

    await TestBed.configureTestingModule({ imports: [Calendar] }).compileComponents();
    fixture = TestBed.createComponent(Calendar);
    cal = TestBed.inject(CalendarService);
    editor = TestBed.inject(EditorService);
    fixture.detectChanges();
  });

  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  it('renders a 42-cell grid and the month label', () => {
    cal.viewYear.set(2026);
    cal.viewMonth.set(8);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.month')?.textContent).toContain('September 2026');
    expect(compiled.querySelectorAll('.mon:not(.second) .day').length).toBe(42);
  });

  it('selects a day and asks the editor to open that daily note', async () => {
    cal.viewYear.set(2026);
    cal.viewMonth.set(8);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const cells = Array.from(compiled.querySelectorAll<HTMLButtonElement>('.mon:not(.second) .day'));
    // Row 0 is Aug 31 + Sep 1..6; index 2 is Sep 2.
    cells[2].click();
    await fixture.whenStable();

    expect(cal.selectedIso()).toBe('2026-09-02');
    expect(editor.openPath()).toBe('daily/2026/09/2026-09-02.md');
    expect(editor.activeIsDraft()).toBe(true);
  });

  it('a day of the second month is selected and opened without moving the shown month', async () => {
    cal.viewYear.set(2026);
    cal.viewMonth.set(8);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    // The page draws the five following months; the panel's width decides how many show (calendar.css).
    expect(compiled.querySelectorAll('.mon.second')).toHaveLength(5);
    expect(compiled.querySelectorAll('.mon.second:first-of-type .day, .mon.second:nth-of-type(2) .day').length).toBe(42);
    expect(Array.from(compiled.querySelectorAll('.mon.second .mon-cap'), (c) => c.textContent?.trim())).toEqual(['October', 'November', 'December', 'January', 'February']);
    // October 2026 starts on a Thursday: row 0 is Sep 28 .. Oct 4; index 4 is Oct 2.
    compiled.querySelector('.mon.second')!.querySelectorAll<HTMLButtonElement>('.day')[4].click();
    await fixture.whenStable();

    expect(cal.selectedIso()).toBe('2026-10-02');
    expect([cal.viewYear(), cal.viewMonth()]).toEqual([2026, 8]);
  });

  it('is one Tab stop, and the arrow and page keys lead the focus through days, weeks and months', async () => {
    cal.setMonth(2026, 0);
    cal.selectedIso.set('2026-01-30');
    document.body.append(fixture.nativeElement as HTMLElement);
    fixture.detectChanges();
    const grid = fixture.nativeElement as HTMLElement;
    const stops = (): (string | undefined)[] => Array.from(grid.querySelectorAll<HTMLElement>('.day[tabindex="0"]'), (day) => day.dataset['iso']);
    const press = async (key: string): Promise<string | undefined> => {
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      await fixture.whenStable();
      return (document.activeElement as HTMLElement).dataset['iso'];
    };
    expect(stops()).toEqual(['2026-01-30']);
    grid.querySelector<HTMLElement>('.day[tabindex="0"]')!.focus();

    expect(await press('PageDown')).toBe('2026-02-28');
    expect([cal.viewYear(), cal.viewMonth()]).toEqual([2026, 1]);
    expect(await press('ArrowRight')).toBe('2026-03-01');
    expect(await press('ArrowUp')).toBe('2026-02-22');
    expect(await press('ArrowLeft')).toBe('2026-02-21');
    expect(await press('ArrowDown')).toBe('2026-02-28');
    expect(await press('PageUp')).toBe('2026-01-28');
    expect(stops()).toEqual(['2026-01-28']);
    expect(cal.selectedIso()).toBe('2026-01-30');
  });

  it('asks for a workspace instead of opening a day when there is none', () => {
    const vault = TestBed.inject(VaultService);
    vault.vaults.set([]);
    vault.registryLoaded.set(true);
    fixture.detectChanges();
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.day')!.click();
    expect(TestBed.inject(WorkspaceService).creating()).toBe(true);
    expect(editor.openPath()).toBeNull();
  });

  it('opens the month/year picker from the header and jumps the shown month', () => {
    cal.viewYear.set(2026);
    cal.viewMonth.set(8);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    compiled.querySelector<HTMLButtonElement>('.month')!.click();
    fixture.detectChanges();

    // Day grid is replaced by twelve month cells; the header now shows the year.
    expect(compiled.querySelectorAll('.month-cell').length).toBe(12);
    expect(compiled.querySelectorAll('.day').length).toBe(0);
    expect(compiled.querySelector('.month')?.textContent).toContain('2026');

    // While the picker is open the ‹ › buttons step the year, and stepping
    // alone must not move the calendar underneath.
    compiled.querySelector<HTMLButtonElement>('[aria-label="Previous year"]')!.click();
    fixture.detectChanges();
    expect(compiled.querySelector('.month')?.textContent).toContain('2025');
    expect(cal.viewYear()).toBe(2026);

    // Picking a month commits year + month and returns to the day grid.
    const cells = compiled.querySelectorAll<HTMLButtonElement>('.month-cell');
    cells[2].click();
    fixture.detectChanges();
    expect([cal.viewYear(), cal.viewMonth()]).toEqual([2025, 2]);
    expect(compiled.querySelector('.month')?.textContent).toContain('March 2025');
    expect(compiled.querySelectorAll('.mon:not(.second) .day').length).toBe(42);
  });

  it('Today jumps back to the current month and opens today\'s daily note', async () => {
    cal.viewYear.set(2020);
    cal.viewMonth.set(0);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    const today = compiled.querySelector<HTMLButtonElement>(
      '[aria-label="Open today\'s daily note"]',
    )!;
    expect(today.title).toBe('Today');
    today.click();
    await fixture.whenStable();

    const now = new Date();
    expect([cal.viewYear(), cal.viewMonth()]).toEqual([now.getFullYear(), now.getMonth()]);
    expect(editor.openPath()).toMatch(/^daily\/\d{4}\/\d{2}\/\d{4}-\d{2}-\d{2}\.md$/);
  });

  it('closes the picker on Escape without changing the shown month', () => {
    cal.viewYear.set(2026);
    cal.viewMonth.set(8);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    compiled.querySelector<HTMLButtonElement>('.month')!.click();
    fixture.detectChanges();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();

    expect(compiled.querySelectorAll('.month-cell').length).toBe(0);
    expect([cal.viewYear(), cal.viewMonth()]).toEqual([2026, 8]);
  });

  // D-215: the dot hangs off the number's own box, so it cannot be drawn over the digits.
  it('places the note dot under the number\'s box, never over it', () => {
    cal.viewYear.set(2026);
    cal.viewMonth.set(8);
    const vault = TestBed.inject(VaultService) as unknown as {
      activeVaultId: { set(id: string): void };
      trees: { set(trees: Record<string, unknown[]>): void };
    };
    vault.activeVaultId.set('v');
    vault.trees.set({
      v: [{ type: 'file', name: '2026-09-02.md', relativePath: 'daily/2026/09/2026-09-02.md' }],
    });
    fixture.detectChanges();

    const dot = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.day .dot')!;
    const num = dot.parentElement!;
    expect(num.classList.contains('num')).toBe(true);
    expect(num.textContent?.trim()).toBe('2');

    // The number's box is as tall as its text, and the dot starts where it ends.
    expect(getComputedStyle(num).lineHeight).toBe('1');
    expect(getComputedStyle(dot).position).toBe('absolute');
    expect(getComputedStyle(dot).top).toBe('100%');
  });
});
