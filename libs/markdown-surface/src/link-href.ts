/**
 * What a link in the text opens, from the way it is written. `target` is the
 * target of a `[label](target)` or `[ref]: target` and taken as it stands,
 * without the `<...>` around it. `address` is an address written on its own:
 * there `www.` means the web and `name@host` a mail.
 */
export function linkHref(raw: string, written: 'target' | 'address'): string {
  const text = raw.trim();
  const href = (/^<[^\n]*>$/.test(text) ? text.slice(1, -1) : text).trim();
  if (written === 'target' || /^[a-z][a-z0-9+.-]*:/i.test(href)) {
    return href;
  }
  if (/^www\./i.test(href)) {
    return `https://${href}`;
  }
  return /^[^\s@/]+@[^\s@/]+$/.test(href) ? `mailto:${href}` : href;
}
