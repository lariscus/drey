/**
 * *Review* (req-698 D11): one button on a concept; the owner
 * picks one or more review profiles and each runs as a fresh pass — a new chat, so none of the conversation —
 * with a hand-over prompt that says what to do. Its findings land on the text as suggestions — the wording the
 * reviewer would write, each with its reason — signed with the profile's label (req-829).
 *
 * The profiles a note-only install offers are the Assistant's own: the four views of the concept skills
 * (req-700, D4), one profile each. A plugin that knows more profiles (the tickets side's review profiles) adds
 * them through the base's registry (SDK 1.127 `comments.registerReviewProfiles`); nothing here imports it.
 *
 * Prompt text. The hand-over
 * names `vault_comments`, `vault_edit` and `vault_comment_add`, and a pass always carries them: the engine
 * attaches them to a review, runs `vault_edit` as suggestions only and leaves out every other tool that
 * changes the vault (ADR-0071, req-829).
 */
import { REVIEW_RULES } from './review-rules.js';
import { CONCEPT_SKILLS, type ConceptSkill } from './concept-skills.js';

/** One review profile as the Assistant hands it on (`ReviewProfile`, SDK 1.127). */
export interface ReviewProfileSpec {
  readonly id: string;
  readonly label: string;
  readonly instructions: string;
}

/**
 * req-843: the architecture view's label. Its id stays `assistant.architecture`, so a picker's choice and the base's registry keep it.
 */
export const ARCHITECT_REVIEW_LABEL = 'Architect review';

function profileOf(skill: ConceptSkill): ReviewProfileSpec {
  const label = skill.id === 'architecture' ? ARCHITECT_REVIEW_LABEL : `${skill.title} review`;
  return { id: `assistant.${skill.id}`, label, instructions: `${skill.text}\n\n${skill.delivers}` };
}

/** The Assistant's own review profiles: one per view of the concept skills, ending in what the view delivers (req-829). */
export const BUILT_IN_REVIEW_PROFILES: readonly ReviewProfileSpec[] = CONCEPT_SKILLS.map(profileOf);

/**
 * The hand-over's lead: what a pass is and what it leaves behind — req-829: suggestions, not opinions, and
 * written for the owner coming back to the document cold (his addendum of 2026-12-11: no shorthand, no
 * length limit that cuts an explanation, a closing overview he can triage from the chat). req-834: the rule
 * itself is `OWNER_BRIEFING`, shared with the crew's and Pia's prompts; req-835: the rules after the first
 * paragraph are `REVIEW_RULES`, which the composer's review reads too.
 */
export const REVIEW_HANDOVER_LEAD = [
  'How you leave your findings: deliver the text you would write, not an opinion and not a question.',
  ...REVIEW_RULES,
].join('\n\n');

/** The `REVIEW HAND-OVER` block of a pass's message: whose eyes the reviewer has, first, then the rules of a review. */
export function reviewHandOver(path: string, profile: ReviewProfileSpec): string {
  return [
    `Document: ${path}`,
    `Point of view: ${profile.label}`,
    `Who you are in this review, and what to look for:\n${profile.instructions.trim()}`,
    REVIEW_HANDOVER_LEAD,
  ].join('\n\n');
}
