import { findingOf, type Finding } from './findings';
import { saysSentence, textsOnPage } from './page-sentences';
import type { PlannedAsk } from './planned-change';
import { isUnread, type ReadPage } from './weave';

/**
 * Holds the sentences of the `asks` lines against the pages. `all` names every architecture page of the project; null
 * when the caller does not know them, and then nobody can say that a sentence is missing.
 */
export function askFindings(asks: readonly PlannedAsk[], pageOf: ReadPage, all: readonly string[] | null): readonly Finding[] {
  const kept = new Map<string, readonly string[]>();
  const textsOf = (path: string, page: string): readonly string[] => {
    const texts = kept.get(path) ?? textsOnPage(page);
    kept.set(path, texts);
    return texts;
  };
  const quoted = ({ sentence, page, line }: PlannedAsk): readonly Finding[] => {
    const now = pageOf(page);
    if (now === null) {
      return [findingOf('no_page', line, { name: page })];
    }
    if (isUnread(now)) {
      return [findingOf('page_unread', line, { name: page, other: now.unread })];
    }
    return saysSentence(textsOf(page, now), sentence) ? [] : [findingOf('sentence_not_there', line, { name: sentence, other: page })];
  };
  const missing = ({ sentence, line }: PlannedAsk): readonly Finding[] => {
    const pages = (all ?? []).map((path) => ({ path, now: pageOf(path) }));
    const saying = pages.find(({ path, now }) => typeof now === 'string' && saysSentence(textsOf(path, now), sentence));
    if (saying !== undefined) {
      return [findingOf('sentence_there', line, { name: sentence, other: saying.path })];
    }
    const unread = pages.filter(({ now }) => typeof now !== 'string').map(({ path }) => path);
    return all !== null && unread.length === 0 ? [] : [findingOf('sentence_not_looked_up', line, { name: sentence, other: unread.join(', ') })];
  };
  return asks.flatMap((ask) => (ask.says === 'false' ? quoted(ask) : missing(ask)));
}
