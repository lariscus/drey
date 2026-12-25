import { describe, expect, it } from 'vitest';
import { OWNER_BRIEFING } from '../../../shared/owner-briefing';
import { SENIOR_ARCHITECT_PROFILE } from '../../../shared/senior-architect';
import { CONCEPT_ARCHITECT_LEAD, CONCEPT_ARCHITECT_REPOSITORY, conceptArchitect } from './concept-architect';
import { CONCEPT_BUILD, CONCEPT_SKILLS, CONCEPT_START, CONCEPT_START_TITLE } from './concept-skills';

describe('the architect on a concept (req-844)', () => {
  it('is the lead, the senior architect profile, the writing rule, where the agreed goes and the start of a concept, in that order', () => {
    const text = conceptArchitect();
    const at = [CONCEPT_ARCHITECT_LEAD, SENIOR_ARCHITECT_PROFILE, OWNER_BRIEFING, CONCEPT_ARCHITECT_REPOSITORY, `### ${CONCEPT_START_TITLE}`].map((part) => text.indexOf(part));
    expect(at.every((value) => value >= 0)).toBe(true);
    expect(at.every((value, index) => index === 0 || value > at[index - 1]!)).toBe(true);
  });

  it('replaces the views of a review: none of the other three rides, and it names no tool and no display name', () => {
    const text = conceptArchitect();
    for (const skill of CONCEPT_SKILLS.slice(1)) {
      expect(text).not.toContain(skill.text);
    }
    expect(text).not.toMatch(/vault_|repo_|web_|crew_request|tasks_list|journal_/);
    expect(text).not.toMatch(/\bPia\b/);
  });

  it('req-845: what is agreed goes into the repository as changes the owner accepts, and the concept links to them', () => {
    expect(CONCEPT_ARCHITECT_REPOSITORY).toContain('every agreed architectural decision as an ADR with the next free number');
    expect(CONCEPT_ARCHITECT_REPOSITORY).toContain('waits as a tracked change he accepts or rejects');
    expect(CONCEPT_ARCHITECT_REPOSITORY).toContain('The concept links to each file.');
    expect(CONCEPT_ARCHITECT_REPOSITORY).toContain('only where this call reaches the repository');
  });

  it('speaks of building and of tickets only in a call that can start a build', () => {
    expect(conceptArchitect()).not.toMatch(/ticket|crew|"build it"/i);
    expect(conceptArchitect(true)).toContain(CONCEPT_BUILD);
  });

  it("req-806: the start of a concept, in the owner's order, one step at a time", () => {
    const steps = ['1. The idea.', '2. What exists.', '3. Build or install.', '4. What is open.', '5. The frame.', '6. The way.', '7. The concept.'];
    const at = steps.map((step) => CONCEPT_START.indexOf(step));
    expect(at.every((value) => value >= 0), 'every step is there').toBe(true);
    expect(at.every((value, index) => index === 0 || value > at[index - 1]!), "in the owner's order").toBe(true);
    expect(CONCEPT_START).toContain('The first answer holds steps 1 to 3 and the first questions of step 4');
    expect(CONCEPT_START).toContain('Nothing goes into the note before the owner agreed to it');
    expect(CONCEPT_START).toContain('each only where this call reaches it');
    // req-815: a change of terms is carried through the note, never added beside the old words.
    expect(CONCEPT_START).toContain('search the whole note for the old term');
    expect(CONCEPT_START).toContain('never add the new words as a block beside the old');
  });
});
