/** Whether bytes are UTF-8, and the refusal to write over a file that is not. No Node module: code behind a file port asks it too. */

/** Nothing was written: the file on disk is not UTF-8. */
export class OtherEncodingError extends Error {
  readonly code = 'other_encoding';

  constructor(message = 'the file is not UTF-8 text, and writing it would lose letters') {
    super(message);
    this.name = 'OtherEncodingError';
  }
}

export function isOtherEncoding(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'other_encoding';
}

export function isUtf8Bytes(bytes: Uint8Array): boolean {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}
