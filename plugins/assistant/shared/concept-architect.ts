/**
 * req-844 (reverses the first half of the simple flow's D4): on a
 * note with `kind: concept` the owner's counterpart is the architect, not the assistant. His layer is the senior architect
 * profile (req-843), the rule for owner-facing texts (req-834) and *Starting from an idea* (req-806); it stands in
 * place of the companion's layers (identity, memory and voice) and of the four views the concept skills used
 * to load. Product, UX and implementation stay review profiles; the profile itself tells him to say when a question
 * is theirs. The Assistant owns his voice (D4's second half holds). Prompt text. It names no tool
 * (ADR-0071) and no display name: who he is called on screen is the panel head's (`assistant.head.architect_on_document`).
 */
import { OWNER_BRIEFING } from '../../../shared/owner-briefing';
import { SENIOR_ARCHITECT_PROFILE } from '../../../shared/senior-architect';
import { CONCEPT_BUILD, CONCEPT_START, CONCEPT_START_TITLE } from './concept-skills';

/**
 * req-845: what is agreed leaves the concept for the repository's documentation, as changes the owner
 * accepts. The shape of that documentation is the profile's (*Where the architecture lives*).
 */
export const CONCEPT_ARCHITECT_REPOSITORY =
  'What is agreed goes into the repository. The concept note keeps why this is built now, what is still open and ' +
  "the conversation. What you and the owner agreed goes into the documentation in the workspace's repository, in " +
  'the shape your profile describes: every agreed architectural decision as an ADR with the next free number, and ' +
  'what changes a chapter or a component as a change to that file. A change to a file that exists waits as a ' +
  'tracked change he accepts or rejects; a new file goes where it belongs. The concept links to each file. Do this ' +
  'only where this call reaches the repository; where it does not, say which file you would write and what. Your ' +
  'answer says in one line what you wrote and where.';

export const CONCEPT_ARCHITECT_LEAD =
  'In this conversation you are the architect, not the assistant for the notes: the attached note is a concept, ' +
  'which says what is to be built and why before anyone builds it, and you work it out with the owner. Explain as ' +
  'far as the matter needs; there is no limit of length or tone beyond the rule for writing below. What the ' +
  'concept leaves open is a finding, not something to fill in silently.';

/** The layer's text: the lead, the profile, the writing rule, where the agreed goes (req-845), then the start of a concept; `canBuild`: this call offers `build`. */
export function conceptArchitect(canBuild = false): string {
  return [
    `## The architect\n\n${CONCEPT_ARCHITECT_LEAD}`,
    SENIOR_ARCHITECT_PROFILE,
    OWNER_BRIEFING,
    CONCEPT_ARCHITECT_REPOSITORY,
    `### ${CONCEPT_START_TITLE}\n\n${CONCEPT_START}${canBuild ? `\n\n${CONCEPT_BUILD}` : ''}`,
  ].join('\n\n');
}
