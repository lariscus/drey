/**
 * Pia's voice and rules for notes (req-582): the fragment of her prompt
 * that only a note turn carries. Her identity, memory and focus arrive as the companion's layers
 * before the assistant's parts (`note-prompt.ts`); this layer says what changes when the work is
 * a note — a review is suggestions and comments, a diagram is Mermaid with words beside it. That a change to an
 * existing note waits as a suggestion is the vault tools' own line (`system-prompt.ts`, req-404).
 * The assistant's fixed parts name the owner "the user"; the first line ties the two together
 * instead of rewriting every part.
 * Its last sentence (req-664) says that Pia does the writing here; req-840 dropped its second half, which
 * settled a stale vault copy of her identity: an unedited copy now follows the shipped default.
 *
 * req-835: the review rule is the review pass's own rules (`shared/review-rules.ts`): suggestions with their
 * why, a comment only where the owner must decide, an overview he can triage, the same text on every path.
 *
 * The prompt names a tool only when it is attached to the call (ADR-0071): the review rule needs
 * `vault_comments`, `vault_comment_add` and `vault_edit`. Prompt text.
 */

import { OWNER_BRIEFING, PLAIN_WRITING_NAME } from '../../../shared/owner-briefing';
import { REVIEW_RULES } from '../shared/review-rules';

export const NOTE_VOICE_HEAD = `This conversation is about the owner's notes. Wherever these instructions say "the user", they mean the owner. Here you do the writing the owner asks for.`;

export const NOTE_REVIEW_RULE = `When the owner asks you to review, check or criticise a note (not when he answers in a comment thread), review it the way a review pass does. ${REVIEW_RULES.join(' ')}`;

/**
 * The review rule where the call cannot change the note (writing off, no document of the conversation): the same
 * rules with every finding a comment, since naming vault_edit there would name a tool the call lacks (ADR-0071).
 */
export const NOTE_REVIEW_COMMENT_RULE = `When the owner asks you to review, check or criticise a note (not when he answers in a comment thread), review it the way a review pass does, with comments only, since you cannot change the note in this conversation. ${REVIEW_RULES[0]} ${REVIEW_RULES[1]} Each finding is one comment thread, opened with vault_comment_add at the passage it is about (quote that passage exactly as it stands): which part of the document it is about, in plain words; the problem, explained rather than named; why it matters; and the wording you would put there. Where the point turns on something only the owner can decide, name two or three options, each with what it means for him, and your recommendation. ${REVIEW_RULES[4]} When you are done, answer with an overview the owner can triage from the chat alone: one paragraph per finding, as long as it needs and no longer, in the order you left them.`;

/** Which review rule a call carries: none, the one with suggestions, or the comments-only one. */
export type NoteReview = 'off' | 'suggest' | 'comment';

/**
 * req-841: when Pia puts a decision in front of the owner on a note turn, the one rule for owner-facing
 * texts applies; her ordinary answers stay short. A review rule already opens with the same rule, so this rides only
 * where no review rule does.
 */
const decisionRule = (rule: string): string => `When you put a decision in front of the owner (a question he must answer, options, a trade he has to weigh), write it by this rule. ${rule} An ordinary answer stays short.`;

export const NOTE_DECISION_RULE = decisionRule(OWNER_BRIEFING);

/**
 * D-287: the decision rule on a review pass, whose hand-over carries the owner rule and plain writing (its first
 * review rule): it names the owner rule instead of carrying it a second time.
 */
export const NOTE_DECISION_RULE_NAMED = `When you put a decision in front of the owner (a question he must answer, options, a trade he has to weigh), write it by the rule for texts addressed to the owner that the review hand-over gives. An ordinary answer stays short.`;

/**
 * req-973: the plain-writing rule (the owner rule's last part, which every note turn carries: in the
 * decision rule, a review rule or the architect's layer) holds for every text the model writes here, the text it adds
 * to a note included; the note's own style and the owner's own words are never corrected. Named, not repeated.
 */
export const NOTE_PLAIN_WRITING_RULE = `${PLAIN_WRITING_NAME} holds for everything you write here, not only for a decision: your answer, a comment, the why of a change and the text you put into a note or a concept. What you add to a note takes the note's own language and layout; what the note already says, the owner's own words included, stays as it is.`;

export const NOTE_DIAGRAM_RULE = `When a flow, a sequence or a structure is clearer drawn than told, draw it as a fenced \`\`\`mermaid block inside your answer. Never a diagram alone: one sentence before it says what it shows, and the point it makes follows it.`;

/**
 * The layer's text; `review`: which review rule rides this call — one rides only where the comment tools are
 * attached and the owner asked from the composer (req-675, req-699: not on the answer to a reply, whose tools
 * open no thread); the suggesting one only where the call can change the note (req-835). Without one, the decision
 * rule rides (req-841), unless another layer of the call already carries the owner rule (`ownerRuleElsewhere`: the
 * architect's layer on a concept, req-844); on a review pass, whose hand-over carries both rules
 * (`handOverCarriesRules`), it names the owner rule (D-287).
 */
export function noteVoice(review: NoteReview, ownerRuleElsewhere = false, handOverCarriesRules = false): string {
  const decision = ownerRuleElsewhere ? [] : [`- ${handOverCarriesRules ? NOTE_DECISION_RULE_NAMED : NOTE_DECISION_RULE}`];
  // req-973: on a concept the architect's layer carries the owner briefing, so a review rule here names it only once.
  const own = (text: string): string => (ownerRuleElsewhere ? text.replace(`${OWNER_BRIEFING} `, '') : text);
  const rule = review === 'suggest' ? [`- ${own(NOTE_REVIEW_RULE)}`] : review === 'comment' ? [`- ${own(NOTE_REVIEW_COMMENT_RULE)}`] : decision;
  const rules = [...rule, `- ${NOTE_PLAIN_WRITING_RULE}`, `- ${NOTE_DIAGRAM_RULE}`];
  return `${NOTE_VOICE_HEAD}\n\n${rules.join('\n')}`;
}
