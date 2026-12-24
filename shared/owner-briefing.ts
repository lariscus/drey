/**
 * req-834, req-835: the one rule for every text the crew and Pia address to the owner — an owner task, a question, a
 * decision he must confirm, a finding, a run's closing summary, Pia's questions and cards. The owner's bar
 * (2026-12-11): written as a tech lead briefs an architect who runs many projects and knows little of this one.
 * req-829's review pass said it first (`plugins/assistant/shared/review-handover.ts`); this is that wording made
 * general, and the review pass reads it from here.
 *
 * One text, three ways in: imported where a prompt is built in code (the review hand-over, the cut's owner tasks
 * and questions), and the placeholder `{{owner-briefing}}` in a prompt file (the engine's language discipline, Pia's
 * `mission.md`), expanded by `expandFragments` and the discipline loader. No em dashes: Pia's mission forbids them
 * in what she writes, and the rule must not teach the opposite. Pure. req-842: the text is the prompt library's
 * `OWNER_WRITING` (`packages/workspace/src/prompts/`); a host swaps it for the owner's layers at its last step.
 */
import { OWNER_WRITING } from '../packages/workspace/src/prompts/owner-writing';
import { PLAIN_WRITING } from '../packages/workspace/src/prompts/plain-writing';

/**
 * req-973: the plain-writing rule, a shipped default of its own that follows the owner rule wherever
 * it rides; re-exported for a prompt that names it (the note voice) and for a spec that checks a text against it.
 */
export { PLAIN_WRITING, PLAIN_WRITING_NAME } from '../packages/workspace/src/prompts/plain-writing';

/** The placeholder a prompt file names the rule by. */
export const OWNER_BRIEFING_PLACEHOLDER = '{{owner-briefing}}';

/**
 * The rule, one paragraph (req-835); since req-842 the shipped default `owner-writing` of the prompt layers. Since
 * req-973 it is followed by the shipped default `plain-writing`, after one space: two byte ranges that
 * never overlap, so a host swaps each for its own layers.
 */
export const OWNER_BRIEFING = `${OWNER_WRITING.text} ${PLAIN_WRITING.text}`;

/**
 * The owner rule alone, without plain writing: for a prompt whose call carries plain writing elsewhere already (a
 * review pass's hand-over, a run brief's language discipline), so plain writing rides once (req-973).
 */
export const OWNER_RULE_ONLY = OWNER_WRITING.text;

/** A prompt text with the placeholder replaced by the rule. */
export function expandOwnerBriefing(text: string): string {
  return text.replaceAll(OWNER_BRIEFING_PLACEHOLDER, OWNER_BRIEFING);
}
