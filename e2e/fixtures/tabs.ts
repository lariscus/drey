/**
 * The tab strips. Since req-766 (milestone 667) the document area's centre draws its tabs in the band
 * (`app-band-bar`); a pane docked into a dock keeps its own `app-tab-bar`. The band draws the open
 * document twice -- its place in the strip, hidden (`.away`), and the card over it -- so a tab is matched once by
 * leaving `.away` out. `suffix` continues the tab's selector (`.active`, ` .dirty`, `[title*="daily"] .close`),
 * `within` scopes both strips (`.main-pane`).
 */
export function tabSelector(suffix = '', within = ''): string {
  const scope = within === '' ? '' : `${within} `;
  return `${scope}app-band-bar .tab:not(.away)${suffix}, ${scope}app-tab-bar .tab${suffix}`;
}

/** Both tab strips, the band and a docked pane's bar; `suffix` continues the strip's selector (` .ctx-menu`). */
export function stripSelector(suffix = '', within = ''): string {
  const scope = within === '' ? '' : `${within} `;
  return `${scope}app-band-bar${suffix}, ${scope}app-tab-bar${suffix}`;
}
