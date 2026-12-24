/**
 * What a program may say about links and the clipboard in its output, read for the terminal seam. Output is not
 * trusted: a log file or a server at the other end of ssh writes it too.
 */

/** A program puts no more than this on the clipboard, in the characters of its base64 (1 MB of text). */
const LONGEST_WRITE = Math.ceil((1024 * 1024) / 3) * 4;

/** The target of a link a program marks itself (OSC 8). */
export interface MarkedLink {
  /** The address as it opens, normalised, so what is shown is what opens. */
  readonly href: string;
  /** Where it leads, whatever stands before it in the address. */
  readonly host: string;
}

/** Only `http` and `https` lead anywhere: never a file, never the protocol of a program. */
export function markedLink(uri: string): MarkedLink | null {
  const url = URL.canParse(uri) ? new URL(uri) : null;
  return url !== null && (url.protocol === 'http:' || url.protocol === 'https:') ? { href: url.href, host: url.host } : null;
}

/**
 * The text of an OSC 52 sequence (`<targets>;<base64>`) that writes to the clipboard, null for everything else: the
 * question what is on it (`?`) gets no answer, and an empty or broken text does not clear it; more than 1 MB is
 * no text a reader could judge.
 */
export function clipboardWrite(data: string): string | null {
  const at = data.indexOf(';');
  const targets = data.slice(0, at);
  const encoded = data.slice(at + 1);
  if (at === -1 || encoded.length > LONGEST_WRITE || encoded === '?' || (targets !== '' && !/[cs]/.test(targets))) {
    return null;
  }
  try {
    const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes) || null;
  } catch {
    return null;
  }
}
