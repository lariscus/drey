/**
 * The rules for writing about and into notes (req-582). They say nothing about who answers: the companion, the
 * assistant, the architect of a concept and a reviewer each stand first in the prompt with a text of their own, and
 * these rules hold for all of them. A review is suggestions and comments, a diagram is Mermaid with words beside it.
 * Which change is written and which waits is the vault tools' own line (`system-prompt.ts`, ADR-0174).
 *
 * req-835: the review rule is the review pass's own rules (`shared/review-rules.ts`): suggestions with their
 * why, a comment only where the owner must decide, an overview he can triage, the same text on every path.
 *
 * The prompt names a tool only when it is attached to the call (ADR-0071): the review rule needs
 * `vault_comments`, `vault_comment_add` and `vault_propose`. Prompt text.
 */

import { OWNER_BRIEFING, PLAIN_WRITING_NAME } from '../../../shared/owner-briefing';
import { REVIEW_RULES, reviewRules } from '../shared/review-rules';

export const NOTE_REVIEW_RULE = `When the owner asks you to review, check or criticise a note (not when he answers in a comment thread), review it the way a review pass does. ${reviewRules('vault_propose').join(' ')}`;

/**
 * The review rule where the call cannot change the note (writing off, no document of the conversation): the same
 * rules with every finding a comment, since naming vault_propose there would name a tool the call lacks (ADR-0071).
 */
export const NOTE_REVIEW_COMMENT_RULE = `When the owner asks you to review, check or criticise a note (not when he answers in a comment thread), review it the way a review pass does, with comments only, since you cannot change the note in this conversation. ${REVIEW_RULES[0]} ${REVIEW_RULES[1]} Each finding is one comment thread, opened with vault_comment_add at the passage it is about (quote that passage exactly as it stands): which part of the document it is about, in plain words; the problem, explained rather than named; why it matters; and the wording you would put there. Where the point turns on something only the owner can decide, name two or three options, each with what it means for him, and your recommendation. ${REVIEW_RULES[4]} When you are done, answer with an overview the owner can triage from the chat alone: one paragraph per finding, as long as it needs and no longer, in the order you left them.`;

/** Which review rule a call carries: none, the one with suggestions, or the comments-only one. */
export type NoteReview = 'off' | 'suggest' | 'comment';

/**
 * req-841: when the model puts a decision in front of the owner on a note turn, the one rule for owner-facing
 * texts applies; an ordinary answer stays short. A review rule already opens with the same rule, so this rides only
 * where no review rule does.
 */
export const NOTE_DECISION_RULE = `When you put a decision in front of the owner (a question he must answer, options, a trade he has to weigh), write it by this rule. ${OWNER_BRIEFING} An ordinary answer stays short.`;

/**
 * req-973: the plain-writing rule (the owner rule's last part, which every note turn carries: in the
 * decision rule, a review rule or the architect's layer) holds for every text the model writes here, the text it adds
 * to a note included; the note's own style and the owner's own words are never corrected. Named, not repeated.
 */
export const NOTE_PLAIN_WRITING_RULE = `${PLAIN_WRITING_NAME} holds for everything you write here, not only for a decision: your answer, a comment, the why of a change and the text you put into a note or a concept. What you add to a note takes the note's own language and layout; what the note already says, the owner's own words included, stays as it is.`;

/**
 * The language of an answer: the owner's own words decide it. Buttons send English lines in his name (his comments,
 * a review), and an answer took its language from one of them.
 */
export const NOTE_LANGUAGE_RULE = `Language: write to the owner, in this conversation and in a comment alike, in the language of his own words: his message, else his comments, else the attached document. With a COMMENT REPLY or a REVIEW HAND-OVER in the message, the line under INSTRUCTION / QUESTION is the program's, not his, and tells no language.`;

export const NOTE_DIAGRAM_RULE = `When a flow, a sequence or a structure is clearer drawn than told, draw it as a fenced \`\`\`mermaid block inside your answer. Never a diagram alone: one sentence before it says what it shows, and the point it makes follows it.`;

/**
 * The layer's text; `review`: which review rule rides this call — one rides only where the comment tools are
 * attached and the owner asked from the composer (req-675, req-699: not on the answer to a reply, whose tools
 * open no thread); the suggesting one only where the call can change the note (req-835). Without one, the decision
 * rule rides (req-841), unless another layer of the call already carries the owner rule (`ownerRuleElsewhere`: the
 * architect's layer on a concept, req-844). A review pass takes {@link NOTE_PLAIN_WRITING_RULE} alone: its hand-over
 * carries the rest (D-287).
 */
export function noteVoice(review: NoteReview, ownerRuleElsewhere = false): string {
  const decision = ownerRuleElsewhere ? [] : [`- ${NOTE_DECISION_RULE}`];
  // req-973: on a concept the architect's layer carries the owner briefing, so a review rule here names it only once.
  const own = (text: string): string => (ownerRuleElsewhere ? text.replace(`${OWNER_BRIEFING} `, '') : text);
  const rule = review === 'suggest' ? [`- ${own(NOTE_REVIEW_RULE)}`] : review === 'comment' ? [`- ${own(NOTE_REVIEW_COMMENT_RULE)}`] : decision;
  return [...rule, `- ${NOTE_LANGUAGE_RULE}`, `- ${NOTE_PLAIN_WRITING_RULE}`, `- ${NOTE_DIAGRAM_RULE}`].join('\n');
}
