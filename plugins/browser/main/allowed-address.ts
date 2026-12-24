/**
 * Which addresses a browser tab loads: web pages and `about:` pages (ADR-0042). One rule for every way in: the
 * address main is asked to load, a page's own navigation and a redirect.
 */
export function isAllowedAddress(url: string): boolean {
  return /^(https?:|about:)/i.test(url);
}

/** Chromium's built-in PDF viewer: it shows a document in a frame of its own origin. */
const PDF_VIEWER = 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/';

/**
 * The same for a navigation inside the page. A frame below the main one may also hold what the page made itself
 * (`blob:`, `data:`) and the PDF viewer; files, plugin pages, vault files and other programs' addresses it may not.
 */
export function isAllowedNavigation(details: { readonly url: string; readonly isMainFrame: boolean }): boolean {
  return isAllowedAddress(details.url) || (!details.isMainFrame && (/^(blob|data):/i.test(details.url) || details.url.startsWith(PDF_VIEWER)));
}
