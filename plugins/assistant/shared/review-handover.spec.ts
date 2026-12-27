import { describe, expect, it } from 'vitest';
import { CONCEPT_SKILLS, CONCEPT_START } from './concept-skills';
import { REVIEW_RULES } from './review-rules';
import { SENIOR_ARCHITECT } from '../../../packages/workspace/src/prompts';
import { BUILT_IN_REVIEW_PROFILES, REVIEW_HANDOVER_LEAD, reviewHandOver } from './review-handover';

describe('req-698: the built-in review profiles', () => {
  it('are the four views of the concept skills, one profile each, with ids of their own', () => {
    expect(BUILT_IN_REVIEW_PROFILES.map((p) => p.label)).toEqual(['Architect review', 'Product review', 'UX review', 'Implementation review']);
    expect(BUILT_IN_REVIEW_PROFILES.map((p) => p.id)).toEqual(['assistant.architecture', 'assistant.product', 'assistant.ux', 'assistant.implementation']);
    expect(BUILT_IN_REVIEW_PROFILES.slice(1).map((p) => p.instructions)).toEqual(CONCEPT_SKILLS.slice(1).map((s) => `${s.text}\n\n${s.delivers}`));
  });

  it('req-843: *Architect review* is the senior architect profile, then what the architecture view delivers', () => {
    expect(BUILT_IN_REVIEW_PROFILES[0].instructions).toBe(`${SENIOR_ARCHITECT.text}\n\n${CONCEPT_SKILLS[0].delivers}`);
    expect(BUILT_IN_REVIEW_PROFILES[0].instructions).toContain('Name the cost of each decision');
  });

  it('req-829: each ends in what its view delivers — the text it would write, not a question', () => {
    for (const skill of CONCEPT_SKILLS) {
      expect(skill.delivers).toMatch(/as you would put (it|them) into the document/);
    }
  });

  it('req-806: the start of a concept is no review profile — a pass looks at a concept that exists', () => {
    expect(BUILT_IN_REVIEW_PROFILES).toHaveLength(4);
    expect(BUILT_IN_REVIEW_PROFILES.map((p) => p.instructions)).not.toContain(CONCEPT_START);
  });
});

describe('req-698: the hand-over of a review pass', () => {
  it('names the document and the point of view, then who the reviewer is, then how he leaves his findings', () => {
    const text = reviewHandOver('concepts/level.md', { id: 'x', label: 'UX review', instructions: '  Walk through it.  ' });
    expect(text).toBe(
      ['Document: concepts/level.md', 'Point of view: UX review', 'Who you are in this review, and what to look for:\nWalk through it.', REVIEW_HANDOVER_LEAD].join('\n\n'),
    );
  });

  it('req-829: delivers each finding as one suggestion with its why', () => {
    expect(REVIEW_HANDOVER_LEAD).toContain('deliver the text you would write');
    expect(REVIEW_HANDOVER_LEAD).toContain('Each finding is one suggestion: call vault_edit once per finding');
    expect(REVIEW_HANDOVER_LEAD).toContain('It waits as a tracked change');
    expect(REVIEW_HANDOVER_LEAD).not.toContain('what you would decide instead');
  });

  it('req-829: a comment only for his decision — two or three options (req-835), the recommended wording still a suggestion', () => {
    expect(REVIEW_HANDOVER_LEAD).toContain('two or three options');
    expect(REVIEW_HANDOVER_LEAD).toContain('quote that passage exactly');
    expect(REVIEW_HANDOVER_LEAD).toContain('still propose your recommended wording with vault_edit');
  });

  it('req-829 (addendum): writes for the owner coming back cold — plain words, terms explained, no length that cuts', () => {
    expect(REVIEW_HANDOVER_LEAD).toContain('every finding must be decidable without reopening the document');
    expect(REVIEW_HANDOVER_LEAD).toContain('he has to look nothing up');
    expect(REVIEW_HANDOVER_LEAD).toContain('the first time you use a term of the document, say what it means');
    expect(REVIEW_HANDOVER_LEAD).toContain('what breaks or stays undecided');
    expect(REVIEW_HANDOVER_LEAD).not.toMatch(/one sentence|one or two sentences|at most seven/);
  });

  it('req-829 (addendum): closes with an overview the owner can triage from the chat, one paragraph per finding', () => {
    expect(REVIEW_HANDOVER_LEAD).toContain('answer with an overview the owner can triage from the chat alone: one paragraph per finding, as long as it needs');
  });

  it('req-835: the review rules are one text — the pass and the composer read the same', () => {
    for (const rule of REVIEW_RULES) {
      expect(REVIEW_HANDOVER_LEAD).toContain(rule);
    }
  });

  it('req-829: reads what stands first and never proposes against another reviewer', () => {
    expect(REVIEW_HANDOVER_LEAD).toContain('read what is already on it with vault_comments');
    expect(REVIEW_HANDOVER_LEAD).toContain('An open suggestion of another reviewer stands; where you disagree with it, open a comment beside it');
  });
});
