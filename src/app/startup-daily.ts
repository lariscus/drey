/** What decides at start whether the daily note opens (req-109 fallback; D-332). */
export interface StartupDailyInput {
  /** The session came back with tabs. */
  readonly restored: boolean;
  /** How many files the launch opened from the operating system. */
  readonly openedFromOs: number;
  /** The tabs the panes show now. */
  readonly shownTabs: ReadonlySet<string>;
  /** The keys of the open documents. */
  readonly openKeys: readonly string[];
  /** Settings: open the daily note on startup. */
  readonly enabled: boolean;
}

/**
 * Whether the daily note opens at start: only when nothing else stands in front. A restored session, a file the
 * launch opened, and a tab he opened while the window came back (D-332: after a renderer reload) all keep the front.
 */
export function opensDailyNote(input: StartupDailyInput): boolean {
  const openedMeanwhile = !input.restored && input.openKeys.some((key) => input.shownTabs.has(key));
  return input.enabled && !input.restored && input.openedFromOs === 0 && !openedMeanwhile;
}
