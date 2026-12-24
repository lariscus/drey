import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  Injector,
  TemplateRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
// eslint-disable-next-line drey/module-barrel -- through the barrel this import closes a runtime ring (check-cycles)
import { PanelHeaderActionsStore } from '../dock/panel-header-actions';
import {
  CalendarDay,
  CalendarService,
  MONTH_SHORT_NAMES,
  WEEKDAY_INITIALS,
} from './calendar.service';
import { formatDate } from '../../../shared/timestamp';
import { dayForKey } from './calendar-keys';
import { EditorService } from '../services/editor.service';
import { WorkspaceService } from '../workspace';
import { Icon } from '../icons/icon';

/**
 * Sidebar mini-calendar. View state (shown month, selected day) lives in
 * `CalendarService`; clicking a day selects it and opens that day's daily
 * note via `EditorService.openDailyNote()` -- which opens the existing file
 * or, for a day with no note yet, an unsaved draft that only hits disk once
 * the user types and saves.
 *
 * Clicking the header label swaps the day grid for a month/year picker
 * instead of opening a second popover: the existing ‹ › buttons then step
 * the year, so there is only ever one set of controls on screen. The picker
 * browses a year of its own (`pickerYear`) and only commits to the shown
 * month once a month cell is clicked -- paging through years does not move
 * the calendar underneath.
 */
@Component({
  selector: 'app-calendar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, NgTemplateOutlet],
  templateUrl: './calendar.html',
  styleUrl: './calendar.css',
})
export class Calendar {
  protected readonly cal = inject(CalendarService);
  private readonly editor = inject(EditorService);
  private readonly workspaces = inject(WorkspaceService);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly headerStore = inject(PanelHeaderActionsStore);

  /**
   * The widget id of the dock panel hosting this calendar, or null when it
   * stands alone. Set, the month row is not rendered here: it is registered
   * as that panel's header content, so the expanded panel shows the
   * month/year dropdown where other panels show their title.
   */
  readonly frameId = input<string | null>(null);
  private readonly headTpl = viewChild.required<TemplateRef<unknown>>('headTpl');

  constructor() {
    effect((onCleanup) => {
      const id = this.frameId();
      if (id === null) {
        return;
      }
      const tpl = this.headTpl();
      this.headerStore.set(id, tpl);
      onCleanup(() => this.headerStore.clear(id, tpl));
    });
  }

  protected readonly weekdays = WEEKDAY_INITIALS;
  protected readonly months = MONTH_SHORT_NAMES;

  /** The day the arrow keys stand on; null until they are used, and again once another month is shown. */
  private readonly keyDay = signal<string | null>(null);
  /** The grid is one Tab stop: this day of the shown month. */
  protected readonly tabDay = computed(() => {
    const day = this.keyDay();
    return day !== null && this.cal.weeks().some((week) => week.some((d) => d.iso === day && d.inMonth)) ? day : this.cal.tabDay();
  });

  protected readonly pickerOpen = signal(false);
  protected readonly pickerYear = signal(this.cal.viewYear());

  protected readonly headLabel = computed(() =>
    this.pickerOpen() ? String(this.pickerYear()) : this.cal.monthLabel(),
  );
  protected readonly stepUnit = computed(() => (this.pickerOpen() ? 'year' : 'month'));

  protected onDayClick(day: CalendarDay, second = false): void {
    if (this.workspaces.askWhenMissing()) {
      return;
    }
    this.keyDay.set(null);
    if (second && day.inMonth) {
      this.cal.selectInView(day.iso);
    } else {
      this.cal.select(day.iso);
    }
    void this.editor.openDailyNote(day.iso);
  }

  /** Arrows move by day and week, Page Up and Page Down by month; Enter is the day button's own click. */
  protected onGridKey(event: KeyboardEvent): void {
    const from = (event.target as HTMLElement).dataset['iso'];
    if (from === undefined || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) {
      return;
    }
    const to = dayForKey(from, event.key);
    if (to === null) {
      return;
    }
    event.preventDefault();
    this.keyDay.set(to);
    const [year, month] = to.split('-').map(Number) as [number, number];
    this.cal.setMonth(year, month - 1);
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(`.mon:not(.second) [data-iso="${to}"]`)?.focus(), { injector: this.injector });
  }

  /**
   * The Today button: jump the grid back to the current month, select
   * today and open its daily note -- the one-click way to the daily note
   * from anywhere in the calendar.
   */
  protected onToday(): void {
    if (this.workspaces.askWhenMissing()) {
      return;
    }
    const now = new Date();
    this.pickerOpen.set(false);
    this.cal.setMonth(now.getFullYear(), now.getMonth());
    const iso = formatDate(now);
    this.cal.select(iso);
    void this.editor.openDailyNote(iso);
  }

  protected togglePicker(): void {
    if (this.pickerOpen()) {
      this.pickerOpen.set(false);
      return;
    }
    this.pickerYear.set(this.cal.viewYear());
    this.pickerOpen.set(true);
  }

  protected onPrev(): void {
    if (this.pickerOpen()) {
      this.pickerYear.update((y) => y - 1);
    } else {
      this.cal.prevMonth();
    }
  }

  protected onNext(): void {
    if (this.pickerOpen()) {
      this.pickerYear.update((y) => y + 1);
    } else {
      this.cal.nextMonth();
    }
  }

  protected onMonthClick(month: number): void {
    this.cal.setMonth(this.pickerYear(), month);
    this.pickerOpen.set(false);
  }

  protected isShownMonth(month: number): boolean {
    return this.pickerYear() === this.cal.viewYear() && month === this.cal.viewMonth();
  }

  protected isCurrentMonth(month: number): boolean {
    return this.pickerYear() === this.cal.todayYear() && month === this.cal.todayMonth();
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    this.pickerOpen.set(false);
  }
}
