/**
 * A target's plain line (SDK 1.64: an engine event such as *Paul started T-0004 · position 1 of 3*)
 * as a quiet step row of board *Transcript* A (req-452): an icon, the verb, the ticket as the target,
 * what follows the ` · ` as the muted meta. Pure.
 */

export interface EngineStep {
  /** The words before the ticket (*Paul started*), or the whole head when it names no ticket. */
  readonly name: string;
  readonly icon: string;
  readonly target?: string;
  readonly meta?: string;
}

/** The first ticket id in the head (`T-0004`, `t-4`), a preposition before it dropped, the words after it kept. */
const TICKET = /^(.*?)\s+(?:(?:on|for|to|in)\s+)?([A-Za-z]+-\d+)\s*(.*)$/;

/** The row's icon by what happened (the host's set, as for `ui.icon`). */
function iconOf(head: string): string {
  const words = head.toLowerCase();
  if (/\b(failed|blocked|stopped|refused)\b/.test(words)) {
    return 'circle-alert';
  }
  if (/\b(started|resumed|released)\b/.test(words)) {
    return 'play';
  }
  if (/\b(handed|moved|sent|passed)\b/.test(words)) {
    return 'arrow-right';
  }
  return 'circle-check';
}

export function engineStep(text: string): EngineStep {
  const cut = text.indexOf(' · ');
  const head = (cut < 0 ? text : text.slice(0, cut)).trim();
  const meta = cut < 0 ? '' : text.slice(cut + 3).trim();
  const match = TICKET.exec(head);
  if (match === null || match[1] === '') {
    return { name: head, icon: iconOf(head), ...(meta !== '' ? { meta } : {}) };
  }
  const rest = [match[3]!.trim(), meta].filter((part) => part !== '').join(' · ');
  return { name: match[1]!.trim(), icon: iconOf(head), target: match[2]!, ...(rest !== '' ? { meta: rest } : {}) };
}
