/** The day of a press, `Dec 27`; the year only when it is not this one. */
export function pressDay(locale: string, at: number, now: Date = new Date()): string {
  const date = new Date(at);
  const year = date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' as const };
  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', ...year }).format(date);
}

/** The time of a press today, the day of an earlier one. */
export function pressMoment(locale: string, at: number, now: Date = new Date()): string {
  const date = new Date(at);
  return date.toDateString() === now.toDateString()
    ? new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date)
    : pressDay(locale, at, now);
}

/** Whether every source is a site or the web search; `search` is the name the web search is noted by. A marked folder or an outside tool is not. */
export const onlyFromTheWeb = (sources: readonly string[], search: string): boolean =>
  sources.every((source) => source === search || source === 'web' || /^[a-z0-9.-]+\.[a-z]{2,}(:\d+)?$/i.test(source));
