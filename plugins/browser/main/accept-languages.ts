/**
 * The browser plugin's `Accept-Language` (D-126). Chromium's UI language is
 * pinned to en-GB, which would also make its default `Accept-Language`
 * English; web pages should still come in the user's language, so the
 * plugin's session sends the OS's preferred languages instead.
 */

/** A comma-separated list for `session.setUserAgent`; `null` = keep Chromium's own. */
export function acceptLanguagesOf(preferred: readonly string[]): string | null {
  const seen: string[] = [];
  for (const raw of preferred) {
    const tag = raw.trim();
    if (tag !== '' && !seen.includes(tag)) {
      seen.push(tag);
    }
  }
  return seen.length === 0 ? null : seen.join(',');
}
