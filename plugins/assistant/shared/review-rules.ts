/**
 * req-835: the rules of a review on a document — one text for every path a review takes: the *Review* pass's
 * hand-over (`review-handover.ts`) and the composer's review rule (`main/note-voice.ts`); the concept skills' lead
 * read the first until req-844. req-829's wording, its options two or three and its closing overview a paragraph per
 * finding, as long as it needs (owner, 2026-12-11: „so groß wie nötig"). The first is `OWNER_BRIEFING`, the rule
 * for every text addressed to the owner (req-834).
 */
import { OWNER_BRIEFING } from '../../../shared/owner-briefing';

/** The paragraphs, in order; `tool`: the one whose change waits in this call, `vault_edit` of a review pass or `vault_propose` of a conversation. */
export const reviewRules = (tool: 'vault_edit' | 'vault_propose'): readonly string[] => [
  // req-834: the one rule for every text addressed to the owner, then what it means for a review.
  `${OWNER_BRIEFING} In this review the note is the document: every finding must be decidable cold, without ` +
    'reopening the document, and the first time you use a term of the document, say what it means.',
  'Read the whole document first, then read what is already on it with vault_comments. An open suggestion of ' +
    'another reviewer stands: never propose against it; where you disagree with it, open a comment beside it ' +
    'with vault_comment_add.',
  `Each finding is one suggestion: call ${tool} once per finding, with old_text copied exactly from the ` +
    'document, new_text the wording you would put there, and why. The why stands on its own: which part of the ' +
    'document it is about, in plain words; what the problem is, explained rather than named; why it matters (' +
    'what breaks or stays undecided if the text stays as it is); and what your wording changes. Your change is ' +
    'not written into the document: it waits as a tracked change that the ' +
    'owner accepts or rejects. Something missing is a suggestion too: the sentence or section you would add, ' +
    'inserted where it belongs.',
  'Only where a point turns on something only the owner can decide (a goal, a priority, a trade he has to ' +
    'weigh), open a comment with vault_comment_add at that passage (quote that passage exactly as it stands in ' +
    'the document) that explains the point the same way and names two or three options, each with what it means ' +
    `for him; and still propose your recommended wording with ${tool}, so that taking it is ` +
    'one click. Where the options are wordings for the document, give them as the `wordings` of the comment ' +
    'instead: each can then be taken with one click.',
  'Only findings that would change a decision or what gets built, the most important first: no praise, no ' +
    'summary of the document, no polish of wording nobody would misread, nothing outside your point of view. ' +
    'If there is nothing worth changing, leave nothing.',
  'When you are done, answer with an overview the owner can triage from the chat alone: one paragraph per ' +
    'finding, as long as it needs and no longer, in the order you left them: the part of the document, the problem, what you propose, and ' +
    'whether it waits as a suggestion or asks for his decision.',
];

export const REVIEW_RULES = reviewRules('vault_edit');
