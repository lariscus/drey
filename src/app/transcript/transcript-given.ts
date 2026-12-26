// i18n: catalog
/**
 * What an answer was given besides the conversation (ADR-0166): one quiet line, *Given 2 memories*, that opens to the
 * lines as they stood in the prompt, each with where it comes from. It reads like the turn's own line.
 */
import type { TranscriptEntry } from '../../../shared/plugin-api/renderer';
import type { ActivityNodeContext } from './transcript-activity-node';
import { el } from './transcript-dom';
import { chevron } from './transcript-parts';

export function givenNode(ctx: Pick<ActivityNodeContext, 'deps' | 'markdown' | 'fold'>, entry: Extract<TranscriptEntry, { kind: 'given' }>): HTMLElement {
  const label = el('span', 'tx-turn-label', entry.label);
  if (entry.items.length === 0) {
    const line = el('div', 'tx-given-none');
    line.append(label);
    return line;
  }
  const summary = el('summary', 'tx-turn-head');
  summary.append(chevron(ctx.deps), label);
  const body = el('div', 'tx-given');
  for (const { text, from } of entry.items) {
    const words = ctx.markdown(text);
    words.classList.add('tx-given-text');
    body.append(words, el('div', 'tx-given-from', from));
  }
  return ctx.fold(entry.key, false, summary, body, 'tx-turn');
}
