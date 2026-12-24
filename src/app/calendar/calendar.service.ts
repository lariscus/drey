import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { dailyDateFromPath } from '../../../shared/daily';
import { monthGrid } from '../../../shared/month-grid';
import { formatDate } from '../../../shared/timestamp';
import { VaultFileEntry } from '../../../shared/ipc-api';
import { SettingsService } from '../services/settings.service';
import { VaultService } from '../vault';

/** One cell in the mini-calendar grid. */
export interface CalendarDay {
  /** `YYYY-MM-DD`. */
  readonly iso: string;
  readonly dayOfMonth: number;
  /** False for the leading/trailing days that belong to the adjacent month. */
  readonly inMonth: boolean;
  readonly isToday: boolean;
  readonly isSelected: boolean;
  readonly hasNote: boolean;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** Abbreviated month names for the month/year picker grid. */
export const MONTH_SHORT_NAMES = MONTH_NAMES.map((m) => m.slice(0, 3));

/** Monday-first weekday initials, matching the prototype's grid. */
export const WEEKDAY_INITIALS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/**
 * View state for the sidebar mini-calendar: which month is shown and which
 * day is selected. Opening a day's note is not done here -- the `Calendar`
 * component calls `EditorService.openDailyNote()` -- this service only owns
 * the calendar's own state plus the "does this day have a note?" lookup,
 * derived from the vault file tree under the configured daily folder
 * (`<daily.dir>/<year>/<month>/YYYY-MM-DD.md`, or a legacy flat
 * `<daily.dir>/YYYY-MM-DD.md`).
 */
/** How many months after the shown one the calendar can draw when the panel is wide enough (req-430). */
export const MAX_FOLLOWING_MONTHS = 5;

@Injectable({ providedIn: 'root' })
export class CalendarService {
  private readonly vault = inject(VaultService);
  private readonly settings = inject(SettingsService);

  /** Follows the day: see {@link catchUp}. */
  private readonly today = signal(new Date());
  private dayTimer: ReturnType<typeof setTimeout> | undefined;

  readonly viewYear = signal(this.today().getFullYear());
  readonly viewMonth = signal(this.today().getMonth()); // 0-11
  readonly selectedIso = signal<string>(formatDate(this.today()));

  /** Year/month of the real "today", for highlighting in the picker grid. */
  readonly todayYear = computed(() => this.today().getFullYear());
  readonly todayMonth = computed(() => this.today().getMonth());

  constructor() {
    // A sleeping computer misses timers, so the focus looks again.
    const onFocus = (): void => this.catchUp();
    window.addEventListener('focus', onFocus);
    this.awaitNextDay();
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('focus', onFocus);
      clearTimeout(this.dayTimer);
    });
  }

  readonly monthLabel = computed(() => `${MONTH_NAMES[this.viewMonth()]} ${this.viewYear()}`);

  /**
   * Set of `YYYY-MM-DD` for which a daily note exists in the notes folder or
   * the open project (ADR-0149), under the configured daily folder of each. Walks the whole tree and lets
   * `dailyDateFromPath` (anchored on the configured root) pick the matches,
   * so both the nested `<dir>/<year>/<month>/` layout and any legacy flat
   * files inside the folder are counted -- and a nested folder root
   * (`meta/journal`) works too. Reads `dailyDir()` inside the computed so
   * the dots follow a Settings save even without a tree change.
   */
  private readonly noteDates = computed<ReadonlySet<string>>(() => {
    const dates = new Set<string>();
    const walk = (entries: readonly VaultFileEntry[], dir: string): void => {
      for (const entry of entries) {
        if (entry.type === 'directory') {
          walk(entry.children ?? [], dir);
        } else {
          const date = dailyDateFromPath(entry.relativePath, dir);
          if (date) {
            dates.add(date);
          }
        }
      }
    };
    const trees = this.vault.trees();
    for (const { vaultId, dir } of this.vault.dailyFolders(this.settings.dailyDir())) {
      walk(trees[vaultId] ?? [], dir);
    }
    return dates;
  });

  /** The shown month's six weeks. */
  readonly weeks = computed<CalendarDay[][]>(() =>
    this.weeksOf(this.viewYear(), this.viewMonth()),
  );

  /**
   * The months after the shown one (req-430): the grids a wide panel draws beside it. The page
   * renders {@link MAX_FOLLOWING_MONTHS} of them and the panel's width decides how many are
   * visible (calendar.css), so the count never has to be measured in code.
   */
  readonly following = computed<{ readonly name: string; readonly weeks: CalendarDay[][] }[]>(() =>
    Array.from({ length: MAX_FOLLOWING_MONTHS }, (_, i) => {
      const index = this.viewMonth() + 1 + i;
      const year = this.viewYear() + Math.floor(index / 12);
      const month = index % 12;
      return { name: MONTH_NAMES[month], weeks: this.weeksOf(year, month) };
    }),
  );

  /** The day the Tab key lands on: the selected one, else today, else the first, whichever the shown month holds. */
  readonly tabDay = computed<string>(() => {
    const days = this.weeks().flat().filter((day) => day.inMonth);
    return (days.find((day) => day.isSelected) ?? days.find((day) => day.isToday) ?? days[0]!).iso;
  });

  readonly monthName = computed(() => MONTH_NAMES[this.viewMonth()]);

  private weeksOf(year: number, month: number): CalendarDay[][] {
    const todayIso = formatDate(this.today());
    const selected = this.selectedIso();
    const notes = this.noteDates();
    return monthGrid(year, month).map((week) =>
      week.map((day) => ({
        ...day,
        isToday: day.iso === todayIso,
        isSelected: day.iso === selected,
        hasNote: notes.has(day.iso),
      })),
    );
  }

  /** One timer, to just after the next local midnight. */
  private awaitNextDay(): void {
    clearTimeout(this.dayTimer);
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    this.dayTimer = setTimeout(() => this.catchUp(), next.getTime() - now.getTime() + 1000);
  }

  /**
   * Moves "today" to the clock's day. A selection still on the old day goes
   * along, with the month it is shown in; a picked day stays where it is.
   */
  private catchUp(): void {
    const before = this.today();
    const now = new Date();
    this.awaitNextDay();
    if (formatDate(now) === formatDate(before)) {
      return;
    }
    if (this.selectedIso() === formatDate(before)) {
      this.selectedIso.set(formatDate(now));
      if (this.viewYear() === before.getFullYear() && this.viewMonth() === before.getMonth()) {
        this.setMonth(now.getFullYear(), now.getMonth());
      }
    }
    this.today.set(now);
  }

  prevMonth(): void {
    const m = this.viewMonth();
    if (m === 0) {
      this.viewMonth.set(11);
      this.viewYear.update((y) => y - 1);
    } else {
      this.viewMonth.set(m - 1);
    }
  }

  nextMonth(): void {
    const m = this.viewMonth();
    if (m === 11) {
      this.viewMonth.set(0);
      this.viewYear.update((y) => y + 1);
    } else {
      this.viewMonth.set(m + 1);
    }
  }

  /** Jump the shown month directly, e.g. from the month/year picker. */
  setMonth(year: number, month: number): void {
    this.viewYear.set(year);
    this.viewMonth.set(month);
  }

  /** Select a day without moving the shown month (a day of the second grid). */
  selectInView(dayIso: string): void {
    this.selectedIso.set(dayIso);
  }

  select(dayIso: string): void {
    this.selectedIso.set(dayIso);
    const [y, m] = dayIso.split('-').map(Number);
    this.viewYear.set(y);
    this.viewMonth.set(m - 1);
  }
}
