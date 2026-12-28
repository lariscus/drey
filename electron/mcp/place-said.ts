/**
 * The folder and the branch a program says it works in. The stdio bridge sends them with every request
 * (`stdio-bridge.ts`); a program that speaks HTTP itself may, and most do not. A header holds plain ASCII, so both come
 * percent-encoded.
 */
import type { IncomingHttpHeaders } from 'node:http';

export interface PlaceSaid {
  readonly folder: string | null;
  readonly branch: string | null;
}

export const placeSaid = (headers: IncomingHttpHeaders): PlaceSaid => ({
  folder: oneLine(headers['x-drey-folder']),
  branch: oneLine(headers['x-drey-branch']),
});

/** The text of a header; null for none, for one that is not percent-encoded text, and for one that would not stay one line on a card. */
function oneLine(header: string | string[] | undefined): string | null {
  if (typeof header !== 'string') {
    return null;
  }
  try {
    const text = decodeURIComponent(header).trim();
    return text === '' || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(text) ? null : text;
  } catch {
    return null;
  }
}
