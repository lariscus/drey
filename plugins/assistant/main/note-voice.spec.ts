import { describe, expect, it } from 'vitest';
import { NOTE_DECISION_RULE, NOTE_PLAIN_WRITING_RULE, NOTE_REVIEW_COMMENT_RULE, NOTE_REVIEW_RULE, noteVoice } from './note-voice';
import { ASK_SYSTEM, REVIEW_SYSTEM, askToolsSystem } from './ask-prompts';
import { OWNER_BRIEFING, PLAIN_WRITING, PLAIN_WRITING_NAME } from '../../../shared/owner-briefing';
import { conceptArchitect } from '../shared/concept-architect';
import { plainWritingFindings } from '../../../packages/companion/src/evals/plain-writing';
import { REVIEW_RULES, reviewRules } from '../shared/review-rules';

describe('the rules for notes', () => {
  it('req-835: the composer review is the review pass rules, over vault_propose (ADR-0174); without writing, the same rules as comments', () => {
    for (const rule of reviewRules('vault_propose')) {
      expect(NOTE_REVIEW_RULE).toContain(rule);
    }
    expect(NOTE_REVIEW_COMMENT_RULE).toContain(REVIEW_RULES[0]);
    expect(NOTE_REVIEW_COMMENT_RULE).not.toContain('vault_propose');
    expect(noteVoice('comment')).toContain(NOTE_REVIEW_COMMENT_RULE);
    expect(noteVoice('suggest')).toContain(NOTE_REVIEW_RULE);
    expect(noteVoice('off')).not.toContain('review it the way a review pass does');
  });
  it('takes the language of an answer from the owner, never from the line a button sends', () => {
    for (const text of [noteVoice('off'), noteVoice('suggest'), noteVoice('comment', true), REVIEW_SYSTEM]) {
      expect(text).toMatch(/line under INSTRUCTION \/ QUESTION is the program's.* tells no language/);
    }
  });

  it('req-841: a decision put in front of the owner follows the one owner rule; it rides once, never beside a review rule', () => {
    expect(NOTE_DECISION_RULE).toContain(OWNER_BRIEFING);
    expect(NOTE_DECISION_RULE).toContain('An ordinary answer stays short.');
    expect(noteVoice('off')).toContain(NOTE_DECISION_RULE);
    // The concept skills' lead carries the rule already: the decision rule stays out.
    expect(noteVoice('off', true)).not.toContain(NOTE_DECISION_RULE);
    for (const review of ['suggest', 'comment'] as const) {
      expect(noteVoice(review)).not.toContain(NOTE_DECISION_RULE);
      expect(noteVoice(review).split(OWNER_BRIEFING).length - 1, review).toBeLessThanOrEqual(1);
    }
  });
  it('req-973: every note turn names plain writing for all it writes, and carries the rule once', () => {
    expect(NOTE_PLAIN_WRITING_RULE.startsWith(`${PLAIN_WRITING_NAME} holds for everything you write here`)).toBe(true);
    expect(NOTE_PLAIN_WRITING_RULE).toContain("what the note already says, the owner's own words included, stays as it is");
    expect(OWNER_BRIEFING.endsWith(PLAIN_WRITING.text)).toBe(true);
    for (const voice of [noteVoice('off'), noteVoice('suggest'), noteVoice('comment')]) {
      expect(voice).toContain(`- ${NOTE_PLAIN_WRITING_RULE}\n- When a flow`);
      expect(voice.split(PLAIN_WRITING.text).length - 1).toBe(1);
    }
    // On a concept the architect's layer carries the rule; the voice only names it.
    expect(noteVoice('off', true)).not.toContain(PLAIN_WRITING.text);
    expect(conceptArchitect()).toContain(PLAIN_WRITING.text);
    // A concept turn with a review rule: the architect's layer carries the briefing, the review rule keeps the rest.
    for (const review of ['suggest', 'comment'] as const) {
      expect(noteVoice(review, true)).not.toContain(OWNER_BRIEFING);
      expect(noteVoice(review, true)).toContain('review it the way a review pass does');
    }
  });

  it('req-973: the texts that carry the rule on a note turn show nothing it bans (the eval checker, no model call)', () => {
    const texts = [noteVoice('off'), noteVoice('suggest'), noteVoice('comment'), noteVoice('off', true), REVIEW_SYSTEM, askToolsSystem('notes/a.md')];
    for (const text of texts) {
      expect(plainWritingFindings(text), text.slice(0, 60)).toEqual([]);
    }
    // The one sentence ASK_SYSTEM shares with askToolsSystem lost its dash too; its fence example keeps the rest.
    expect(ASK_SYSTEM).toContain('Everything else is a Question, including a short confirmation');
  });
});
