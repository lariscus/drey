import * as os from 'node:os';

/** The OS account's name; the comment's `author` when the owner writes one. */
export function ownerName(): string {
  try {
    return os.userInfo().username;
  } catch {
    return '';
  }
}
